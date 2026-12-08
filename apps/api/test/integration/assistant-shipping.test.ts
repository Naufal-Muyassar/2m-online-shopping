import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import { assistantAskResponseSchema } from "@2m/shared";
import { createApp } from "../../src/app";
import { env } from "../../src/config/env";
import { createFixture, insertOrder, type Fixture } from "../../src/modules/orders/test-fixtures";
import { pool } from "../../src/shared/db";
import { closeRedis } from "../../src/shared/redis";
import { quote } from "../../src/modules/pricing/service";
import { INTENT_MODEL_VERSION } from "../../src/modules/ai-gateway/router";
import { OUT_OF_COVERAGE } from "../../src/modules/ai-gateway/shipping-answer";

// ml-api stand-in: every question is a shipping question, and chat answers with a fixed sentence.
let ml: Server;
let api: Server;
let base: string;
let chats = 0;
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
      const intent = { intent: "tanya_ongkir", confidence: 0.8, alternatives: [], model_version: INTENT_MODEL_VERSION };
      if (req.url === "/v1/chat") chats += 1;
      const body =
        req.url === "/v1/intent"
          ? intent
          : {
              answer: "dari chat",
              intent: "tanya_ongkir",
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

type Model = "tiered" | "ds_v2" | "linear";

// A branch at (-6.2, 106.8) with a 5 km radius, priced with `model`.
async function branch(model: Model = "tiered"): Promise<Fixture> {
  const fx = await createFixture(pool);
  await pool.query(
    `INSERT INTO branch_pricing_config
       (branch_id, base_fee, per_km, free_km, weight_threshold_kg, surcharge_per_kg, fee_min, fee_max, min_order,
        pricing_model, wage_base, wage_per_km, failed_rate, failed_pay_fraction, failed_fee_charged_fraction,
        overhead_per_day, drops_per_day, round_to, cap_min_fee, cap_free_km, cap_per_km)
     VALUES ($1, 5000, 2000, 1, 10, 500, 1000, 50000, 0, $2, 3500, 1500, 0.03, 0.5, 0, 10000, 15, 500, 7500, 4, 1333.33)`,
    [fx.branchId, model],
  );
  await pool.query(
    `INSERT INTO branch_limits (branch_id, max_qty_per_sku_default, max_order_weight_kg, heavy_order_threshold_kg)
     VALUES ($1, 20, 80, 40)`,
    [fx.branchId],
  );
  return fx;
}

const addAddress = async (userId: string, label: string, lat: number) =>
  (
    await pool.query<{ id: string }>(
      `INSERT INTO addresses (user_id, label, lat, lng, street, receiver_name, receiver_phone)
       VALUES ($1, $2, $3, 106.8, 'test street', 'test', '0') RETURNING id`,
      [userId, label, lat],
    )
  ).rows[0]!.id;

// What checkout charges for that address with a 1 kg cart.
async function checkoutFee(fx: Fixture, addressId: string): Promise<number> {
  const productId = (
    await pool.query<{ id: string }>(
      "INSERT INTO products (sku, name, unit, category, weight_kg) VALUES ($1, 'Gula', 'pcs', 'test', 1) RETURNING id",
      [`SH-${tag}-${randomUUID()}`],
    )
  ).rows[0]!.id;
  await pool.query("INSERT INTO branch_products (branch_id, product_id, price) VALUES ($1, $2, 1000)", [
    fx.branchId,
    productId,
  ]);
  await pool.query("INSERT INTO stock_snapshots (branch_id, product_id, qty) VALUES ($1, $2, 50)", [fx.branchId, productId]);
  const cartId = (
    await pool.query<{ id: string }>(
      `INSERT INTO carts (user_id, branch_id) VALUES ($1, $2)
       ON CONFLICT (user_id, branch_id) DO UPDATE SET branch_id = EXCLUDED.branch_id RETURNING id`,
      [fx.users.customer, fx.branchId],
    )
  ).rows[0]!.id;
  await pool.query("INSERT INTO cart_items (cart_id, branch_id, product_id, qty) VALUES ($1, $2, $3, 1)", [
    cartId,
    fx.branchId,
    productId,
  ]);
  const q = await quote(pool, fx.users.customer, { branch_id: fx.branchId, address_id: addressId, payment_method: "QRIS" });
  return q.breakdown.final_shipping_cost;
}

async function ask(fx: Fixture, withBranch = true) {
  const token = jwt.sign({ sub: fx.users.customer, role: "customer", branch_id: null }, env.JWT_ACCESS_SECRET);
  const res = await fetch(`${base}/ask`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ message: "ongkir ke rumah berapa?", ...(withBranch ? { branch_id: fx.branchId } : {}) }),
  });
  expect(res.status).toBe(200);
  return assistantAskResponseSchema.parse(await res.json());
}

describe("shipping answers", () => {
  it.each(["tiered", "ds_v2", "linear"] as const)("matches checkout with the %s model", async (model) => {
    const fx = await branch(model);
    // About 3 km north, so about 3.9 km by route.
    const addressId = await addAddress(fx.users.customer, "Rumah", -6.173);
    const res = await ask(fx);
    const fee = await checkoutFee(fx, addressId);
    expect(res.card).toMatchObject({ type: "shipping", basis: "address", fee, address_label: "Rumah", examples: [] });
    expect(res.answer).toContain(`Rp${fee.toLocaleString("id-ID")}`);
    expect(res.answer).toContain("tambahan berat di atas 10 kg");
    expect(res.answer).not.toContain("Rumah");
    expect(chats).toBe(0);

    // Masking runs over the stored text too, and must leave the figures alone.
    const logged = await pool.query<{ model: string; output_text: string }>(
      "SELECT model, output_text FROM llm_usage WHERE user_id = $1",
      [fx.users.customer],
    );
    expect(logged.rows).toEqual([{ model: "template", output_text: res.answer }]);
  });

  it("prefers the address of the latest order here over a newer one", async () => {
    const fx = await branch();
    await addAddress(fx.users.customer, "Baru", -6.173);
    await insertOrder(pool, fx, "DELIVERED");
    expect((await ask(fx)).card).toMatchObject({ address_label: "test", distance_km: 0 });
  });

  it("gives no figure for an address outside the delivery area", async () => {
    const fx = await branch();
    await addAddress(fx.users.customer, "Jauh", -6.3);
    const res = await ask(fx);
    expect(res.answer).toBe(OUT_OF_COVERAGE);
    expect(res.card).toBeUndefined();
  });

  it.each(["tiered", "ds_v2", "linear"] as const)("gives examples without a saved address (%s)", async (model) => {
    const fx = await branch(model);
    await pool.query("DELETE FROM addresses WHERE user_id = $1", [fx.users.customer]);
    const res = await ask(fx);
    expect(res.card).toMatchObject({ basis: "rules", fee: null, distance_km: null, address_label: null });
    const card = res.card as Extract<typeof res.card, { type: "shipping" }>;
    expect(card!.examples.map((e) => e.distance_km)).toEqual([1, 3, 5]);
    for (const e of card!.examples) expect(res.answer).toContain(`${e.distance_km} km Rp${e.fee.toLocaleString("id-ID")}`);
  });

  it.each([
    ["no branch is given", async () => ask(await branch(), false)],
    ["the branch has no pricing", async () => ask(await createFixture(pool))],
  ])("leaves the question to chat when %s", async (_case, call) => {
    const res = await call();
    expect(res.answer).toBe("dari chat");
    expect(res.card).toBeUndefined();
    expect(chats).toBe(1);
  });
});
