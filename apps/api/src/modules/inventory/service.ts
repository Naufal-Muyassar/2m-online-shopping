import type { Tx } from "../../shared/db";
import { pool, withTransaction } from "../../shared/db";
import { AppError } from "../../shared/errors";
import { logger } from "../../shared/logger";
import { purgeOldRows } from "../../shared/retention";
import { stockProvider } from "../catalog/stock";
import * as counters from "./counters";
import * as repo from "./repo";
import { purgeExpired as purgeExpiredCheckoutKeys } from "../orders/idempotency";

export type { StockItem } from "./repo";

const SWEEP_BATCH = 200;
// Per sweep, so a first run over a long order history is spread out instead of holding the database for minutes.
const SETTLE_BATCH = 500;
const SETTLE_MAX_BATCHES = 20;

export interface ReservableLine {
  product_id: string;
  sku: string;
  name: string;
  qty: number;
}

export interface Reservation {
  items: repo.StockItem[];
}

// Runs inside Tx1 of order creation, after the order row exists. Redis is decremented first (atomically for all
// lines), then the rows are written in the caller's transaction. Pass the result to cancelReservation if the
// transaction fails afterwards.
export async function reserveForOrder(
  tx: Tx,
  o: { orderId: string; branchId: string; lines: readonly ReservableLine[]; ttlSec: number },
): Promise<Reservation> {
  const wanted = o.lines.map((l) => ({ branchId: o.branchId, productId: l.product_id, qty: l.qty }));
  let items: repo.StockItem[];
  try {
    items = await counters.reserve(tx, wanted);
  } catch (err) {
    if (!(err instanceof counters.InsufficientStockError)) throw err;
    const byProduct = new Map(o.lines.map((l) => [l.product_id, l]));
    const short = err.shortages.map((s) => ({
      sku: byProduct.get(s.productId)!.sku,
      name: byProduct.get(s.productId)!.name,
      requested: s.requested,
      available: s.available,
    }));
    throw new AppError(409, "OUT_OF_STOCK", "Some products are out of stock", { skus: short.map((s) => s.sku), items: short });
  }
  try {
    await repo.insertReservations(tx, { orderId: o.orderId, ttlSec: o.ttlSec, items });
    // Redis is the admission gate that absorbs a rush; Postgres is the authority. Even if a counter drifted upwards
    // (eviction, a lost decrement, a restore during a flush) this check refuses a reservation Postgres cannot cover.
    const after = await repo.lockAndComputeSellable(tx, o.branchId, items.map((i) => i.productId));
    const overdrawn = after.filter((r) => r.sellable < 0);
    if (overdrawn.length > 0) {
      const byProduct = new Map(o.lines.map((l) => [l.product_id, l]));
      const wantedBy = new Map(items.map((i) => [i.productId, i.qty]));
      const short = overdrawn.map((r) => {
        const line = byProduct.get(r.product_id)!;
        const requested = wantedBy.get(r.product_id)!;
        return { sku: line.sku, name: line.name, requested, available: Math.max(0, r.sellable + requested) };
      });
      logger.warn({ branch_id: o.branchId, products: overdrawn.map((r) => r.product_id) }, "stock counter above Postgres, checkout refused");
      scheduleRefresh(o.branchId, overdrawn.map((r) => r.product_id));
      throw new AppError(409, "OUT_OF_STOCK", "Some products are out of stock", { skus: short.map((s) => s.sku), items: short });
    }
  } catch (err) {
    await counters.restore(items);
    throw err;
  }
  return { items };
}

// Re-reads drifted counters from Postgres once the refusing transaction has ended (refresh needs the exclusive
// rebuild lock, which that transaction holds in shared mode, so it must not be awaited inside it).
const refreshing = new Set<string>();
function scheduleRefresh(branchId: string, productIds: readonly string[]): void {
  for (const productId of productIds) {
    const key = counters.counterKey(branchId, productId);
    if (refreshing.has(key)) continue;
    refreshing.add(key);
    counters
      .refresh(branchId, productId)
      .catch((err) => logger.error({ err, branch_id: branchId, product_id: productId }, "stock counter refresh failed"))
      .finally(() => refreshing.delete(key));
  }
}

// Rewrites the counters of these products from Postgres, for when it is unknown what Redis already counted.
async function recount(items: readonly repo.StockItem[]): Promise<void> {
  for (const i of items) {
    await counters
      .refresh(i.branchId, i.productId)
      .catch((err) => logger.error({ err, branch_id: i.branchId, product_id: i.productId }, "stock counter refresh failed"));
  }
}

// Call when the checkout transaction failed after reserveForOrder succeeded. The COMMIT may have gone through anyway
// (ambiguous failure) and a rebuild may have run since, so the counters are read again instead of incremented.
export async function cancelReservation(r: Reservation): Promise<void> {
  await recount(r.items);
}

// The one way units go back on sale: `release` moves the rows and returns the units, Redis gets them in the same
// transaction. It must take counters.shareRebuildLock before it changes a row. A rebuild or an admin stock edit takes
// that lock exclusively, so it sees both stores before the release or both after it. In between it would count the
// units twice or drop them.
// Redis goes first and COMMIT last: a counter that ends up too high is caught by the Postgres check at checkout, one
// that ends up too low would hide stock until the next rebuild.
export async function releaseStock(release: (tx: Tx) => Promise<repo.StockItem[]>): Promise<repo.StockItem[]> {
  let released: repo.StockItem[] = [];
  try {
    await withTransaction(async (tx) => {
      released = await release(tx);
      await counters.restore(released);
    });
  } catch (err) {
    await recount(released);
    throw err;
  }
  return released;
}

const releaseRows = (update: (tx: Tx) => Promise<repo.StockItem[]>): Promise<repo.StockItem[]> =>
  releaseStock(async (tx) => {
    await counters.shareRebuildLock(tx);
    return update(tx);
  });

export async function linkInvoice(tx: Tx, orderId: string, invoiceId: string): Promise<void> {
  await repo.attachInvoice(tx, orderId, invoiceId);
}

// Idempotent: Redis is incremented only for rows this call actually moved from ACTIVE to RELEASED.
export async function releaseOrder(orderId: string): Promise<number> {
  const released = await releaseRows((tx) => repo.releaseActive(tx, orderId));
  if (released.length > 0) logger.info({ order_id: orderId, lines: released.length }, "stock reservation released");
  return released.length;
}

// CANCELLED: everything the order held goes back on sale, paid or not. Idempotent: a redelivered event
// finds nothing left to release.
export async function releaseCancelled(orderId: string): Promise<number> {
  const released = await releaseRows((tx) => repo.releaseHeld(tx, orderId));
  if (released.length > 0) logger.info({ order_id: orderId, lines: released.length }, "stock of a cancelled order released");
  return released.length;
}

// FAILED and the goods are back in the branch (admin confirmation). Call it last inside releaseStock, so the stock and
// the confirmation succeed or fail together.
export async function releaseReturned(tx: Tx, orderId: string): Promise<repo.StockItem[]> {
  await counters.shareRebuildLock(tx);
  const returned = await repo.releaseReturned(tx, orderId);
  if (returned.length > 0) logger.info({ order_id: orderId, lines: returned.length }, "stock of a returned order released");
  return returned;
}

// PAYMENT_SUCCESS: the reserved stock is now sold. The provider call is keyed so redelivery is harmless.
export async function commitOrder(orderId: string): Promise<void> {
  const { committed, releasedBeforePayment } = await repo.commitActive(pool, orderId);
  if (releasedBeforePayment) {
    logger.error({ order_id: orderId }, "payment succeeded after the stock reservation was released, needs manual review");
  }
  if (committed.length === 0) return;
  await stockProvider.commit(
    `order:${orderId}:commit`,
    committed.map((c) => ({ branchId: c.branchId, productId: c.productId, qty: c.qty })),
  );
}

// Repairs reservations whose outbox handler never ran. Orders still waiting for payment are left alone: their
// reservation outlives the invoice and only the payment outcome releases or commits it.
export async function sweepExpired(): Promise<number> {
  let total = 0;
  for (const orderId of await repo.listPaidUncommitted(pool, SWEEP_BATCH)) {
    logger.warn({ order_id: orderId }, "paid order still had an active reservation, committing it");
    await commitOrder(orderId);
  }
  for (;;) {
    const released = await releaseRows((tx) => repo.releaseExpired(tx, SWEEP_BATCH));
    if (released.length === 0) return total;
    total += released.length;
    if (released.length < SWEEP_BATCH) return total;
  }
}

// Takes delivered orders out of the held stock (see repo.settleDelivered). Redis is not touched: sellable is unchanged.
export async function settleDelivered(): Promise<number> {
  let total = 0;
  for (let i = 0; i < SETTLE_MAX_BATCHES; i++) {
    const settled = await withTransaction(async (tx) => {
      await counters.shareRebuildLock(tx);
      return repo.settleDelivered(tx, SETTLE_BATCH);
    });
    total += settled;
    if (settled < SETTLE_BATCH) break;
  }
  return total;
}

export async function setStock(branchId: string, productId: string, qty: number): Promise<void> {
  await repo.upsertSnapshot(pool, branchId, productId, qty);
  await counters.refresh(branchId, productId);
}

export const rebuildCounters = counters.rebuildAll;

export function startSweeperLoop(intervalMs: number): { stop: () => void } {
  let running = false;
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      const released = await sweepExpired();
      if (released > 0) logger.info({ released }, "expired stock reservations released");
      const purged = await purgeExpiredCheckoutKeys(pool);
      if (purged > 0) logger.info({ purged }, "expired checkout idempotency keys removed");
      const settled = await settleDelivered();
      if (settled > 0) logger.info({ settled }, "stock of delivered orders settled");
      const removed = await purgeOldRows(pool);
      if (Object.values(removed).some((n) => n > 0)) logger.info(removed, "rows past their retention removed");
    } catch (err) {
      logger.error({ err }, "stock reservation sweep failed");
    } finally {
      running = false;
    }
  }, intervalMs);
  return { stop: () => clearInterval(timer) };
}
