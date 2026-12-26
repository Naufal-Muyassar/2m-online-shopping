import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pool } from "../../src/shared/db";
import { closeRedis } from "../../src/shared/redis";
import { listBoardOrders } from "../../src/modules/admin/repo";
import { listOrders, recordPings } from "../../src/modules/courier/service";
import { createFixture, insertOrder, type Fixture } from "../../src/modules/orders/test-fixtures";

// Reads and writes the apps repeat every few seconds, each folded into one or two statements.
let fx: Fixture;

beforeAll(async () => {
  fx = await createFixture(pool);
});

afterAll(async () => {
  await closeRedis();
  await pool.end();
});

const ping = (over: { order_id?: string; lat?: number; client_ts?: string } = {}) => ({
  lat: -6.2,
  lng: 106.8,
  accuracy: 10,
  client_ts: new Date().toISOString(),
  ...over,
});

describe("courier pings", () => {
  it("stores every ping, keeps the newest position and links only the courier's own order", async () => {
    const mine = await insertOrder(pool, fx, "ON_DELIVERY");
    const notMine = await insertOrder(pool, fx, "ACCEPTED");
    const now = Date.now();
    const at = (secAgo: number) => new Date(now - secAgo * 1000).toISOString();

    const res = await recordPings(fx.courierId, {
      pings: [
        ping({ order_id: mine, lat: -6.21, client_ts: at(0) }),
        ping({ order_id: notMine, lat: -6.22, client_ts: at(20) }),
        ping({ lat: -6.23, client_ts: at(40) }),
      ],
    });
    expect(res).toEqual({ accepted: 3 });

    const stored = await pool.query(
      `SELECT lat, order_id, branch_id FROM courier_pings WHERE courier_id = $1 ORDER BY client_ts DESC`,
      [fx.courierId],
    );
    expect(stored.rows).toEqual([
      { lat: -6.21, order_id: mine, branch_id: fx.branchId },
      { lat: -6.22, order_id: null, branch_id: fx.branchId },
      { lat: -6.23, order_id: null, branch_id: fx.branchId },
    ]);
    const courier = await pool.query(`SELECT current_lat, last_ping_at FROM couriers WHERE user_id = $1`, [fx.courierId]);
    expect(courier.rows[0]).toMatchObject({ current_lat: -6.21, last_ping_at: expect.any(Date) });
  });

  it("refuses an account without a courier profile and stores nothing", async () => {
    const id = randomUUID();
    await expect(recordPings(id, { pings: [ping()] })).rejects.toMatchObject({ status: 404, code: "COURIER_NOT_FOUND" });
    expect((await pool.query(`SELECT 1 FROM courier_pings WHERE courier_id = $1`, [id])).rowCount).toBe(0);
  });
});

describe("courier orders", () => {
  it("splits open and finished orders, a failed one staying open until its goods are back", async () => {
    const own = await createFixture(pool);
    const make = async (status: "PICKING" | "FAILED" | "DELIVERED", minutesAgo: number, returnPending = false) => {
      const id = await insertOrder(pool, own, status);
      await pool.query(
        `UPDATE orders SET assigned_courier_id = $2, return_pending = $3, updated_at = now() - make_interval(mins => $4) WHERE id = $1`,
        [id, own.courierId, returnPending, minutesAgo],
      );
      return id;
    };
    const picking = await make("PICKING", 5);
    const returning = await make("FAILED", 30, true);
    const returned = await make("FAILED", 20);
    const delivered = await make("DELIVERED", 10);

    const { active, recent } = await listOrders(own.courierId);
    expect(active.map((o) => o.id)).toEqual([returning, picking]);
    expect(recent.map((o) => o.id)).toEqual([delivered, returned]);
  });
});

describe("board of one day", () => {
  it("uses the branch's own midnight", async () => {
    const own = await createFixture(pool);
    await pool.query(`UPDATE branches SET timezone = 'Asia/Jayapura' WHERE id = $1`, [own.branchId]);
    const make = async (localTime: string) => {
      const id = await insertOrder(pool, own, "DELIVERED");
      await pool.query(`UPDATE orders SET created_at = $2::timestamp AT TIME ZONE 'Asia/Jayapura' WHERE id = $1`, [id, localTime]);
      return id;
    };
    await make("2026-03-09 23:59:59.999");
    const first = await make("2026-03-10 00:00:00");
    const last = await make("2026-03-10 23:59:59.999");
    await make("2026-03-11 00:00:00");

    expect((await listBoardOrders(pool, own.branchId, "2026-03-10")).map((o) => o.id)).toEqual([first, last]);
  });
});
