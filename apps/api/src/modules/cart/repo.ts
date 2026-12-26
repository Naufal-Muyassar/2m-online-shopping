import type { Pool } from "pg";
import type { Tx } from "../../shared/db";
import { coverUrlSql } from "../../shared/storage";
import { SELLABLE_EXPR, SELLABLE_JOINS } from "../inventory/repo";

type Db = Pool | Tx;

export interface CartLine {
  product_id: string;
  sku: string;
  name: string;
  unit: string;
  price: number;
  weight_kg: number;
  qty: number;
  is_ecer: boolean;
  category: string;
  image_url: string | null;
  sellable_qty: number;
}

export interface BranchLimits {
  max_qty_per_sku: number;
  max_order_weight_kg: number;
  heavy_order_threshold_kg: number;
}

export interface FeeTier {
  max_km: number;
  fee: number;
}

export interface PricingConfig {
  base_fee: number;
  per_km: number;
  free_km: number;
  weight_threshold_kg: number;
  surcharge_per_kg: number;
  fee_min: number;
  fee_max: number;
  min_order: number;
  circuity_factor: number;
  pricing_model: "tiered" | "ds_v2" | "linear";
  fee_tiers: FeeTier[];
  tier_extra_per_km: number;
  wage_base: number;
  wage_per_km: number;
  failed_rate: number;
  failed_pay_fraction: number;
  failed_fee_charged_fraction: number;
  overhead_per_day: number;
  drops_per_day: number;
  round_to: number;
  cap_min_fee: number;
  cap_free_km: number;
  cap_per_km: number;
}

// The no-op update takes the row lock that serialises concurrent mutations of one cart.
export async function lockOrCreateCart(tx: Tx, userId: string, branchId: string): Promise<string> {
  const res = await tx.query<{ id: string }>(
    `INSERT INTO carts (user_id, branch_id) VALUES ($1, $2)
     ON CONFLICT (user_id, branch_id) DO UPDATE SET updated_at = now()
     RETURNING id`,
    [userId, branchId],
  );
  return res.rows[0]!.id;
}

export interface CartContents {
  // Null when the customer has no cart at this branch yet.
  cartId: string | null;
  // Only what the branch still sells.
  lines: CartLine[];
  // Lines whose product the branch no longer sells.
  delisted: number;
}

export async function getContents(db: Db, userId: string, branchId: string): Promise<CartContents> {
  const res = await db.query<CartLine & { cart_id: string; product_id: string | null; sold: boolean }>(
    `SELECT c.id AS cart_id, ci.product_id, p.sku, p.name, p.unit, bp.price, p.weight_kg::float8 AS weight_kg, ci.qty, p.is_ecer, p.category, ${coverUrlSql("p")} AS image_url,
            GREATEST(${SELLABLE_EXPR}, 0) AS sellable_qty, bp.product_id IS NOT NULL AS sold
     FROM carts c
     LEFT JOIN cart_items ci ON ci.cart_id = c.id
     LEFT JOIN products p ON p.id = ci.product_id
     LEFT JOIN branch_products bp ON bp.product_id = ci.product_id AND bp.branch_id = c.branch_id AND bp.is_active${SELLABLE_JOINS}
     WHERE c.user_id = $1 AND c.branch_id = $2
     ORDER BY p.name`,
    [userId, branchId],
  );
  // A cart without items is one row without a product.
  const items = res.rows.filter((r) => r.product_id !== null);
  const lines = items
    .filter((r) => r.sold)
    .map((r) => ({
      product_id: r.product_id,
      sku: r.sku,
      name: r.name,
      unit: r.unit,
      price: r.price,
      weight_kg: r.weight_kg,
      qty: r.qty,
      is_ecer: r.is_ecer,
      category: r.category,
      image_url: r.image_url,
      sellable_qty: r.sellable_qty,
    }));
  return { cartId: res.rows[0]?.cart_id ?? null, lines, delisted: items.length - lines.length };
}

export async function getSellableProduct(
  db: Db,
  branchId: string,
  productId: string,
): Promise<{ name: string; weight_kg: number; sellable_qty: number } | null> {
  const res = await db.query<{ name: string; weight_kg: number; sellable_qty: number }>(
    `SELECT p.name, p.weight_kg::float8 AS weight_kg, GREATEST(${SELLABLE_EXPR}, 0) AS sellable_qty
     FROM branch_products bp JOIN products p ON p.id = bp.product_id${SELLABLE_JOINS}
     WHERE bp.branch_id = $1 AND bp.product_id = $2 AND bp.is_active`,
    [branchId, productId],
  );
  return res.rows[0] ?? null;
}

export async function setQty(tx: Tx, cartId: string, branchId: string, productId: string, qty: number): Promise<void> {
  await tx.query(
    `INSERT INTO cart_items (cart_id, branch_id, product_id, qty) VALUES ($1, $2, $3, $4)
     ON CONFLICT (cart_id, product_id) DO UPDATE SET qty = EXCLUDED.qty, updated_at = now()`,
    [cartId, branchId, productId, qty],
  );
}

export async function removeItem(tx: Tx, cartId: string, productId: string): Promise<number> {
  const res = await tx.query("DELETE FROM cart_items WHERE cart_id = $1 AND product_id = $2", [cartId, productId]);
  return res.rowCount ?? 0;
}

export async function clearCart(tx: Tx, cartId: string): Promise<void> {
  await tx.query("DELETE FROM cart_items WHERE cart_id = $1", [cartId]);
}

export interface BranchConfig {
  lat: number;
  lng: number;
  service_radius_m: number;
  limits: BranchLimits | null;
  pricing: PricingConfig | null;
}

// Everything an order at an active branch depends on, in one read; null when the branch does not exist or is closed.
export async function getBranchConfig(db: Db, branchId: string): Promise<BranchConfig | null> {
  const res = await db.query<BranchConfig>(
    `SELECT b.lat, b.lng, b.service_radius_m,
            (SELECT to_jsonb(l) FROM (
               SELECT max_qty_per_sku_default AS max_qty_per_sku, max_order_weight_kg::float8 AS max_order_weight_kg,
                      heavy_order_threshold_kg::float8 AS heavy_order_threshold_kg
               FROM branch_limits WHERE branch_id = b.id) l) AS limits,
            (SELECT to_jsonb(c) FROM (
               SELECT base_fee, per_km, free_km::float8 AS free_km, weight_threshold_kg::float8 AS weight_threshold_kg,
                      surcharge_per_kg, fee_min, fee_max, min_order, circuity_factor::float8 AS circuity_factor,
                      pricing_model, wage_base, wage_per_km, failed_rate::float8 AS failed_rate,
                      failed_pay_fraction::float8 AS failed_pay_fraction,
                      failed_fee_charged_fraction::float8 AS failed_fee_charged_fraction,
                      overhead_per_day, drops_per_day, round_to, cap_min_fee, cap_free_km::float8 AS cap_free_km,
                      cap_per_km::float8 AS cap_per_km, fee_tiers, tier_extra_per_km
               FROM branch_pricing_config WHERE branch_id = b.id) c) AS pricing
     FROM branches b WHERE b.id = $1 AND b.is_active`,
    [branchId],
  );
  return res.rows[0] ?? null;
}
