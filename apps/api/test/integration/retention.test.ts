import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { pool } from "../../src/shared/db";
import { purgeOldRows } from "../../src/shared/retention";
import { createFixture, insertOrder, type Fixture } from "../../src/modules/orders/test-fixtures";

let fx: Fixture;
let orderId: string;

// Old rows have low ids in real life. Negative ones keep the test rows in front of whatever the database already holds.
let nextId = -1_000_000_000 - Math.floor(Math.random() * 1_000_000_000);

beforeAll(async () => {
  fx = await createFixture(pool);
  orderId = await insertOrder(pool, fx, "DELIVERED");
});

afterAll(async () => {
  await pool.query(`DELETE FROM courier_pings WHERE branch_id = $1`, [fx.branchId]);
  await pool.query(`DELETE FROM outbox_events WHERE branch_id = $1`, [fx.branchId]);
  await pool.query(`DELETE FROM sessions WHERE user_id = $1`, [fx.users.customer]);
  await pool.end();
});

async function addPings(ageDays: number, n = 1): Promise<string[]> {
  const from = nextId;
  nextId += n;
  const res = await pool.query<{ id: string }>(
    `INSERT INTO courier_pings (id, courier_id, branch_id, order_id, lat, lng, client_ts, server_ts)
     SELECT $1::bigint + g, $2, $3, $4, -6.2, 106.8, now(), now() - make_interval(days => $5)
     FROM generate_series(0, $6::int - 1) g RETURNING id`,
    [from, fx.courierId, fx.branchId, orderId, ageDays, n],
  );
  return res.rows.map((r) => r.id);
}

// next_retry_at lies in the future, so the outbox worker of a test file running next to this one never takes them.
async function addEvents(status: "PENDING" | "PROCESSED" | "FAILED", ageDays: number, n = 1): Promise<string[]> {
  const from = nextId;
  nextId += n;
  const res = await pool.query<{ id: string }>(
    `INSERT INTO outbox_events (seq, aggregate_type, aggregate_id, event_type, status, branch_id, created_at, processed_at, next_retry_at)
     SELECT $1::bigint + g, 'order', $2, 'RETENTION_TEST', $3::outbox_status, $4, t.at,
            CASE WHEN $3 = 'PROCESSED' THEN t.at END, now() + interval '1 day'
     FROM generate_series(0, $6::int - 1) g, (SELECT now() - make_interval(days => $5) AS at) t RETURNING id`,
    [from, orderId, status, fx.branchId, ageDays, n],
  );
  return res.rows.map((r) => r.id);
}

// Days relative to now; negative = in the past.
async function addSession(expiresInDays: number, revokedInDays: number | null): Promise<string> {
  const res = await pool.query<{ id: string }>(
    `INSERT INTO sessions (user_id, refresh_token_hash, expires_at, revoked_at)
     VALUES ($1, $2, now() + make_interval(days => $3), now() + make_interval(days => $4)) RETURNING id`,
    [fx.users.customer, randomUUID(), expiresInDays, revokedInDays],
  );
  return res.rows[0]!.id;
}

async function remaining(table: "courier_pings" | "outbox_events" | "sessions", ids: string[]): Promise<string[]> {
  const res = await pool.query<{ id: string }>(`SELECT id FROM ${table} WHERE id::text = ANY($1)`, [ids]);
  return res.rows.map((r) => r.id).sort();
}

describe("retention purge", () => {
  it("deletes courier pings older than 90 days and keeps the rest", async () => {
    const old = await addPings(91);
    const kept = [...(await addPings(89)), ...(await addPings(0))];
    await purgeOldRows(pool);
    expect(await remaining("courier_pings", [...old, ...kept])).toEqual(kept.sort());
  });

  it("deletes only PROCESSED events older than 30 days, never PENDING or FAILED ones", async () => {
    const old = await addEvents("PROCESSED", 31);
    const kept = [
      ...(await addEvents("PENDING", 400)),
      ...(await addEvents("FAILED", 400)),
      ...(await addEvents("PROCESSED", 29)),
    ];
    await purgeOldRows(pool);
    expect(await remaining("outbox_events", [...old, ...kept])).toEqual(kept.sort());
  });

  it("deletes sessions 30 days after they expired or were revoked and keeps usable ones", async () => {
    const expired = await addSession(-31, null);
    const revoked = await addSession(5, -31);
    const revokedAfterExpiry = await addSession(-31, -1);
    const kept = [
      await addSession(20, null),
      await addSession(-29, null),
      await addSession(5, -29),
      await addSession(-1, -29),
    ];
    await purgeOldRows(pool);
    expect(await remaining("sessions", [expired, revoked, revokedAfterExpiry, ...kept])).toEqual(kept.sort());
  });

  it("works through more than one batch and is not blocked by a pile of failed events", async () => {
    const failed = await addEvents("FAILED", 400, 1500);
    const events = await addEvents("PROCESSED", 31, 1500);
    const pings = await addPings(91, 2500);
    const counts = await purgeOldRows(pool);
    expect(counts.courier_pings).toBeGreaterThanOrEqual(2500);
    expect(counts.outbox_events).toBeGreaterThanOrEqual(1500);
    expect(await remaining("courier_pings", pings)).toEqual([]);
    expect(await remaining("outbox_events", events)).toEqual([]);
    expect(await remaining("outbox_events", failed)).toHaveLength(1500);
  });

  it("finds nothing left on the next run", async () => {
    await purgeOldRows(pool);
    expect(await purgeOldRows(pool)).toEqual({ courier_pings: 0, outbox_events: 0, sessions: 0 });
  });
});
