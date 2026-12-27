import { randomInt, randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { z } from "zod";
import {
  type CustomerCancelOrderRequest,
  FAILURE_LABELS,
  FAILURE_LABEL_DEFAULT,
  TERMINAL_STATUSES,
  customerOrderDetailSchema,
  type CreateOrderRequest,
  type CreatedOrder,
  type CustomerOrderDetail,
  type OrderListItem,
  type OrderListResponse,
  type OrderStatus,
} from "@2m/shared";
import { pool, withTransaction, type Tx } from "../../shared/db";
import { AppError } from "../../shared/errors";
import { presignGet, presignGetStable } from "../../shared/storage";
import { clearCart } from "../cart/repo";
import { cancelReservation, reserveForOrder, type Reservation } from "../inventory/service";
import { INVOICE_DURATION_SEC, initiatePayment } from "../payments/service";
import { loadQuoteInputs, quoteLocked } from "../pricing/service";
import * as idem from "./idempotency";
import * as ordersRepo from "./repo";
import { transition } from "./service";
import { customerRefunds } from "../refunds/service";
import { toCustomerReview } from "../reviews/repo";

type Db = Pool | Tx;

// Held past the invoice lifetime so a payment that lands late is still settled by reconciliation (every 5 min).
const RESERVATION_TTL_SEC = INVOICE_DURATION_SEC + 600;

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

// Statuses in which an assigned courier is shown to the customer.
const COURIER_VISIBLE: readonly string[] = ["PICKING", "ON_DELIVERY", "DELIVERED", "FAILED"];

function newCode(): string {
  const day = new Date(Date.now() + 7 * 3600_000).toISOString().slice(2, 10).replace(/-/g, "");
  const suffix = Array.from({ length: 4 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");
  return `ORD-${day}-${suffix}`;
}

export interface CheckoutResult {
  order: CreatedOrder;
  // true when this call answered with the outcome of an earlier request carrying the same key.
  replayed: boolean;
}

export async function cancelPendingPaymentOrder(userId: string, orderId: string, request: CustomerCancelOrderRequest) {
  return withTransaction(async (tx) => {
    const locked = await tx.query<{ customer_id: string; status: string }>(
      `SELECT customer_id, status FROM orders WHERE id = $1 FOR UPDATE`,
      [orderId],
    );
    const order = locked.rows[0];
    if (!order || order.customer_id !== userId) throw new AppError(404, "ORDER_NOT_FOUND", "Order not found");

    if (order.status !== "PENDING_PAYMENT" && !(await ordersRepo.transitionKeyExists(tx, orderId, request.idempotency_key))) {
      throw new AppError(409, "ORDER_NOT_CANCELLABLE", "Only orders waiting for payment can be cancelled");
    }

    return transition(tx, {
      orderId,
      to: "CANCELLED",
      actor: { id: userId, role: "customer" },
      meta: { reason: request.reason, idempotency_key: request.idempotency_key },
    });
  });
}

export async function createOrder(userId: string, req: CreateOrderRequest, idempotencyKey: string): Promise<CheckoutResult> {
  // Tx1: key claim + order CREATED + items + stock reservation + empty cart, all or nothing. The payment provider is
  // called after it commits, never inside it.
  const requestHash = idem.fingerprint(req);
  const inputs = await loadQuoteInputs(userId, req);
  const held: { reservation?: Reservation } = {};
  let created: { id: string; created_at: Date } | { replayOf: string };
  try {
    created = await withTransaction(async (tx) => {
      const orderId = randomUUID();
      if (!(await idem.claim(tx, { customerId: userId, key: idempotencyKey, requestHash, orderId }))) {
        const prior = await idem.findClaim(tx, userId, idempotencyKey);
        if (!prior) throw new AppError(409, "CHECKOUT_IN_PROGRESS", "This checkout is still being processed");
        idem.assertSameRequest(prior.request_hash, requestHash);
        return { replayOf: prior.order_id };
      }
      const q = await quoteLocked(tx, userId, req, inputs);
      const b = q.breakdown;

      let inserted: { id: string; created_at: Date } | undefined;
      for (let attempt = 0; attempt < 5 && !inserted; attempt++) {
        const res = await tx.query<{ id: string; created_at: Date }>(
          `INSERT INTO orders (id, code, branch_id, customer_id, address_id, status, subtotal, delivery_fee, payment_fee,
                               voucher_discount, grand_total, pricing_snapshot, payment_method, is_bulk_order,
                               route_distance_km, courier_wage)
           VALUES ($15,$1,$2,$3,$4,'CREATED',$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
           ON CONFLICT (code) DO NOTHING
           RETURNING id, created_at`,
          [
            newCode(), req.branch_id, userId, req.address_id, b.subtotal, b.final_shipping_cost, b.payment_fee,
            b.voucher_discount, b.grand_total,
            JSON.stringify({ ...b, ...q.snapshotExtra, address_id: req.address_id, payment_method: req.payment_method }),
            req.payment_method, q.isBulkOrder, b.route_distance_km, q.courierWage, orderId,
          ],
        );
        inserted = res.rows[0];
      }
      if (!inserted) throw new AppError(500, "INTERNAL", "Could not allocate an order code");

      await tx.query(
        `INSERT INTO order_items (order_id, branch_id, product_id, sku, name, qty, unit_price, weight_kg)
         SELECT $1, $2, l.* FROM unnest($3::uuid[], $4::text[], $5::text[], $6::int[], $7::int[], $8::numeric[]) AS l`,
        [
          inserted.id,
          req.branch_id,
          q.lines.map((l) => l.product_id),
          q.lines.map((l) => l.sku),
          q.lines.map((l) => l.name),
          q.lines.map((l) => l.qty),
          q.lines.map((l) => l.price),
          q.lines.map((l) => l.weight_kg),
        ],
      );
      held.reservation = await reserveForOrder(tx, {
        orderId: inserted.id,
        branchId: req.branch_id,
        lines: q.lines,
        ttlSec: RESERVATION_TTL_SEC,
      });
      await clearCart(tx, q.cartId);
      return inserted;
    });
  } catch (err) {
    if (held.reservation) await cancelReservation(held.reservation);
    throw err;
  }

  if ("replayOf" in created) {
    return { order: await idem.replayOutcome(pool, userId, created.replayOf), replayed: true };
  }

  // Tx2 (inside): CREATED → PENDING_PAYMENT with the invoice. A provider failure cancels the order.
  const { order, invoice } = await initiatePayment(created.id);
  return {
    order: {
      id: order.id,
      code: order.code,
      status: order.status,
      grand_total: order.grand_total,
      created_at: created.created_at.toISOString(),
      invoice_url: invoice.invoiceUrl,
    },
    replayed: false,
  };
}

// Keyset cursor over (created_at, id). The timestamp travels as microsecond-precision text: a JS Date would truncate it.
const cursorSchema = z.tuple([z.string().datetime({ offset: true }), z.string().uuid()]);

export function decodeCursor(cursor: string): [string, string] {
  try {
    return cursorSchema.parse(JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")));
  } catch {
    throw new AppError(400, "INVALID_CURSOR", "Invalid cursor");
  }
}

export function encodeCursor(createdAt: string, id: string): string {
  return Buffer.from(JSON.stringify([createdAt, id])).toString("base64url");
}

export async function listCustomerOrders(
  db: Db,
  userId: string,
  opts: { cursor?: string; limit: number },
): Promise<OrderListResponse> {
  const after = opts.cursor ? decodeCursor(opts.cursor) : null;
  const res = await db.query<{
    id: string;
    code: string;
    status: OrderListItem["status"];
    created_at: Date;
    created_cursor: string;
    grand_total: number;
    item_count: number;
    branch_name: string;
  }>(
    `SELECT o.id, o.code, o.status, o.created_at, o.grand_total, b.name AS branch_name,
            to_char(o.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_cursor,
            (SELECT count(*)::int FROM order_items i WHERE i.order_id = o.id) AS item_count
     FROM orders o JOIN branches b ON b.id = o.branch_id
     WHERE o.customer_id = $1 AND ($2::timestamptz IS NULL OR (o.created_at, o.id) < ($2::timestamptz, $3::uuid))
     ORDER BY o.created_at DESC, o.id DESC
     LIMIT $4`,
    [userId, after?.[0] ?? null, after?.[1] ?? null, opts.limit + 1],
  );
  const page = res.rows.slice(0, opts.limit);
  const last = page[page.length - 1];
  return {
    orders: page.map((r) => ({
      id: r.id,
      code: r.code,
      status: r.status,
      created_at: r.created_at.toISOString(),
      grand_total: r.grand_total,
      item_count: r.item_count,
      branch_name: r.branch_name,
    })),
    next_cursor: res.rows.length > opts.limit && last ? encodeCursor(last.created_cursor, last.id) : null,
  };
}

export interface AssistantOrder {
  id: string;
  code: string;
  branch_id: string;
  status: OrderStatus;
  arrive_from: Date | null;
  arrive_to: Date | null;
  delivered_at: Date | null;
}

const ASSISTANT_SHOWN = 3;

// The caller's orders worth telling them about. With codes: exactly those, and a code that is not theirs is simply
// absent, by the same query as one that does not exist. Without: the active ones, else the latest from the past week.
export async function assistantOrders(userId: string, codes: string[]): Promise<{ orders: AssistantOrder[]; more: number }> {
  const find = async (filter: string, params: unknown[], limit: number) => {
    const res = await pool.query<AssistantOrder & { total: number }>(
      `SELECT o.id, o.code, o.branch_id, o.status, count(*) OVER ()::int AS total,
              o.eta_predicted_at + make_interval(mins => o.eta_range_low) AS arrive_from,
              o.eta_predicted_at + make_interval(mins => o.eta_range_high) AS arrive_to,
              (SELECT max(t.server_ts) FROM order_state_transitions t
                WHERE t.order_id = o.id AND t.to_status = 'DELIVERED') AS delivered_at
         FROM orders o
        WHERE o.customer_id = $1 AND o.status <> 'CREATED' AND ${filter}
        ORDER BY o.created_at DESC, o.id DESC
        LIMIT ${limit}`,
      [userId, ...params],
    );
    return { orders: res.rows, more: Math.max(0, (res.rows[0]?.total ?? 0) - res.rows.length) };
  };
  if (codes.length) return find(`o.code = ANY($2)`, [codes], ASSISTANT_SHOWN);
  const active = await find(`o.status <> ALL($2::order_status[])`, [TERMINAL_STATUSES], ASSISTANT_SHOWN);
  if (active.orders.length) return active;
  return { ...(await find(`o.created_at > now() - interval '7 days'`, [], 1)), more: 0 };
}

export async function getCustomerOrder(userId: string, orderId: string): Promise<CustomerOrderDetail> {
  const orderRes = await pool.query(
    `SELECT o.id, o.code, o.status, o.created_at, o.subtotal, o.delivery_fee, o.payment_fee, o.voucher_discount,
            o.grand_total, o.route_distance_km::float8 AS route_distance_km, o.payment_method,
            o.invoice_url, o.invoice_expires_at, b.name AS branch_name,
            split_part(cu.name, ' ', 1) AS courier_first_name,
            a.label, a.street, a.rt_rw, a.unit, a.receiver_name, a.receiver_phone, a.courier_note, a.lat, a.lng,
            pup.photo_key AS pickup_photo_key, pup.created_at AS pickup_taken_at,
            pod.photo_key, COALESCE(pod.taken_at, pod.created_at) AS proof_taken_at,
            rv.rating AS review_rating, rv.comment AS review_comment, rv.created_at AS review_created_at
     FROM orders o
     JOIN branches b ON b.id = o.branch_id
     JOIN addresses a ON a.id = o.address_id
     LEFT JOIN users cu ON cu.id = o.assigned_courier_id
     LEFT JOIN proof_of_pickup pup ON pup.order_id = o.id AND o.status IN ('ON_DELIVERY', 'DELIVERED', 'FAILED')
     LEFT JOIN proof_of_delivery pod ON pod.order_id = o.id AND o.status IN ('DELIVERED', 'FAILED')
     LEFT JOIN order_reviews rv ON rv.order_id = o.id
     WHERE o.id = $1 AND o.customer_id = $2`,
    [orderId, userId],
  );
  const o = orderRes.rows[0];
  if (!o) throw new AppError(404, "ORDER_NOT_FOUND", "Order not found");
  const [items, transitions, refunds] = await Promise.all([
    pool.query(
      `SELECT i.name, p.unit, i.qty, COALESCE(i.picked_qty, 0) AS picked_qty, i.unit_price
       FROM order_items i JOIN products p ON p.id = i.product_id
       WHERE i.order_id = $1 ORDER BY i.name, i.id`,
      [orderId],
    ),
    pool.query(
      `SELECT to_status AS status, server_ts, reason FROM order_state_transitions
       WHERE order_id = $1 ORDER BY server_ts, id`,
      [orderId],
    ),
    customerRefunds(orderId),
  ]);

  const iso = (d: Date) => d.toISOString();
  const paidAt = transitions.rows.find((t) => t.status === "PAID")?.server_ts as Date | undefined;
  const exitTransition = [...transitions.rows].reverse().find((t) => t.status === o.status);

  return customerOrderDetailSchema.parse({
    order: {
      id: o.id,
      code: o.code,
      status: o.status,
      created_at: iso(o.created_at),
      paid_at: paidAt ? iso(paidAt) : null,
      branch_name: o.branch_name,
    },
    invoice_url: o.status === "PENDING_PAYMENT" ? o.invoice_url : null,
    invoice_expires_at: o.status === "PENDING_PAYMENT" && o.invoice_expires_at ? iso(o.invoice_expires_at) : null,
    items: items.rows.map((i) => ({
      name: i.name,
      unit: i.unit,
      qty: i.qty,
      picked_qty: i.picked_qty,
      unit_price: i.unit_price,
      line_total: i.unit_price * i.qty,
    })),
    pricing: {
      subtotal: o.subtotal,
      delivery_fee: o.delivery_fee,
      voucher_discount: o.voucher_discount,
      payment_fee: o.payment_fee,
      grand_total: o.grand_total,
      route_distance_km: o.route_distance_km,
    },
    address: {
      label: o.label,
      street: o.street,
      rt_rw: o.rt_rw,
      unit: o.unit,
      receiver_name: o.receiver_name,
      receiver_phone: o.receiver_phone,
      courier_note: o.courier_note,
      lat: o.lat,
      lng: o.lng,
    },
    payment: { method: o.payment_method, paid_at: paidAt ? iso(paidAt) : null },
    timeline: transitions.rows.map((t) => ({ status: t.status, at: iso(t.server_ts) })),
    courier:
      COURIER_VISIBLE.includes(o.status) && o.courier_first_name ? { first_name: o.courier_first_name } : null,
    failure:
      o.status === "FAILED" || o.status === "CANCELLED"
        ? (FAILURE_LABELS[exitTransition?.reason ?? ""] ?? FAILURE_LABEL_DEFAULT)
        : null,
    pickup_proof: o.pickup_photo_key
      ? { photo_url: await presignGetStable(o.pickup_photo_key), taken_at: iso(o.pickup_taken_at) }
      : null,
    proof: o.photo_key ? { photo_url: await presignGet(o.photo_key), taken_at: iso(o.proof_taken_at) } : null,
    tracking_available: o.status === "ON_DELIVERY",
    refunds,
    review: o.review_created_at
      ? toCustomerReview({ rating: o.review_rating, comment: o.review_comment, created_at: o.review_created_at })
      : null,
  });
}
