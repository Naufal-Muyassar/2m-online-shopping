// The `tanya_produk` handler: looks the product up in the customer's branch and says whether it can be bought,
// with fixed sentences and no LLM (docs/design/ds-ae-router.md section 9). Like the catalog, it never says how many.
import type { StockStatus } from "@2m/shared";
import { pool } from "../../shared/db";
import { searchProducts } from "../catalog/repo";
import { stockProvider } from "../catalog/stock";
import type { Handler } from "./router";

const MAX_PRODUCTS = 3;

// Words of the question rather than of a product name. The search wants every remaining word to match, so a word
// missing here only sends the question on to chat.
const QUESTION_WORDS = new Set(
  (
    "ada adakah apa apakah aja saja ini itu di ke sini situ yang untuk buat atau cuma " +
    "stok stock stoknya ready tersedia kosong habis masih lagi sekarang hari aman banyak " +
    "harga harganya berapa brp promo jual dijual beli pesan mau bisa cari lihat punya " +
    "nggak enggak gak ga gk tidak ya yah kah dong sih kok kan kak min admin bang mas mbak halo " +
    "toko cabang katalog aplikasi kemasan ukuran merk merek per gram kilo sekilo kiloan " +
    "kalau kalo lewat kirim dikirim kapan masuk tinggal produk seperti kayak"
  ).split(" "),
);

/** What is left of a masked question once the asking words are gone; empty when no product is named. */
export function productQuery(masked: string): string {
  const words = (masked.toLowerCase().replace(/\[[a-z_]+\]/g, " ").match(/[a-z0-9]+/g) ?? []).filter(
    (w) => !QUESTION_WORDS.has(w),
  );
  // A size alone ("5 kg", "2 l") names no product and would match half the catalog.
  return words.some((w) => /[a-z]{3}/.test(w)) ? words.join(" ") : "";
}

const SAID: Record<StockStatus, string> = { available: "tersedia", low: "sisa sedikit", out: "habis" };

export const stockAnswer: Handler = async ({ channel, branchId, message }) => {
  // Stock is per branch, and only the app knows which one the customer is shopping at.
  if (channel !== "app" || !branchId) return null;

  const products = await searchProducts(pool, branchId, productQuery(message), MAX_PRODUCTS);
  if (!products.length) return null;

  const statuses = await stockProvider.statusFor(branchId, products.map((p) => p.id));
  const items = products.map((p) => ({ product_id: p.id, name: p.name, status: statuses.get(p.id) ?? "out" }));
  return {
    answer: `Di cabang ini: ${items.map((i) => `${i.name} ${SAID[i.status]}`).join(", ")}.`,
    card: { type: "stock", branch_id: branchId, items },
  };
};
