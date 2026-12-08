import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import jwt from "jsonwebtoken";
import type { AdminReviewsResponse, Role } from "@2m/shared";
import { createApp } from "../../src/app";
import { env } from "../../src/config/env";
import { createFixture, insertOrder, type Fixture } from "../../src/modules/orders/test-fixtures";
import { getCustomerOrder } from "../../src/modules/orders/customer";
import { classifyPending } from "../../src/modules/reviews/service";
import { forgetMlContact } from "../../src/modules/ai-gateway/client";
import { pool } from "../../src/shared/db";
import { closeRedis } from "../../src/shared/redis";

let sentToMl: string[] = [];
let mlDown = false;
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
      if (mlDown) return void res.writeHead(503).end("{}");
      sentToMl.push(`${req.url} ${raw}`);
      const sentiment = raw.includes("kecewa") ? "negatif" : "positif";
      res
        .writeHead(200, { "Content-Type": "application/json" })
        .end(JSON.stringify({ sentiment, confidence: 0.9, model_version: "sentiment-test" }));
    });
  });
  env.ML_API_URL = await listen(ml);
  env.ML_API_KEY = "test-internal-key";
  env.ML_API_TIMEOUT_MS = 300;
  api = createServer(createApp());
  base = `${await listen(api)}/api/v1`;
});

beforeEach(async () => {
  sentToMl = [];
  mlDown = false;
  forgetMlContact();
  // Comments left unclassified by earlier tests would be picked up by the backfill runs below.
  await pool.query(`UPDATE order_reviews SET sentiment = 'positif' WHERE sentiment IS NULL`);
  fx = await createFixture(pool);
  other = await createFixture(pool);
});

afterAll(async () => {
  ml.close();
  api.close();
  await pool.end();
  await closeRedis();
});

const token = (who: Fixture, role: Role) =>
  jwt.sign(
    { sub: who.users[role], role, branch_id: role === "branch_admin" ? who.branchId : null },
    env.JWT_ACCESS_SECRET,
  );

async function post(orderId: string, body: unknown, who: Fixture = fx, role: Role = "customer") {
  const res = await fetch(`${base}/orders/${orderId}/review`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token(who, role)}` },
    body: JSON.stringify(body),
  });
  const json = (await res.json()) as { error?: { code: string }; review?: { rating: number; comment: string | null } };
  return { status: res.status, ...json };
}

async function summary(who: Fixture, role: Role, query = "") {
  const res = await fetch(`${base}/admin/reviews${query}`, { headers: { Authorization: `Bearer ${token(who, role)}` } });
  return { status: res.status, body: (await res.json()) as AdminReviewsResponse };
}

const stored = async (orderId: string) =>
  (await pool.query(`SELECT * FROM order_reviews WHERE order_id = $1`, [orderId])).rows[0] as
    | { rating: number; comment: string | null; sentiment: string | null; sentiment_model_version: string | null }
    | undefined;

// The sentiment is filled in after the response, so wait for it.
async function settled(orderId: string) {
  for (let i = 0; i < 100; i++) {
    const row = await stored(orderId);
    if (row?.sentiment) return row;
    await new Promise((r) => setTimeout(r, 20));
  }
  return stored(orderId);
}

describe("submitting a review", () => {
  it("stores it, shows it on the order, and classifies a masked comment", async () => {
    const id = await insertOrder(pool, fx, "DELIVERED");
    const name = (await pool.query(`SELECT name FROM users WHERE id = $1`, [fx.users.customer])).rows[0].name as string;
    const comment = `kecewa, saya ${name} hubungi 081234567890`;
    const res = await post(id, { rating: 2, comment: `  ${comment}  ` });
    expect(res.status).toBe(201);
    expect(res.review).toMatchObject({ rating: 2, comment });
    expect((await getCustomerOrder(fx.users.customer, id)).review).toMatchObject({ rating: 2, comment });

    expect(await settled(id)).toMatchObject({ sentiment: "negatif", sentiment_model_version: "sentiment-test" });
    expect(sentToMl).toHaveLength(1);
    expect(sentToMl[0]).toContain("/v1/sentiment");
    expect(sentToMl[0]).not.toContain(name);
    expect(sentToMl[0]).not.toContain("081234567890");
  });

  it("does not call the model for a rating without a comment", async () => {
    const id = await insertOrder(pool, fx, "DELIVERED");
    expect((await post(id, { rating: 5, comment: "   " })).status).toBe(201);
    expect(await stored(id)).toMatchObject({ comment: null, sentiment: null });
    expect(await classifyPending()).toBe(0);
    expect(sentToMl).toHaveLength(0);
  });

  it("keeps the review when ml-api is down and fills the sentiment in later", async () => {
    mlDown = true;
    const id = await insertOrder(pool, fx, "DELIVERED");
    expect((await post(id, { rating: 4, comment: "cepat sampai" })).status).toBe(201);
    expect(await classifyPending(id)).toBe(0);
    expect(await stored(id)).toMatchObject({ comment: "cepat sampai", sentiment: null });
    mlDown = false;
    await classifyPending();
    expect(await settled(id)).toMatchObject({ sentiment: "positif" });
  });

  it("accepts one review per order and answers a repeat with the stored one", async () => {
    const id = await insertOrder(pool, fx, "DELIVERED");
    const [a, b] = await Promise.all([post(id, { rating: 5 }), post(id, { rating: 5 })]);
    expect([a.status, b.status].sort()).toEqual([200, 201]);
    const changed = await post(id, { rating: 1 });
    expect(changed).toMatchObject({ status: 409, error: { code: "REVIEW_EXISTS" } });
    expect(await stored(id)).toMatchObject({ rating: 5 });
  });

  it("refuses an order that is not delivered", async () => {
    const id = await insertOrder(pool, fx, "PAID");
    expect(await post(id, { rating: 5 })).toMatchObject({ status: 409, error: { code: "ORDER_NOT_DELIVERED" } });
    expect(await stored(id)).toBeUndefined();
  });

  it("does not let another customer or role review the order (IDOR)", async () => {
    const id = await insertOrder(pool, fx, "DELIVERED");
    expect(await post(id, { rating: 1 }, other)).toMatchObject({ status: 404, error: { code: "ORDER_NOT_FOUND" } });
    expect((await post(id, { rating: 1 }, fx, "branch_admin")).status).toBe(403);
    expect(await stored(id)).toBeUndefined();
    // Nor may they learn that a review exists.
    await post(id, { rating: 3 });
    expect(await post(id, { rating: 3 }, other)).toMatchObject({ status: 404 });
  });

  it("rejects a bad rating, a long comment and unknown fields", async () => {
    const id = await insertOrder(pool, fx, "DELIVERED");
    for (const body of [{ rating: 0 }, { rating: 6 }, { rating: 4.5 }, { rating: 5, comment: "x".repeat(501) }, { rating: 5, sentiment: "positif" }]) {
      expect((await post(id, body)).status).toBe(400);
    }
    expect(await stored(id)).toBeUndefined();
  });
});

describe("admin summary", () => {
  async function review(who: Fixture, rating: number, opts: { daysAgo?: number; sentiment?: string; comment?: string } = {}) {
    const id = await insertOrder(pool, who, "DELIVERED");
    await pool.query(
      `INSERT INTO order_reviews (order_id, branch_id, rating, comment, sentiment, created_at)
       VALUES ($1, $2, $3, $4, $5, now() - make_interval(days => $6))`,
      [id, who.branchId, rating, opts.comment ?? null, opts.sentiment ?? null, opts.daysAgo ?? 0],
    );
    return id;
  }

  it("counts by rating within the period and lists negative reviews of the admin's branch only", async () => {
    await review(fx, 5);
    await review(fx, 3, { daysAgo: 1 });
    const bad = await review(fx, 1, { daysAgo: 2 });
    const flagged = await review(fx, 4, { daysAgo: 3, comment: "kecewa", sentiment: "negatif" });
    await review(fx, 1, { daysAgo: 40 });
    await review(other, 1);

    const { status, body } = await summary(fx, "branch_admin", `?days=30&branch_id=${other.branchId}`);
    expect(status).toBe(200);
    expect(body.totals).toEqual({ count: 4, positive: 2, neutral: 1, negative: 1, average_rating: 3.25 });
    expect(body.trend).toHaveLength(30);
    expect(body.trend.at(-1)).toMatchObject({ positive: 1, neutral: 0, negative: 0 });
    expect(body.latest_negative.map((r) => r.order_id)).toEqual([bad, flagged]);

    const quarter = await summary(fx, "branch_admin", "?days=90");
    expect(quarter.body.totals.count).toBe(5);
    expect(quarter.body.trend).toHaveLength(13);
    expect(quarter.body.trend.reduce((n, b) => n + b.positive + b.neutral + b.negative, 0)).toBe(5);
  });

  it("needs an admin, a branch for super_admin and a known period", async () => {
    expect((await summary(fx, "customer")).status).toBe(403);
    expect((await summary(fx, "super_admin")).status).toBe(400);
    expect((await summary(fx, "super_admin", `?branch_id=${fx.branchId}`)).body.totals).toMatchObject({
      count: 0,
      average_rating: null,
    });
    expect((await summary(fx, "branch_admin", "?days=14")).status).toBe(400);
  });
});
