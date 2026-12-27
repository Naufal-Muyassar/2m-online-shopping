import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import jwt from "jsonwebtoken";
import type { CustomerOrderDetail, OrderProofsResponse, ProofUploadUrlResponse } from "@2m/shared";
import { createApp } from "../../src/app";
import { env } from "../../src/config/env";
import { pool } from "../../src/shared/db";
import { closeRedis } from "../../src/shared/redis";
import { createFixture, insertOrder, type Fixture } from "../../src/modules/orders/test-fixtures";

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9]);
// The fixture's shop and address share one point; 0.001 degree of latitude is about 111 m.
const AT = { lat: -6.2, lng: 106.8 };

let base: string;
let close: () => void;

const bearer = (sub: string, role: string, branchId: string | null) => ({
  Authorization: `Bearer ${jwt.sign({ sub, role, branch_id: branchId }, env.JWT_ACCESS_SECRET)}`,
  "Content-Type": "application/json",
});
const asCourier = (fx: Fixture) => bearer(fx.courierId, "courier", fx.branchId);
const asAdmin = (fx: Fixture) => bearer(fx.users.branch_admin, "branch_admin", fx.branchId);
const asCustomer = (fx: Fixture) => bearer(fx.users.customer, "customer", null);

async function call<T = { error?: { code: string } }>(headers: Record<string, string>, method: string, path: string, body?: unknown) {
  const res = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as T };
}

const gps = () => ({ ...AT, accuracy: 5, client_ts: new Date().toISOString(), idempotency_key: randomUUID() });
const depart = (fx: Fixture, orderId: string) =>
  call(asCourier(fx), "POST", `/courier/orders/${orderId}/status`, { to: "ON_DELIVERY", ...gps() });

async function upload(fx: Fixture, orderId: string, kind: "pickup-proof" | "proof"): Promise<string> {
  const { status, body } = await call<ProofUploadUrlResponse>(asCourier(fx), "POST", `/courier/orders/${orderId}/${kind}/upload-url`);
  expect(status).toBe(200);
  const put = await fetch(body.upload_url, { method: "PUT", body: JPEG, headers: { "Content-Type": "image/jpeg" } });
  expect(put.ok).toBe(true);
  return body.photo_key;
}

const register = (fx: Fixture, orderId: string, photo_key: string, at = AT) =>
  call(asCourier(fx), "POST", `/courier/orders/${orderId}/pickup-proof`, { photo_key, ...at });

const statusOf = async (orderId: string) =>
  (await pool.query(`SELECT status FROM orders WHERE id = $1`, [orderId])).rows[0].status as string;

// A courier holding an order that is being picked.
async function picking(): Promise<{ fx: Fixture; orderId: string }> {
  const fx = await createFixture(pool);
  await pool.query(`UPDATE couriers SET status = 'DELIVERING' WHERE user_id = $1`, [fx.courierId]);
  return { fx, orderId: await insertOrder(pool, fx, "PICKING") };
}

beforeAll(() => {
  const server = createApp().listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
  close = () => server.close();
});

afterAll(async () => {
  close();
  await pool.end();
  await closeRedis();
});

describe("leaving the shop", () => {
  it("needs the photo, and works once it is registered", async () => {
    const { fx, orderId } = await picking();
    expect(await depart(fx, orderId)).toMatchObject({ status: 409, body: { error: { code: "PICKUP_PROOF_REQUIRED" } } });
    expect(await statusOf(orderId)).toBe("PICKING");

    expect((await register(fx, orderId, await upload(fx, orderId, "pickup-proof"))).status).toBe(200);
    expect((await depart(fx, orderId)).status).toBe(200);
    expect(await statusOf(orderId)).toBe("ON_DELIVERY");
  });

  it("does not count as the photo at the address", async () => {
    const { fx, orderId } = await picking();
    const key = await upload(fx, orderId, "pickup-proof");
    await register(fx, orderId, key);
    await depart(fx, orderId);

    const deliver = () => call(asCourier(fx), "POST", `/courier/orders/${orderId}/status`, { to: "DELIVERED", ...gps() });
    expect(await deliver()).toMatchObject({ status: 409, body: { error: { code: "PROOF_REQUIRED" } } });
    // Nor can the same file be handed in a second time as that photo.
    expect(await call(asCourier(fx), "POST", `/courier/orders/${orderId}/proof`, { photo_key: key, ...AT })).toMatchObject({
      status: 400,
      body: { error: { code: "VALIDATION_ERROR" } },
    });

    const atAddress = await upload(fx, orderId, "proof");
    expect((await call(asCourier(fx), "POST", `/courier/orders/${orderId}/proof`, { photo_key: atAddress, ...AT })).status).toBe(200);
    expect((await deliver()).status).toBe(200);
  });
});

describe("registering the photo", () => {
  it("refuses a photo that was never uploaded or belongs to another order", async () => {
    const { fx, orderId } = await picking();
    const { body } = await call<ProofUploadUrlResponse>(asCourier(fx), "POST", `/courier/orders/${orderId}/pickup-proof/upload-url`);
    expect(await register(fx, orderId, body.photo_key)).toMatchObject({ status: 400, body: { error: { code: "PROOF_NOT_UPLOADED" } } });

    const foreign = await picking();
    const foreignKey = await upload(foreign.fx, foreign.orderId, "pickup-proof");
    expect(await register(fx, orderId, foreignKey)).toMatchObject({ status: 400, body: { error: { code: "VALIDATION_ERROR" } } });
  });

  it("is only for the courier who holds the order", async () => {
    const { fx, orderId } = await picking();
    const key = await upload(fx, orderId, "pickup-proof");
    const stranger = await createFixture(pool);
    expect((await call(asCourier(stranger), "POST", `/courier/orders/${orderId}/pickup-proof/upload-url`)).status).toBe(404);
    expect((await register(stranger, orderId, key)).status).toBe(404);
    expect((await call(asCustomer(fx), "POST", `/courier/orders/${orderId}/pickup-proof/upload-url`)).status).toBe(403);
  });

  it("can be replaced while picking but not after departure", async () => {
    const { fx, orderId } = await picking();
    await register(fx, orderId, await upload(fx, orderId, "pickup-proof"));
    const second = await upload(fx, orderId, "pickup-proof");
    const third = await upload(fx, orderId, "pickup-proof");
    expect((await register(fx, orderId, second)).status).toBe(200);
    await depart(fx, orderId);

    expect(await register(fx, orderId, third)).toMatchObject({ status: 409, body: { error: { code: "INVALID_STATE" } } });
    expect((await call(asCourier(fx), "POST", `/courier/orders/${orderId}/pickup-proof/upload-url`)).status).toBe(409);
    const rows = await pool.query(`SELECT photo_key FROM proof_of_pickup WHERE order_id = $1`, [orderId]);
    expect(rows.rows).toEqual([{ photo_key: second }]);
  });

  it("is dropped when the order is released, also for a registration that arrives late", async () => {
    const { fx, orderId } = await picking();
    const key = await upload(fx, orderId, "pickup-proof");
    await register(fx, orderId, key);
    expect((await call(asCourier(fx), "POST", `/courier/orders/${orderId}/release`, { reason: "Ban bocor" })).status).toBe(200);
    expect((await register(fx, orderId, key)).status).toBe(404);
    expect((await pool.query(`SELECT 1 FROM proof_of_pickup WHERE order_id = $1`, [orderId])).rowCount).toBe(0);

    // The same courier takes it again: the old photo does not let them leave.
    expect((await call(asCourier(fx), "POST", `/courier/jobs/${orderId}/claim`, gps())).status).toBe(200);
    expect(await depart(fx, orderId)).toMatchObject({ status: 409, body: { error: { code: "PICKUP_PROOF_REQUIRED" } } });
  });
});

describe("seeing the photos", () => {
  it("shows the customer the pickup photo once the courier has left", async () => {
    const { fx, orderId } = await picking();
    await register(fx, orderId, await upload(fx, orderId, "pickup-proof"));
    const detail = async () => (await call<CustomerOrderDetail>(asCustomer(fx), "GET", `/orders/${orderId}`)).body;
    expect((await detail()).pickup_proof).toBeNull();

    await depart(fx, orderId);
    const after = await detail();
    expect(after.proof).toBeNull();
    expect(Object.keys(after.pickup_proof ?? {}).sort()).toEqual(["photo_url", "taken_at"]);
    expect((await fetch(after.pickup_proof!.photo_url)).status).toBe(200);
    // The page polls: the same URL keeps the browser from downloading the photo every time.
    expect((await detail()).pickup_proof!.photo_url).toBe(after.pickup_proof!.photo_url);

    const stranger = await createFixture(pool);
    expect((await call(asCustomer(stranger), "GET", `/orders/${orderId}`)).status).toBe(404);
  });

  it("shows the branch admin both photos, with who took them and how far off", async () => {
    const { fx, orderId } = await picking();
    const proofs = (headers: Record<string, string>, query = "") =>
      call<OrderProofsResponse>(headers, "GET", `/admin/orders/${orderId}/proofs${query}`);
    expect(await proofs(asAdmin(fx))).toEqual({ status: 200, body: { pickup: null, delivery: null } });

    await register(fx, orderId, await upload(fx, orderId, "pickup-proof"), { lat: -6.201, lng: 106.8 });
    await depart(fx, orderId);
    const atAddress = await upload(fx, orderId, "proof");
    await call(asCourier(fx), "POST", `/courier/orders/${orderId}/proof`, { photo_key: atAddress, ...AT });

    const { body } = await proofs(asAdmin(fx));
    expect(body.pickup).toMatchObject({ distance_m: 111, courier_name: expect.stringContaining("courier-") });
    expect(body.delivery).toMatchObject({ distance_m: 0, courier_name: body.pickup!.courier_name });
    expect(body.pickup!.photo_url).toContain(`/pickups/${orderId}/`);
    expect(body.delivery!.photo_url).toContain(`/proofs/${orderId}/`);
    expect(Math.abs(Date.now() - Date.parse(body.pickup!.taken_at))).toBeLessThan(60_000);
    expect((await fetch(body.pickup!.photo_url)).status).toBe(200);

    const superAdmin = bearer(fx.users.super_admin, "super_admin", null);
    expect((await proofs(superAdmin, `?branch_id=${fx.branchId}`)).body.pickup).not.toBeNull();
  });

  it("hides them from other branches and other roles", async () => {
    const { fx, orderId } = await picking();
    const other = await createFixture(pool);
    const path = `/admin/orders/${orderId}/proofs`;
    expect((await call(asAdmin(other), "GET", path)).status).toBe(404);
    expect((await call(asCustomer(fx), "GET", path)).status).toBe(403);
    expect((await call(asCourier(fx), "GET", path)).status).toBe(403);
  });
});
