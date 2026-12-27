import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import jwt from "jsonwebtoken";
import {
  PROMO_BANNERS_MAX,
  PROMO_BANNERS_SHOWN,
  type AdminProduct,
  type AdminPromoBanner,
  type AdminPromoPhoto,
  type AdminPromoResponse,
  type HomePromoResponse,
  type ProductDetail,
  type ProductsResponse,
  type PromoBannerInput,
  type PromoImageUploadResponse,
} from "@2m/shared";
import { createApp } from "../../src/app";
import { env } from "../../src/config/env";
import { pool } from "../../src/shared/db";
import { closeRedis } from "../../src/shared/redis";
import { createFixture, giveStock, insertOrder, type Fixture } from "../../src/modules/orders/test-fixtures";

let fx: Fixture;
let other: Fixture;
let base: string;
let close: () => void;

const bearer = (sub: string, role: string, branchId: string | null) => ({
  Authorization: `Bearer ${jwt.sign({ sub, role, branch_id: branchId }, env.JWT_ACCESS_SECRET)}`,
  "Content-Type": "application/json",
});
const adminOf = (f: Fixture) => bearer(f.users.branch_admin, "branch_admin", f.branchId);
const call = (path: string, method = "GET", body?: unknown, headers: Record<string, string> = adminOf(fx)) =>
  fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
const json = async <T>(res: Response | Promise<Response>): Promise<T> => (await (await res).json()) as T;
const errorCode = async (res: Response) => (await json<{ error: { code: string } }>(res)).error.code;
const shop = (f: Fixture = fx) => json<HomePromoResponse>(fetch(`${base}/branches/${f.branchId}/promo`));

const frame = { fit: "cover", x: 50, y: 50, zoom: 1 } as const;
const banner = (over: Partial<PromoBannerInput> = {}): PromoBannerInput => ({
  is_active: true,
  starts_on: null,
  ends_on: null,
  layout: "split",
  badge: "",
  title: "Promo akhir tahun",
  body: "",
  cta_label: "Lihat promo",
  link_type: "products",
  link_value: null,
  image_key: null,
  phone_image_key: null,
  style: { background: "logo", text_color: "auto", text_x: "left", text_y: "middle", title_size: "m", shade: 40, desktop: frame, phone: frame },
  ...over,
});
const create = async (over: Partial<PromoBannerInput> = {}) => {
  const res = await call("/admin/promo/banners", "POST", banner(over));
  expect(res.status).toBe(201);
  return json<AdminPromoBanner>(res);
};
const clearBanners = () => pool.query("DELETE FROM promo_banners WHERE branch_id = $1", [fx.branchId]);

async function addProduct(f: Fixture, price = 10_000, stock = 10): Promise<string> {
  const tag = randomUUID().slice(0, 8);
  const id = (
    await pool.query(`INSERT INTO products (sku, name, unit, category, weight_kg) VALUES ($1, $2, 'pcs', $3, 1) RETURNING id`, [
      `T-${tag}`,
      `Produk ${tag}`,
      `promo-${f.branchId.slice(0, 8)}`,
    ])
  ).rows[0].id as string;
  await pool.query(`INSERT INTO branch_products (branch_id, product_id, price) VALUES ($1, $2, $3)`, [f.branchId, id, price]);
  await giveStock(pool, f.branchId, id, stock);
  return id;
}

const jakartaDay = (offset: number) =>
  new Date(Date.now() + 7 * 3_600_000 + offset * 86_400_000).toISOString().slice(0, 10);

async function upload(type: "image/jpeg" | "image/png" = "image/png"): Promise<PromoImageUploadResponse> {
  const target = await json<PromoImageUploadResponse>(call("/admin/promo/image-upload-url", "POST", { content_type: type }));
  const put = await fetch(target.upload_url, { method: "PUT", headers: { "Content-Type": type }, body: Buffer.from("not really a photo") });
  expect(put.status).toBe(200);
  return target;
}

beforeAll(async () => {
  fx = await createFixture(pool);
  other = await createFixture(pool);
  const server = createApp().listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
  close = () => server.close();
});

afterAll(async () => {
  close();
  await pool.end();
  await closeRedis();
});

describe("banners", () => {
  it("shows only banners that are on and in their dates, in the admin's order", async () => {
    await clearBanners();
    const first = await create({ title: "Satu", starts_on: jakartaDay(0), ends_on: jakartaDay(0) });
    const second = await create({ title: "Dua" });
    await create({ title: "Nanti", starts_on: jakartaDay(1) });
    await create({ title: "Lewat", ends_on: jakartaDay(-1) });
    await create({ title: "Mati", is_active: false });
    expect((await shop()).banners.map((b) => b.title)).toEqual(["Satu", "Dua"]);

    const list = (await json<AdminPromoResponse>(call("/admin/promo"))).banners;
    expect(list).toHaveLength(5);
    const ids = [second.id, first.id, ...list.slice(2).map((b) => b.id)];
    expect((await call("/admin/promo/banners/order", "PUT", { ids })).status).toBe(200);
    expect((await shop()).banners.map((b) => b.title)).toEqual(["Dua", "Satu"]);

    const stale = await call("/admin/promo/banners/order", "PUT", { ids: ids.slice(1) });
    expect([stale.status, await errorCode(stale)]).toEqual([409, "BANNER_LIST_CHANGED"]);
  });

  it("caps what a branch saves and what the shop shows", async () => {
    await clearBanners();
    for (let i = 0; i < PROMO_BANNERS_MAX; i++) await create({ title: `B${i}` });
    const extra = await call("/admin/promo/banners", "POST", banner());
    expect([extra.status, await errorCode(extra)]).toEqual([409, "BANNER_LIMIT_REACHED"]);
    expect((await shop()).banners).toHaveLength(PROMO_BANNERS_SHOWN);
  });

  it("keeps a branch's banners out of reach of another branch and of customers", async () => {
    await clearBanners();
    const mine = await create();
    const them = adminOf(other);
    expect((await call(`/admin/promo/banners/${mine.id}`, "PUT", banner({ title: "Dibajak" }), them)).status).toBe(404);
    expect((await call(`/admin/promo/banners/${mine.id}`, "DELETE", undefined, them)).status).toBe(404);
    expect((await json<AdminPromoResponse>(call("/admin/promo", "GET", undefined, them))).banners).toEqual([]);
    const customer = bearer(fx.users.customer, "customer", null);
    expect((await call("/admin/promo", "GET", undefined, customer)).status).toBe(403);
    expect((await call("/admin/promo/banners", "POST", banner(), customer)).status).toBe(403);
    expect((await shop()).banners.map((b) => b.title)).toEqual(["Promo akhir tahun"]);

    const asSuper = bearer(fx.users.super_admin, "super_admin", null);
    const edited = await call(`/admin/promo/banners/${mine.id}`, "PUT", { ...banner({ title: "Dari pusat" }), branch_id: fx.branchId }, asSuper);
    expect(edited.status).toBe(200);
    expect((await call(`/admin/promo/banners/${mine.id}?branch_id=${fx.branchId}`, "DELETE", undefined, asSuper)).status).toBe(204);
  });

  it("refuses banners that cannot be shown properly", async () => {
    const status = async (over: Partial<PromoBannerInput>) => (await call("/admin/promo/banners", "POST", banner(over))).status;
    expect(await status({ layout: "photo" })).toBe(400);
    expect(await status({ starts_on: "2026-12-31", ends_on: "2026-12-01" })).toBe(400);
    expect(await status({ starts_on: "2026-02-31" })).toBe(400);
    expect(await status({ link_type: "category" })).toBe(400);
    expect(await status({ link_type: "product", link_value: "bukan-uuid" })).toBe(400);
    expect(await status({ link_type: "product", link_value: randomUUID() })).toBe(404);
    expect(await status({ style: { ...banner().style, background: "url(x)" } })).toBe(400);
    expect(await status({ image_key: `promo/${randomUUID()}.jpg` })).toBe(422);
    expect(await status({ image_key: `refunds/${randomUUID()}.jpg` })).toBe(400);
  });

  it("serves the uploaded photo with its own type and accepts it on a banner", async () => {
    const photo = await upload();
    const served = await fetch(`${base.replace("/api/v1", "")}${photo.url}`);
    expect([served.status, served.headers.get("content-type")]).toEqual([200, "image/png"]);
    expect(await create({ layout: "poster", image_key: photo.key })).toMatchObject({ image_url: photo.url, phone_image_url: null });
  });

  it("opens the product list when the product a banner points at is no longer sold", async () => {
    await clearBanners();
    const id = await addProduct(fx);
    await create({ link_type: "product", link_value: id });
    expect((await shop()).banners[0]).toMatchObject({ link_type: "product", link_value: id });
    await pool.query("UPDATE branch_products SET is_active = false WHERE product_id = $1", [id]);
    expect((await shop()).banners[0]).toMatchObject({ link_type: "products", link_value: null });
  });
});

describe("discount price", () => {
  it("shows the old price only while it is above the price, and drops it when the price catches up", async () => {
    const id = await addProduct(fx, 12_000);
    const patch = (body: object) => call(`/admin/products/${id}`, "PATCH", body);
    const low = await patch({ compare_at_price: 12_000 });
    expect([low.status, await errorCode(low)]).toEqual([422, "COMPARE_PRICE_TOO_LOW"]);
    expect(await json<AdminProduct>(patch({ price: 9_000, compare_at_price: 12_000 }))).toMatchObject({ price: 9_000, compare_at_price: 12_000 });

    const detail = () => json<ProductDetail>(fetch(`${base}/branches/${fx.branchId}/products/${id}`));
    expect(await detail()).toMatchObject({ price: 9_000, compare_at_price: 12_000 });
    const discounted = await json<ProductsResponse>(fetch(`${base}/branches/${fx.branchId}/products?discounted=true`));
    expect(discounted.products.map((p) => p.id)).toEqual([id]);

    expect(await json<AdminProduct>(patch({ price: 12_500 }))).toMatchObject({ price: 12_500, compare_at_price: null });
    expect(await detail()).toMatchObject({ compare_at_price: null });
  });
});

describe("product column", () => {
  it("ranks best sellers by delivered orders and leaves out sold-out products", async () => {
    // A branch of its own: the ranking is cached per branch for some minutes.
    const branch = await createFixture(pool);
    const [often, bulk, soldOut] = [await addProduct(branch), await addProduct(branch), await addProduct(branch, 10_000, 0)];
    const order = async (productId: string, qty: number, status: "DELIVERED" | "CANCELLED" = "DELIVERED") => {
      const id = await insertOrder(pool, branch, status);
      await pool.query(
        `INSERT INTO order_items (order_id, branch_id, product_id, sku, name, qty, unit_price, weight_kg) VALUES ($1, $2, $3, 'x', 'x', $4, 1, 1)`,
        [id, branch.branchId, productId, qty],
      );
    };
    await order(often, 1);
    await order(often, 1);
    await order(bulk, 50);
    await order(bulk, 50, "CANCELLED");
    await order(soldOut, 1);
    const { shelf } = await shop(branch);
    expect(shelf).toMatchObject({ title: "Terlaris", source: "best_seller" });
    expect(shelf!.products.map((p) => p.id)).toEqual([often, bulk]);
  });

  it("shows hand-picked products in order, each with its own photo setup", async () => {
    const [a, b] = [await addProduct(fx), await addProduct(fx)];
    const theirs = await addProduct(other);
    const shelf = { is_active: true, title: "Pilihan toko", source: "manual", product_ids: [b, a] };
    expect((await call("/admin/promo/shelf", "PUT", { ...shelf, product_ids: [a, theirs] })).status).toBe(404);
    expect((await call("/admin/promo/shelf", "PUT", shelf)).status).toBe(200);

    const photo = await upload("image/jpeg");
    const look = { image_key: photo.key, background: "#ffcc00", frame: { fit: "contain", x: 20, y: 80, zoom: 0.8 } };
    expect(await json<AdminPromoPhoto>(call(`/admin/promo/products/${a}/photo`, "PUT", look))).toMatchObject({ product_id: a, image_url: photo.url });
    expect((await call(`/admin/promo/products/${theirs}/photo`, "PUT", look)).status).toBe(404);

    const live = (await shop()).shelf!;
    expect(live.products.map((p) => p.id)).toEqual([b, a]);
    expect(live.products.map((p) => p.photo)).toEqual([null, { image_url: photo.url, background: look.background, frame: look.frame }]);

    expect((await call(`/admin/promo/products/${a}/photo`, "DELETE")).status).toBe(204);
    expect((await shop()).shelf!.products[1]!.photo).toBeNull();
    await call("/admin/promo/shelf", "PUT", { ...shelf, is_active: false });
    expect((await shop()).shelf).toBeNull();
  });
});
