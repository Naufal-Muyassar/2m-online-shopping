import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import jwt from "jsonwebtoken";
import { assistantAskResponseSchema, type AssistantAskResponse, type AssistantHistoryResponse } from "@2m/shared";
import { createApp } from "../../src/app";
import { env } from "../../src/config/env";
import { createFixture, insertOrder, type Fixture } from "../../src/modules/orders/test-fixtures";
import { pool } from "../../src/shared/db";
import { closeRedis } from "../../src/shared/redis";
import { maskPii } from "../../src/modules/ai-gateway/mask";
import { COMPLAINT_REPLY, COMPLAINT_REPLY_TELEGRAM, complaintHandoff } from "../../src/modules/ai-gateway/complaint-handoff";
import { forgetMlContact } from "../../src/modules/ai-gateway/client";
import { handlers, INTENT_MODEL_VERSION, type RouteRequest } from "../../src/modules/ai-gateway/router";

type AskBody = AssistantAskResponse & { error: { code: string; details?: { scope?: string } } };

// Stand-in for ml-api: each test queues how the next calls answer.
type Reply = { status: number; body?: unknown; delayMs?: number };
let replies: Reply[] = [];
let calls: { key: string | undefined; body: Record<string, unknown> }[] = [];
let healthChecks = 0;
// A Render instance booting from sleep: the first request starts the boot, and every request waits for it.
let bootMs = 0;
let bootEnds = 0;
const booting = () => {
  if (bootMs > 0 && bootEnds === 0) bootEnds = Date.now() + bootMs;
  return Math.max(0, bootEnds - Date.now());
};

const answer = {
  answer: "Ongkir dihitung dari jarak.",
  intent: "tanya_ongkir",
  sources: [{ id: "ongkir#cara-hitung", title: "Cara menghitung ongkir" }],
  fallback_used: false,
  usage: { model: "fake", prompt_version: "faq-v1", input_tokens: 10, output_tokens: 5, latency_ms: 3, cached: false },
  model_version: "none",
};

// What /v1/intent answers; by default an intent with no handler, so questions go to chat.
const intent = (name = "info_umum", confidence = 0.9, over: Record<string, unknown> = {}): Reply => ({
  status: 200,
  body: { intent: name, confidence, alternatives: [], model_version: INTENT_MODEL_VERSION, ...over },
});
let intentReply: Reply | undefined;
let intentCalls: typeof calls = [];
const realHandlers = { ...handlers };

let ml: Server;
let api: Server;
let base: string;
let fx: Fixture;
let other: Fixture;

const listen = (server: Server) =>
  new Promise<string>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`));
  });

beforeAll(async () => {
  ml = createServer((req, res) => {
    if (req.method === "GET" && req.url === "/health") {
      healthChecks++;
      setTimeout(() => res.writeHead(200, { "Content-Type": "application/json" }).end('{"status":"ok"}'), booting());
      return;
    }
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const isIntent = req.url === "/v1/intent";
      (isIntent ? intentCalls : calls).push({ key: req.headers["x-internal-key"] as string, body: JSON.parse(raw) });
      const reply = isIntent ? (intentReply ?? intent()) : (replies.shift() ?? { status: 200, body: answer });
      setTimeout(() => {
        res.writeHead(reply.status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(reply.body ?? {}));
      }, booting() + (reply.delayMs ?? 0));
    });
  });
  env.ML_API_URL = await listen(ml);
  env.ML_API_KEY = "test-internal-key";
  env.ML_API_TIMEOUT_MS = 300;
  api = createServer(createApp());
  base = `${await listen(api)}/api/v1/assistant`;
  fx = await createFixture(pool);
  other = await createFixture(pool);
});

beforeEach(async () => {
  replies = [];
  calls = [];
  intentCalls = [];
  intentReply = undefined;
  Object.assign(handlers, realHandlers);
  env.ASSISTANT_ROUTER_ENABLED = true;
  env.ASSISTANT_DAILY_TEMPLATE_LIMIT = 60;
  bootMs = 0;
  bootEnds = 0;
  env.ASSISTANT_DAILY_LIMIT_PER_USER = 20;
  env.ASSISTANT_DAILY_LIMIT_GLOBAL = 100_000;
  await pool.query(`DELETE FROM llm_usage WHERE user_id = ANY($1)`, [[fx.users.customer, other.users.customer]]);
});

afterAll(async () => {
  ml.closeAllConnections();
  ml.close();
  api.close();
  await pool.end();
  await closeRedis();
});

const auth = (f: Fixture) => ({
  Authorization: `Bearer ${jwt.sign({ sub: f.users.customer, role: "customer", branch_id: null }, env.JWT_ACCESS_SECRET)}`,
});

async function ask(message: string, extra: Record<string, unknown> = {}, who: Fixture = fx) {
  const res = await fetch(`${base}/ask`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...auth(who) },
    body: JSON.stringify({ message, ...extra }),
  });
  return { status: res.status, body: (await res.json()) as AskBody };
}

async function history(query = "", who: Fixture = fx) {
  const res = await fetch(`${base}/history${query}`, { headers: auth(who) });
  return (await res.json()) as AssistantHistoryResponse;
}

const rows = async () =>
  (await pool.query(`SELECT * FROM llm_usage WHERE user_id = $1 ORDER BY created_at, id`, [fx.users.customer])).rows;

describe("assistant ask", () => {
  it("requires a login", async () => {
    const res = await fetch(`${base}/ask`, { method: "POST" });
    expect(res.status).toBe(401);
    expect((await fetch(`${base}/history`)).status).toBe(401);
    expect(calls).toHaveLength(0);
  });

  it("answers, sends the key, and records usage", async () => {
    const res = await ask("ongkir berapa?", { branch_id: fx.branchId });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ answer: answer.answer, intent: "tanya_ongkir", remaining_today: 19 });
    expect(calls).toEqual([
      { key: "test-internal-key", body: { message: "ongkir berapa?", context: { branch_id: fx.branchId } } },
    ]);
    expect(await rows()).toMatchObject([
      { status: "ok", channel: "app", feature: "chat", intent: "tanya_ongkir", model: "fake", input_tokens: 10 },
    ]);
  });

  it("masks personal data before ml-api and before the database", async () => {
    await ask("pesanan ORD-261126-AB12 belum sampai, hubungi 0812-3456-7890 di test street");
    const sent = calls[0]!.body.message as string;
    expect(sent).toBe("pesanan [kode_pesanan] belum sampai, hubungi [nomor] di [alamat]");
    expect((await rows())[0].input_text).toBe(sent);
  });

  it("sends earlier turns of the same thread only to its owner", async () => {
    const first = await ask("halo");
    await ask("lanjut", { thread_id: first.body.thread_id });
    expect(calls[1]!.body.history).toEqual([
      { role: "user", text: "halo" },
      { role: "assistant", text: answer.answer },
    ]);
    await ask("intip", { thread_id: first.body.thread_id }, other);
    expect(calls[2]!.body.history).toBeUndefined();
  });

  it("refuses a message over 500 characters without calling ml-api", async () => {
    const res = await ask("a".repeat(501));
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe("AI_INPUT_TOO_LONG");
    expect(calls).toHaveLength(0);
    expect(await rows()).toHaveLength(0);
  });
});

describe("ml-api failures", () => {
  it("retries a 5xx once and succeeds", async () => {
    replies = [{ status: 500 }];
    expect((await ask("halo")).status).toBe(200);
    expect(calls).toHaveLength(2);
    expect(await rows()).toHaveLength(1);
  });

  it("maps a persistent 5xx to AI_UNAVAILABLE and records it", async () => {
    replies = [{ status: 503 }, { status: 503 }];
    const res = await ask("halo");
    expect([res.status, res.body.error.code]).toEqual([503, "AI_UNAVAILABLE"]);
    expect(await rows()).toMatchObject([{ status: "error", error_code: "AI_UNAVAILABLE" }]);
  });

  it.each([
    [429, 429, "AI_BUDGET_EXCEEDED"],
    [413, 413, "AI_INPUT_TOO_LONG"],
    [401, 503, "AI_UNAVAILABLE"],
  ])("does not retry ml-api %i", async (mlStatus, status, code) => {
    replies = [{ status: mlStatus }];
    const res = await ask("halo");
    expect([res.status, res.body.error.code]).toEqual([status, code]);
    expect(calls).toHaveLength(1);
  });

  it("times out without retrying", async () => {
    replies = [{ status: 200, body: answer, delayMs: 800 }];
    const res = await ask("halo");
    expect([res.status, res.body.error.code]).toEqual([504, "AI_TIMEOUT"]);
    expect(calls).toHaveLength(1);
  });

  it("waits for a sleeping ml-api to boot instead of timing out, then stops checking", async () => {
    forgetMlContact();
    bootMs = 800; // longer than ML_API_TIMEOUT_MS
    const before = healthChecks;
    const res = await ask("halo");
    expect(res.status).toBe(200);
    expect(healthChecks).toBe(before + 1);

    await ask("hai");
    expect(healthChecks).toBe(before + 1);
    expect(calls).toHaveLength(2);
  });

  it("rejects a response outside the contract", async () => {
    replies = [{ status: 200, body: { answer: "x" } }];
    expect((await ask("halo")).body.error.code).toBe("AI_UNAVAILABLE");
  });

  it("is unavailable, without using quota, when ml-api is not configured", async () => {
    const url = env.ML_API_URL;
    env.ML_API_URL = undefined;
    const res = await ask("halo");
    env.ML_API_URL = url;
    expect(res.body.error.code).toBe("AI_UNAVAILABLE");
    expect(await rows()).toHaveLength(0);
  });
});

describe("intent router", () => {
  const reply = { answer: "Jawaban dari data.", card: { type: "handoff", branch_id: null, order_id: null } } as const;
  let seen: RouteRequest[] = [];
  const useTemplate = () => {
    seen = [];
    handlers.cek_pesanan = async (req) => {
      seen.push(req);
      return reply;
    };
    intentReply = intent("cek_pesanan", 0.8);
  };

  it("asks for the intent with the masked text, then chats when the handler is empty", async () => {
    handlers.cek_pesanan = async () => null;
    intentReply = intent("cek_pesanan", 0.8);
    const res = await ask("pesanan ORD-261126-AB12 mana?");
    expect(intentCalls).toEqual([{ key: "test-internal-key", body: { text: "pesanan [kode_pesanan] mana?" } }]);
    expect(calls).toHaveLength(1);
    expect(res.body.answer).toBe(answer.answer);
    expect(res.body).not.toHaveProperty("card");
  });

  it("answers from a handler without calling chat, outside the LLM quota", async () => {
    useTemplate();
    env.ASSISTANT_DAILY_LIMIT_PER_USER = 5;
    const res = await ask("ord 261126 ab12 mana?", { branch_id: fx.branchId });
    expect(res.status).toBe(200);
    expect(assistantAskResponseSchema.parse(res.body)).toMatchObject({
      ...reply,
      intent: "cek_pesanan",
      sources: [],
      fallback_used: false,
      remaining_today: 5,
    });
    expect(calls).toHaveLength(0);
    expect(seen).toEqual([
      {
        channel: "app",
        userId: fx.users.customer,
        branchId: fx.branchId,
        message: "[kode_pesanan] mana?",
        codes: ["ORD-261126-AB12"],
      },
    ]);
    expect(await rows()).toMatchObject([
      { status: "ok", model: "template", prompt_version: "router-v1", intent: "cek_pesanan", input_tokens: 0 },
    ]);
    expect(JSON.stringify(await rows())).not.toContain("AB12");

    intentReply = undefined;
    expect((await ask("jam buka?")).body.remaining_today).toBe(4);
  });

  it("still answers from a handler when the LLM quota is used up", async () => {
    env.ASSISTANT_DAILY_LIMIT_PER_USER = 0;
    expect((await ask("jam buka?")).status).toBe(429);
    useTemplate();
    expect((await ask("pesanan saya mana?")).status).toBe(200);
  });

  it("caps template answers on their own", async () => {
    useTemplate();
    env.ASSISTANT_DAILY_TEMPLATE_LIMIT = 1;
    await ask("pesanan saya mana?");
    const res = await ask("pesanan saya mana?");
    expect([res.status, res.body.error.code, res.body.error.details?.scope]).toEqual([429, "AI_BUDGET_EXCEEDED", "user"]);
    expect(await rows()).toHaveLength(1);
  });

  it.each([
    ["below the threshold", () => intent("cek_pesanan", 0.2)],
    ["from another model", () => intent("cek_pesanan", 0.9, { model_version: "intent-v2" })],
    ["a server error", () => ({ status: 500 })],
    ["too slow", () => ({ ...intent("cek_pesanan", 0.9), delayMs: 1800 })],
    ["outside the contract", () => ({ status: 200, body: { intent: "lain" } })],
  ])("falls back to chat when the intent is %s", async (_name, make) => {
    useTemplate();
    intentReply = make();
    const res = await ask("pesanan saya mana?");
    expect([res.status, res.body.answer]).toEqual([200, answer.answer]);
    expect(intentCalls).toHaveLength(1);
    expect(calls).toHaveLength(1);
    expect(seen).toHaveLength(0);
  });

  it.each([
    ["has nothing to say", async () => null],
    ["fails", async () => Promise.reject(new Error("db down"))],
  ])("falls back to chat when the handler %s", async (_name, handler) => {
    handlers.cek_pesanan = handler;
    intentReply = intent("cek_pesanan", 0.8);
    expect((await ask("pesanan saya mana?")).body.answer).toBe(answer.answer);
    expect(calls).toHaveLength(1);
  });

  it("can be switched off", async () => {
    useTemplate();
    env.ASSISTANT_ROUTER_ENABLED = false;
    expect((await ask("pesanan saya mana?")).body.answer).toBe(answer.answer);
    expect(intentCalls).toHaveLength(0);
  });
});

describe("complaints", () => {
  const threads = async () =>
    (await pool.query(`SELECT count(*)::int AS n FROM chat_threads WHERE customer_id = $1`, [fx.users.customer])).rows[0].n;
  const orderOf = async (f: Fixture) => {
    const id = await insertOrder(pool, f, "DELIVERED");
    // The fixture's codes are not the official form, which is the only one read from a message.
    const code = `ORD-261208-${randomUUID().slice(0, 4).toUpperCase()}`;
    await pool.query(`UPDATE orders SET code = $2 WHERE id = $1`, [id, code]);
    return { id, code };
  };

  it("apologises and offers the admin chat, without opening a thread", async () => {
    intentReply = intent("komplain", 0.8);
    const before = await threads();
    const res = await ask("barang saya rusak", { branch_id: fx.branchId });
    expect(res.body).toMatchObject({
      answer: COMPLAINT_REPLY,
      intent: "komplain",
      card: { type: "handoff", branch_id: fx.branchId, order_id: null },
    });
    expect(calls).toHaveLength(0);
    expect(await threads()).toBe(before);
  });

  it("names the customer's own order, and its branch, when the message has its code", async () => {
    intentReply = intent("komplain", 0.8);
    const mine = await orderOf(fx);
    const res = await ask(`pesanan ${mine.code} rusak`);
    expect(res.body.card).toEqual({ type: "handoff", branch_id: fx.branchId, order_id: mine.id });
  });

  it("treats another customer's code like one that does not exist", async () => {
    intentReply = intent("komplain", 0.8);
    const theirs = await orderOf(other);
    for (const code of [theirs.code, "ORD-000000-ZZZZ"]) {
      const res = await ask(`pesanan ${code} rusak`);
      expect(res.body.card).toEqual({ type: "handoff", branch_id: null, order_id: null });
    }
  });

  it("sends Telegram to the app, with no card", async () => {
    const req: RouteRequest = { channel: "telegram", userId: null, branchId: null, message: "rusak", codes: [] };
    expect(await complaintHandoff(req)).toEqual({ answer: COMPLAINT_REPLY_TELEGRAM });
  });

  it("adds the button to a chat answer when the complaint is too unsure", async () => {
    intentReply = intent("komplain", 0.2);
    const before = await threads();
    const res = await ask("kok begini ya", { branch_id: fx.branchId });
    expect(res.body.answer).toBe(answer.answer);
    expect(res.body.card).toEqual({ type: "handoff", branch_id: fx.branchId, order_id: null });
    expect(await threads()).toBe(before);
  });
});

describe("daily limits", () => {
  it("stops one user at their limit, records the refusal once, and leaves others alone", async () => {
    env.ASSISTANT_DAILY_LIMIT_PER_USER = 2;
    await ask("satu");
    expect((await ask("dua")).body.remaining_today).toBe(0);
    for (let i = 0; i < 3; i++) {
      const res = await ask("lagi");
      expect([res.status, res.body.error.code, res.body.error.details?.scope]).toEqual([429, "AI_BUDGET_EXCEEDED", "user"]);
    }
    expect(calls).toHaveLength(2);
    expect((await rows()).map((r) => r.status)).toEqual(["ok", "ok", "budget"]);
    expect((await ask("halo", {}, other)).status).toBe(200);
  });

  it("does not let parallel requests exceed the limit", async () => {
    env.ASSISTANT_DAILY_LIMIT_PER_USER = 3;
    const results = await Promise.all(Array.from({ length: 8 }, () => ask("serentak")));
    expect(results.filter((r) => r.status === 200)).toHaveLength(3);
    expect(calls).toHaveLength(3);
  });

  it("applies the global limit across users", async () => {
    // Counted from whatever is already in the table today, so the limit is relative to it.
    const today = await pool.query(
      `SELECT count(*)::int AS n FROM llm_usage WHERE status <> 'budget' AND model IS DISTINCT FROM 'template'
        AND created_at >= (date_trunc('day', now() AT TIME ZONE 'Asia/Jakarta') AT TIME ZONE 'Asia/Jakarta')`,
    );
    env.ASSISTANT_DAILY_LIMIT_GLOBAL = today.rows[0].n + 1;
    expect((await ask("satu")).status).toBe(200);
    const res = await ask("dua", {}, other);
    expect(res.body.error.details?.scope).toBe("global");
  });

  it("does not count yesterday", async () => {
    env.ASSISTANT_DAILY_LIMIT_PER_USER = 1;
    await ask("kemarin");
    await pool.query(`UPDATE llm_usage SET created_at = now() - interval '25 hours' WHERE user_id = $1`, [
      fx.users.customer,
    ]);
    expect((await ask("hari ini")).status).toBe(200);
  });
});

describe("history", () => {
  it("wakes ml-api when the assistant opens, at most once every few minutes", async () => {
    forgetMlContact();
    const before = healthChecks;
    await history();
    await history();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(healthChecks).toBe(before + 1);
    expect(calls).toHaveLength(0);
  });

  it("pages the caller's answered questions, newest first", async () => {
    await ask("satu");
    await ask("dua");
    await ask("tiga");
    replies = [{ status: 401 }];
    await ask("gagal");

    const first = await history("?limit=2");
    expect(first.items.map((i) => i.message)).toEqual(["tiga", "dua"]);
    const second = await history(`?limit=2&cursor=${first.next_cursor}`);
    expect(second.items.map((i) => i.message)).toEqual(["satu"]);
    expect(second.next_cursor).toBeNull();
    expect((await history("", other)).items).toEqual([]);
  });
});

describe("maskPii", () => {
  const known = { names: ["Budi Santoso"], addresses: ["Gang Mawar"] };

  it.each([
    ["email saya budi@contoh.co.id", "email saya [email]"],
    ["transfer ke 1234 5678 9012", "transfer ke [nomor]"],
    ["wa +62 812 3456 789", "wa [nomor]"],
    ["atas nama Siti Aminah", "atas nama [nama]"],
    ["ini budi santoso", "ini [nama]"],
    ["antar ke Gang Mawar ya", "antar ke [alamat] ya"],
    ["rumah di jl. melati no 5, depan masjid", "rumah di [alamat], depan masjid"],
    ["jalan kenanga 12 rt 03/05", "[alamat] [alamat]"],
  ])("masks %s", (input, expected) => {
    expect(maskPii(input, known)).toBe(expected);
  });

  it.each(["pesanan saya udah jalan belum?", "ongkir 15000 untuk 5 km", "total Rp1.500.000", "beras 5kg ada?"])(
    "leaves %s alone",
    (input) => {
      expect(maskPii(input, known)).toBe(input);
    },
  );
});
