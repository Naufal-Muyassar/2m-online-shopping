import type { Pool } from "pg";
import type { CourierJob, CourierOrder, CourierStatus, PingsRequest } from "@2m/shared";
import type { Tx } from "../../shared/db";

type Db = Pool | Tx;

export interface CourierRow {
  user_id: string;
  name: string;
  branch_id: string;
  partner_id: string;
  status: CourierStatus;
  last_status_change: Date;
  last_ping_at: Date | null;
}

export async function getCourier(db: Db, userId: string, lock = false): Promise<CourierRow | null> {
  const res = await db.query<CourierRow>(
    `SELECT c.user_id, u.name, c.branch_id, c.partner_id, c.status, c.last_status_change, c.last_ping_at
     FROM couriers c JOIN users u ON u.id = c.user_id
     WHERE c.user_id = $1${lock ? " FOR UPDATE OF c" : ""}`,
    [userId],
  );
  return res.rows[0] ?? null;
}

export async function setCourierStatus(tx: Tx, courierId: string, status: CourierStatus): Promise<void> {
  await tx.query(
    `UPDATE couriers SET status = $2::courier_status, last_status_change = now() WHERE user_id = $1 AND status <> $2::courier_status`,
    [courierId, status],
  );
}

const ACTIVE = `(o.status IN ('PICKING','ON_DELIVERY') OR (o.status = 'FAILED' AND o.return_pending))`;

interface OrderCardRow {
  id: string;
  code: string;
  status: CourierOrder["status"];
  return_pending: boolean;
  grand_total: number;
  ready_at: Date | null;
  delivered_at: Date | null;
  updated_at: Date;
  street: string;
  rt_rw: string | null;
  unit: string | null;
  courier_note: string | null;
  receiver_name: string;
  receiver_phone: string;
  lat: number;
  lng: number;
}

const CARD_SELECT = `
  SELECT o.id, o.code, o.status, o.return_pending, o.grand_total, o.ready_at, o.delivered_at, o.updated_at,
         a.street, a.rt_rw, a.unit, a.courier_note, a.receiver_name, a.receiver_phone, a.lat, a.lng
  FROM orders o JOIN addresses a ON a.id = o.address_id`;

async function withItems(db: Db, orders: readonly OrderCardRow[]): Promise<CourierOrder[]> {
  if (orders.length === 0) return [];
  const items = await db.query<{
    id: string;
    order_id: string;
    sku: string;
    name: string;
    qty: number;
    weight_kg: number;
    picked_qty: number;
    is_ecer: boolean;
  }>(
    `SELECT i.id, i.order_id, i.sku, i.name, i.qty, i.weight_kg::float8 AS weight_kg,
            COALESCE(i.picked_qty, 0) AS picked_qty, p.is_ecer
     FROM order_items i JOIN products p ON p.id = i.product_id
     WHERE i.order_id = ANY($1::uuid[]) ORDER BY i.name`,
    [orders.map((o) => o.id)],
  );
  const itemsOf = new Map<string, CourierOrder["items"]>();
  for (const { order_id, ...item } of items.rows) {
    const list = itemsOf.get(order_id);
    if (list) list.push(item);
    else itemsOf.set(order_id, [item]);
  }
  return orders.map((o) => ({
    id: o.id,
    code: o.code,
    status: o.status,
    return_pending: o.return_pending,
    grand_total: o.grand_total,
    ready_at: o.ready_at?.toISOString() ?? null,
    delivered_at: o.delivered_at?.toISOString() ?? null,
    updated_at: o.updated_at.toISOString(),
    items: itemsOf.get(o.id) ?? [],
    address: {
      street: o.street,
      rt_rw: o.rt_rw,
      unit: o.unit,
      courier_note: o.courier_note,
      receiver_name: o.receiver_name,
      receiver_phone: o.receiver_phone,
      lat: o.lat,
      lng: o.lng,
    },
  }));
}

// The courier app polls this. Open orders oldest first, then the ten latest finished ones.
export async function listCourierOrders(db: Db, courierId: string): Promise<{ active: CourierOrder[]; recent: CourierOrder[] }> {
  const res = await db.query<OrderCardRow & { active: boolean }>(
    `(SELECT c.*, true AS active FROM (${CARD_SELECT}
        WHERE o.assigned_courier_id = $1 AND ${ACTIVE} ORDER BY o.updated_at ASC) c)
     UNION ALL
     (SELECT c.*, false FROM (${CARD_SELECT}
        WHERE o.assigned_courier_id = $1 AND o.status IN ('DELIVERED','FAILED') AND NOT ${ACTIVE}
        ORDER BY o.updated_at DESC LIMIT 10) c)`,
    [courierId],
  );
  const cards = await withItems(db, res.rows);
  const open = res.rows.filter((r) => r.active).length;
  return { active: cards.slice(0, open), recent: cards.slice(open) };
}

export async function getCourierOrder(db: Db, courierId: string, orderId: string): Promise<CourierOrder | null> {
  const res = await db.query<OrderCardRow>(`${CARD_SELECT} WHERE o.id = $1 AND o.assigned_courier_id = $2`, [orderId, courierId]);
  return (await withItems(db, res.rows))[0] ?? null;
}

export async function listJobs(db: Db, branchId: string): Promise<CourierJob[]> {
  const res = await db.query<{
    id: string;
    code: string;
    accepted_at: Date | null;
    item_count: number;
    total_weight_kg: number;
    route_distance_km: number | null;
    courier_wage: number | null;
    area_hint: string;
  }>(
    `SELECT o.id, o.code, o.accepted_at,
            (SELECT count(*)::int FROM order_items i WHERE i.order_id = o.id) AS item_count,
            (SELECT COALESCE(round(sum(i.weight_kg * i.qty), 3), 0)::float8 FROM order_items i WHERE i.order_id = o.id) AS total_weight_kg,
            (o.route_distance_km)::float8 AS route_distance_km,
            o.courier_wage,
            left(a.street, 40) AS area_hint
     FROM orders o JOIN addresses a ON a.id = o.address_id
     WHERE o.branch_id = $1 AND o.status = 'ACCEPTED' AND o.assigned_courier_id IS NULL
     ORDER BY o.accepted_at ASC
     LIMIT 20`,
    [branchId],
  );
  return res.rows.map((r) => ({ ...r, accepted_at: r.accepted_at?.toISOString() ?? null }));
}

export async function getItemQty(tx: Tx, orderId: string, itemId: string): Promise<number | null> {
  const res = await tx.query<{ qty: number }>(`SELECT qty FROM order_items WHERE id = $1 AND order_id = $2`, [
    itemId,
    orderId,
  ]);
  return res.rows[0]?.qty ?? null;
}

export async function setPickedQty(tx: Tx, itemId: string, pickedQty: number): Promise<void> {
  await tx.query(`UPDATE order_items SET picked_qty = $2 WHERE id = $1`, [itemId, pickedQty]);
}

export async function getAssignedOrder(
  db: Db,
  courierId: string,
  orderId: string,
): Promise<{ id: string; branch_id: string; status: string } | null> {
  const res = await db.query(`SELECT id, branch_id, status FROM orders WHERE id = $1 AND assigned_courier_id = $2`, [
    orderId,
    courierId,
  ]);
  return res.rows[0] ?? null;
}

export async function upsertProof(
  tx: Tx,
  p: { orderId: string; branchId: string; photoKey: string; lat: number; lng: number },
): Promise<void> {
  await tx.query(
    `INSERT INTO proof_of_delivery (order_id, branch_id, photo_key, lat, lng)
     VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (order_id) DO UPDATE SET photo_key = EXCLUDED.photo_key, lat = EXCLUDED.lat, lng = EXCLUDED.lng`,
    [p.orderId, p.branchId, p.photoKey, p.lat, p.lng],
  );
}

// A new photo replaces the last one while the order is still being picked.
export async function upsertPickupProof(
  tx: Tx,
  p: { orderId: string; branchId: string; courierId: string; photoKey: string; lat: number; lng: number },
): Promise<void> {
  await tx.query(
    `INSERT INTO proof_of_pickup (order_id, branch_id, courier_id, photo_key, lat, lng)
     VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (order_id) DO UPDATE SET courier_id = EXCLUDED.courier_id, photo_key = EXCLUDED.photo_key,
       lat = EXCLUDED.lat, lng = EXCLUDED.lng, created_at = now()`,
    [p.orderId, p.branchId, p.courierId, p.photoKey, p.lat, p.lng],
  );
}

// Stores the pings and moves the courier to `latest` in one statement. As separate statements in a transaction, two
// overlapping calls of one courier waited on each other's row lock for several network round trips.
// order_id is kept only when the order is assigned to this courier. False when there is no such courier.
export async function recordPings(
  db: Db,
  courierId: string,
  pings: PingsRequest["pings"],
  latest: { lat: number; lng: number },
): Promise<boolean> {
  const res = await db.query(
    `WITH c AS (
       UPDATE couriers SET current_lat = $2, current_lng = $3, last_ping_at = now() WHERE user_id = $1
       RETURNING user_id, branch_id
     ), stored AS (
       INSERT INTO courier_pings (courier_id, branch_id, order_id, lat, lng, accuracy, battery, client_ts)
       SELECT c.user_id, c.branch_id, o.id, p.lat, p.lng, p.accuracy, p.battery, p.client_ts
       FROM c
       CROSS JOIN unnest($4::float8[], $5::float8[], $6::float8[], $7::int[], $8::uuid[], $9::timestamptz[])
         AS p(lat, lng, accuracy, battery, order_id, client_ts)
       LEFT JOIN orders o ON o.id = p.order_id AND o.assigned_courier_id = c.user_id
     )
     SELECT 1 FROM c`,
    [
      courierId,
      latest.lat,
      latest.lng,
      pings.map((p) => p.lat),
      pings.map((p) => p.lng),
      pings.map((p) => p.accuracy),
      pings.map((p) => p.battery ?? null),
      pings.map((p) => p.order_id ?? null),
      pings.map((p) => p.client_ts),
    ],
  );
  return res.rowCount === 1;
}
