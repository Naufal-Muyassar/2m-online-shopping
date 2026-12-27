import type { Pool } from "pg";
import type { AdminPromoBanner, AdminPromoPhoto, PromoBanner, PromoBannerInput, PromoPhotoInput, PromoShelfSource } from "@2m/shared";
import type { Tx } from "../../shared/db";
import { promoImageUrl } from "../../shared/storage";
import { DISCOUNTED } from "../catalog/repo";

type Db = Pool | Tx;

const urlOf = (key: string | null): string | null => (key ? promoImageUrl(key) : null);

type BannerRow = Omit<PromoBanner, "image_url" | "phone_image_url"> & { image_key: string | null; phone_image_key: string | null };
type AdminBannerRow = Omit<AdminPromoBanner, "image_url" | "phone_image_url">;

const BANNER_COLUMNS = "b.id, b.layout, b.badge, b.title, b.body, b.cta_label, b.image_key, b.phone_image_key, b.style";
const ADMIN_COLUMNS = `${BANNER_COLUMNS}, b.link_type, b.link_value, b.is_active, b.starts_on::text AS starts_on, b.ends_on::text AS ends_on,
  CASE WHEN b.link_type = 'product' THEN (SELECT p.name FROM products p WHERE p.id = b.link_value::uuid) END AS link_product`;

const toAdminBanner = (r: AdminBannerRow): AdminPromoBanner => ({
  ...r,
  image_url: urlOf(r.image_key),
  phone_image_url: urlOf(r.phone_image_key),
});

// Banners live today. One that points at a product or category the branch stopped selling opens the product list.
export async function listLiveBanners(db: Db, branchId: string, limit: number): Promise<PromoBanner[]> {
  const res = await db.query<BannerRow>(
    `SELECT ${BANNER_COLUMNS},
            CASE WHEN t.ok THEN b.link_type ELSE 'products' END AS link_type,
            CASE WHEN t.ok THEN b.link_value END AS link_value
     FROM promo_banners b
     CROSS JOIN LATERAL (SELECT CASE b.link_type
       WHEN 'product' THEN EXISTS (
         SELECT 1 FROM branch_products bp WHERE bp.branch_id = b.branch_id AND bp.product_id = b.link_value::uuid AND bp.is_active)
       WHEN 'category' THEN EXISTS (
         SELECT 1 FROM branch_products bp JOIN products p ON p.id = bp.product_id
         WHERE bp.branch_id = b.branch_id AND bp.is_active AND p.category = b.link_value)
       ELSE true END AS ok) t
     WHERE b.branch_id = $1 AND b.is_active
       AND (b.starts_on IS NULL OR b.starts_on <= (now() AT TIME ZONE 'Asia/Jakarta')::date)
       AND (b.ends_on IS NULL OR b.ends_on >= (now() AT TIME ZONE 'Asia/Jakarta')::date)
     ORDER BY b.position, b.created_at
     LIMIT $2`,
    [branchId, limit],
  );
  return res.rows.map(({ image_key, phone_image_key, ...b }) => ({
    ...b,
    image_url: urlOf(image_key),
    phone_image_url: urlOf(phone_image_key),
  }));
}

export async function listBanners(db: Db, branchId: string): Promise<AdminPromoBanner[]> {
  const res = await db.query<AdminBannerRow>(
    `SELECT ${ADMIN_COLUMNS} FROM promo_banners b WHERE b.branch_id = $1 ORDER BY b.position, b.created_at`,
    [branchId],
  );
  return res.rows.map(toAdminBanner);
}

export async function getBanner(db: Db, branchId: string, id: string): Promise<AdminPromoBanner | null> {
  const res = await db.query<AdminBannerRow>(`SELECT ${ADMIN_COLUMNS} FROM promo_banners b WHERE b.branch_id = $1 AND b.id = $2`, [
    branchId,
    id,
  ]);
  return res.rows[0] ? toAdminBanner(res.rows[0]) : null;
}

// Adding, ordering and deleting banners of one branch wait for each other, so the limit and the order hold.
export async function lockBranch(tx: Tx, branchId: string): Promise<boolean> {
  return (await tx.query("SELECT 1 FROM branches WHERE id = $1 FOR NO KEY UPDATE", [branchId])).rowCount === 1;
}

const values = (b: PromoBannerInput): unknown[] => [
  b.is_active,
  b.starts_on,
  b.ends_on,
  b.layout,
  b.badge,
  b.title,
  b.body,
  b.cta_label,
  b.link_type,
  b.link_value,
  b.image_key,
  b.phone_image_key,
  JSON.stringify(b.style),
];
const FIELDS =
  "is_active, starts_on, ends_on, layout, badge, title, body, cta_label, link_type, link_value, image_key, phone_image_key, style";

// A new banner goes last.
export async function insertBanner(tx: Tx, branchId: string, b: PromoBannerInput): Promise<string> {
  const res = await tx.query<{ id: string }>(
    `INSERT INTO promo_banners (branch_id, position, ${FIELDS})
     SELECT $1, COALESCE((SELECT max(position) + 1 FROM promo_banners WHERE branch_id = $1), 0),
            $2::boolean, $3::date, $4::date, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb
     RETURNING id`,
    [branchId, ...values(b)],
  );
  return res.rows[0]!.id;
}

export async function updateBanner(tx: Tx, id: string, b: PromoBannerInput): Promise<void> {
  await tx.query(
    `UPDATE promo_banners SET (${FIELDS}, updated_at) =
       ($2::boolean, $3::date, $4::date, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb, now())
     WHERE id = $1`,
    [id, ...values(b)],
  );
}

export async function deleteBanner(tx: Tx, id: string): Promise<void> {
  await tx.query("DELETE FROM promo_banners WHERE id = $1", [id]);
}

export async function setBannerOrder(tx: Tx, branchId: string, ids: readonly string[]): Promise<void> {
  await tx.query(
    "UPDATE promo_banners SET position = array_position($2::uuid[], id) WHERE branch_id = $1 AND id = ANY($2::uuid[])",
    [branchId, ids],
  );
}

export interface ShelfRow {
  is_active: boolean;
  title: string;
  source: PromoShelfSource;
  product_ids: string[];
}

export async function getShelf(db: Db, branchId: string): Promise<ShelfRow | null> {
  const res = await db.query<ShelfRow>("SELECT is_active, title, source, product_ids FROM promo_shelves WHERE branch_id = $1", [
    branchId,
  ]);
  return res.rows[0] ?? null;
}

export async function saveShelf(tx: Tx, branchId: string, s: ShelfRow): Promise<void> {
  await tx.query(
    `INSERT INTO promo_shelves (branch_id, is_active, title, source, product_ids) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (branch_id) DO UPDATE
     SET is_active = EXCLUDED.is_active, title = EXCLUDED.title, source = EXCLUDED.source,
         product_ids = EXCLUDED.product_ids, updated_at = now()`,
    [branchId, s.is_active, s.title, s.source, s.product_ids],
  );
}

export async function countSold(db: Db, branchId: string, productIds: readonly string[]): Promise<number> {
  const res = await db.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM branch_products WHERE branch_id = $1 AND product_id = ANY($2::uuid[])",
    [branchId, productIds],
  );
  return res.rows[0]!.n;
}

export async function categorySold(db: Db, branchId: string, category: string): Promise<boolean> {
  const res = await db.query(
    `SELECT 1 FROM branch_products bp JOIN products p ON p.id = bp.product_id
     WHERE bp.branch_id = $1 AND p.category = $2 LIMIT 1`,
    [branchId, category],
  );
  return res.rowCount === 1;
}

// Biggest cut first.
export async function discountIds(db: Db, branchId: string, limit: number): Promise<string[]> {
  const res = await db.query<{ product_id: string }>(
    `SELECT bp.product_id FROM branch_products bp
     WHERE bp.branch_id = $1 AND bp.is_active AND ${DISCOUNTED}
     ORDER BY 1 - bp.price::float8 / bp.compare_at_price DESC, bp.display_order, bp.product_id
     LIMIT $2`,
    [branchId, limit],
  );
  return res.rows.map((r) => r.product_id);
}

// By how many delivered orders of the last 30 days had the product, so one bulk order does not decide the list.
export async function bestSellerIds(db: Db, branchId: string, limit: number): Promise<string[]> {
  const res = await db.query<{ product_id: string }>(
    `SELECT i.product_id
     FROM orders o JOIN order_items i ON i.order_id = o.id
     JOIN branch_products bp ON bp.branch_id = o.branch_id AND bp.product_id = i.product_id AND bp.is_active
     WHERE o.branch_id = $1 AND o.created_at >= now() - interval '30 days' AND o.status = 'DELIVERED'
     GROUP BY i.product_id
     ORDER BY count(DISTINCT o.id) DESC, sum(i.qty) DESC, i.product_id
     LIMIT $2`,
    [branchId, limit],
  );
  return res.rows.map((r) => r.product_id);
}

export async function listPhotos(db: Db, branchId: string): Promise<AdminPromoPhoto[]> {
  const res = await db.query<Omit<AdminPromoPhoto, "image_url">>(
    "SELECT product_id, image_key, background, frame FROM promo_product_photos WHERE branch_id = $1",
    [branchId],
  );
  return res.rows.map((r) => ({ ...r, image_url: urlOf(r.image_key) }));
}

export async function savePhoto(tx: Tx, branchId: string, productId: string, p: PromoPhotoInput): Promise<void> {
  await tx.query(
    `INSERT INTO promo_product_photos (branch_id, product_id, image_key, background, frame) VALUES ($1, $2, $3, $4, $5::jsonb)
     ON CONFLICT (branch_id, product_id) DO UPDATE
     SET image_key = EXCLUDED.image_key, background = EXCLUDED.background, frame = EXCLUDED.frame, updated_at = now()`,
    [branchId, productId, p.image_key, p.background, JSON.stringify(p.frame)],
  );
}

export async function deletePhoto(tx: Tx, branchId: string, productId: string): Promise<boolean> {
  const res = await tx.query("DELETE FROM promo_product_photos WHERE branch_id = $1 AND product_id = $2", [branchId, productId]);
  return res.rowCount === 1;
}
