import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import jwt from "jsonwebtoken";
import {
  cartSchema,
  catalogProductSchema,
  productDetailSchema,
  productGroupSchema,
  productGroupsResponseSchema,
  productsResponseSchema,
} from "@2m/shared";
import { createApp } from "../../src/app";
import { env } from "../../src/config/env";
import { pool } from "../../src/shared/db";
import { closeRedis } from "../../src/shared/redis";
import { createFixture, giveStock, type Fixture } from "../../src/modules/orders/test-fixtures";

let fx: Fixture;
let base: string;
let close: () => void;
const tag = randomUUID().slice(0, 8);

const call = (path: string, who: "super" | "admin" | "customer" | null = null, method = "GET", body?: unknown) => {
  const auth = who && {
    super: { sub: fx.users.super_admin, role: "super_admin", branch_id: null },
    admin: { sub: fx.users.branch_admin, role: "branch_admin", branch_id: fx.branchId },
    customer: { sub: fx.users.customer, role: "customer", branch_id: null },
  }[who];
  return fetch(`${base}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(auth ? { Authorization: `Bearer ${jwt.sign(auth, env.JWT_ACCESS_SECRET)}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
};
const errorOf = async (res: Response) => [res.status, ((await res.json()) as { error: { code: string } }).error.code];

async function newGroup(name: string) {
  const res = await call("/admin/catalog/groups", "super", "POST", { name: `${name} ${tag}` });
  expect(res.status).toBe(201);
  return productGroupSchema.parse(await res.json());
}

// Creates the SKU through the super_admin catalogue, then lists it in the fixture branch.
async function newSku(key: string, fields: Record<string, unknown> = {}, active = true) {
  const res = await call("/admin/catalog", "super", "POST", {
    sku: `VR-${tag}-${key}`,
    name: `Gula ${tag} ${key}`,
    unit: "pak",
    category: "bumbu",
    weight_kg: 1,
    ...fields,
  });
  expect(res.status).toBe(201);
  const product = catalogProductSchema.parse(await res.json());
  await pool.query("INSERT INTO branch_products (branch_id, product_id, price, is_active) VALUES ($1, $2, 9000, $3)", [
    fx.branchId,
    product.id,
    active,
  ]);
  await giveStock(pool, fx.branchId, product.id, 10);
  return product;
}

beforeAll(async () => {
  fx = await createFixture(pool);
  await pool.query(
    `INSERT INTO branch_pricing_config (branch_id, base_fee, per_km, free_km, weight_threshold_kg, surcharge_per_kg, fee_min, fee_max, min_order)
     VALUES ($1, 5000, 2000, 1, 20, 500, 0, 30000, 1000)`,
    [fx.branchId],
  );
  await pool.query(
    `INSERT INTO branch_limits (branch_id, max_qty_per_sku_default, max_order_weight_kg, heavy_order_threshold_kg) VALUES ($1, 20, 80, 40)`,
    [fx.branchId],
  );
  const server = createApp().listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
  close = () => server.close();
});

afterAll(async () => {
  close();
  await pool.end();
  await closeRedis();
});

describe("product variants", () => {
  it("shows the sizes this branch sells, in order, and counts only those", async () => {
    const group = await newGroup("Gula");
    const kilo = await newSku("1kg", { group_id: group.id, variant_label: "1 kg", variant_sort: 2 });
    const half = await newSku("500", { group_id: group.id, variant_label: "½ kg", variant_sort: 1, is_ecer: true, weight_kg: 0.51 });
    await newSku("5kg", { group_id: group.id, variant_label: "5 kg", variant_sort: 3 }, false);
    const alone = await newSku("lepas");

    const detail = productDetailSchema.parse(await (await call(`/branches/${fx.branchId}/products/${kilo.id}`)).json());
    expect(detail.variant_count).toBe(2);
    expect(detail.variants.map((v) => [v.id, v.variant_label, v.is_ecer, v.stock_status])).toEqual([
      [half.id, "½ kg", true, "available"],
      [kilo.id, "1 kg", false, "available"],
    ]);

    const single = productDetailSchema.parse(await (await call(`/branches/${fx.branchId}/products/${alone.id}`)).json());
    expect(single).toMatchObject({ group_id: null, variant_label: null, variant_count: 1, variants: [] });

    const list = productsResponseSchema.parse(await (await call(`/branches/${fx.branchId}/products?q=${tag}`)).json());
    expect(list.products.find((p) => p.id === half.id)).toMatchObject({ variant_count: 2, is_ecer: true });

    // Weight (and so delivery pricing) follows the SKU that was bought.
    const added = await call("/cart/items", "customer", "POST", { branch_id: fx.branchId, product_id: half.id, qty: 2 });
    const cart = cartSchema.parse(await added.json());
    expect(cart.items[0]).toMatchObject({ is_ecer: true, qty: 2, category: list.products.find((p) => p.id === half.id)?.category, image_url: null });
    expect(cart.total_weight_kg).toBe(1.02);

    // The cart row shows the same cover photo as the catalogue.
    await pool.query("UPDATE products SET images = ARRAY['catalog/cover.jpg', 'catalog/back.jpg'] WHERE id = $1", [half.id]);
    const withPhoto = cartSchema.parse(await (await call(`/cart?branch_id=${fx.branchId}`, "customer")).json());
    expect(withPhoto.items[0]?.image_url).toBe("/api/v1/catalog-images/cover.jpg");
  });

  it("keeps one label per group and one category per group", async () => {
    const group = await newGroup("Kategori");
    const first = await newSku("k1", { group_id: group.id, variant_label: "Besar" });
    const other = await newSku("k2", { category: "beras" });
    const patch = (id: string, body: unknown) => call(`/admin/catalog/${id}`, "super", "PATCH", body);

    expect(await errorOf(await patch(other.id, { group_id: group.id, variant_label: "Kecil" }))).toEqual([
      409,
      "VARIANT_CATEGORY_MISMATCH",
    ]);
    expect(await errorOf(await patch(other.id, { group_id: group.id, variant_label: "besar", category: "bumbu" }))).toEqual([
      409,
      "VARIANT_LABEL_TAKEN",
    ]);
    expect(await errorOf(await patch(other.id, { group_id: group.id }))).toEqual([422, "VARIANT_LABEL_REQUIRED"]);
    expect(await errorOf(await patch(other.id, { variant_label: "Tanpa grup" }))).toEqual([422, "VARIANT_LABEL_REQUIRED"]);
    expect(await errorOf(await patch(other.id, { group_id: randomUUID(), variant_label: "x" }))).toEqual([
      404,
      "GROUP_NOT_FOUND",
    ]);

    expect((await patch(other.id, { group_id: group.id, variant_label: "Kecil", category: "bumbu" })).status).toBe(200);
    // With a sibling, the category cannot drift away.
    expect(await errorOf(await patch(first.id, { category: "beras" }))).toEqual([409, "VARIANT_CATEGORY_MISMATCH"]);
    // Leaving the group drops the label with it.
    const left = catalogProductSchema.parse(await (await patch(other.id, { group_id: null })).json());
    expect(left).toMatchObject({ group_id: null, variant_label: null });
  });

  it("creates, renames and deletes only empty groups, for super_admin only", async () => {
    const group = await newGroup("Kelola");
    expect(await errorOf(await call("/admin/catalog/groups", "super", "POST", { name: group.name }))).toEqual([
      409,
      "GROUP_NAME_TAKEN",
    ]);
    const path = `/admin/catalog/groups/${group.id}`;
    for (const [method, url] of [
      ["GET", "/admin/catalog/groups"],
      ["POST", "/admin/catalog/groups"],
      ["PATCH", path],
      ["DELETE", path],
    ] as const) {
      const body = method === "GET" || method === "DELETE" ? undefined : { name: "x" };
      expect((await call(url, "admin", method, body)).status).toBe(403);
    }

    const renamed = await call(path, "super", "PATCH", { name: `Ganti ${tag}` });
    expect(productGroupSchema.parse(await renamed.json()).name).toBe(`Ganti ${tag}`);

    const sku = await newSku("isi", { group_id: group.id, variant_label: "1 kg" });
    const list = productGroupsResponseSchema.parse(await (await call("/admin/catalog/groups", "super")).json());
    expect(list.groups.find((g) => g.id === group.id)).toMatchObject({ product_count: 1, category: "bumbu" });
    expect(await errorOf(await call(path, "super", "DELETE"))).toEqual([409, "GROUP_NOT_EMPTY"]);

    await call(`/admin/catalog/${sku.id}`, "super", "PATCH", { group_id: null });
    expect((await call(path, "super", "DELETE")).status).toBe(204);
    expect(await errorOf(await call(path, "super", "DELETE"))).toEqual([404, "GROUP_NOT_FOUND"]);
  });

  it("is guarded by the database too, with row level security on", async () => {
    const insert = (label: string | null) =>
      pool.query(
        "INSERT INTO products (sku, name, unit, category, weight_kg, variant_label) VALUES ($1, 'x', 'x', 'x', 1, $2)",
        [`VR-${tag}-db`, label],
      );
    await expect(insert("1 kg")).rejects.toMatchObject({ constraint: "products_variant_label_with_group" });
    const rls = await pool.query("SELECT relrowsecurity FROM pg_class WHERE relname = 'product_groups'");
    expect(rls.rows[0]).toEqual({ relrowsecurity: true });
  });
});
