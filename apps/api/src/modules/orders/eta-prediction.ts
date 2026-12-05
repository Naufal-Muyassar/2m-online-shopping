import { pool } from "../../shared/db";
import { logger } from "../../shared/logger";
import { mlConfigured, mlPredictEta } from "../ai-gateway/client";

// WP-45: ask ml-api's ETA model (DS, trained on simulated orders) how long the delivery should take, once a
// courier has claimed the order, and keep the answer on the order. The prediction covers claim to DELIVERED,
// matching the DS label. It is best-effort: when ml-api is off or fails, the order simply has no prediction and
// tracking shows the route estimate alone. Only the order's shape is sent, never who or where the customer is.
export async function recordEtaPrediction(orderId: string): Promise<boolean> {
  if (!mlConfigured()) return false;
  const o = (
    await pool.query<{
      distance_km: number | null;
      weight_kg: number | null;
      item_count: number;
      hour: number;
      dow: number;
      motor_cluster: "A" | "B" | null;
    }>(
      // Claim time in Asia/Jakarta, as the DS features use; dow 0 = Monday.
      `SELECT o.route_distance_km::float8 AS distance_km,
              (SELECT SUM(i.qty * i.weight_kg)::float8 FROM order_items i WHERE i.order_id = o.id) AS weight_kg,
              (SELECT COUNT(*)::int FROM order_items i WHERE i.order_id = o.id) AS item_count,
              (EXTRACT(HOUR FROM now() AT TIME ZONE 'Asia/Jakarta')
                 + EXTRACT(MINUTE FROM now() AT TIME ZONE 'Asia/Jakarta') / 60)::float8 AS hour,
              (EXTRACT(ISODOW FROM now() AT TIME ZONE 'Asia/Jakarta') - 1)::int AS dow,
              c.motor_cluster
       FROM orders o
       LEFT JOIN couriers c ON c.user_id = o.assigned_courier_id
       WHERE o.id = $1 AND o.status = 'PICKING'`,
      [orderId],
    )
  ).rows[0];
  // The model needs the route distance; without it (or without lines) there is nothing to predict from.
  if (!o || o.distance_km === null || o.distance_km <= 0 || o.item_count < 1) return false;

  try {
    const p = await mlPredictEta({
      distance_km: Math.min(o.distance_km, 100),
      weight_kg: o.weight_kg && o.weight_kg > 0 ? o.weight_kg : null,
      item_count: o.item_count,
      hour: Math.min(o.hour, 23.99),
      dow: o.dow,
      motor_cluster: o.motor_cluster,
    });
    await pool.query(
      `UPDATE orders SET eta_predicted_minutes = $2, eta_range_low = $3, eta_range_high = $4,
              eta_model_version = $5, eta_predicted_at = now()
       WHERE id = $1`,
      [orderId, p.eta_minutes, p.eta_range_minutes[0], p.eta_range_minutes[1], p.model_version],
    );
    return true;
  } catch (err) {
    logger.warn({ orderId, reason: err instanceof Error ? err.message : "unknown" }, "ETA prediction skipped");
    return false;
  }
}
