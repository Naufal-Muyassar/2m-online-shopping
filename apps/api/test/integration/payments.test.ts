import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { createApp } from "../../src/app";
import { pool } from "../../src/shared/db";
import { closeRedis, getRedis } from "../../src/shared/redis";
import { createFixture, giveStock, reconcileFirst, type Fixture } from "../../src/modules/orders/test-fixtures";
import * as cart from "../../src/modules/cart/service";
import { cancelPendingPaymentOrder, getCustomerOrder } from "../../src/modules/orders/customer";
import * as address from "../../src/modules/address/service";
import { placeOrder as checkoutOnce } from "../../src/modules/orders/test-fixtures";
import { FakeProvider } from "../../src/modules/payments/fake-provider";
import { setPaymentProvider } from "../../src/modules/payments/registry";
import { PaymentProviderError, type Invoice } from "../../src/modules/payments/provider";
import { checkCustomerPayment, handleMidtransWebhook } from "../../src/modules/payments/service";

let fx: Fixture;
let productId: string;
let addressId: string;
let fake: FakeProvider;

beforeAll(async () => {
  fx = await createFixture(pool);
  const tag = randomUUID().slice(0, 8);
  await pool.query(
    `INSERT INTO branch_pricing_config (branch_id, base_fee, per_km, free_km, weight_threshold_kg, surcharge_per_kg, fee_min, fee_max, min_order)
     VALUES ($1, 5000, 2000, 1, 20, 500, 6000, 30000, 20000)`,
    [fx.branchId],
  );
  await pool.query(
    `INSERT INTO branch_limits (branch_id, max_qty_per_sku_default, max_order_weight_kg, heavy_order_threshold_kg)
     VALUES ($1, 5, 30, 25)`,
    [fx.branchId],
  );
  productId = (
    await pool.query(`INSERT INTO products (sku, name, unit, category, weight_kg) VALUES ($1, $1, 'pcs', 'test', 1) RETURNING id`, [
      `P-${tag}`,
    ])
  ).rows[0].id as string;
  await pool.query(`INSERT INTO branch_products (branch_id, product_id, price) VALUES ($1, $2, 15000)`, [fx.branchId, productId]);
  await giveStock(pool, fx.branchId, productId, 1000);
  addressId = (
    await address.create(fx.users.customer, {
      branch_id: fx.branchId, label: "near", lat: -6.205, lng: 106.805, street: "x", receiver_name: "x", receiver_phone: "0812345678",
    })
  ).id;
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

const req = () => ({ branch_id: fx.branchId, address_id: addressId, payment_method: "QRIS" as const });

async function placeOrder() {
  await cart.addItem(fx.users.customer, fx.branchId, productId, 2);
  return checkoutOnce(fx.users.customer, req());
}

const notification = (inv: Invoice, opts: { signature?: string; status?: string; amount?: number } = {}) => {
  const status = opts.status ?? "PAID";
  return {
    order_id: inv.externalId,
    status_code: status === "PENDING" ? "201" : status === "EXPIRED" ? "202" : "200",
    gross_amount: `${(opts.amount ?? inv.amount).toFixed(2)}`,
    transaction_status: status === "EXPIRED" ? "expire" : status === "PENDING" ? "pending" : "settlement",
    signature_key: opts.signature ?? "a".repeat(128),
  };
};

const callback = (inv: Invoice, opts: { signature?: string; status?: string; amount?: number } = {}) =>
  handleMidtransWebhook(JSON.stringify(notification(inv, opts)));

const statusOf = async (orderId: string) =>
  (await pool.query(`SELECT status FROM orders WHERE id = $1`, [orderId])).rows[0].status as string;
const count = async (sql: string, params: unknown[]) => Number((await pool.query(sql, params)).rows[0].n);

describe("invoice creation", () => {
  it("moves the order to PENDING_PAYMENT with invoice data from the provider", async () => {
    const order = await placeOrder();
    const inv = fake.latest();
    expect(inv.externalId).toBe(`${order.code}-1`);
    expect(inv.amount).toBe(order.grand_total);
    const row = (await pool.query(`SELECT status, invoice_id, invoice_url, invoice_expires_at FROM orders WHERE id = $1`, [order.id])).rows[0];
    expect(row).toMatchObject({ status: "PENDING_PAYMENT", invoice_id: inv.id, invoice_url: inv.invoiceUrl });
    expect(row.invoice_expires_at).toBeInstanceOf(Date);
  });

  it("cancels with PAYMENT_INIT_FAILED and gives the cart back when the provider is down", async () => {
    fake.failNextCreates = 5;
    await cart.addItem(fx.users.customer, fx.branchId, productId, 2);
    await expect(checkoutOnce(fx.users.customer, req())).rejects.toMatchObject({ code: "PAYMENT_INIT_FAILED" });
    const o = (await pool.query(`SELECT id, status FROM orders WHERE customer_id = $1 ORDER BY created_at DESC LIMIT 1`, [fx.users.customer])).rows[0];
    expect(o.status).toBe("CANCELLED");
    const reason = (await pool.query(`SELECT reason FROM order_state_transitions WHERE order_id = $1 AND to_status = 'CANCELLED'`, [o.id])).rows[0];
    expect(reason.reason).toBe("PAYMENT_INIT_FAILED");
    expect((await cart.getCart(fx.users.customer, fx.branchId)).items).toHaveLength(1);
    await cart.removeItem(fx.users.customer, fx.branchId, productId);
  });

  it("looks the invoice up by external_id on retry instead of creating a second one", async () => {
    fake.loseNextCreateResponse = true;
    const order = await placeOrder();
    expect(order.status).toBe("PENDING_PAYMENT");
    expect(fake.createCalls).toBe(1);
    expect(fake.invoices.size).toBe(1);
  });
});

describe("Midtrans webhook", () => {
  it("same webhook three times causes exactly one transition", async () => {
    const order = await placeOrder();
    const inv = fake.latest();
    fake.pay(inv.id);

    const results = await Promise.all([callback(inv), callback(inv), callback(inv)]);
    expect(results).toEqual([200, 200, 200]);
    expect(await callback(inv)).toBe(200);

    expect(await statusOf(order.id)).toBe("PAID");
    expect(await count(`SELECT count(*) AS n FROM order_state_transitions WHERE order_id = $1 AND to_status = 'PAID'`, [order.id])).toBe(1);
    expect(await count(`SELECT count(*) AS n FROM outbox_events WHERE aggregate_id = $1 AND event_type = 'PAYMENT_SUCCESS'`, [order.id])).toBe(1);
    expect(await count(`SELECT count(*) AS n FROM payment_events WHERE invoice_id = $1`, [inv.externalId])).toBe(1);
    expect((await pool.query(`SELECT payment_fee_actual FROM orders WHERE id = $1`, [order.id])).rows[0].payment_fee_actual).toBe(700);
  });

  it("answers 401 to an invalid signature and stores nothing", async () => {
    const order = await placeOrder();
    const inv = fake.latest();
    fake.pay(inv.id);
    expect(await callback(inv, { signature: "b".repeat(128) })).toBe(401);
    expect(await handleMidtransWebhook("{}")).toBe(400);
    expect(await statusOf(order.id)).toBe("PENDING_PAYMENT");
    expect(await count(`SELECT count(*) AS n FROM payment_events WHERE invoice_id = $1`, [inv.externalId])).toBe(0);
  });

  it("stores the signed notification without request headers", async () => {
    await placeOrder();
    const inv = fake.latest();
    fake.pay(inv.id);
    await callback(inv);
    const row = (await pool.query(`SELECT headers, raw_body FROM payment_events WHERE invoice_id = $1`, [inv.externalId])).rows[0];
    expect(row.headers).toEqual({});
    expect(JSON.parse(row.raw_body).order_id).toBe(inv.externalId);
  });

  it("accepts a signed notification for a transaction that does not exist", async () => {
    const unknown = { id: "x", externalId: `payment_notif_test_${randomUUID()}`, amount: 1000 } as Invoice;
    expect(await callback(unknown)).toBe(200);
    expect((await pool.query(`SELECT outcome FROM payment_events WHERE invoice_id = $1`, [unknown.externalId])).rows[0].outcome).toBe("UNKNOWN_ORDER");
  });

  it("rejects an altered amount and ignores a forged body", async () => {
    const order = await placeOrder();
    const inv = fake.latest();

    // The body claims PAID but the provider still says PENDING.
    expect(await callback(inv)).toBe(200);
    expect(await statusOf(order.id)).toBe("PENDING_PAYMENT");

    // The provider reports a different paid amount than the order total.
    fake.pay(inv.id, inv.amount - 1000);
    expect(await callback(inv, { status: "SETTLED" })).toBe(200);
    expect(await statusOf(order.id)).toBe("PENDING_PAYMENT");
    const ev = (await pool.query(`SELECT outcome FROM payment_events WHERE invoice_id = $1 AND status = 'settlement'`, [inv.externalId])).rows[0];
    expect(ev.outcome).toBe("AMOUNT_MISMATCH");
  });

  it("cancels the order with PAYMENT_EXPIRED when the invoice expired", async () => {
    const order = await placeOrder();
    const inv = fake.latest();
    fake.expire(inv.id);
    expect(await callback(inv, { status: "EXPIRED" })).toBe(200);
    expect(await statusOf(order.id)).toBe("CANCELLED");
    expect(await count(`SELECT count(*) AS n FROM outbox_events WHERE aggregate_id = $1 AND event_type = 'PAYMENT_EXPIRED'`, [order.id])).toBe(1);
  });

  it("never moves a PAID order backwards and treats SETTLED after PAID as a no-op", async () => {
    const order = await placeOrder();
    const inv = fake.latest();
    fake.pay(inv.id);
    await callback(inv);
    fake.pay(inv.id, undefined, "SETTLED");
    expect(await callback(inv, { status: "SETTLED" })).toBe(200);
    fake.expire(inv.id);
    expect(await callback(inv, { status: "EXPIRED" })).toBe(200);
    expect(await statusOf(order.id)).toBe("PAID");
    expect(await count(`SELECT count(*) AS n FROM order_state_transitions WHERE order_id = $1 AND to_status = 'PAID'`, [order.id])).toBe(1);
  });
});

describe("webhook route", () => {
  it("authenticates over HTTP with an empty 401 and settles with a valid token", async () => {
    const order = await placeOrder();
    const inv = fake.latest();
    fake.pay(inv.id);
    const server = createApp().listen(0);
    try {
      const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/webhooks/midtrans`;
      const body = JSON.stringify(notification(inv));
      const bad = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(notification(inv, { signature: "bad" })),
      });
      expect(bad.status).toBe(401);
      expect(await bad.text()).toBe("");
      expect(await statusOf(order.id)).toBe("PENDING_PAYMENT");

      const ok = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body });
      expect(ok.status).toBe(200);
      expect(await statusOf(order.id)).toBe("PAID");
    } finally {
      await new Promise((r) => server.close(r));
    }
  });
});

describe("reconciliation", () => {
  it("completes an order whose webhook was lost", async () => {
    const order = await placeOrder();
    const inv = fake.latest();
    fake.pay(inv.id);

    await reconcileFirst(pool, [order.id]);
    expect(await statusOf(order.id)).toBe("PAID");
    expect(await count(`SELECT count(*) AS n FROM outbox_events WHERE aggregate_id = $1 AND event_type = 'PAYMENT_SUCCESS'`, [order.id])).toBe(1);
  });

  it("leaves a still-pending invoice alone and cancels an expired one", async () => {
    const pending = await placeOrder();
    const pendingInv = fake.latest();
    const expired = await placeOrder();
    const expiredInv = fake.latest();
    fake.expire(expiredInv.id);

    await reconcileFirst(pool, [pending.id, expired.id]);
    expect(await statusOf(pending.id)).toBe("PENDING_PAYMENT");
    expect(await statusOf(expired.id)).toBe("CANCELLED");
    expect(pendingInv.id).not.toBe(expiredInv.id);
  });

  const expireDeadline = (orderId: string, ago: string) =>
    pool.query(`UPDATE orders SET invoice_expires_at = now() - $2::interval WHERE id = $1`, [orderId, ago]);

  it("cancels an order whose payment page was never used, but only after its deadline", async () => {
    const order = await placeOrder();
    fake.invoices.delete(fake.latest().id);

    await reconcileFirst(pool, [order.id]);
    expect(await statusOf(order.id)).toBe("PENDING_PAYMENT");

    await expireDeadline(order.id, "1 minute");
    await reconcileFirst(pool, [order.id]);
    expect(await statusOf(order.id)).toBe("CANCELLED");
  });

  it("gives up on an invoice that still reads as pending long after its deadline", async () => {
    const order = await placeOrder();
    await expireDeadline(order.id, "5 minutes");
    await reconcileFirst(pool, [order.id]);
    expect(await statusOf(order.id)).toBe("PENDING_PAYMENT");

    await expireDeadline(order.id, "2 hours");
    await reconcileFirst(pool, [order.id]);
    expect(await statusOf(order.id)).toBe("CANCELLED");
  });
});

describe("customer payment check", () => {
  const check = (orderId: string, userId = fx.users.customer) => checkCustomerPayment(userId, orderId);
  const nextWindow = (orderId: string) => getRedis().del(`payment:check:${orderId}`);

  it("settles a paid order without any notification, once", async () => {
    const order = await placeOrder();
    fake.pay(fake.latest().id);
    await Promise.all([check(order.id), check(order.id), callback(fake.latest())]);
    expect(await check(order.id)).toBe("PAID");
    expect(await count(`SELECT count(*) AS n FROM order_state_transitions WHERE order_id = $1 AND to_status = 'PAID'`, [order.id])).toBe(1);
    expect(await count(`SELECT count(*) AS n FROM outbox_events WHERE aggregate_id = $1 AND event_type = 'PAYMENT_SUCCESS'`, [order.id])).toBe(1);
  });

  it("asks the gateway at most once per window", async () => {
    const order = await placeOrder();
    expect(await Promise.all([check(order.id), check(order.id), check(order.id)])).toEqual(Array(3).fill("PENDING_PAYMENT"));
    expect(fake.getCalls).toBe(1);
    fake.pay(fake.latest().id);
    await nextWindow(order.id);
    expect(await check(order.id)).toBe("PAID");
  });

  it("keeps an order whose payment page was not used yet, and one paid with the wrong amount", async () => {
    const unused = await placeOrder();
    fake.invoices.delete(fake.latest().id);
    expect(await check(unused.id)).toBe("PENDING_PAYMENT");

    const wrong = await placeOrder();
    fake.pay(fake.latest().id, 1000);
    expect(await check(wrong.id)).toBe("PENDING_PAYMENT");
  });

  it("answers with the current status when the gateway is down", async () => {
    const order = await placeOrder();
    fake.getInvoice = () => Promise.reject(new PaymentProviderError("down", true));
    expect(await check(order.id)).toBe("PENDING_PAYMENT");
  });

  it("hides other customers' orders and never asks the gateway about them", async () => {
    const order = await placeOrder();
    fake.pay(fake.latest().id);
    await expect(check(order.id, randomUUID())).rejects.toMatchObject({ code: "ORDER_NOT_FOUND" });
    expect(fake.getCalls).toBe(0);
    expect(await statusOf(order.id)).toBe("PENDING_PAYMENT");
  });
});

describe("customer cancellation", () => {
  const request = () => ({ reason: "CUSTOMER_CANCELLED", idempotency_key: randomUUID() });

  it("cancels an unpaid order once and replays the same key", async () => {
    const order = await placeOrder();
    const body = request();
    expect(await cancelPendingPaymentOrder(fx.users.customer, order.id, body)).toMatchObject({ replayed: false });
    expect(await cancelPendingPaymentOrder(fx.users.customer, order.id, body)).toMatchObject({ replayed: true });
    expect(await statusOf(order.id)).toBe("CANCELLED");
    expect((await getCustomerOrder(fx.users.customer, order.id)).failure).toBe("Pesanan Anda batalkan sebelum dibayar");
    await expect(cancelPendingPaymentOrder(fx.users.customer, order.id, request())).rejects.toMatchObject({ code: "ORDER_NOT_CANCELLABLE" });
  });

  it("hides the order from other users and refuses a paid one", async () => {
    const order = await placeOrder();
    await expect(cancelPendingPaymentOrder(randomUUID(), order.id, request())).rejects.toMatchObject({ code: "ORDER_NOT_FOUND" });
    const inv = fake.latest();
    fake.pay(inv.id);
    await callback(inv);
    await expect(cancelPendingPaymentOrder(fx.users.customer, order.id, request())).rejects.toMatchObject({ code: "ORDER_NOT_CANCELLABLE" });
    expect(await statusOf(order.id)).toBe("PAID");
  });

  it("opens a refund when the payment lands after the cancellation", async () => {
    const order = await placeOrder();
    const inv = fake.latest();
    await cancelPendingPaymentOrder(fx.users.customer, order.id, request());
    fake.pay(inv.id);
    expect(await callback(inv)).toBe(200);
    expect(await statusOf(order.id)).toBe("CANCELLED");
    expect(await count(`SELECT count(*) AS n FROM refunds WHERE order_id = $1`, [order.id])).toBe(1);
  });
});
