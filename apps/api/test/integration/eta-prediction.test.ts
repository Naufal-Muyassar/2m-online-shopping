import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import { env } from "../../src/config/env";
import { pool } from "../../src/shared/db";
import { closeRedis } from "../../src/shared/redis";
import { recordEtaPrediction } from "../../src/modules/orders/eta-prediction";
import { createFixture, insertOrder, type Fixture } from "../../src/modules/orders/test-fixtures";

// A fake ml-api: the ETA call is checked for what it sends, and its answer for what the order keeps.
let reply: { status: number; body: unknown };
let sent: Record<string, unknown> | undefined;
let ml: Server;
let fx: Fixture;
const saved = { url: env.ML_API_URL, key: env.ML_API_KEY };

beforeAll(async () => {
  ml = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      if (req.url === "/health") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ status: "ok" }));
        return;
      }
      sent = req.url === "/v1/predict/eta" ? (JSON.parse(raw) as Record<string, unknown>) : undefined;
      res.writeHead(reply.status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(reply.body));
    });
  });
  await new Promise<void>((resolve) => ml.listen(0, "127.0.0.1", resolve));
  env.ML_API_URL = `http://127.0.0.1:${(ml.address() as AddressInfo).port}`;
  env.ML_API_KEY = "test-internal-key";
  fx = await createFixture(pool);
  await pool.query(`UPDATE couriers SET motor_cluster = 'B' WHERE user_id = $1`, [fx.courierId]);
});

afterAll(async () => {
  env.ML_API_URL = saved.url;
  env.ML_API_KEY = saved.key;
  ml.closeAllConnections();
  ml.close();
  await closeRedis();
  await pool.end();
});

async function pickingOrder(distanceKm: number | null): Promise<string> {
  const id = await insertOrder(pool, fx, "PICKING");
  await pool.query(`UPDATE orders SET route_distance_km = $2 WHERE id = $1`, [id, distanceKm]);
  for (const [qty, weight] of [
    [2, 1.5],
    [1, 5],
  ]) {
    const sku = `T-${randomUUID().slice(0, 8)}`;
    const productId = (
      await pool.query(
        `INSERT INTO products (sku, name, unit, category, weight_kg) VALUES ($1, $1, 'pcs', 'test', $2) RETURNING id`,
        [sku, weight],
      )
    ).rows[0].id as string;
    await pool.query(
      `INSERT INTO order_items (order_id, branch_id, product_id, sku, name, qty, unit_price, weight_kg)
       VALUES ($1,$2,$3,$4,$4,$5,1000,$6)`,
      [id, fx.branchId, productId, sku, qty, weight],
    );
  }
  return id;
}

const stored = async (id: string) =>
  (
    await pool.query(
      `SELECT eta_predicted_minutes, eta_range_low, eta_range_high, eta_model_version, eta_predicted_at IS NOT NULL AS has_time
       FROM orders WHERE id = $1`,
      [id],
    )
  ).rows[0];

describe("ETA prediction on claim", () => {
  it("sends only the order's shape and keeps the prediction on the order", async () => {
    reply = { status: 200, body: { eta_minutes: 15, eta_range_minutes: [10, 20], weight_imputed: false, model_version: "eta-v1-ridge-test" } };
    const id = await pickingOrder(2.75);
    await expect(recordEtaPrediction(id)).resolves.toBe(true);

    expect(sent).toMatchObject({ distance_km: 2.75, weight_kg: 8, item_count: 2, motor_cluster: "B" });
    expect(Object.keys(sent!).sort()).toEqual(["distance_km", "dow", "hour", "item_count", "motor_cluster", "weight_kg"]);
    expect(sent!.hour).toBeGreaterThanOrEqual(0);
    expect(sent!.hour).toBeLessThan(24);
    expect(sent!.dow).toBeGreaterThanOrEqual(0);
    expect(sent!.dow).toBeLessThanOrEqual(6);
    expect(await stored(id)).toEqual({
      eta_predicted_minutes: 15,
      eta_range_low: 10,
      eta_range_high: 20,
      eta_model_version: "eta-v1-ridge-test",
      has_time: true,
    });
  });

  it("skips an order without a route distance", async () => {
    sent = undefined;
    const id = await pickingOrder(null);
    await expect(recordEtaPrediction(id)).resolves.toBe(false);
    expect(sent).toBeUndefined();
    expect((await stored(id)).eta_predicted_minutes).toBeNull();
  });

  it("leaves the order without a prediction when ml-api fails or answers outside the contract", async () => {
    for (const r of [
      { status: 503, body: { error: { code: "AI_UNAVAILABLE" } } },
      { status: 200, body: { eta_minutes: 0 } },
    ]) {
      reply = r;
      const id = await pickingOrder(3);
      await expect(recordEtaPrediction(id)).resolves.toBe(false);
      expect((await stored(id)).eta_predicted_minutes).toBeNull();
    }
  });
});
