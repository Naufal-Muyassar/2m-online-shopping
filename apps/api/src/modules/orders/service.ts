import { FAILED_REASONS, findTransition, type Actor, type OrderStatus } from "@2m/shared";
import { env } from "../../config/env";
import type { Tx } from "../../shared/db";
import { audit } from "../../shared/audit";
import { haversineM } from "../../shared/geo";
import { AppError } from "../../shared/errors";
import { setCourierStatus } from "../courier/repo";
import { creditOrder } from "../earnings/repo";
import * as repo from "./repo";
import * as refunds from "../refunds/service";
import * as platformWallet from "../platform-wallet/repo";

export interface TransitionActor {
  id: string | null;
  role: Actor;
}

export interface TransitionMeta {
  lat?: number;
  lng?: number;
  accuracy?: number;
  client_ts?: string;
  reason?: string;
  note?: string;
  courier_id?: string;
  idempotency_key?: string;
  // Required for CREATED → PENDING_PAYMENT: an order only waits for payment once it has a payable invoice.
  invoice?: { id: string; url: string; expires_at: Date };
  payment_fee_actual?: number;
  // Settled through the mock provider; an admin force-paid is always demo.
  demo_payment?: boolean;
}

export interface TransitionInput {
  orderId: string;
  to: OrderStatus;
  actor: TransitionActor;
  meta?: TransitionMeta;
}

const isCoord = (v: unknown, limit: number): boolean => typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= limit;
const hasText = (v: string | undefined): v is string => typeof v === "string" && v.trim().length > 0;

export async function transition(
  tx: Tx,
  { orderId, to, actor, meta = {} }: TransitionInput,
): Promise<{ order: repo.OrderRow; replayed: boolean }> {
  const order = await repo.lockOrder(tx, orderId);
  if (!order) throw new AppError(404, "ORDER_NOT_FOUND", "Order not found");

  if (meta.idempotency_key && (await repo.transitionKeyExists(tx, orderId, meta.idempotency_key))) {
    return { order, replayed: true };
  }

  const from = order.status;
  const rule = findTransition(from, to);
  if (!rule) throw new AppError(409, "INVALID_TRANSITION", `Cannot move order from ${from} to ${to}`);
  if (!rule.actors.includes(actor.role)) {
    throw new AppError(403, "FORBIDDEN", `Role ${actor.role} may not move order from ${from} to ${to}`);
  }
  const isClaim = from === "ACCEPTED" && to === "PICKING";
  if (actor.role === "courier" && !isClaim && order.assigned_courier_id !== actor.id) {
    throw new AppError(403, "FORBIDDEN", "Order is not assigned to this courier");
  }

  const missing: string[] = [];
  const hasProof = rule.requires.includes("proof") || rule.requires.includes("proof_or_note") ? await repo.hasProof(tx, orderId) : false;
  for (const req of rule.requires) {
    if (req === "reason" && !hasText(meta.reason)) missing.push("reason");
    if (req === "courier_id" && !meta.courier_id) missing.push("courier_id");
    if (req === "courier_idle" && actor.role !== "courier" && !meta.courier_id) missing.push("courier_id");
    if (req === "lat" && !isCoord(meta.lat, 90)) missing.push("lat");
    if (req === "lng" && !isCoord(meta.lng, 180)) missing.push("lng");
    if (req === "proof_or_note" && !hasProof && !hasText(meta.note)) missing.push("proof_or_note");
  }
  if (to === "PENDING_PAYMENT" && !meta.invoice?.url) missing.push("invoice_url");
  if (missing.length > 0) throw new AppError(400, "VALIDATION_ERROR", "Missing required transition data", { missing });
  if (to === "FAILED" && !(FAILED_REASONS as readonly string[]).includes(meta.reason ?? "")) {
    throw new AppError(400, "VALIDATION_ERROR", "Invalid failed reason", { allowed: FAILED_REASONS });
  }
  if (rule.requires.includes("proof") && !hasProof) {
    throw new AppError(409, "PROOF_REQUIRED", "Photo proof must be registered first");
  }
  if (to === "DELIVERED") await assertAtAddress(tx, orderId, meta);
  if (meta.courier_id && !(await repo.courierInBranch(tx, meta.courier_id, order.branch_id))) {
    throw new AppError(400, "VALIDATION_ERROR", "Courier does not belong to the order's branch", {
      missing: ["courier_id"],
    });
  }
  if (rule.requires.includes("items_picked") && (await repo.hasUnpickedItems(tx, orderId))) {
    throw new AppError(409, "PICKING_INCOMPLETE", "All items must be picked first");
  }
  if (rule.requires.includes("pickup_proof") && !(await repo.hasPickupProof(tx, orderId))) {
    throw new AppError(409, "PICKUP_PROOF_REQUIRED", "A photo of the goods must be registered first");
  }

  // Lock order is always order → courier, so concurrent claims cannot deadlock.
  const claimantId = isClaim ? ((actor.role === "courier" ? actor.id : meta.courier_id) ?? undefined) : undefined;
  if (claimantId) {
    const courier = await repo.lockCourier(tx, claimantId);
    if (!courier || courier.branch_id !== order.branch_id) {
      throw new AppError(403, "FORBIDDEN", "Courier does not belong to the order's branch");
    }
    if (courier.status !== "IDLE") throw new AppError(409, "COURIER_BUSY", "Courier is not idle");
  }
  const releasedCourierId =
    from === "PICKING" && (to === "ACCEPTED" || to === "CANCELLED") ? order.assigned_courier_id : null;

  const updated = await repo.updateOrderStatus(tx, {
    orderId,
    from,
    to,
    setCourierId: claimantId ?? (from === "PICKING" && to === "ACCEPTED" ? null : undefined),
    setAcceptedAt: to === "ACCEPTED" && from === "PAID",
    setDeliveredAt: to === "DELIVERED",
    setReturnPending: to === "FAILED",
    setCourierPay: to === "DELIVERED" ? "full" : to === "FAILED" ? "failed" : undefined,
    setInvoice: to === "PENDING_PAYMENT" && meta.invoice
      ? { id: meta.invoice.id, url: meta.invoice.url, expiresAt: meta.invoice.expires_at }
      : undefined,
    setPaymentFeeActual: to === "PAID" ? meta.payment_fee_actual : undefined,
    setDemoPayment: to === "PAID" && (meta.demo_payment === true || actor.role === "super_admin"),
  });
  if (!updated) {
    if (isClaim) throw new AppError(409, "JOB_TAKEN", "Order is no longer available");
    throw new AppError(409, "CONFLICT", "Order status changed concurrently");
  }
  if (claimantId) await setCourierStatus(tx, claimantId, "DELIVERING");
  if (releasedCourierId) await setCourierStatus(tx, releasedCourierId, "IDLE");
  // The next courier takes the goods, and the photo, again.
  if (from === "PICKING" && to === "ACCEPTED") await repo.deletePickupProof(tx, orderId);
  if (to === "DELIVERED" || to === "FAILED") await creditOrder(tx, orderId);
  // Same transaction as the status change: a paid order cannot be cancelled (or shipped short) without its refund.
  await refunds.onTransition(tx, { orderId, from, to });
  // After courier pay and the failed-delivery refund are set: the order's ongkir, voucher, pay and refund lines.
  if (to === "DELIVERED" || to === "FAILED") await platformWallet.settleOrder(tx, orderId);

  const reason = to === "FAILED" && hasText(meta.note) ? `${meta.reason}: ${meta.note}` : (meta.reason ?? null);
  await repo.insertTransition(tx, {
    orderId,
    branchId: order.branch_id,
    from,
    to,
    actorId: actor.id,
    actorRole: actor.role,
    clientTs: meta.client_ts,
    lat: meta.lat,
    lng: meta.lng,
    accuracy: meta.accuracy,
    reason,
    idempotencyKey: meta.idempotency_key,
  });

  const action = auditAction(from, to, actor.role);
  if (action) {
    await audit(tx, {
      actorId: actor.id,
      actorRole: actor.role,
      branchId: order.branch_id,
      action,
      entityType: "order",
      entityId: orderId,
      before: { status: from },
      after: { status: to, reason, courier_id: updated.assigned_courier_id ?? order.assigned_courier_id },
    });
  }

  return { order: updated, replayed: false };
}

// DELIVERED pays the full wage, so the courier must report a fix near the address. Reported accuracy (capped, so a
// vague fix cannot widen the fence much) is added as slack.
const MAX_ACCURACY_SLACK_M = 100;

async function assertAtAddress(tx: Tx, orderId: string, meta: TransitionMeta): Promise<void> {
  if (env.DELIVERY_GEOFENCE_M === 0) return;
  const point = await repo.deliveryPoint(tx, orderId);
  if (!point) return;
  const distance = haversineM(point.lat, point.lng, meta.lat!, meta.lng!);
  const slack = Math.min(Math.max(meta.accuracy ?? 0, 0), MAX_ACCURACY_SLACK_M);
  if (distance > env.DELIVERY_GEOFENCE_M + slack) {
    throw new AppError(409, "TOO_FAR_FROM_ADDRESS", "Courier is too far from the delivery address", {
      distance_m: Math.round(distance),
      limit_m: env.DELIVERY_GEOFENCE_M,
    });
  }
}

function auditAction(from: OrderStatus, to: OrderStatus, role: Actor): string | null {
  if (from === "PENDING_PAYMENT" && to === "PAID" && role === "super_admin") return "ORDER_FORCE_PAID";
  if (from === "ACCEPTED" && to === "PICKING" && role === "branch_admin") return "ORDER_MANUAL_ASSIGN";
  if (from === "PICKING" && to === "ACCEPTED") return "ORDER_RELEASED";
  if (to === "CANCELLED" && (role === "branch_admin" || role === "super_admin")) return "ORDER_CANCEL";
  return null;
}
