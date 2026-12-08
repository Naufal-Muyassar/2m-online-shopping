import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import { assistantAskResponseSchema } from "@2m/shared";
import { createApp } from "../../src/app";
import { env } from "../../src/config/env";
import { createFixture, type Fixture } from "../../src/modules/orders/test-fixtures";
import { pool } from "../../src/shared/db";
import { closeRedis } from "../../src/shared/redis";
import { INTENT_MODEL_VERSION } from "../../src/modules/ai-gateway/router";
import { productQuery } from "../../src/modules/ai-gateway/stock-answer";

// ml-api stand-in: every question is a product question, and chat answers with a fixed sentence.
let ml: Server;
let api: Server;
let base: string;
let fx: Fixture;
let bare: Fixture;
let chats = 0;
const ids: Record<string, string> = {};
const tag = randomUUID().slice(0, 8);

const listen = (server: Server) =>
  new Promise<string>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`));
  });

beforeAll(async () => {
  ml = createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      if (req.method === "GET") return void res.writeHead(200).end('{"status":"ok"}');
      const intent = { intent: "tanya_produk", confidence: 0.8, alternatives: [], model_version: INTENT_MODEL_VERSION };
      if (req.url === "/v1/chat") chats += 1;
      const body =
        req.url === "/v1/intent"
          ? intent
          : {
              answer: "dari chat",
              intent: "tanya_produk",
              sources: [],
              fallback_used: false,
              usage: { model: "fake", prompt_version: "p", input_tokens: 1, output_tokens: 1, latency_ms: 1, cached: false },
            };
      res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(body));
    });
  });
  env.ML_API_URL = await listen(ml);
  env.ML_API_KEY = "test-internal-key";
  env.ML_API_TIMEOUT_MS = 300;
  env.ASSISTANT_ROUTER_ENABLED = true;
  api = createServer(createApp());
  base = `${await listen(api)}/api/v1/assistant`;

  bare = await createFixture(pool);
  fx = await createFixture(pool);
  // name, snapshot qty (null: no snapshot at all), reserve buffer
  const products: [string, number | null, number][] = [
    ["Beras Premium 5 kg", 40, 0],
    ["Gula Pasir 1 kg", 8, 5],
    ["Kecap Manis 275 ml", 4, 4],
    ["Garam Dapur 500 g", null, 0],
  ];
  for (const [name, qty, buffer] of products) {
    const id = (
      await pool.query<{ id: string }>(
        "INSERT INTO products (sku, name, unit, category, weight_kg) VALUES ($1, $2, 'pcs', 'test', 1) RETURNING id",
        [`ST-${tag}-${name}`, name],
      )
    ).rows[0]!.id;
    ids[name] = id;
    await pool.query("INSERT INTO branch_products (branch_id, product_id, price, stock_buffer) VALUES ($1, $2, 1000, $3)", [
      fx.branchId,
      id,
      buffer,
    ]);
    if (qty === null) continue;
    await pool.query(
      "INSERT INTO stock_snapshots (branch_id, product_id, qty) VALUES ($1, $2, $3)",
      [fx.branchId, id, qty],
    );
  }
});

beforeEach(() => {
  chats = 0;
});

afterAll(async () => {
  ml.close();
  api.close();
  await pool.end();
  await closeRedis();
});

async function ask(message: string, branchId?: string) {
  const token = jwt.sign({ sub: fx.users.customer, role: "customer", branch_id: null }, env.JWT_ACCESS_SECRET);
  const res = await fetch(`${base}/ask`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ message, ...(branchId ? { branch_id: branchId } : {}) }),
  });
  expect(res.status).toBe(200);
  return assistantAskResponseSchema.parse(await res.json());
}

describe("stock answers", () => {
  it.each([
    ["Beras premium 5 kg masih ada stoknya nggak ya?", "Beras Premium 5 kg", "available", "tersedia"],
    ["ada gula pasir kak?", "Gula Pasir 1 kg", "low", "sisa sedikit"],
    ["kecap manis ready?", "Kecap Manis 275 ml", "out", "habis"],
    ["jual garam dapur nggak min?", "Garam Dapur 500 g", "out", "habis"],
  ])("answers %s from the branch's stock", async (message, name, status, said) => {
    const res = await ask(message, fx.branchId);
    expect(res.answer).toBe(`Di cabang ini: ${name} ${said}.`);
    expect(res.card).toEqual({ type: "stock", branch_id: fx.branchId, items: [{ product_id: ids[name], name, status }] });
    expect(res.intent).toBe("tanya_produk");
    expect(chats).toBe(0);
  });

  it.each([
    ["nothing matches", () => ask("ada semen tiga roda?", fx.branchId)],
    ["the branch sells nothing of it", () => ask("ada beras premium?", bare.branchId)],
    ["no branch is given", () => ask("ada beras premium?")],
    ["no product is named", () => ask("masih ada yang 5 kg?", fx.branchId)],
  ])("leaves the question to chat when %s", async (_case, call) => {
    const res = await call();
    expect(res.answer).toBe("dari chat");
    expect(res.card).toBeUndefined();
    expect(chats).toBe(1);
  });
});

describe("productQuery", () => {
  it.each([
    ["Beras premium 5 kg masih ada stoknya nggak ya?", "beras premium 5 kg"],
    ["Harga Minyak Goreng 2 L sekarang berapa ya?", "minyak goreng 2 l"],
    ["[nama] mau beli telur dong", "telur"],
    ["kalau kirim telur ayam sekilo, bisa?", "telur ayam"],
    ["ada stok?", ""],
  ])("reads %s", (message, query) => {
    expect(productQuery(message)).toBe(query);
  });
});
