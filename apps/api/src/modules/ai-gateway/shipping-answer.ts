// The `tanya_ongkir` handler: the branch's own pricing rules, with fixed sentences and no LLM
// (docs/design/ds-ae-router.md section 8). The figures come from the same functions as checkout. The address and its
// label stay out of the answer; only the card names it.
import { pool } from "../../shared/db";
import { AppError } from "../../shared/errors";
import * as addressRepo from "../address/repo";
import { assertInCoverage } from "../address/service";
import { requireBranchConfig } from "../cart/service";
import { computeShipping, routeDistanceKm } from "../pricing/calc";
import type { Handler } from "./router";

export const OUT_OF_COVERAGE = "Alamat tersimpanmu di luar jangkauan cabang ini.";

// Shown to a customer without a saved address.
const EXAMPLE_KM = [1, 3, 5];

const number = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 });
const rupiah = (n: number) => `Rp${number.format(n)}`;

export const shippingAnswer: Handler = async ({ channel, userId, branchId }) => {
  // Rates are per branch, and only the app knows the branch and the customer's addresses.
  if (channel !== "app" || !userId || !branchId) return null;

  const { pricing } = await requireBranchConfig(pool, branchId);
  // No cart is read or locked, so the figure is the one for an order under the surcharge weight.
  const fee = (km: number) => computeShipping(pricing, km, 0).final_shipping_cost;
  const heavy = pricing.surcharge_per_kg > 0
    ? `, belum termasuk tambahan berat di atas ${number.format(pricing.weight_threshold_kg)} kg`
    : "";
  const card = { type: "shipping" as const, branch_id: branchId, weight_threshold_kg: pricing.weight_threshold_kg };

  const address = await addressRepo.lastUsed(pool, userId, branchId);
  if (!address) {
    const examples = EXAMPLE_KM.map((km) => ({ distance_km: km, fee: fee(km) }));
    const said = examples.map((e) => `${e.distance_km} km ${rupiah(e.fee)}`).join(", ");
    return {
      answer: `Contoh ongkir cabang ini menurut jarak: ${said}${heavy}. Tambahkan alamat agar angkanya pasti.`,
      card: { ...card, basis: "rules", fee: null, distance_km: null, address_label: null, examples },
    };
  }

  try {
    await assertInCoverage(pool, branchId, address.lat, address.lng);
  } catch (err) {
    if (err instanceof AppError && err.code === "OUTSIDE_COVERAGE") return { answer: OUT_OF_COVERAGE };
    throw err;
  }

  const branch = (await addressRepo.branchGeo(pool, branchId))!;
  const km = routeDistanceKm(branch, address, pricing.circuity_factor);
  const cost = fee(km);
  return {
    answer: `Ongkir ke alamat tersimpanmu ${rupiah(cost)} (${number.format(km)} km)${heavy}.`,
    card: { ...card, basis: "address", fee: cost, distance_km: km, address_label: address.label, examples: [] },
  };
};
