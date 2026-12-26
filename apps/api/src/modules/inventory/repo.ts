import type { Pool } from "pg";
import type { Tx } from "../../shared/db";

type Db = Pool | Tx;

export interface StockItem {
  branchId: string;
  productId: string;
  qty: number;
}

export interface SellableRow {
  branch_id: string;
  product_id: string;
  sellable: number;
}

// sellable = snapshot - (ACTIVE + COMMITTED reservations) - buffer. Not clamped: Redis counters must stay
// symmetric with release increments, so callers clamp for display only. No snapshot row means no stock.
// Orders already delivered are SETTLED (settleDelivered), so the sum covers open orders only, not the whole history.
// Both fragments expect branch_products aliased as bp; the catalog listing reuses them so there is one formula.
export const SELLABLE_JOINS = `
     LEFT JOIN stock_snapshots s ON s.branch_id = bp.branch_id AND s.product_id = bp.product_id
     LEFT JOIN (
       SELECT branch_id, product_id, sum(qty) AS held
       FROM stock_reservations
       WHERE status IN ('ACTIVE', 'COMMITTED')
       GROUP BY branch_id, product_id
     ) r ON r.branch_id = bp.branch_id AND r.product_id = bp.product_id`;
export const SELLABLE_EXPR = `(COALESCE(s.qty, 0) - bp.stock_buffer - COALESCE(r.held, 0))::int`;

// Pass null to cover every branch product.
export async function computeSellable(db: Db, scope: { branchId: string; productIds: readonly string[] } | null): Promise<SellableRow[]> {
  const res = await db.query<SellableRow>(
    `SELECT bp.branch_id, bp.product_id, ${SELLABLE_EXPR} AS sellable
     FROM branch_products bp${SELLABLE_JOINS}
     WHERE ($1::uuid IS NULL OR (bp.branch_id = $1 AND bp.product_id = ANY($2::uuid[])))`,
    [scope?.branchId ?? null, scope?.productIds ?? []],
  );
  return res.rows;
}

export async function insertReservations(
  tx: Tx,
  r: { orderId: string; ttlSec: number; items: readonly StockItem[] },
): Promise<void> {
  await tx.query(
    `INSERT INTO stock_reservations (order_id, product_id, branch_id, qty, expires_at)
     SELECT $1, i.product_id, i.branch_id, i.qty, now() + make_interval(secs => $2)
     FROM unnest($3::uuid[], $4::uuid[], $5::int[]) AS i (product_id, branch_id, qty)`,
    [r.orderId, r.ttlSec, r.items.map((i) => i.productId), r.items.map((i) => i.branchId), r.items.map((i) => i.qty)],
  );
}

export async function attachInvoice(tx: Tx, orderId: string, invoiceId: string): Promise<void> {
  await tx.query(`UPDATE stock_reservations SET invoice_id = $2 WHERE order_id = $1`, [orderId, invoiceId]);
}

export async function hasReservations(db: Db, orderId: string): Promise<boolean> {
  const res = await db.query(`SELECT 1 FROM stock_reservations WHERE order_id = $1 LIMIT 1`, [orderId]);
  return res.rowCount === 1;
}

const toItems = (rows: { branch_id: string; product_id: string; qty: number }[]): StockItem[] =>
  rows.map((r) => ({ branchId: r.branch_id, productId: r.product_id, qty: r.qty }));

// Idempotent: only rows still ACTIVE are touched, and the returned rows are what the caller must give back to Redis.
export async function releaseActive(db: Db, orderId: string): Promise<StockItem[]> {
  const res = await db.query(
    `UPDATE stock_reservations SET status = 'RELEASED', updated_at = now()
     WHERE order_id = $1 AND status = 'ACTIVE'
     RETURNING branch_id, product_id, qty`,
    [orderId],
  );
  return toItems(res.rows);
}

// A cancelled order never leaves the branch, so units already sold to it (COMMITTED) come back as well.
export async function releaseHeld(db: Db, orderId: string): Promise<StockItem[]> {
  const res = await db.query(
    `UPDATE stock_reservations SET status = 'RELEASED', updated_at = now()
     WHERE order_id = $1 AND status IN ('ACTIVE', 'COMMITTED')
     RETURNING branch_id, product_id, qty`,
    [orderId],
  );
  return toItems(res.rows);
}

// A failed delivery whose goods are confirmed back in the branch: what the courier carried (picked_qty) can be sold
// again. Units that were short at picking never left with the courier and are not on the shelf either, so they come off
// the snapshot instead. Idempotent like releaseHeld. Returns the change in sellable, which the caller must give back to
// Redis after its commit. The caller holds counters.shareRebuildLock, which keeps setSellable from reading in between.
export async function releaseReturned(tx: Tx, orderId: string): Promise<StockItem[]> {
  const held = await tx.query<{ branch_id: string; product_id: string; qty: number; missing: number }>(
    `SELECT r.branch_id, r.product_id, r.qty, GREATEST(r.qty - COALESCE(i.picked, 0), 0)::int AS missing
     FROM stock_reservations r
     LEFT JOIN (
       SELECT product_id, sum(picked_qty) AS picked FROM order_items WHERE order_id = $1 GROUP BY product_id
     ) i ON i.product_id = r.product_id
     WHERE r.order_id = $1 AND r.status IN ('ACTIVE', 'COMMITTED')
     ORDER BY r.product_id
     FOR UPDATE OF r`,
    [orderId],
  );
  if (held.rows.length === 0) return [];
  await tx.query(
    `UPDATE stock_reservations SET status = 'RELEASED', updated_at = now()
     WHERE order_id = $1 AND product_id = ANY($2::uuid[])`,
    [orderId, held.rows.map((r) => r.product_id)],
  );
  const items = toItems(held.rows);
  // One product at a time in product order, the same lock order as lockAndComputeSellable.
  for (const [n, row] of held.rows.entries()) {
    if (row.missing === 0) continue;
    // A snapshot cannot go negative, so only what it covers is taken off.
    const res = await tx.query<{ taken: number }>(
      `WITH s AS (
         SELECT branch_id, product_id, LEAST(qty, $3::int) AS taken FROM stock_snapshots
         WHERE branch_id = $1 AND product_id = $2 FOR UPDATE
       )
       UPDATE stock_snapshots t SET qty = t.qty - s.taken, updated_at = now()
       FROM s WHERE t.branch_id = s.branch_id AND t.product_id = s.product_id
       RETURNING s.taken`,
      [row.branch_id, row.product_id, row.missing],
    );
    items[n]!.qty -= res.rows[0]?.taken ?? 0;
  }
  return items.filter((i) => i.qty > 0);
}

// Postgres-side guard for a checkout that Redis admitted. Locks the snapshot rows of the order's products in a fixed
// order (no deadlock between multi-SKU carts), then recomputes sellable in a new statement: under READ COMMITTED it
// sees every reservation committed by earlier lock holders plus this transaction's own rows. A negative value means
// Redis let through more than Postgres holds, and the caller must refuse the checkout.
export async function lockAndComputeSellable(tx: Tx, branchId: string, productIds: readonly string[]): Promise<SellableRow[]> {
  await tx.query(
    `SELECT 1 FROM stock_snapshots WHERE branch_id = $1 AND product_id = ANY($2::uuid[]) ORDER BY product_id FOR UPDATE`,
    [branchId, productIds],
  );
  return computeSellable(tx, { branchId, productIds });
}

// Order statuses whose payment outcome is still open. Their reservations are never released on a timer: the
// payment state machine (PAYMENT_EXPIRED / CANCELLED) or reconciliation decides, so a payment that lands late
// always finds its units still held.
export const PAYMENT_OPEN_STATUSES = ["CREATED", "PENDING_PAYMENT"] as const;
const RELEASABLE_STATUSES = ["CANCELLED", "FAILED"] as const;

// Safety net for an outbox handler that never ran: only orders that will not be paid any more give units back.
export async function releaseExpired(db: Db, limit: number): Promise<StockItem[]> {
  const res = await db.query(
    `WITH due AS (
       SELECT r.order_id, r.product_id FROM stock_reservations r
       JOIN orders o ON o.id = r.order_id
       WHERE r.status = 'ACTIVE' AND r.expires_at < now() AND o.status = ANY($2::order_status[])
       ORDER BY r.expires_at
       LIMIT $1
       FOR UPDATE OF r SKIP LOCKED
     )
     UPDATE stock_reservations r SET status = 'RELEASED', updated_at = now()
     FROM due WHERE r.order_id = due.order_id AND r.product_id = due.product_id AND r.status = 'ACTIVE'
     RETURNING r.branch_id, r.product_id, r.qty`,
    [limit, RELEASABLE_STATUSES],
  );
  return toItems(res.rows);
}

// Paid (or later) orders whose PAYMENT_SUCCESS handler has not committed the reservation yet.
export async function listPaidUncommitted(db: Db, limit: number): Promise<string[]> {
  const res = await db.query<{ order_id: string }>(
    `SELECT DISTINCT r.order_id FROM stock_reservations r
     JOIN orders o ON o.id = r.order_id
     WHERE r.status = 'ACTIVE' AND r.expires_at < now()
       AND NOT (o.status = ANY($2::order_status[])) AND NOT (o.status = ANY($3::order_status[]))
     LIMIT $1`,
    [limit, PAYMENT_OPEN_STATUSES, RELEASABLE_STATUSES],
  );
  return res.rows.map((r) => r.order_id);
}

export interface CommitResult {
  committed: StockItem[];
  releasedBeforePayment: boolean;
}

export async function commitActive(db: Db, orderId: string): Promise<CommitResult> {
  await db.query(
    `UPDATE stock_reservations SET status = 'COMMITTED', updated_at = now() WHERE order_id = $1 AND status = 'ACTIVE'`,
    [orderId],
  );
  const res = await db.query<{ branch_id: string; product_id: string; qty: number; status: string }>(
    `SELECT branch_id, product_id, qty, status FROM stock_reservations WHERE order_id = $1`,
    [orderId],
  );
  return {
    committed: toItems(res.rows.filter((r) => r.status === "COMMITTED")),
    releasedBeforePayment: res.rows.some((r) => r.status === "RELEASED"),
  };
}

// Units of delivered orders have left the shop: COMMITTED becomes SETTLED and the snapshot drops by the same amount in
// one transaction, so sellable (and the Redis counters) stay exactly as they were. Settles at most `limit` rows and
// returns how many. The caller holds counters.shareRebuildLock, which keeps setSellable from reading in between.
// A snapshot that was set below what its orders hold cannot go negative (CHECK qty >= 0); those rows stay COMMITTED.
export async function settleDelivered(tx: Tx, limit: number): Promise<number> {
  const picked = await tx.query<{ order_id: string; product_id: string; branch_id: string }>(
    `SELECT r.order_id, r.product_id, r.branch_id FROM stock_reservations r
     JOIN orders o ON o.id = r.order_id
     JOIN stock_snapshots s ON s.branch_id = r.branch_id AND s.product_id = r.product_id
     WHERE r.status = 'COMMITTED' AND o.status = 'DELIVERED' AND s.qty >= r.qty
     LIMIT $1
     FOR UPDATE OF r SKIP LOCKED`,
    [limit],
  );
  if (picked.rows.length === 0) return 0;
  const orderIds = picked.rows.map((r) => r.order_id);
  const productIds = picked.rows.map((r) => r.product_id);
  // Same lock order as lockAndComputeSellable (by product within a branch), so it cannot deadlock with a checkout.
  await tx.query(
    `SELECT 1 FROM stock_snapshots
     WHERE (branch_id, product_id) IN (SELECT * FROM unnest($1::uuid[], $2::uuid[]))
     ORDER BY branch_id, product_id FOR UPDATE`,
    [picked.rows.map((r) => r.branch_id), productIds],
  );
  const res = await tx.query<{ settled: number }>(
    `WITH due AS (
       SELECT r.order_id, r.product_id, r.branch_id,
              sum(r.qty) OVER (PARTITION BY r.branch_id, r.product_id ORDER BY r.order_id) AS running
       FROM stock_reservations r
       JOIN unnest($1::uuid[], $2::uuid[]) AS k (order_id, product_id)
         ON k.order_id = r.order_id AND k.product_id = r.product_id
     ), settled AS (
       UPDATE stock_reservations r SET status = 'SETTLED', updated_at = now()
       FROM due JOIN stock_snapshots s ON s.branch_id = due.branch_id AND s.product_id = due.product_id
       WHERE r.order_id = due.order_id AND r.product_id = due.product_id AND due.running <= s.qty
       RETURNING r.branch_id, r.product_id, r.qty
     ), lowered AS (
       UPDATE stock_snapshots s SET qty = s.qty - t.qty, updated_at = now()
       FROM (SELECT branch_id, product_id, sum(qty)::int AS qty FROM settled GROUP BY branch_id, product_id) t
       WHERE s.branch_id = t.branch_id AND s.product_id = t.product_id
     )
     SELECT count(*)::int AS settled FROM settled`,
    [orderIds, productIds],
  );
  return res.rows[0]!.settled;
}

// Stand-in for a central-stock refresh; also used by tests and seeds.
export async function upsertSnapshot(db: Db, branchId: string, productId: string, qty: number): Promise<void> {
  await db.query(
    `INSERT INTO stock_snapshots (branch_id, product_id, qty) VALUES ($1, $2, $3)
     ON CONFLICT (branch_id, product_id) DO UPDATE SET qty = EXCLUDED.qty, updated_at = now()`,
    [branchId, productId, qty],
  );
}
