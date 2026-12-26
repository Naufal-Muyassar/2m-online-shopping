import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { pool, withTransaction } from "../../src/shared/db";
import { closeRedis, getRedis } from "../../src/shared/redis";
import { createFixture, giveStock, handleEventsOf, insertOrder, reconcileFirst, type Fixture } from "../../src/modules/orders/test-fixtures";
import * as cart from "../../src/modules/cart/service";
import * as cartRepo from "../../src/modules/cart/repo";
import { placeOrder } from "../../src/modules/orders/test-fixtures";
import { FakeProvider } from "../../src/modules/payments/fake-provider";
import { setPaymentProvider } from "../../src/modules/payments/registry";
import { settleFromInvoice } from "../../src/modules/payments/service";
import * as ordersRepo from "../../src/modules/orders/repo";
import {
  cancelReservation,
  commitOrder,
  rebuildCounters,
  releaseCancelled,
  releaseOrder,
  reserveForOrder,
  setStock,
  settleDelivered,
  sweepExpired,
  type Reservation,
} from "../../src/modules/inventory/service";
import * as counters from "../../src/modules/inventory/counters";
import { readCounter, setSellable } from "../../src/modules/inventory/counters";
import { computeSellable } from "../../src/modules/inventory/repo";
import { stockProvider } from "../../src/modules/catalog/stock";
import { confirmReturn } from "../../src/modules/admin/service";
// Importing the worker registers the outbox handlers (stock release / commit); it starts no loops.
import "../../src/worker";

let fx: Fixture;
let fake: FakeProvider;
let seq = 0;

const tag = randomUUID().slice(0, 8);

beforeAll(async () => {
  fx = await createFixture(pool);
  await pool.query(
    `INSERT INTO branch_pricing_config (branch_id, base_fee, per_km, free_km, weight_threshold_kg, surcharge_per_kg, fee_min, fee_max, min_order)
     VALUES ($1, 5000, 2000, 1, 20, 500, 6000, 30000, 20000)`,
    [fx.branchId],
  );
  await pool.query(
    `INSERT INTO branch_limits (branch_id, max_qty_per_sku_default, max_order_weight_kg, heavy_order_threshold_kg)
     VALUES ($1, 10, 100, 90)`,
    [fx.branchId],
  );
});

beforeEach(() => {
  fake = new FakeProvider();
  setPaymentProvider(fake);
});

afterAll(async () => {
  setPaymentProvider(null);
  await closeRedis();
  await pool.end();
});

async function newProduct(stock: number, price = 25000): Promise<string> {
  const id = (
    await pool.query(
      `INSERT INTO products (sku, name, unit, category, weight_kg) VALUES ($1, $1, 'pcs', 'test', 1) RETURNING id`,
      [`S-${tag}-${seq++}`],
    )
  ).rows[0].id as string;
  await pool.query(`INSERT INTO branch_products (branch_id, product_id, price) VALUES ($1, $2, $3)`, [fx.branchId, id, price]);
  await giveStock(pool, fx.branchId, id, stock);
  return id;
}

async function newCustomer(): Promise<{ userId: string; addressId: string }> {
  const n = seq++;
  const userId = (
    await pool.query(
      `INSERT INTO users (role, name, phone, password_hash) VALUES ('customer', $1, $2, 'x') RETURNING id`,
      [`c-${tag}-${n}`, `t-c-${tag}-${n}`],
    )
  ).rows[0].id as string;
  const addressId = (
    await pool.query(
      `INSERT INTO addresses (user_id, label, lat, lng, street, receiver_name, receiver_phone)
       VALUES ($1, 'test', -6.205, 106.805, 'x', 'x', '0') RETURNING id`,
      [userId],
    )
  ).rows[0].id as string;
  return { userId, addressId };
}

type Customer = Awaited<ReturnType<typeof newCustomer>>;

const checkout = (c: Customer) =>
  placeOrder(c.userId, { branch_id: fx.branchId, address_id: c.addressId, payment_method: "QRIS" });

async function buy(c: Customer, lines: [string, number][]) {
  for (const [productId, qty] of lines) await cart.addItem(c.userId, fx.branchId, productId, qty);
  return checkout(c);
}

// The cart refuses more than the sellable stock, so a line above it can only come from a cart filled
// while stock was higher. Write it straight to the cart to test that checkout still refuses it.
async function cartAboveStock(userId: string, productId: string, qty: number): Promise<void> {
  await withTransaction(async (tx) => {
    const cartId = await cartRepo.lockOrCreateCart(tx, userId, fx.branchId);
    await cartRepo.setQty(tx, cartId, fx.branchId, productId, qty);
  });
}

const reservationStatuses = async (orderId: string) =>
  (await pool.query(`SELECT status FROM stock_reservations WHERE order_id = $1 ORDER BY product_id`, [orderId])).rows.map((r) => r.status);

const pay = async (inv: { id: string }) => {
  fake.pay(inv.id);
  return settleFromInvoice(await fake.getInvoice(inv.id));
};

describe("stock reservation", () => {
  it("lets exactly one of 50 parallel checkouts take the last unit", async () => {
    const productId = await newProduct(1);
    const customers = await Promise.all(Array.from({ length: 50 }, newCustomer));
    for (const c of customers) await cart.addItem(c.userId, fx.branchId, productId, 1);

    const results = await Promise.allSettled(customers.map(checkout));
    const won = results.filter((r) => r.status === "fulfilled");
    const lost = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");

    expect(won).toHaveLength(1);
    expect(lost).toHaveLength(49);
    for (const r of lost) expect(r.reason).toMatchObject({ code: "OUT_OF_STOCK" });
    expect(Number((await pool.query(`SELECT count(*) AS n FROM stock_reservations WHERE product_id = $1`, [productId])).rows[0].n)).toBe(1);
    expect(await readCounter(fx.branchId, productId)).toBe(0);
  });

  it("adds stock back exactly once when PAYMENT_EXPIRED is handled three times", async () => {
    const productId = await newProduct(5);
    const order = await buy(await newCustomer(), [[productId, 2]]);
    expect(await readCounter(fx.branchId, productId)).toBe(3);

    fake.expire(fake.latest().id);
    await reconcileFirst(pool, [order.id]);
    const orderRow = (await pool.query(`SELECT branch_id, status FROM orders WHERE id = $1`, [order.id])).rows[0];
    // Without this the test would still pass on the two events below, with reconciliation doing nothing.
    expect(orderRow.status).toBe("CANCELLED");
    const client = await pool.connect();
    try {
      for (let i = 0; i < 2; i++) {
        await ordersRepo.insertOutboxEvent(client, {
          aggregateId: order.id,
          branchId: orderRow.branch_id,
          eventType: "PAYMENT_EXPIRED",
          payload: { order_id: order.id },
        });
      }
    } finally {
      client.release();
    }
    await handleEventsOf(pool, order.id);

    expect(await reservationStatuses(order.id)).toEqual(["RELEASED"]);
    expect(await readCounter(fx.branchId, productId)).toBe(5);
    expect(await releaseOrder(order.id)).toBe(0);
    expect(await readCounter(fx.branchId, productId)).toBe(5);
  });

  it("keeps active reservations when Redis is flushed and rebuilt", async () => {
    const productId = await newProduct(5);
    const order = await buy(await newCustomer(), [[productId, 2]]);

    const redis = getRedis();
    // Only this file's counters: the other files read theirs at the same time.
    const keys = await redis.keys(`stock:${fx.branchId}:*`);
    await redis.del(...keys);
    expect(await readCounter(fx.branchId, productId)).toBeNull();
    await rebuildCounters();
    expect(await readCounter(fx.branchId, productId)).toBe(3);
    expect(await reservationStatuses(order.id)).toEqual(["ACTIVE"]);

    const other = await newCustomer();
    await cartAboveStock(other.userId, productId, 4);
    await expect(checkout(other)).rejects.toMatchObject({ code: "OUT_OF_STOCK" });
    await cart.setQty(other.userId, fx.branchId, productId, 3);
    await expect(checkout(other)).resolves.toMatchObject({ status: "PENDING_PAYMENT" });
    expect(await readCounter(fx.branchId, productId)).toBe(0);
  });

  it("seeds a missing counter from Postgres on the first checkout", async () => {
    const productId = await newProduct(5);
    await buy(await newCustomer(), [[productId, 2]]);
    await getRedis().del(`stock:${fx.branchId}:${productId}`);

    const other = await newCustomer();
    await cartAboveStock(other.userId, productId, 4);
    await expect(checkout(other)).rejects.toMatchObject({ code: "OUT_OF_STOCK" });
    expect(await readCounter(fx.branchId, productId)).toBe(3);
  });

  it("reserves a multi-SKU cart all-or-nothing and lists the short SKUs", async () => {
    const plenty = await newProduct(5, 15000);
    const scarce = await newProduct(1, 15000);
    const c = await newCustomer();
    await cart.addItem(c.userId, fx.branchId, plenty, 2);
    await cartAboveStock(c.userId, scarce, 2);

    const err = await checkout(c).catch((e) => e);
    expect(err).toMatchObject({ code: "OUT_OF_STOCK", status: 409 });
    const scarceSku = (await pool.query(`SELECT sku FROM products WHERE id = $1`, [scarce])).rows[0].sku;
    expect(err.details.skus).toEqual([scarceSku]);

    expect(await readCounter(fx.branchId, plenty)).toBe(5);
    expect(await readCounter(fx.branchId, scarce)).toBe(1);
    expect(Number((await pool.query(`SELECT count(*) AS n FROM stock_reservations WHERE product_id = ANY($1)`, [[plenty, scarce]])).rows[0].n)).toBe(0);
    expect((await cart.getCart(c.userId, fx.branchId)).items).toHaveLength(2);

    await cart.setQty(c.userId, fx.branchId, scarce, 1);
    const order = await checkout(c);
    expect(await reservationStatuses(order.id)).toEqual(["ACTIVE", "ACTIVE"]);
    expect(await readCounter(fx.branchId, plenty)).toBe(3);
    expect(await readCounter(fx.branchId, scarce)).toBe(0);
  });

  it("respects the per-product buffer", async () => {
    const productId = await newProduct(5);
    await pool.query(`UPDATE branch_products SET stock_buffer = 3 WHERE branch_id = $1 AND product_id = $2`, [fx.branchId, productId]);
    await setStock(fx.branchId, productId, 5);
    expect(await readCounter(fx.branchId, productId)).toBe(2);

    const c = await newCustomer();
    await cartAboveStock(c.userId, productId, 3);
    await expect(checkout(c)).rejects.toMatchObject({ code: "OUT_OF_STOCK" });
  });

  it("commits the reservation on PAYMENT_SUCCESS and never gives it back afterwards", async () => {
    const commit = vi.spyOn(stockProvider, "commit");
    const productId = await newProduct(5);
    const order = await buy(await newCustomer(), [[productId, 2]]);
    const inv = fake.latest();
    expect(
      (await pool.query(`SELECT invoice_id FROM stock_reservations WHERE order_id = $1`, [order.id])).rows[0].invoice_id,
    ).toBe(inv.id);

    expect(await pay(inv)).toBe("PAID");
    await handleEventsOf(pool, order.id);
    expect(await reservationStatuses(order.id)).toEqual(["COMMITTED"]);

    // Redelivered, and here for certain: the event itself may have been handled by another test file's process.
    await commitOrder(order.id);
    expect(commit).toHaveBeenCalledWith(`order:${order.id}:commit`, [{ branchId: fx.branchId, productId, qty: 2 }]);
    expect(await releaseOrder(order.id)).toBe(0);
    expect(await readCounter(fx.branchId, productId)).toBe(3);
    commit.mockRestore();
  });

  it("sweeps reservations past expires_at of orders that will not be paid", async () => {
    const productId = await newProduct(5);
    const order = await buy(await newCustomer(), [[productId, 2]]);
    // Cancelled without its release handler having run (lost outbox event).
    await pool.query(`UPDATE orders SET status = 'CANCELLED' WHERE id = $1`, [order.id]);
    await pool.query(`UPDATE stock_reservations SET expires_at = now() - interval '1 minute' WHERE order_id = $1`, [order.id]);

    // Another test file may be sweeping this row right now, in which case this sweep skips it.
    await expect
      .poll(
        async () => {
          await sweepExpired();
          return reservationStatuses(order.id);
        },
        { timeout: 10_000 },
      )
      .toEqual(["RELEASED"]);
    expect(await readCounter(fx.branchId, productId)).toBe(5);
    await sweepExpired();
    expect(await readCounter(fx.branchId, productId)).toBe(5);
  });

  it("releases the reservation when the order is cancelled before payment", async () => {
    const productId = await newProduct(5);
    fake.failNextCreates = 2;
    const c = await newCustomer();
    await cart.addItem(c.userId, fx.branchId, productId, 2);
    await expect(checkout(c)).rejects.toMatchObject({ code: "PAYMENT_INIT_FAILED" });
    expect(await readCounter(fx.branchId, productId)).toBe(5);
    await expect(checkout(c)).resolves.toMatchObject({ status: "PENDING_PAYMENT" });
    expect(await readCounter(fx.branchId, productId)).toBe(3);
  });
});

// Status is written directly: the delivery itself (proof, geofence, courier) is covered elsewhere.
const markStatus = (orderId: string, status: string) =>
  pool.query(`UPDATE orders SET status = $2::order_status WHERE id = $1`, [orderId, status]);
const snapshotOf = async (productId: string): Promise<number> =>
  (await pool.query(`SELECT qty FROM stock_snapshots WHERE branch_id = $1 AND product_id = $2`, [fx.branchId, productId])).rows[0].qty;
const sellableOf = async (productId: string): Promise<number> =>
  (await computeSellable(pool, { branchId: fx.branchId, productIds: [productId] }))[0]!.sellable;

// Commits directly instead of waiting for the outbox, which other test files empty at the same time.
async function paidOrder(lines: [string, number][]): Promise<string> {
  const order = await buy(await newCustomer(), lines);
  expect(await pay(fake.latest())).toBe("PAID");
  await commitOrder(order.id);
  expect(await reservationStatuses(order.id)).toEqual(lines.map(() => "COMMITTED"));
  return order.id;
}

describe("settling delivered orders", () => {
  it("stops counting a delivered order as held without changing what can be sold", async () => {
    const productId = await newProduct(10);
    const delivered = await paidOrder([[productId, 3]]);
    const onTheWay = await paidOrder([[productId, 2]]);
    await markStatus(delivered, "DELIVERED");
    await markStatus(onTheWay, "ON_DELIVERY");
    expect(await sellableOf(productId)).toBe(5);

    expect(await settleDelivered()).toBeGreaterThanOrEqual(1);
    expect(await reservationStatuses(delivered)).toEqual(["SETTLED"]);
    expect(await reservationStatuses(onTheWay)).toEqual(["COMMITTED"]);
    expect(await snapshotOf(productId)).toBe(7);
    expect(await sellableOf(productId)).toBe(5);
    expect(await readCounter(fx.branchId, productId)).toBe(5);

    // Again, and after a full rebuild: nothing is taken off twice.
    await settleDelivered();
    await rebuildCounters();
    expect(await snapshotOf(productId)).toBe(7);
    expect(await readCounter(fx.branchId, productId)).toBe(5);
  });

  it("ignores a redelivered PAYMENT_SUCCESS after the order was settled", async () => {
    const productId = await newProduct(5);
    const orderId = await paidOrder([[productId, 2]]);
    await markStatus(orderId, "DELIVERED");
    await settleDelivered();

    const commit = vi.spyOn(stockProvider, "commit");
    await commitOrder(orderId);
    expect(commit).not.toHaveBeenCalledWith(`order:${orderId}:commit`, expect.anything());
    commit.mockRestore();
    expect(await reservationStatuses(orderId)).toEqual(["SETTLED"]);
    expect(await sellableOf(productId)).toBe(3);
  });

  it("settles only what a snapshot set too low can cover", async () => {
    const productId = await newProduct(10);
    const orders = [await paidOrder([[productId, 3]]), await paidOrder([[productId, 3]])];
    for (const id of orders) await markStatus(id, "DELIVERED");
    await setStock(fx.branchId, productId, 4);
    expect(await sellableOf(productId)).toBe(-2);

    await settleDelivered();
    await settleDelivered();
    expect((await Promise.all(orders.map(reservationStatuses))).flat().sort()).toEqual(["COMMITTED", "SETTLED"]);
    expect(await snapshotOf(productId)).toBe(1);
    expect(await sellableOf(productId)).toBe(-2);
  });

  it("never oversells or loses units while checkouts run alongside", async () => {
    const a = await newProduct(12);
    const b = await newProduct(12);
    const done = [];
    for (let i = 0; i < 4; i++) done.push(await paidOrder([[a, 1], [b, 1]]));
    for (const id of done) await markStatus(id, "DELIVERED");
    const customers = await Promise.all(Array.from({ length: 12 }, newCustomer));
    // Added in opposite orders, so only the fixed lock order keeps these from deadlocking.
    for (const [i, c] of customers.entries()) {
      for (const p of i % 2 ? [a, b] : [b, a]) await cart.addItem(c.userId, fx.branchId, p, 1);
    }

    const [results] = await Promise.all([
      Promise.allSettled(customers.map(checkout)),
      settleDelivered(),
      settleDelivered(),
    ]);

    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(results.length - rejected.length).toBe(8);
    for (const r of rejected) expect(r.reason).toMatchObject({ code: "OUT_OF_STOCK" });
    await settleDelivered();
    for (const p of [a, b]) {
      expect(await snapshotOf(p)).toBe(8);
      expect(await sellableOf(p)).toBe(0);
      expect(await readCounter(fx.branchId, p)).toBe(0);
    }
  });

  it("keeps the admin's number when a stock edit and a settlement run together", async () => {
    const productId = await newProduct(20);
    for (let i = 0; i < 3; i++) await markStatus(await paidOrder([[productId, 2]]), "DELIVERED");

    await Promise.all([
      settleDelivered(),
      withTransaction((tx) => setSellable(tx, fx.branchId, productId, 9)),
      settleDelivered(),
    ]);
    await settleDelivered();
    expect(await sellableOf(productId)).toBe(9);
    expect(await snapshotOf(productId)).toBe(9);
    expect(await readCounter(fx.branchId, productId)).toBe(9);
  });
});

describe("restocking a confirmed return", () => {
  // picked = what the courier took along per product; the rest of the line was short at picking.
  async function failedOrder(lines: [productId: string, qty: number, picked: number][]): Promise<string> {
    const orderId = await paidOrder(lines.map(([productId, qty]) => [productId, qty]));
    for (const [productId, , picked] of lines) {
      await pool.query(`UPDATE order_items SET picked_qty = $3 WHERE order_id = $1 AND product_id = $2`, [orderId, productId, picked]);
    }
    await pool.query(`UPDATE orders SET status = 'FAILED', return_pending = true WHERE id = $1`, [orderId]);
    return orderId;
  }
  const confirmBack = (orderId: string) =>
    confirmReturn({ orderId, adminId: fx.users.branch_admin, branchId: fx.branchId });

  it("puts the goods back on sale once, only after the branch confirms them", async () => {
    const productId = await newProduct(10);
    const orderId = await failedOrder([[productId, 3, 3]]);
    await releaseOrder(orderId); // what the worker runs when the courier marks the order FAILED
    expect(await sellableOf(productId)).toBe(7);
    expect(await readCounter(fx.branchId, productId)).toBe(7);

    const results = await Promise.allSettled([confirmBack(orderId), confirmBack(orderId), confirmBack(orderId)]);
    const refused = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(refused).toHaveLength(2);
    for (const r of refused) expect(r.reason).toMatchObject({ code: "RETURN_NOT_PENDING" });

    expect(await reservationStatuses(orderId)).toEqual(["RELEASED"]);
    expect(await snapshotOf(productId)).toBe(10);
    expect(await sellableOf(productId)).toBe(10);
    expect(await readCounter(fx.branchId, productId)).toBe(10);
  });

  it("gives back only what the courier carried when the order was short at picking", async () => {
    const [short, full, none] = [await newProduct(10), await newProduct(10), await newProduct(10)];
    await confirmBack(await failedOrder([[short, 3, 2], [full, 2, 2], [none, 1, 0]]));

    for (const [productId, expected] of [[short, 9], [full, 10], [none, 9]] as const) {
      expect(await snapshotOf(productId)).toBe(expected);
      expect(await sellableOf(productId)).toBe(expected);
      expect(await readCounter(fx.branchId, productId)).toBe(expected);
    }
  });

  it("never takes a snapshot below zero for units that were short", async () => {
    const productId = await newProduct(10);
    const orderId = await failedOrder([[productId, 3, 0]]);
    await setStock(fx.branchId, productId, 1);
    await confirmBack(orderId);

    expect(await snapshotOf(productId)).toBe(0);
    expect(await sellableOf(productId)).toBe(0);
    expect(await readCounter(fx.branchId, productId)).toBe(0);
  });

  it("changes nothing when the confirmation is refused", async () => {
    const productId = await newProduct(10);
    const orderId = await failedOrder([[productId, 2, 2]]);
    await expect(confirmReturn({ orderId, adminId: fx.users.branch_admin, branchId: randomUUID() })).rejects.toMatchObject({
      code: "ORDER_NOT_FOUND",
    });
    expect(await reservationStatuses(orderId)).toEqual(["COMMITTED"]);
    expect(await sellableOf(productId)).toBe(8);
  });
});

describe("stock edits that land in the middle of a release", () => {
  // Starts a stock edit at the worst moment: the units are released in Postgres and Redis is about to get them back.
  async function editDuring(productId: string, target: number, release: () => Promise<unknown>): Promise<void> {
    const restore = counters.restore;
    let edit: Promise<unknown> | undefined;
    const spy = vi.spyOn(counters, "restore").mockImplementationOnce(async (items) => {
      edit = withTransaction((tx) => setSellable(tx, fx.branchId, productId, target));
      await Promise.race([edit, new Promise((r) => setTimeout(r, 200))]);
      await restore(items);
    });
    try {
      await release();
      expect(edit).toBeDefined();
      await edit;
    } finally {
      spy.mockRestore();
    }
  }

  const expectBoth = async (productId: string, qty: number) => {
    expect(await sellableOf(productId)).toBe(qty);
    expect(await readCounter(fx.branchId, productId)).toBe(qty);
  };

  it("keeps Redis equal to Postgres when an unpaid order is released", async () => {
    const productId = await newProduct(5);
    const order = await buy(await newCustomer(), [[productId, 2]]);
    await editDuring(productId, 9, () => releaseOrder(order.id));
    await expectBoth(productId, 9);
  });

  it("keeps Redis equal to Postgres when a paid order is cancelled", async () => {
    const productId = await newProduct(5);
    const orderId = await paidOrder([[productId, 2]]);
    await editDuring(productId, 9, () => releaseCancelled(orderId));
    await expectBoth(productId, 9);
  });

  it("keeps Redis equal to Postgres when a returned order is confirmed", async () => {
    const productId = await newProduct(5);
    const orderId = await paidOrder([[productId, 2]]);
    await pool.query(`UPDATE order_items SET picked_qty = qty WHERE order_id = $1`, [orderId]);
    await pool.query(`UPDATE orders SET status = 'FAILED', return_pending = true WHERE id = $1`, [orderId]);
    await editDuring(productId, 9, () => confirmReturn({ orderId, adminId: fx.users.branch_admin, branchId: fx.branchId }));
    await expectBoth(productId, 9);
  });

  it("gives a failed checkout back once, also when the counter was rebuilt before that", async () => {
    const productId = await newProduct(5);
    const line = { product_id: productId, sku: "x", name: "x", qty: 2 };
    let held: Reservation | undefined;
    const checkoutThat = (fails: boolean) =>
      withTransaction(async (tx) => {
        const orderId = await insertOrder(tx, fx, "CREATED");
        held = await reserveForOrder(tx, { orderId, branchId: fx.branchId, lines: [line], ttlSec: 600 });
        if (fails) throw new Error("connection lost");
      });

    await expect(checkoutThat(true)).rejects.toThrow("connection lost");
    await counters.refresh(fx.branchId, productId);
    await cancelReservation(held!);
    await expectBoth(productId, 5);

    // The COMMIT went through and only its answer was lost: the units stay with the order.
    await checkoutThat(false);
    await cancelReservation(held!);
    await expectBoth(productId, 3);
  });

  it("puts Redis right when the release itself could not be committed", async () => {
    const productId = await newProduct(5);
    const order = await buy(await newCustomer(), [[productId, 2]]);
    const restore = counters.restore;
    const spy = vi.spyOn(counters, "restore").mockImplementationOnce(async (items) => {
      await restore(items);
      throw new Error("connection lost");
    });
    await expect(releaseOrder(order.id)).rejects.toThrow("connection lost");
    spy.mockRestore();
    expect(await readCounter(fx.branchId, productId)).toBe(await sellableOf(productId));

    await releaseOrder(order.id);
    await expectBoth(productId, 5);
  });
});
