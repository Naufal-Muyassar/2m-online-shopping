import { deliveryRouteSchema, trackingResponseSchema, TRACKING_STALE_SEC, type DeliveryRoute, type TrackingResponse } from "@2m/shared";
import { pool } from "../../shared/db";
import { AppError } from "../../shared/errors";
import { deliveryRoute } from "../routing/service";

export { estimateEtaMinutes } from "../routing/service";

interface PositionColumns {
  pos_lat: number | null;
  pos_lng: number | null;
  pos_accuracy: number | null;
  pos_at: Date | null;
  pos_age_sec: number | null;
}

// Latest ping on this order, else the courier's last known position (pings sent before the order was linked). Joined to
// the order `o` rather than read on its own: customers, couriers and admins poll this every few seconds.
const POSITION_COLUMNS = `pos.lat AS pos_lat, pos.lng AS pos_lng, pos.accuracy AS pos_accuracy, pos.at AS pos_at,
            EXTRACT(EPOCH FROM now() - pos.at)::float8 AS pos_age_sec`;
const POSITION_JOIN = `LEFT JOIN LATERAL (
       SELECT * FROM (
         (SELECT 1 AS source, g.lat, g.lng, g.accuracy, g.server_ts AS at FROM courier_pings g
          WHERE g.order_id = o.id ORDER BY g.server_ts DESC, g.id DESC LIMIT 1)
         UNION ALL
         SELECT 2, c.current_lat, c.current_lng, NULL, c.last_ping_at FROM couriers c
         WHERE c.user_id = o.assigned_courier_id
           AND c.current_lat IS NOT NULL AND c.current_lng IS NOT NULL AND c.last_ping_at IS NOT NULL
       ) known ORDER BY source LIMIT 1
     ) pos ON true`;

const positionOf = (r: PositionColumns) =>
  r.pos_lat !== null && r.pos_lng !== null && r.pos_at !== null && r.pos_age_sec !== null
    ? { lat: r.pos_lat, lng: r.pos_lng, accuracy: r.pos_accuracy, updated_at: r.pos_at, age_sec: r.pos_age_sec }
    : null;

export async function getTracking(userId: string, orderId: string): Promise<TrackingResponse> {
  const orderRes = await pool.query<PositionColumns & {
    status: string;
    lat: number;
    lng: number;
    circuity_factor: number;
    eta_predicted_minutes: number | null;
    eta_model_version: string | null;
    arrive_from: Date | null;
    arrive_to: Date | null;
  }>(
    `SELECT o.status, a.lat, a.lng, COALESCE(p.circuity_factor, 1.3)::float8 AS circuity_factor, ${POSITION_COLUMNS},
            o.eta_predicted_minutes, o.eta_model_version,
            o.eta_predicted_at + make_interval(mins => o.eta_range_low) AS arrive_from,
            o.eta_predicted_at + make_interval(mins => o.eta_range_high) AS arrive_to
     FROM orders o
     JOIN addresses a ON a.id = o.address_id
     LEFT JOIN branch_pricing_config p ON p.branch_id = o.branch_id
     ${POSITION_JOIN}
     WHERE o.id = $1 AND o.customer_id = $2`,
    [orderId, userId],
  );
  const o = orderRes.rows[0];
  if (!o) throw new AppError(404, "ORDER_NOT_FOUND", "Order not found");
  if (o.status !== "ON_DELIVERY") return trackingResponseSchema.parse({ active: false, status: o.status });

  const pos = positionOf(o);
  const route = await deliveryRoute({ orderId, from: pos, to: { lat: o.lat, lng: o.lng }, circuityFactor: o.circuity_factor });
  return trackingResponseSchema.parse({
    active: true,
    courier: pos
      ? { lat: pos.lat, lng: pos.lng, accuracy: pos.accuracy, updated_at: pos.updated_at.toISOString() }
      : null,
    destination: { lat: o.lat, lng: o.lng },
    distance_remaining_km: route.distance_km,
    eta_minutes: route.eta_minutes,
    route_path: route.path,
    distance_source: route.source,
    stale: pos ? pos.age_sec > TRACKING_STALE_SEC : false,
    predicted_eta:
      o.eta_predicted_minutes !== null && o.eta_model_version && o.arrive_from && o.arrive_to
        ? {
            minutes: o.eta_predicted_minutes,
            arrive_from: o.arrive_from.toISOString(),
            arrive_to: o.arrive_to.toISOString(),
            model_version: o.eta_model_version,
          }
        : null,
  });
}

// A courier on the order is the route's start from PICKING on; before that the admin board routes from the branch.
const COURIER_STATUSES = new Set(["PICKING", "READY", "ASSIGNED", "ON_DELIVERY"]);
const BRANCH_STATUSES = new Set(["PAID", "ACCEPTED", ...COURIER_STATUSES]);
const NO_ROUTE: DeliveryRoute = { path: null, distance_km: null, eta_minutes: null, source: "estimate", origin: null };

// Route to the destination for the courier app and the admin live board. Scoped by the caller: the courier must hold
// the order, the admin must own its branch. Same numbers as the customer tracking, from the same stored route. The
// admin board falls back to the branch while no courier position exists; the courier app never does, since its map
// starts the line at the courier's pin. The route from the branch is stored for the order like any other, so a
// courier who sets off from the branch reuses it without a new provider call.
async function orderRoute(orderId: string, scope: { courierId: string } | { branchId: string }): Promise<DeliveryRoute> {
  const byCourier = "courierId" in scope;
  const res = await pool.query<PositionColumns & {
    status: string;
    assigned_courier_id: string | null;
    lat: number;
    lng: number;
    branch_lat: number;
    branch_lng: number;
    circuity_factor: number;
  }>(
    `SELECT o.status, o.assigned_courier_id, a.lat, a.lng, b.lat AS branch_lat, b.lng AS branch_lng,
            COALESCE(p.circuity_factor, 1.3)::float8 AS circuity_factor, ${POSITION_COLUMNS}
     FROM orders o
     JOIN addresses a ON a.id = o.address_id
     JOIN branches b ON b.id = o.branch_id
     LEFT JOIN branch_pricing_config p ON p.branch_id = o.branch_id
     ${POSITION_JOIN}
     WHERE o.id = $1 AND ${byCourier ? "o.assigned_courier_id" : "o.branch_id"} = $2`,
    [orderId, byCourier ? scope.courierId : scope.branchId],
  );
  const o = res.rows[0];
  if (!o) throw new AppError(404, "ORDER_NOT_FOUND", "Order not found");

  const courierPos = COURIER_STATUSES.has(o.status) && o.assigned_courier_id ? positionOf(o) : null;
  let from: { lat: number; lng: number } | null = null;
  let origin: DeliveryRoute["origin"] = null;
  if (courierPos) {
    from = courierPos;
    origin = "courier";
  } else if (!byCourier && BRANCH_STATUSES.has(o.status)) {
    from = { lat: o.branch_lat, lng: o.branch_lng };
    origin = "branch";
  }
  if (!from) return NO_ROUTE;
  const route = await deliveryRoute({ orderId, from, to: { lat: o.lat, lng: o.lng }, circuityFactor: o.circuity_factor });
  return deliveryRouteSchema.parse({ ...route, origin });
}

export const courierOrderRoute = (courierId: string, orderId: string) => orderRoute(orderId, { courierId });
export const adminOrderRoute = (branchId: string, orderId: string) => orderRoute(orderId, { branchId });
