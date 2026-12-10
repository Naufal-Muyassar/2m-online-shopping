import { midtransNotificationSchema, paymentMethodSchema, type OrderStatus } from "@2m/shared";
import { pool, withTransaction, type Tx } from "../../shared/db";
import { AppError } from "../../shared/errors";
import { logger } from "../../shared/logger";
import { getRedis } from "../../shared/redis";
import { env } from "../../config/env";
import * as ordersRepo from "../orders/repo";
import { linkInvoice, releaseOrder } from "../inventory/service";
import { transition, type TransitionActor } from "../orders/service";
import { onLatePayment } from "../refunds/service";
import { PaymentProviderError, type Invoice } from "./provider";
import { MockAdapter } from "./mock.adapter";
import { getPaymentProvider, isSandboxPayment } from "./registry";
import * as repo from "./repo";

export const INVOICE_DURATION_SEC = 900;
export const FIRST_ATTEMPT = 1;
const CREATE_TRIES = 2;
const STALE_AFTER_MIN = 20;
const RECONCILE_BATCH = 100;
const CUSTOMER_CHECK_EVERY_SEC = 4;
const ORDER_CODE_IN_EXTERNAL_ID = /^(ORD-\d{6}-[A-Z0-9]{4})-\d+$/;
const SYSTEM: TransitionActor = { id: null, role: "system" };

export const externalIdFor = (orderCode: string, attempt = FIRST_ATTEMPT): string => `${orderCode}-${attempt}`;

export type SettleOutcome =
  | "PAID"
  | "EXPIRED_CANCELLED"
  | "PENDING"
  | "NOOP_STATE"
  | "AMOUNT_MISMATCH"
  | "UNKNOWN_ORDER"
  | "NOT_READY";

function invoiceInput(order: repo.PaymentOrderInfo, attempt: number) {
  const externalId = externalIdFor(order.code, attempt);
  const paymentMethod = paymentMethodSchema.parse(order.payment_method);
  const returnUrl = `${env.CUSTOMER_WEB_URL}/orders/${order.id}/return`;
  return {
    externalId,
    amount: order.grand_total,
    durationSec: INVOICE_DURATION_SEC,
    description: `Pesanan ${order.code}`,
    paymentMethod,
    successRedirectUrl: returnUrl,
    failureRedirectUrl: returnUrl,
  };
}

async function obtainInvoice(order: repo.PaymentOrderInfo, attempt: number): Promise<Invoice> {
  const input = invoiceInput(order, attempt);
  const provider = getPaymentProvider(input.paymentMethod);
  const externalId = input.externalId;

  let lastErr: unknown;
  for (let i = 0; i < CREATE_TRIES; i++) {
    try {
      // After a failed try the invoice may exist on the provider side, so look it up before creating another.
      if (i > 0) {
        const existing = await provider.findInvoiceByExternalId(externalId, input);
        if (existing) return attachPaymentPage(order.id, existing);
      }
      return attachPaymentPage(order.id, await provider.createInvoice(input));
    } catch (err) {
      lastErr = err;
      if (err instanceof PaymentProviderError && !err.retryable) break;
    }
  }
  throw lastErr;
}

function attachPaymentPage(orderId: string, invoice: Invoice): Invoice {
  if (!invoice.qrCodeUrl) return invoice;
  return { ...invoice, invoiceUrl: `${env.CUSTOMER_WEB_URL}/orders/${orderId}/payment` };
}

async function attachInvoice(tx: Tx, orderId: string, invoice: Invoice) {
  const result = await transition(tx, {
    orderId,
    to: "PENDING_PAYMENT",
    actor: SYSTEM,
    meta: { invoice: { id: invoice.id, url: invoice.invoiceUrl, expires_at: invoice.expiresAt } },
  });
  await linkInvoice(tx, orderId, invoice.id);
  return result;
}

async function cancelUnpayable(orderId: string, opts: { restoreCart: boolean }): Promise<void> {
  await withTransaction(async (tx) => {
    const order = await ordersRepo.lockOrder(tx, orderId);
    if (!order || order.status !== "CREATED") return;
    await transition(tx, { orderId, to: "CANCELLED", actor: SYSTEM, meta: { reason: "PAYMENT_INIT_FAILED" } });
    if (opts.restoreCart) await repo.restoreCart(tx, orderId);
  });
  // The outbox would release it too; doing it now lets the customer retry straight away with the restored cart.
  await releaseOrder(orderId).catch((err) => logger.error({ err, order_id: orderId }, "could not release stock after payment init failure"));
}

// Runs after Tx1 committed (order CREATED). The provider call happens outside any DB transaction.
export async function initiatePayment(orderId: string): Promise<{ order: ordersRepo.OrderRow; invoice: Invoice }> {
  const info = await repo.getOrderForPayment(pool, orderId);
  if (!info) throw new AppError(404, "ORDER_NOT_FOUND", "Order not found");

  let invoice: Invoice;
  try {
    invoice = await obtainInvoice(info, FIRST_ATTEMPT);
  } catch (err) {
    logger.error({ err, order_id: orderId }, "payment invoice creation failed");
    await cancelUnpayable(orderId, { restoreCart: true }).catch((e) =>
      logger.error({ err: e, order_id: orderId }, "could not cancel order after payment init failure"),
    );
    throw new AppError(502, "PAYMENT_INIT_FAILED", "Could not start the payment, please try again");
  }
  const { order } = await withTransaction((tx) => attachInvoice(tx, orderId, invoice));
  return { order, invoice };
}

// The only place that moves an order out of PENDING_PAYMENT because of the gateway. Safe to call any number
// of times, from webhooks and reconciliation alike: the order row lock plus the status check make it idempotent.
export async function settleFromInvoice(invoice: Invoice): Promise<SettleOutcome> {
  return withTransaction((tx) => settleInTx(tx, invoice));
}

export async function settleInTx(tx: Tx, invoice: Invoice): Promise<SettleOutcome> {
  const code = ORDER_CODE_IN_EXTERNAL_ID.exec(invoice.externalId)?.[1];
  if (!code) return "UNKNOWN_ORDER";

  const order = await repo.lockOrderByCode(tx, code);
  if (!order) return "UNKNOWN_ORDER";
  if (order.status === "CREATED") return "NOT_READY";
  if (order.invoice_id !== invoice.id) return "UNKNOWN_ORDER";
  if (order.status !== "PENDING_PAYMENT") {
    if ((invoice.status === "PAID" || invoice.status === "SETTLED") && order.status === "CANCELLED") {
      logger.warn({ order_id: order.id, invoice_id: invoice.id }, "payment received for a cancelled order, refund opened");
      await onLatePayment(tx, order.id, invoice);
    }
    return "NOOP_STATE";
  }
  if (invoice.status === "PENDING") return "PENDING";

  const payload = { order_id: order.id, order_code: order.code, invoice_id: invoice.id, amount: order.grand_total };
  if (invoice.status === "EXPIRED") {
    await transition(tx, { orderId: order.id, to: "CANCELLED", actor: SYSTEM, meta: { reason: "PAYMENT_EXPIRED" } });
    await ordersRepo.insertOutboxEvent(tx, {
      aggregateId: order.id,
      branchId: order.branch_id,
      eventType: "PAYMENT_EXPIRED",
      payload,
    });
    return "EXPIRED_CANCELLED";
  }

  if (invoice.amount !== order.grand_total || invoice.paidAmount !== order.grand_total) {
    logger.error(
      { order_id: order.id, invoice_id: invoice.id, expected: order.grand_total, amount: invoice.amount, paid: invoice.paidAmount },
      "invoice amount does not match the order total",
    );
    return "AMOUNT_MISMATCH";
  }
  await transition(tx, {
    orderId: order.id,
    to: "PAID",
    actor: SYSTEM,
    meta: {
      reason: "PAYMENT_SUCCESS",
      payment_fee_actual: invoice.feesPaidAmount ?? undefined,
      demo_payment: order.payment_method === "SIMULATION" || getPaymentProvider() instanceof MockAdapter || isSandboxPayment(),
    },
  });
  await ordersRepo.insertOutboxEvent(tx, {
    aggregateId: order.id,
    branchId: order.branch_id,
    eventType: "PAYMENT_SUCCESS",
    payload,
  });
  return "PAID";
}

const isNotFound = (err: unknown): boolean => err instanceof PaymentProviderError && err.status === 404;

// Returns the HTTP status to answer with. Order matters: authenticate, persist, re-fetch, then one transaction.
export async function handleMidtransWebhook(rawBody: string): Promise<number> {
  let parsed;
  try {
    parsed = midtransNotificationSchema.safeParse(JSON.parse(rawBody));
  } catch {
    return 400;
  }
  if (!parsed.success) return 400;
  const body = parsed.data;
  const provider = getPaymentProvider();
  if (!provider.verifyCallback(body)) return 401;

  const event = await repo.recordEvent(pool, {
    provider: "midtrans",
    invoiceId: body.order_id,
    externalId: body.order_id,
    status: body.transaction_status,
    rawBody,
    headers: {},
  });
  if (event.processed) return 200;

  // The notification is not used for state or amounts; the provider's own record decides.
  let outcome: SettleOutcome;
  try {
    outcome = await settleFromInvoice(await provider.getInvoice(body.order_id));
  } catch (err) {
    // The dashboard's "test notification" is signed but its transaction does not exist.
    if (!isNotFound(err)) throw err;
    outcome = "UNKNOWN_ORDER";
  }
  if (outcome === "NOT_READY") return 503;
  if (outcome === "UNKNOWN_ORDER" || outcome === "AMOUNT_MISMATCH") {
    logger.warn({ invoice_id: body.order_id, outcome }, "midtrans notification rejected");
  }
  // Left unprocessed when the provider still says PENDING, so a later redelivery is re-checked.
  if (outcome !== "PENDING") await repo.markEventProcessed(pool, event.id, outcome);
  return 200;
}

export async function getCustomerPaymentQr(userId: string, orderId: string): Promise<Uint8Array> {
  const res = await pool.query<{ invoice_id: string }>(
    `SELECT invoice_id FROM orders
     WHERE id = $1 AND customer_id = $2 AND status = 'PENDING_PAYMENT'
       AND payment_method = 'QRIS' AND invoice_id IS NOT NULL`,
    [orderId, userId],
  );
  const invoiceId = res.rows[0]?.invoice_id;
  if (!invoiceId) throw new AppError(404, "ORDER_NOT_FOUND", "Order not found");
  const provider = getPaymentProvider();
  if (!provider.getQrCode) throw new AppError(409, "PAYMENT_QR_UNAVAILABLE", "QRIS is not available for this payment");
  return provider.getQrCode(invoiceId);
}

// Snap has no transaction until the customer picks a channel, so an abandoned payment page reads as "not found" for
// good and never gets an expiry notification. Once our own deadline has passed, such an order is expired.
async function staleInvoice(order: repo.PendingInvoiceOrder): Promise<Invoice> {
  const expired: Invoice = {
    id: order.invoice_id,
    externalId: externalIdFor(order.code),
    status: "EXPIRED",
    amount: order.grand_total,
    paidAmount: null,
    invoiceUrl: "",
    expiresAt: order.invoice_expires_at,
    feesPaidAmount: null,
  };
  try {
    const invoice = await getPaymentProvider(paymentMethodSchema.parse(order.payment_method)).getInvoice(order.invoice_id);
    return invoice.status === "PENDING" && order.abandoned ? expired : invoice;
  } catch (err) {
    if (isNotFound(err) && order.expired) return expired;
    throw err;
  }
}

// Asked by the customer's own pages while the order waits for payment, so a late or misconfigured notification does not
// hold up a paid order. The gateway's record decides, exactly as in reconciliation. A gateway failure is not the
// customer's problem: the current status is returned and the next poll tries again.
export async function checkCustomerPayment(userId: string, orderId: string): Promise<OrderStatus> {
  const order = await repo.getCustomerInvoice(pool, orderId, userId);
  if (!order) throw new AppError(404, "ORDER_NOT_FOUND", "Order not found");
  if (order.status !== "PENDING_PAYMENT" || !order.invoice_id) return order.status;
  try {
    // At most one gateway call per order in the window, however many tabs are polling.
    if ((await getRedis().set(`payment:check:${orderId}`, "1", "EX", CUSTOMER_CHECK_EVERY_SEC, "NX")) !== "OK") return order.status;
    await settleFromInvoice(await staleInvoice({ ...order, invoice_id: order.invoice_id }));
  } catch (err) {
    // Not found is normal here: the customer has not picked a channel on the Snap page yet.
    if (!isNotFound(err)) logger.warn({ err, order_id: orderId }, "payment check failed");
    return order.status;
  }
  return (await repo.getCustomerInvoice(pool, orderId, userId))?.status ?? order.status;
}

// Safety net for lost webhooks and for orders orphaned between Tx1 and Tx2 of order creation.
export async function reconcilePayments(): Promise<{ checked: number; changed: number }> {
  let checked = 0;
  let changed = 0;

  for (const order of await repo.listStalePending(pool, STALE_AFTER_MIN, RECONCILE_BATCH)) {
    checked++;
    try {
      const outcome = await settleFromInvoice(await staleInvoice(order));
      if (outcome === "PAID" || outcome === "EXPIRED_CANCELLED") changed++;
    } catch (err) {
      logger.error({ err, order_id: order.id }, "payment reconciliation failed for order");
    }
  }

  for (const order of await repo.listStuckCreated(pool, STALE_AFTER_MIN, RECONCILE_BATCH)) {
    checked++;
    try {
      const info = await repo.getOrderForPayment(pool, order.id);
      if (!info) continue;
      const provider = getPaymentProvider(paymentMethodSchema.parse(info.payment_method));
      const invoice = await provider.findInvoiceByExternalId(externalIdFor(order.code));
      if (!invoice) {
        await cancelUnpayable(order.id, { restoreCart: false });
        changed++;
        continue;
      }
      await withTransaction((tx) => attachInvoice(tx, order.id, attachPaymentPage(order.id, invoice)));
      const outcome = await settleFromInvoice(invoice);
      if (outcome === "PAID" || outcome === "EXPIRED_CANCELLED") changed++;
    } catch (err) {
      logger.error({ err, order_id: order.id }, "reconciliation failed for order without invoice");
    }
  }
  return { checked, changed };
}

export function startReconcileLoop(intervalMs: number): { stop: () => void } {
  let running = false;
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      const { checked, changed } = await reconcilePayments();
      if (checked > 0) logger.info({ checked, changed }, "payment reconciliation finished");
    } catch (err) {
      logger.error({ err }, "payment reconciliation crashed");
    } finally {
      running = false;
    }
  }, intervalMs);
  return { stop: () => clearInterval(timer) };
}
