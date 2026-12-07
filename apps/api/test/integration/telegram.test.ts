import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createApp } from "../../src/app";
import { env } from "../../src/config/env";
import { pool } from "../../src/shared/db";
import { closeRedis, getRedis } from "../../src/shared/redis";
import { forgetMlContact } from "../../src/modules/ai-gateway/client";
import {
  COMPLAINT_NOTE,
  DOWN,
  ORDER_IN_APP,
  QUOTA_CHAT,
  SLOW_DOWN,
  TEXT_ONLY,
  WELCOME,
  chatThreadId,
  settled,
} from "../../src/modules/telegram/service";

const SECRET = "test_webhook_secret_123";
const TOKEN = "123456:TEST-token";

const answer = (over: Record<string, unknown> = {}) => ({
  answer: "Ongkir dihitung dari jarak.",
  intent: "tanya_ongkir",
  sources: [{ id: "ongkir#cara-hitung", title: "Cara menghitung ongkir" }],
  fallback_used: false,
  usage: { model: "fake", prompt_version: "faq-v1", input_tokens: 10, output_tokens: 5, latency_ms: 3, cached: false },
  ...over,
});

// Stand-ins for ml-api and the Telegram Bot API.
type Reply = { status: number; body?: unknown };
let mlReplies: Reply[] = [];
let mlCalls: Record<string, unknown>[] = [];
let sent: { path: string; body: Record<string, unknown> }[] = [];

let ml: Server;
let tg: Server;
let api: Server;
let hook: string;
// A fresh chat id per test, so the per-chat quota and rate keys never carry over between runs.
let chatId: number;
let updateId = Date.now();

const listen = (server: Server) =>
  new Promise<string>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`));
  });

const readJson = (req: import("node:http").IncomingMessage) =>
  new Promise<Record<string, unknown>>((resolve) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => resolve(raw ? JSON.parse(raw) : {}));
  });

beforeAll(async () => {
  ml = createServer(async (req, res) => {
    if (req.method === "GET") return void res.writeHead(200).end('{"status":"ok"}');
    // The router asks for the intent first; every handler is still empty, so only the chat calls matter here.
    if (req.url === "/v1/intent") {
      await readJson(req);
      const body = { intent: "info_umum", confidence: 0.9, alternatives: [], model_version: "test" };
      return void res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(body));
    }
    mlCalls.push(await readJson(req));
    const reply = mlReplies.shift() ?? { status: 200, body: answer() };
    res.writeHead(reply.status, { "Content-Type": "application/json" }).end(JSON.stringify(reply.body ?? {}));
  });
  tg = createServer(async (req, res) => {
    sent.push({ path: req.url ?? "", body: await readJson(req) });
    res.writeHead(200, { "Content-Type": "application/json" }).end('{"ok":true,"result":{}}');
  });
  env.ML_API_URL = await listen(ml);
  env.ML_API_KEY = "test-internal-key";
  env.ML_API_TIMEOUT_MS = 300;
  env.TELEGRAM_API_URL = await listen(tg);
  env.TELEGRAM_BOT_TOKEN = TOKEN;
  env.TELEGRAM_WEBHOOK_SECRET = SECRET;
  api = createServer(createApp());
  hook = `${await listen(api)}/api/v1/webhooks/telegram`;
});

beforeEach(() => {
  mlReplies = [];
  mlCalls = [];
  sent = [];
  chatId = 900_000_000 + Math.floor(Math.random() * 99_000_000);
  env.TELEGRAM_DAILY_LIMIT_PER_CHAT = 20;
  env.TELEGRAM_MESSAGES_PER_MINUTE = 6;
  env.ASSISTANT_DAILY_LIMIT_GLOBAL = 100_000;
  forgetMlContact();
});

afterAll(async () => {
  await pool.query(`DELETE FROM llm_usage WHERE channel = 'telegram' AND input_text LIKE 'tgtest%'`);
  ml.close();
  tg.close();
  api.close();
  await pool.end();
  await closeRedis();
});

function update(message: Record<string, unknown> | undefined, id = ++updateId) {
  return { update_id: id, ...(message ? { message: { message_id: 1, date: 0, ...message } } : {}) };
}
const textUpdate = (text: string, chat: Record<string, unknown> = { id: chatId, type: "private" }) =>
  update({ chat, from: { id: chatId, first_name: "Budi" }, text });

async function post(body: unknown, secret: string | null = SECRET) {
  const res = await fetch(hook, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(secret ? { "X-Telegram-Bot-Api-Secret-Token": secret } : {}) },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  await settled();
  return res.status;
}

const messages = () => sent.filter((s) => s.path.endsWith("/sendMessage")).map((s) => s.body);
const rows = async () =>
  (await pool.query(`SELECT * FROM llm_usage WHERE thread_id = $1 ORDER BY created_at, id`, [chatThreadId(chatId)])).rows;

describe("telegram webhook", () => {
  it("rejects a call without the secret, and is off without configuration", async () => {
    expect(await post(textUpdate("tgtest ongkir"), null)).toBe(401);
    expect(await post(textUpdate("tgtest ongkir"), "wrong_secret_value_1234")).toBe(401);
    env.TELEGRAM_BOT_TOKEN = undefined;
    expect(await post(textUpdate("tgtest ongkir"))).toBe(404);
    env.TELEGRAM_BOT_TOKEN = TOKEN;
    expect(mlCalls).toHaveLength(0);
    expect(sent).toHaveLength(0);
  });

  it("answers a private question through sendMessage and logs it by thread, without the chat id", async () => {
    expect(await post(textUpdate("tgtest ongkir berapa?"))).toBe(200);
    expect(mlCalls).toEqual([{ message: "tgtest ongkir berapa?" }]);
    expect(sent[0]!.path).toBe(`/bot${TOKEN}/sendChatAction`);
    expect(messages()).toEqual([{ chat_id: chatId, text: "Ongkir dihitung dari jarak." }]);
    const [row] = await rows();
    expect(row).toMatchObject({ channel: "telegram", user_id: null, branch_id: null, status: "ok", intent: "tanya_ongkir" });
    expect(JSON.stringify(row)).not.toContain(String(chatId));
  });

  it("masks personal data before ml-api and the log", async () => {
    await post(textUpdate("tgtest hubungi 0812-3456-7890 ya"));
    expect(mlCalls[0]!.message).toBe("tgtest hubungi [nomor] ya");
    expect((await rows())[0].input_text).toBe("tgtest hubungi [nomor] ya");
  });

  it("sends order questions to the app and adds the admin route to complaints", async () => {
    mlReplies = [
      { status: 200, body: answer({ intent: "cek_pesanan", answer: "Pesanan kamu sedang diantar." }) },
      { status: 200, body: answer({ intent: "komplain", answer: "Maaf atas kendalanya." }) },
    ];
    await post(textUpdate("tgtest pesanan saya mana"));
    await post(textUpdate("tgtest barang saya kurang"));
    expect(messages().map((m) => m.text)).toEqual([ORDER_IN_APP, `Maaf atas kendalanya.\n\n${COMPLAINT_NOTE}`]);
    // The log keeps what the customer was actually sent.
    expect((await rows()).map((r) => r.output_text)).toEqual([ORDER_IN_APP, `Maaf atas kendalanya.\n\n${COMPLAINT_NOTE}`]);
  });

  it("keeps the chat's recent turns as history", async () => {
    await post(textUpdate("tgtest ongkir berapa?"));
    await post(textUpdate("tgtest kalau jauh?"));
    expect(mlCalls[1]).toEqual({
      message: "tgtest kalau jauh?",
      history: [
        { role: "user", text: "tgtest ongkir berapa?" },
        { role: "assistant", text: "Ongkir dihitung dari jarak." },
      ],
    });
  });

  it("greets on commands and asks for text on anything else, without calling ml-api", async () => {
    await post(textUpdate("/start"));
    await post(update({ chat: { id: chatId, type: "private" }, sticker: { file_id: "x" } }));
    expect(messages().map((m) => m.text)).toEqual([WELCOME, TEXT_ONLY]);
    expect(mlCalls).toHaveLength(0);
  });

  it("ignores groups, other update kinds, repeats and bad JSON", async () => {
    expect(await post(textUpdate("tgtest ongkir", { id: -100, type: "group" }))).toBe(200);
    expect(await post(update(undefined))).toBe(200);
    const once = textUpdate("tgtest ongkir");
    expect(await post(once)).toBe(200);
    expect(await post(once)).toBe(200);
    expect(await post("{not json")).toBe(400);
    expect(mlCalls).toHaveLength(1);
    expect(messages()).toHaveLength(1);
  });

  it("enforces the per-chat daily cap and says so in Indonesian", async () => {
    env.TELEGRAM_DAILY_LIMIT_PER_CHAT = 1;
    await post(textUpdate("tgtest satu"));
    await post(textUpdate("tgtest dua"));
    expect(mlCalls).toHaveLength(1);
    expect(messages()[1]!.text).toBe(QUOTA_CHAT);
  });

  it("slows a flood down, telling the chat once", async () => {
    env.TELEGRAM_MESSAGES_PER_MINUTE = 2;
    for (let i = 0; i < 5; i++) await post(textUpdate(`tgtest pesan ${i}`));
    expect(mlCalls).toHaveLength(2);
    expect(messages().map((m) => m.text).filter((t) => t === SLOW_DOWN)).toHaveLength(1);
    expect(messages()).toHaveLength(3);
  });

  it("tells the chat when the assistant is down", async () => {
    mlReplies = [{ status: 503 }, { status: 503 }];
    await post(textUpdate("tgtest ongkir"));
    expect(messages().map((m) => m.text)).toEqual([DOWN]);
    expect((await rows())[0]).toMatchObject({ status: "error", error_code: "AI_UNAVAILABLE" });
  });

  it("gives each chat its own stable thread", () => {
    expect(chatThreadId(1)).toBe(chatThreadId(1));
    expect(chatThreadId(1)).not.toBe(chatThreadId(2));
    expect(chatThreadId(1)).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(getRedis()).toBeTruthy();
  });
});
