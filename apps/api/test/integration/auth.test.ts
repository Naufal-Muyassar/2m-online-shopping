import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { LoginResponse } from "@2m/shared";
import { createApp } from "../../src/app";
import { pool } from "../../src/shared/db";
import { closeRedis } from "../../src/shared/redis";

let base: string;
let close: () => void;

const post = (path: string, body: unknown) =>
  fetch(`${base}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const digits = () => String(Math.floor(Math.random() * 1e8)).padStart(8, "0");

beforeAll(() => {
  const server = createApp().listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
  close = () => server.close();
});

afterAll(async () => {
  close();
  await closeRedis();
  await pool.end();
});

describe("signing in", () => {
  const password = "rahasia123";

  it("finds the account however the phone or email is typed", async () => {
    const tail = `12${digits()}`;
    const email = `uji-${tail}@contoh.id`;
    const created = await post("/auth/register", { name: "Uji Masuk", phone: `+628${tail}`, email: `Uji-${tail}@Contoh.id`, password });
    expect(created.status).toBe(201);
    const { user } = (await created.json()) as LoginResponse;
    expect(user.phone).toBe(`08${tail}`);

    const typed = [`08${tail}`, ` 08${tail} `, `+628${tail}`, `628${tail}`, `08${tail.slice(0, 2)}-${tail.slice(2, 6)}-${tail.slice(6)}`, email, ` ${email.toUpperCase()} `];
    for (const identifier of typed) {
      const res = await post("/auth/login", { identifier, password });
      expect(res.status, identifier).toBe(200);
      expect(((await res.json()) as LoginResponse).user.id).toBe(user.id);
    }
  });

  it("still checks the password exactly as typed", async () => {
    const phone = `0812${digits()}`;
    expect((await post("/auth/register", { name: "Uji Sandi", phone, password })).status).toBe(201);
    for (const wrong of [`${password} `, password.toUpperCase()]) {
      expect((await post("/auth/login", { identifier: phone, password: wrong })).status).toBe(401);
    }
  });

  it("refuses a second account on the same number in another format", async () => {
    const tail = `12${digits()}`;
    expect((await post("/auth/register", { name: "Pertama", phone: `08${tail}`, password })).status).toBe(201);
    const second = await post("/auth/register", { name: "Kedua", phone: `+628${tail}`, password });
    expect(second.status).toBe(409);
    expect(await second.json()).toMatchObject({ error: { code: "ACCOUNT_EXISTS" } });
  });

  it("rejects an empty identifier before touching the database", async () => {
    expect((await post("/auth/login", { identifier: "   ", password })).status).toBe(400);
  });
});
