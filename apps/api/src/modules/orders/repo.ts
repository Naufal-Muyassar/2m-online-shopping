import type { Pool } from "pg";
import type { CourierStatus, OrderStatus } from "@2m/shared";
import type { Tx } from "../../shared/db";
import { wakeOutbox } from "../events/service";

export interface OrderRow {
  id: string;
  code: string;
  branch_id: string;
  status: OrderStatus;
  grand_total: number;
  assigned_courier_id: string | null;
  return_pending: boolean;
  ready_at: Date | null;
  delivered_at: Date | null;
  updated_at: Date;
}

export const ORDER_COLUMNS =
  "id, code, branch_id, status, grand_total, assigned_courier_id, return_pending, ready_at, delivered_at, updated_at";

export async function lockOrder(tx: Tx, orderId: string): Promise<OrderRow | null> {
  const res = await tx.query<OrderRow>(`SELECT ${ORDER_COLUMNS} FROM orders WHERE id = $1 FOR UPDATE`, [orderId]);
  return res.rows[0] ?? null;
}

export async function getOrderBranch(db: Pool | Tx, orderId: string): Promise<string | null> {
  const res = await db.query<{ branch_id: string }>(`SELECT branch_id FROM orders WHERE id = $1`, [orderId]);
  return res.rows[0]?.branch_id ?? null;
}

export async function transitionKeyExists(tx: Tx, orderId: string, key: string): Promise<boolean> {
  const res = await tx.query(
    `SELECT 1 FROM order_state_transitions WHERE order_id = $1 AND idempotency_key = $2`,
    [orderId, key],
  );
  return res.rowCount === 1;
}

export async function hasProof(tx: Tx, orderId: string): Promise<boolean> {
  const res = await tx.query(`SELECT 1 FROM proof_of_delivery WHERE order_id = $1`, [orderId]);
  return res.rowCount === 1;
}

export async function hasPickupProof(tx: Tx, orderId: string): Promise<boolean> {
  const res = await tx.query(`SELECT 1 FROM proof_of_pickup WHERE order_id = $1`, [orderId]);
  return res.rowCount === 1;
}

export async function deletePickupProof(tx: Tx, orderId: string): Promise<void> {
  await tx.query(`DELETE FROM proof_of_pickup WHERE order_id = $1`, [orderId]);
}

export async function deliveryPoint(tx: Tx, orderId: string): Promise<{ lat: number; lng: number } | null> {
  const res = await tx.query<{ lat: number; lng: number }>(
    `SELECT a.lat::float8 AS lat, a.lng::float8 AS lng FROM orders o JOIN addresses a ON a.id = o.address_id WHERE o.id = $1`,
    [orderId],
  );
  return res.rows[0] ?? null;
}

export async function courierInBranch(tx: Tx, courierId: string, branchId: string): Promise<boolean> {
  const res = await tx.query(`SELECT 1 FROM couriers WHERE user_id = $1 AND branch_id = $2`, [courierId, branchId]);
  return res.rowCount === 1;
}

export async function clearReturnPending(tx: Tx, orderId: string): Promise<void> {
  await tx.query(`UPDATE orders SET return_pending = false, updated_at = now() WHERE id = $1`, [orderId]);
}

export async function lockCourier(
  tx: Tx,
  courierId: string,
): Promise<{ branch_id: string; status: CourierStatus } | null> {
  const res = await tx.query<{ branch_id: string; status: CourierStatus }>(
    `SELECT branch_id, status FROM couriers WHERE user_id = $1 FOR UPDATE`,
    [courierId],
  );
  return res.rows[0] ?? null;
}

export async function hasUnpickedItems(tx: Tx, orderId: string): Promise<boolean> {
  const res = await tx.query(
    `SELECT 1 FROM order_items WHERE order_id = $1 AND COALESCE(picked_qty, 0) < qty LIMIT 1`,
    [orderId],
  );
  return res.rowCount === 1;
}

export interface OrderUpdate {
  orderId: string;
  from: OrderStatus;
  to: OrderStatus;
  setCourierId: string | null | undefined;
  setAcceptedAt: boolean;
  setDeliveredAt: boolean;
  setCourierPay?: "full" | "failed";
  setReturnPending: boolean;
  setInvoice?: { id: string; url: string; expiresAt: Date };
  setPaymentFeeActual?: number;
  setDemoPayment?: boolean;
}

// The only statement in the codebase that writes orders.status.
export async function updateOrderStatus(tx: Tx, u: OrderUpdate): Promise<OrderRow | null> {
  const params: unknown[] = [u.orderId, u.from, u.to];
  const sets = ["status = $3", "updated_at = now()"];
  if (u.setCourierId !== undefined) {
    params.push(u.setCourierId);
    sets.push(`assigned_courier_id = $${params.length}`);
  }
  if (u.setInvoice) {
    params.push(u.setInvoice.id, u.setInvoice.url, u.setInvoice.expiresAt);
    sets.push(`invoice_id = $${params.length - 2}`, `invoice_url = $${params.length - 1}`, `invoice_expires_at = $${params.length}`);
  }
  if (u.setPaymentFeeActual !== undefined) {
    params.push(u.setPaymentFeeActual);
    sets.push(`payment_fee_actual = $${params.length}`);
  }
  if (u.setDemoPayment) sets.push("is_demo_payment = true");
  if (u.setAcceptedAt) sets.push("accepted_at = now()");
  if (u.setDeliveredAt) sets.push("delivered_at = now()");
  if (u.setReturnPending) sets.push("return_pending = true");
  if (u.setCourierPay === "full") sets.push("courier_pay_final = courier_wage");
  if (u.setCourierPay === "failed") {
    sets.push(
      "courier_pay_final = round(courier_wage * COALESCE((pricing_snapshot->'courier_wage'->>'failed_pay_fraction')::numeric, 0))::int",
    );
  }
  const res = await tx.query<OrderRow>(
    `UPDATE orders SET ${sets.join(", ")} WHERE id = $1 AND status = $2 RETURNING ${ORDER_COLUMNS}`,
    params,
  );
  return res.rows[0] ?? null;
}

export interface TransitionRecord {
  orderId: string;
  branchId: string;
  from: OrderStatus;
  to: OrderStatus;
  actorId: string | null;
  actorRole: string;
  clientTs?: string;
  lat?: number;
  lng?: number;
  accuracy?: number;
  reason: string | null;
  idempotencyKey?: string;
}

// The history row and its STATUS_CHANGED event, in one statement: the order row is locked while this runs.
export async function insertTransition(tx: Tx, r: TransitionRecord): Promise<void> {
  const payload = {
    order_id: r.orderId,
    from: r.from,
    to: r.to,
    actor: { id: r.actorId, role: r.actorRole },
    branch_id: r.branchId,
  };
  await tx.query(
    `WITH event AS (
       INSERT INTO outbox_events (aggregate_type, aggregate_id, event_type, event_version, payload, branch_id)
       VALUES ('order', $1, 'STATUS_CHANGED', 1, $13, $2)
     )
     INSERT INTO order_state_transitions
       (order_id, branch_id, from_status, to_status, actor_id, actor_role, client_ts, lat, lng, accuracy, reason, idempotency_key)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [
      r.orderId,
      r.branchId,
      r.from,
      r.to,
      r.actorId,
      r.actorRole,
      r.clientTs ?? null,
      r.lat ?? null,
      r.lng ?? null,
      r.accuracy ?? null,
      r.reason,
      r.idempotencyKey ?? null,
      JSON.stringify(payload),
    ],
  );
  wakeOutbox();
}

export async function insertOutboxEvent(
  tx: Tx,
  e: { aggregateId: string; branchId: string; eventType: string; payload: unknown },
): Promise<void> {
  await tx.query(
    `INSERT INTO outbox_events (aggregate_type, aggregate_id, event_type, event_version, payload, branch_id)
     VALUES ('order', $1, $2, 1, $3, $4)`,
    [e.aggregateId, e.eventType, JSON.stringify(e.payload), e.branchId],
  );
  wakeOutbox();
}
