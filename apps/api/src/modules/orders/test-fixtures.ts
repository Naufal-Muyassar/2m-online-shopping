import type { CreateOrderRequest, CreatedOrder } from "@2m/shared";
import { createOrder } from "./customer";
import { reconcilePayments } from "../payments/service";
import { processBatch } from "../events/service";
import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import type { OrderStatus, Role } from "@2m/shared";
import type { Tx } from "../../shared/db";

export interface Fixture {
  branchId: string;
  addressId: string;
  courierId: string;
  users: Record<Role, string>;
}

type Db = Pool | Tx;

export async function createFixture(db: Db): Promise<Fixture> {
  const tag = randomUUID().slice(0, 8);
  const branchId = (
    await db.query(
      `INSERT INTO branches (name, lat, lng, service_radius_m) VALUES ($1, -6.2, 106.8, 5000) RETURNING id`,
      [`test-${tag}`],
    )
  ).rows[0].id as string;
  const partnerId = (
    await db.query(`INSERT INTO courier_partners (name, fee_per_drop) VALUES ($1, 0) RETURNING id`, [`test-${tag}`])
  ).rows[0].id as string;

  const users = {} as Record<Role, string>;
  for (const role of ["customer", "courier", "branch_admin", "super_admin"] as const) {
    users[role] = (
      await db.query(
        `INSERT INTO users (role, name, phone, password_hash, branch_id) VALUES ($1::user_role, $2, $3, 'x', $4) RETURNING id`,
        [role, `${role}-${tag}`, `t-${role}-${tag}`, role === "customer" || role === "super_admin" ? null : branchId],
      )
    ).rows[0].id;
  }
  await db.query(`INSERT INTO couriers (user_id, partner_id, branch_id, status) VALUES ($1,$2,$3,'IDLE')`, [
    users.courier,
    partnerId,
    branchId,
  ]);
  const addressId = (
    await db.query(
      `INSERT INTO addresses (user_id, label, lat, lng, street, receiver_name, receiver_phone)
       VALUES ($1, 'test', -6.2, 106.8, 'test street', 'test', '0')
       RETURNING id`,
      [users.customer],
    )
  ).rows[0].id as string;
  return { branchId, addressId, courierId: users.courier, users };
}

export async function giveStock(db: Db, branchId: string, productId: string, qty: number): Promise<void> {
  await db.query(
    `INSERT INTO stock_snapshots (branch_id, product_id, qty) VALUES ($1, $2, $3)
     ON CONFLICT (branch_id, product_id) DO UPDATE SET qty = EXCLUDED.qty, updated_at = now()`,
    [branchId, productId, qty],
  );
}

export async function insertOrder(db: Db, fx: Fixture, status: OrderStatus): Promise<string> {
  const assigned = status === "PICKING" || status === "ON_DELIVERY";
  const id = (
    await db.query(
      `INSERT INTO orders (code, branch_id, customer_id, address_id, status, subtotal, grand_total, assigned_courier_id)
       VALUES ($1, $2, $3, $4, $5::order_status, 10000, 10000, $6) RETURNING id`,
      [`T-${randomUUID()}`, fx.branchId, fx.users.customer, fx.addressId, status, assigned ? fx.courierId : null],
    )
  ).rows[0].id as string;
  if (status === "ON_DELIVERY") {
    await db.query(
      `INSERT INTO proof_of_delivery (order_id, branch_id, photo_key, lat, lng) VALUES ($1, $2, 'test.jpg', -6.2, 106.8)`,
      [id, fx.branchId],
    );
  }
  return id;
}

// The photo a courier takes at the shop, without going through storage.
export async function givePickupProof(db: Db, fx: Fixture, orderId: string): Promise<void> {
  await db.query(
    `INSERT INTO proof_of_pickup (order_id, branch_id, courier_id, photo_key, lat, lng)
     VALUES ($1::uuid, $2, $3, 'pickups/' || $1::text || '/test.jpg', -6.2, 106.8)`,
    [orderId, fx.branchId, fx.courierId],
  );
}

// reconcilePayments() takes only the oldest batch of the whole table, and a database that has seen earlier test runs
// holds unpaid orders whose fake invoices are gone, so they stay in that batch for good. This puts the given orders in
// front of them for one run, then makes them recent again so they never pile up at the head themselves.
export async function reconcileFirst(db: Db, orderIds: string[]): Promise<void> {
  await db.query(`UPDATE orders SET created_at = '2000-01-01' WHERE id = ANY($1)`, [orderIds]);
  try {
    await reconcilePayments();
  } finally {
    await db.query(`UPDATE orders SET created_at = now() WHERE id = ANY($1)`, [orderIds]);
  }
}

// Runs the outbox until every event of this order has been handled. Test files run in parallel on one outbox, so the
// events may be in the hands of another file: an empty batch here does not mean that they were handled. Those rows stay
// PENDING until the other file commits, so waiting for them is safe. Register the handlers first (import the worker).
export async function handleEventsOf(db: Db, orderId: string): Promise<void> {
  const deadline = Date.now() + 15_000;
  for (;;) {
    await processBatch();
    const open = await db.query(`SELECT 1 FROM outbox_events WHERE aggregate_id = $1 AND status = 'PENDING' LIMIT 1`, [orderId]);
    if (open.rowCount === 0) return;
    if (Date.now() > deadline) throw new Error(`events of order ${orderId} are still pending`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

// One checkout intent with a fresh Idempotency-Key, answering the created order like the HTTP route does.
export async function placeOrder(userId: string, req: CreateOrderRequest): Promise<CreatedOrder> {
  return (await createOrder(userId, req, randomUUID())).order;
}
