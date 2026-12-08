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
import { maskPii } from "../../src/modules/ai-gateway/mask";

// ml-api stand-in: every question is a product question, and chat answers with a fixed sentence.
let ml: Server;
let api: Server;
let base: string;
let fx: Fixture;
let bare: Fixture;
let shop: Fixture;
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
  shop = await createFixture(pool);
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
  // Variant groups, in a branch of their own: group name, then [label, snapshot qty, ecer].
  const groups: [string, [string, number, boolean][]][] = [
    ["Gula Pasir", [["½ kg", 40, true], ["1 kg", 40, false]]],
    ["Minyak Goreng", [["1 L", 40, false], ["2 L", 0, false]]],
    ["Telur Ayam", [["10 butir", 40, true], ["1 tray", 40, false]]],
    ["Beras", [["Premium 5 kg", 40, false], ["Medium 10 kg", 40, false]]],
  ];
  for (const [group, variants] of groups) {
    const groupId = (
      await pool.query<{ id: string }>("INSERT INTO product_groups (name) VALUES ($1) RETURNING id", [`${group} ${tag}`])
    ).rows[0]!.id;
    // The tag keeps group names unique across runs; strip it from the answers.
    for (const [sort, [label, qty, ecer]] of variants.entries()) {
      const id = (
        await pool.query<{ id: string }>(
          `INSERT INTO products (sku, name, unit, category, weight_kg, group_id, variant_label, variant_sort, is_ecer)
           VALUES ($1, $2, 'pcs', 'test', 1, $3, $4, $5, $6) RETURNING id`,
          [`V-${tag}-${group}-${label}`, `${group} ${label}`, groupId, label, sort, ecer],
        )
      ).rows[0]!.id;
      ids[`shop:${group} ${label}`] = id;
      await pool.query("INSERT INTO branch_products (branch_id, product_id, price) VALUES ($1, $2, 1000)", [shop.branchId, id]);
      await pool.query("INSERT INTO stock_snapshots (branch_id, product_id, qty) VALUES ($1, $2, $3)", [shop.branchId, id, qty]);
    }
  }
  await pool.query(
    `WITH p AS (INSERT INTO products (sku, name, unit, category, weight_kg)
                VALUES ($1, 'Garam Dapur 250 g', 'pcs', 'test', 0.25) RETURNING id),
          b AS (INSERT INTO branch_products (branch_id, product_id, price) SELECT $2, id, 1000 FROM p)
     INSERT INTO stock_snapshots (branch_id, product_id, qty) SELECT $2, id, 40 FROM p`,
    [`V-${tag}-garam`, shop.branchId],
  );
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
    expect(res.card).toEqual({
      type: "stock",
      branch_id: fx.branchId,
      group_name: null,
      items: [{ product_id: ids[name], name, status, variant_label: null, is_ecer: false }],
    });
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

describe("variant answers", () => {
  const untagged = (text: string) => text.replaceAll(` ${tag}`, "");

  it.each([
    ["minyak goreng ada ukuran apa saja?", "Minyak Goreng di cabang ini ada 2 ukuran: 1 L (tersedia), 2 L (habis)."],
    ["minyak ukuran apa aja kak", "Minyak Goreng di cabang ini ada 2 ukuran: 1 L (tersedia), 2 L (habis)."],
    ["gula bisa beli setengah kilo?", "Gula Pasir ½ kg ada di cabang ini (tersedia), ecer dibungkus toko."],
    ["ada gula pasir 1/2 kg?", "Gula Pasir ½ kg ada di cabang ini (tersedia), ecer dibungkus toko."],
    ["gula ½ kg ready?", "Gula Pasir ½ kg ada di cabang ini (tersedia), ecer dibungkus toko."],
    ["gula pasir sekilo ada?", "Gula Pasir 1 kg ada di cabang ini (tersedia)."],
    ["ada minyak goreng 2 liter?", "Minyak Goreng 2 L sedang habis di cabang ini. Ukuran lain: 1 L (tersedia)."],
    [
      "gula pasir seperempat kilo ada?",
      "Gula Pasir belum dijual ukuran ¼ kg di cabang ini. Yang ada: ½ kg ecer (tersedia), 1 kg (tersedia).",
    ],
    ["telur bisa ecer?", "Telur Ayam bisa dibeli ecer: 10 butir (tersedia). Kemasan utuh: 1 tray (tersedia)."],
    ["telur bisa dibeli eceran?", "Telur Ayam bisa dibeli ecer: 10 butir (tersedia). Kemasan utuh: 1 tray (tersedia)."],
    [
      "gula pasir kiloan atau cuma kemasan 1 kg",
      "Gula Pasir bisa dibeli ecer: ½ kg (tersedia). Kemasan utuh: 1 kg (tersedia).",
    ],
    ["minyak goreng bisa eceran?", "Minyak Goreng belum dijual ecer di cabang ini. Yang ada: 1 L (tersedia), 2 L (habis)."],
    ["beras medium 10 kg ada?", "Beras Medium 10 kg ada di cabang ini (tersedia)."],
    ["garam dapur ada ukuran apa saja?", "Di cabang ini: Garam Dapur 250 g tersedia. Saat ini hanya ada ukuran ini."],
    ["garam dapur bisa setengah kilo?", "Di cabang ini: Garam Dapur 250 g tersedia. Saat ini hanya ada ukuran ini."],
  ])("answers %s", async (message, answer) => {
    const res = await ask(message, shop.branchId);
    expect(untagged(res.answer)).toBe(answer);
    expect(chats).toBe(0);
  });

  it("puts the asked variant in the card with its label", async () => {
    const res = await ask("gula bisa beli setengah kilo?", shop.branchId);
    expect(res.card).toEqual({
      type: "stock",
      branch_id: shop.branchId,
      group_name: `Gula Pasir ${tag}`,
      items: [
        { product_id: ids["shop:Gula Pasir ½ kg"], name: "Gula Pasir ½ kg", status: "available", variant_label: "½ kg", is_ecer: true },
      ],
    });
  });

  it("leaves a size of an ungrouped product it does not sell to chat", async () => {
    const res = await ask("ada garam dapur 1 kg?", shop.branchId);
    expect(res.answer).toBe("dari chat");
  });

  it("does not mask sizes", () => {
    expect(maskPii("gula 1/2 kg atau 500 gram")).toBe("gula 1/2 kg atau 500 gram");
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
