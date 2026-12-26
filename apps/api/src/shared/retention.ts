import type { Pool } from "pg";

// Tables that grow with every delivery, order or login and are never read again once old. The sweeper
// (inventory/service.ts) deletes what is past its retention. History that reports and models use
// (order_state_transitions, audit_logs, the ledgers) is not touched.

const PURGE_BATCH = 1000;
// Per table and sweep, so a first run over a long history is spread out instead of holding the database for minutes.
const PURGE_MAX_BATCHES = 20;

// $1 = batch size, $2 = days to keep. One statement is one short transaction.
const POLICIES = [
  {
    table: "courier_pings",
    days: 90,
    // Ids follow the time of arrival, so the oldest rows come straight from the primary key and server_ts needs no
    // index of its own.
    sql: `DELETE FROM courier_pings WHERE id = ANY(ARRAY(
            SELECT id FROM (SELECT id, server_ts FROM courier_pings ORDER BY id LIMIT $1) oldest
            WHERE server_ts < now() - make_interval(days => $2)
          ))`,
  },
  {
    table: "outbox_events",
    days: 30,
    // Only PROCESSED: a PENDING event still has to run and a FAILED one waits for a person. Both are skipped inside
    // the LIMIT, so a pile of them cannot block the rows behind it.
    sql: `DELETE FROM outbox_events WHERE status = 'PROCESSED' AND seq = ANY(ARRAY(
            SELECT seq FROM (
              SELECT seq, processed_at FROM outbox_events WHERE status = 'PROCESSED' ORDER BY seq LIMIT $1
            ) oldest
            WHERE processed_at < now() - make_interval(days => $2)
          ))`,
  },
  {
    table: "sessions",
    days: 30,
    // Counted from the moment the session stopped working. LEAST ignores a NULL revoked_at.
    sql: `DELETE FROM sessions WHERE id = ANY(ARRAY(
            SELECT id FROM sessions WHERE LEAST(revoked_at, expires_at) < now() - make_interval(days => $2) LIMIT $1
          ))`,
  },
] as const;

export type PurgeCounts = Record<(typeof POLICIES)[number]["table"], number>;

export async function purgeOldRows(db: Pool): Promise<PurgeCounts> {
  const counts: PurgeCounts = { courier_pings: 0, outbox_events: 0, sessions: 0 };
  for (const { table, days, sql } of POLICIES) {
    for (let i = 0; i < PURGE_MAX_BATCHES; i++) {
      const deleted = (await db.query(sql, [PURGE_BATCH, days])).rowCount ?? 0;
      counts[table] += deleted;
      // Not `< PURGE_BATCH`: a batch may hold a few rows that are still kept (an event that was retried for long).
      if (deleted === 0) break;
    }
  }
  return counts;
}
