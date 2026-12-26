import type { Cart } from "@2m/shared";
import type { Pool } from "pg";
import { pool, withTransaction, type Tx } from "../../shared/db";
import { AppError } from "../../shared/errors";
import * as repo from "./repo";

type Db = Pool | Tx;

const round3 = (n: number): number => Math.round(n * 1000) / 1000;

export function totalsOf(lines: readonly repo.CartLine[]): { subtotal: number; weightKg: number } {
  return {
    subtotal: lines.reduce((s, l) => s + l.price * l.qty, 0),
    weightKg: round3(lines.reduce((s, l) => s + l.weight_kg * l.qty, 0)),
  };
}

export function validateLines(limits: repo.BranchLimits, lines: readonly repo.CartLine[]): void {
  for (const l of lines) {
    if (l.qty > limits.max_qty_per_sku) {
      throw new AppError(409, "MAX_QTY_EXCEEDED", `Maximum ${limits.max_qty_per_sku} per product`, {
        product: l.name,
        max: limits.max_qty_per_sku,
      });
    }
  }
  const { weightKg } = totalsOf(lines);
  if (weightKg > limits.max_order_weight_kg) {
    throw new AppError(409, "MAX_WEIGHT_EXCEEDED", `Maximum order weight is ${limits.max_order_weight_kg} kg`, {
      max: limits.max_order_weight_kg,
      weight_kg: weightKg,
    });
  }
}

export type ReadyBranchConfig = repo.BranchConfig & { limits: repo.BranchLimits; pricing: repo.PricingConfig };

export function assertBranchConfig(config: repo.BranchConfig | null): ReadyBranchConfig {
  if (!config) throw new AppError(404, "BRANCH_NOT_FOUND", "Branch not found");
  const { limits, pricing } = config;
  if (!limits || !pricing) throw new AppError(409, "BRANCH_NOT_CONFIGURED", "Branch is not configured for orders");
  return { ...config, limits, pricing };
}

export const requireBranchConfig = async (db: Db, branchId: string): Promise<ReadyBranchConfig> =>
  assertBranchConfig(await repo.getBranchConfig(db, branchId));

// Raising a line past what the branch can sell is refused; lowering it is always allowed,
// so a cart left above a stock that has since dropped can still be brought down.
function assertStock(name: string, available: number, qty: number, current: number): void {
  if (qty <= current) return;
  if (available <= 0) throw new AppError(409, "OUT_OF_STOCK", "Product is out of stock", { product: name });
  if (qty > available) {
    throw new AppError(409, "OUT_OF_STOCK", "Not enough stock", { product: name, items: [{ name, available }] });
  }
}

export const isBulkOrder = (limits: repo.BranchLimits, weightKg: number): boolean => weightKg >= limits.heavy_order_threshold_kg;

function toCart(branchId: string, lines: readonly repo.CartLine[], { limits, pricing }: ReadyBranchConfig): Cart {
  const { subtotal, weightKg } = totalsOf(lines);
  return {
    branch_id: branchId,
    items: lines.map((l) => ({ ...l, line_total: l.price * l.qty })),
    subtotal,
    total_weight_kg: weightKg,
    is_bulk_order: isBulkOrder(limits, weightKg),
    limits: {
      max_qty_per_sku: limits.max_qty_per_sku,
      max_order_weight_kg: limits.max_order_weight_kg,
      min_order: pricing.min_order,
    },
  };
}

export async function getCart(userId: string, branchId: string): Promise<Cart> {
  const [config, cart] = await Promise.all([repo.getBranchConfig(pool, branchId), repo.getContents(pool, userId, branchId)]);
  return toCart(branchId, cart.lines, assertBranchConfig(config));
}

// The edits below read the branch's settings and the product before they open their transaction: the cart row stays
// locked only while the lines themselves change, so quick taps on "+" do not queue behind each other for long.
export async function addItem(userId: string, branchId: string, productId: string, qty: number): Promise<Cart> {
  const [found, product] = await Promise.all([
    repo.getBranchConfig(pool, branchId),
    repo.getSellableProduct(pool, branchId, productId),
  ]);
  const config = assertBranchConfig(found);
  if (!product) throw new AppError(404, "PRODUCT_NOT_FOUND", "Product not available in this branch");
  return withTransaction(async (tx) => {
    const cartId = await repo.lockOrCreateCart(tx, userId, branchId);
    const { lines } = await repo.getContents(tx, userId, branchId);
    const line = lines.find((l) => l.product_id === productId);
    const current = line?.qty ?? 0;
    assertStock(product.name, product.sellable_qty, current + qty, current);
    const next = lines.filter((l) => l.product_id !== productId);
    next.push({
      product_id: productId, sku: "", name: product.name, unit: "", price: 0,
      weight_kg: product.weight_kg, qty: current + qty, is_ecer: false, category: "", image_url: null, sellable_qty: product.sellable_qty,
    });
    validateLines(config.limits, next);
    await repo.setQty(tx, cartId, branchId, productId, current + qty);
    // A new line needs its price and unit, so the cart is read again.
    const after = line
      ? lines.map((l) => (l === line ? { ...l, qty: current + qty } : l))
      : (await repo.getContents(tx, userId, branchId)).lines;
    return toCart(branchId, after, config);
  });
}

export async function setQty(userId: string, branchId: string, productId: string, qty: number): Promise<Cart> {
  const config = await requireBranchConfig(pool, branchId);
  return withTransaction(async (tx) => {
    const cartId = await repo.lockOrCreateCart(tx, userId, branchId);
    const { lines } = await repo.getContents(tx, userId, branchId);
    const line = lines.find((l) => l.product_id === productId);
    if (!line) throw new AppError(404, "ITEM_NOT_IN_CART", "Item is not in the cart");
    const next = lines.map((l) => (l.product_id === productId ? { ...l, qty } : l));
    validateLines(config.limits, next);
    assertStock(line.name, line.sellable_qty, qty, line.qty);
    await repo.setQty(tx, cartId, branchId, productId, qty);
    return toCart(branchId, next, config);
  });
}

export async function removeItem(userId: string, branchId: string, productId: string): Promise<Cart> {
  const config = await requireBranchConfig(pool, branchId);
  return withTransaction(async (tx) => {
    const cartId = await repo.lockOrCreateCart(tx, userId, branchId);
    await repo.removeItem(tx, cartId, productId);
    return toCart(branchId, (await repo.getContents(tx, userId, branchId)).lines, config);
  });
}
