import { CUSTOMER_STATUS_LABELS, type OrderStatus } from "@2m/shared";

const VARIANT: Record<OrderStatus, string> = {
  CREATED: "pill-warning",
  PENDING_PAYMENT: "pill-warning",
  PAID: "pill-info",
  ACCEPTED: "pill-info",
  PICKING: "pill-primary",
  READY: "pill-primary",
  ASSIGNED: "pill-primary",
  ON_DELIVERY: "pill-primary",
  DELIVERED: "pill-success",
  FAILED: "pill-danger",
  CANCELLED: "pill-danger",
};

// The pastel behind an order's icon, matching its pill.
export const ORDER_TONE: Partial<Record<OrderStatus, 1 | 2 | 3 | 4 | 5>> = {
  CREATED: 5,
  PENDING_PAYMENT: 5,
  PAID: 4,
  ACCEPTED: 4,
  DELIVERED: 3,
  FAILED: 2,
  CANCELLED: 2,
};

export function StatusPill({ status }: { status: OrderStatus }) {
  return <span className={`pill pill-dot ${VARIANT[status]}`}>{CUSTOMER_STATUS_LABELS[status]}</span>;
}
