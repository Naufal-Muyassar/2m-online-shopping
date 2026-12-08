import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { randomInt, randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import { assistantAskResponseSchema, type AssistantCard, type OrderStatus } from "@2m/shared";
import { createApp } from "../../src/app";
import { env } from "../../src/config/env";
import { createFixture, insertOrder, type Fixture } from "../../src/modules/orders/test-fixtures";
import { pool } from "../../src/shared/db";
import { closeRedis } from "../../src/shared/redis";
import { INTENT_MODEL_VERSION } from "../../src/modules/ai-gateway/router";
import { NO_ACTIVE_ORDER, ORDER_IN_APP, ORDER_NOT_YOURS } from "../../src/modules/ai-gateway/order-status";
import { askFromChat } from "../../src/modules/ai-gateway/service";

// ml-api stand-in: every question is an order question, and chat must never be reached.
let sentToMl: string[] = [];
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
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      if (req.method === "GET") return void res.writeHead(200).end('{"status":"ok"}');
      sentToMl.push(`${req.url} ${raw}`);
      const body = { intent: "cek_pesanan", confidence: 0.8, alternatives: [], model_version: INTENT_MODEL_VERSION };
      res.writeHead(req.url === "/v1/intent" ? 200 : 401, { "Content-Type": "application/json" }).end(JSON.stringify(body));
    });
  });
  env.ML_API_URL = await listen(ml);
  env.ML_API_KEY = "test-internal-key";
  env.ML_API_TIMEOUT_MS = 300;
  api = createServer(createApp());
  base = `${await listen(api)}/api/v1/assistant`;
});

beforeEach(async () => {
  sentToMl = [];
  env.ASSISTANT_ROUTER_ENABLED = true;
  env.ASSISTANT_DAILY_TEMPLATE_LIMIT = 60;
  // Fresh accounts, so each test sees only the orders it makes.
  fx = await createFixture(pool);
  other = await createFixture(pool);
});

afterAll(async () => {
  await pool.query(`DELETE FROM llm_usage WHERE channel = 'telegram' AND input_text LIKE 'ordertest%'`);
  ml.close();
  api.close();
  await pool.end();
  await closeRedis();
});

async function ask(message: string, who: Fixture = fx) {
  const token = jwt.sign({ sub: who.users.customer, role: "customer", branch_id: null }, env.JWT_ACCESS_SECRET);
  const res = await fetch(`${base}/ask`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ message }),
  });
  expect(res.status).toBe(200);
  return assistantAskResponseSchema.parse(await res.json());
}

// Random in the date part too: the local database keeps the orders of earlier runs.
const newCode = () =>
  `ORD-${randomInt(100_000, 1_000_000)}-${randomInt(36 ** 4).toString(36).padStart(4, "0").toUpperCase()}`;

async function order(who: Fixture, status: OrderStatus, ageMinutes = 0) {
  const id = await insertOrder(pool, who, status === "ON_DELIVERY" ? "ON_DELIVERY" : "PAID");
  const code = newCode();
  await pool.query(
    `UPDATE orders SET code = $2, status = $3::order_status, created_at = now() - make_interval(mins => $4) WHERE id = $1`,
    [id, code, status, ageMinutes],
  );
  return { id, code };
}

// A prediction made at 14.00 WIB tomorrow (or `at`), arriving 10 to 25 minutes later.
const predict = (id: string, at = "date_trunc('day', now() AT TIME ZONE 'Asia/Jakarta') + interval '38 hours'") =>
  pool.query(
    `UPDATE orders SET eta_predicted_minutes = 15, eta_range_low = 10, eta_range_high = 25, eta_model_version = 'eta-test',
       eta_predicted_at = (${at}) AT TIME ZONE 'Asia/Jakarta' WHERE id = $1`,
    [id],
  );

const orderCard = (card: AssistantCard | undefined) => {
  if (card?.type !== "order_status") throw new Error("expected an order card");
  return card;
};

describe("order status answers", () => {
  it("tells the one active order and its arrival window, without chat and without naming the code", async () => {
    const { id, code } = await order(fx, "ON_DELIVERY");
    await predict(id);
    const res = await ask("pesanan saya sampai kapan?");
    expect(res.answer).toBe("Pesananmu sedang diantar kurir, perkiraan tiba 14.10–14.25 WIB.");
    expect(res.intent).toBe("cek_pesanan");
    expect(orderCard(res.card)).toMatchObject({
      more: 0,
      orders: [{ order_id: id, branch_id: fx.branchId, code, status: "ON_DELIVERY", tracking_available: true, eta: { source: "model" } }],
    });
    expect(sentToMl).toHaveLength(1);
  });

  it("uses the route estimate when an order on the way has no prediction", async () => {
    await order(fx, "ON_DELIVERY");
    await pool.query(`UPDATE couriers SET current_lat = -6.21, current_lng = 106.81, last_ping_at = now() WHERE user_id = $1`, [
      fx.courierId,
    ]);
    const res = await ask("kapan sampai?");
    expect(res.answer).toMatch(/^Pesananmu sedang diantar kurir, perkiraan tiba sekitar \d\d\.\d\d WIB\.$/);
    const { eta } = orderCard(res.card).orders[0]!;
    expect(eta).toMatchObject({ source: "route", from: eta!.to });
    expect(new Date(eta!.from).getTime() % 300_000).toBe(0);
  });

  it("gives no time once the window has passed", async () => {
    const { id } = await order(fx, "ON_DELIVERY");
    await predict(id, "(now() AT TIME ZONE 'Asia/Jakarta') - interval '2 hours'");
    const res = await ask("kapan sampai?");
    expect(res.answer).toBe("Pesananmu sedang diantar kurir, sedikit melewati perkiraan, kurir masih dalam perjalanan.");
    expect(orderCard(res.card).orders[0]!.eta).toBeNull();
  });

  it.each([
    ["PENDING_PAYMENT", "menunggu pembayaran"],
    ["PAID", "sudah dibayar dan sedang disiapkan toko"],
    ["ACCEPTED", "sudah dibayar dan sedang disiapkan toko"],
    ["PICKING", "sedang disiapkan untuk diantar."],
    ["READY", "sedang disiapkan untuk diantar."],
    ["ASSIGNED", "sedang disiapkan untuk diantar."],
    ["DELIVERED", "sudah diterima."],
    ["FAILED", "gagal diantar"],
    ["CANCELLED", "dibatalkan"],
  ] as const)("describes %s", async (status, words) => {
    const { code } = await order(fx, status);
    const res = await ask(`${code} gimana?`);
    expect(res.answer).toContain(words);
    expect(orderCard(res.card).orders[0]).toMatchObject({ status, eta: null, tracking_available: false });
  });

  it("says when a delivered order arrived", async () => {
    const { id } = await order(fx, "DELIVERED");
    await pool.query(
      `INSERT INTO order_state_transitions (order_id, branch_id, from_status, to_status, actor_role, server_ts)
       VALUES ($1, $2, 'ON_DELIVERY', 'DELIVERED', 'courier', now())`,
      [id, fx.branchId],
    );
    expect((await ask("sudah sampai belum?")).answer).toMatch(/^Pesananmu sudah diterima pukul \d\d\.\d\d WIB\.$/);
  });

  it("lists several active orders newest first and counts the rest", async () => {
    const made = [];
    for (let age = 5; age >= 1; age--) made.push(await order(fx, "PAID", age));
    await order(fx, "DELIVERED");
    const res = await ask("pesanan saya mana?");
    const card = orderCard(res.card);
    expect(card.orders.map((o) => o.code)).toEqual(made.slice(2).reverse().map((o) => o.code));
    expect(card.more).toBe(2);
    expect(res.answer).toMatch(/^Pesanan ke-1 .+ Pesanan ke-2 .+ Pesanan ke-3 .+ …dan 2 lainnya di menu Pesanan\.$/);
  });

  it("says so when there is nothing running or recent", async () => {
    await order(fx, "DELIVERED", 8 * 24 * 60);
    const res = await ask("pesanan saya mana?");
    expect(res.answer).toBe(NO_ACTIVE_ORDER);
    expect(res.card).toBeUndefined();
  });

  it("answers another customer's code exactly like a code that does not exist", async () => {
    const theirs = await order(other, "ON_DELIVERY");
    await order(fx, "PAID");
    const strip = ({ thread_id: _, ...rest }: Awaited<ReturnType<typeof ask>>) => rest;
    const foreign = await ask(`pesanan ${theirs.code} mana?`);
    const missing = await ask(`pesanan ORD-000000-ZZZZ mana?`);
    expect(strip(foreign)).toEqual(strip(missing));
    expect(foreign.answer).toBe(ORDER_NOT_YOURS);
    expect(foreign.card).toBeUndefined();
  });

  it("shows only the caller's order when codes are mixed, and hides codes from ml-api and the log", async () => {
    const mine = await order(fx, "PAID");
    const theirs = await order(other, "PAID");
    const res = await ask(`${theirs.code} dan ${mine.code}`);
    expect(orderCard(res.card).orders.map((o) => o.order_id)).toEqual([mine.id]);
    expect(res.answer).not.toContain(mine.code);
    const logged = await pool.query(`SELECT input_text, output_text, model FROM llm_usage WHERE user_id = $1`, [
      fx.users.customer,
    ]);
    expect(logged.rows).toMatchObject([{ model: "template" }]);
    for (const code of [mine.code, theirs.code]) {
      expect(JSON.stringify([sentToMl, logged.rows])).not.toContain(code);
    }
  });

  it("sends Telegram to the app, without looking anything up", async () => {
    const { code } = await order(fx, "ON_DELIVERY");
    for (const message of ["ordertest pesanan saya mana?", `ordertest ${code}`]) {
      expect(await askFromChat(randomUUID(), message)).toMatchObject({ answer: ORDER_IN_APP });
    }
    expect(sentToMl.every((c) => c.startsWith("/v1/intent "))).toBe(true);
  });
});
