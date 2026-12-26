import type { Pool } from "pg";
import type { Address, CalculatePriceRequest, PriceBreakdown } from "@2m/shared";
import { pool, type Tx } from "../../shared/db";
import { AppError } from "../../shared/errors";
import { env } from "../../config/env";
import * as addressRepo from "../address/repo";
import { assertWithinRadius } from "../address/service";
import { stockStatusOf } from "../catalog/stock";
import * as cartRepo from "../cart/repo";
import { assertBranchConfig, isBulkOrder, totalsOf, validateLines } from "../cart/service";
import { computePaymentFee, computeShipping, courierWageFull, routeDistanceKm, type PaymentFeeConfig } from "./calc";

type Db = Pool | Tx;

export interface Quote {
  cartId: string;
  lines: cartRepo.CartLine[];
  address: Address;
  breakdown: PriceBreakdown;
  isBulkOrder: boolean;
  snapshotExtra: Record<string, unknown>;
  courierWage: number;
}

async function paymentFeeConfig(db: Db, method: string): Promise<PaymentFeeConfig | null> {
  const res = await db.query<PaymentFeeConfig>(
    "SELECT absorbed, fee_flat, fee_percent::float8 AS fee_percent FROM payment_fee_config WHERE payment_method = $1",
    [method],
  );
  return res.rows[0] ?? null;
}

// What a price depends on besides the cart, read together. Nothing is judged here, so a checkout can load it before
// its transaction and still answer a repeated request from the stored order.
export interface QuoteInputs {
  branch: cartRepo.BranchConfig | null;
  address: Address | null;
  paymentFee: PaymentFeeConfig | null;
}

export async function loadQuoteInputs(userId: string, req: CalculatePriceRequest): Promise<QuoteInputs> {
  const feeMethod = req.payment_method === "SIMULATION" ? "QRIS" : req.payment_method;
  const [branch, address, paymentFee] = await Promise.all([
    cartRepo.getBranchConfig(pool, req.branch_id),
    addressRepo.find(pool, userId, req.address_id),
    paymentFeeConfig(pool, feeMethod),
  ]);
  return { branch, address, paymentFee };
}

export async function quote(userId: string, req: CalculatePriceRequest): Promise<Quote> {
  const [inputs, cart] = await Promise.all([
    loadQuoteInputs(userId, req),
    cartRepo.getContents(pool, userId, req.branch_id),
  ]);
  return price(req, inputs, cart);
}

// For creating an order: locks the cart, so it cannot be edited between the price and the order.
export async function quoteLocked(tx: Tx, userId: string, req: CalculatePriceRequest, inputs: QuoteInputs): Promise<Quote> {
  assertOrderable(req, inputs);
  await cartRepo.lockOrCreateCart(tx, userId, req.branch_id);
  return price(req, inputs, await cartRepo.getContents(tx, userId, req.branch_id));
}

function assertOrderable(req: CalculatePriceRequest, inputs: QuoteInputs) {
  if (req.voucher_code) throw new AppError(400, "VOUCHER_UNSUPPORTED", "Vouchers are not supported yet");
  if (req.payment_method === "SIMULATION" && !env.DEMO_MODE) {
    throw new AppError(400, "SIMULATION_NOT_AVAILABLE", "Simulation payments are only available in demo mode");
  }

  const branch = assertBranchConfig(inputs.branch);
  const { address } = inputs;
  if (!address) throw new AppError(404, "ADDRESS_NOT_FOUND", "Address not found");
  assertWithinRadius(branch, address.lat, address.lng);
  return { branch, address };
}

function price(req: CalculatePriceRequest, inputs: QuoteInputs, { cartId, lines, delisted }: cartRepo.CartContents): Quote {
  const { branch, address } = assertOrderable(req, inputs);
  const { limits, pricing } = branch;
  if (!cartId || lines.length === 0) throw new AppError(409, "CART_EMPTY", "Cart is empty");
  if (delisted > 0) {
    throw new AppError(409, "PRODUCT_UNAVAILABLE", "Some cart items are no longer sold by this branch");
  }
  validateLines(limits, lines);

  const outLines = lines.filter((l) => stockStatusOf(l.sellable_qty) === "out");
  if (outLines.length > 0) {
    throw new AppError(409, "OUT_OF_STOCK", "Product is out of stock", {
      product: outLines[0]!.name,
      skus: outLines.map((l) => l.sku),
    });
  }

  const { subtotal, weightKg } = totalsOf(lines);
  if (subtotal < pricing.min_order) {
    throw new AppError(409, "MIN_ORDER_NOT_MET", `Minimum order is Rp${pricing.min_order}`, { min_order: pricing.min_order });
  }

  const distanceKm = routeDistanceKm(branch, address, pricing.circuity_factor);
  const shipping = computeShipping(pricing, distanceKm, weightKg);
  const { fee_floor: feeFloor, fee_cap: feeCap, ...shippingFees } = shipping;
  const wageFull = courierWageFull(pricing, distanceKm);
  const voucherDiscount = 0;
  if (!inputs.paymentFee) throw new AppError(400, "INVALID_PAYMENT_METHOD", "Payment method is not available");
  const paymentFee = computePaymentFee(inputs.paymentFee, subtotal + shipping.final_shipping_cost);

  return {
    cartId,
    lines,
    address,
    isBulkOrder: isBulkOrder(limits, weightKg),
    // Internal cost data: stored on the order, never sent to the customer.
    snapshotExtra: {
      route_distance_km: distanceKm,
      fee_model: pricing.pricing_model,
      fee_floor: feeFloor,
      fee_cap: feeCap,
      courier_wage: {
        scheme_version: "ds_v2",
        wage_base: pricing.wage_base,
        wage_per_km: pricing.wage_per_km,
        route_km: distanceKm,
        full: wageFull,
        failed_pay_fraction: pricing.failed_pay_fraction,
      },
    },
    courierWage: wageFull,
    breakdown: {
      subtotal,
      ...shippingFees,
      voucher_discount: voucherDiscount,
      payment_fee: paymentFee,
      grand_total: subtotal + shipping.final_shipping_cost - voucherDiscount + paymentFee,
      distance_km: distanceKm,
      route_distance_km: distanceKm,
      total_weight_kg: weightKg,
    },
  };
}
