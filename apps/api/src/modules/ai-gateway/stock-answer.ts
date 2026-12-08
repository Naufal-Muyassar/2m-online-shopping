// The `tanya_produk` handler: looks the product up in the customer's branch and says whether it can be bought,
// with fixed sentences and no LLM (docs/design/ds-ae-router.md section 9). Like the catalog, it never says how many.
// Size and "ecer" questions are answered from the product's variant group (docs/design/product-variants.md section 6);
// sizes are always written from the shop's labels, never echoed from the customer's text.
import { formatSize, parseSize, sameSize, splitSize, type AssistantCard, type Size, type StockStatus } from "@2m/shared";
import { pool } from "../../shared/db";
import { listVariants, searchProducts, type ProductRow, type VariantRow } from "../catalog/repo";
import { stockProvider } from "../catalog/stock";
import type { Handler } from "./router";

const MAX_PRODUCTS = 3;
const MAX_GROUPS = 2;

// Words of the question rather than of a product name. The search wants every remaining word to match, so a word
// missing here only sends the question on to chat.
const QUESTION_WORDS = new Set(
  (
    "ada adakah apa apakah aja saja ini itu di ke sini situ yang untuk buat atau cuma " +
    "stok stock stoknya ready tersedia kosong habis masih lagi sekarang hari aman banyak " +
    "harga harganya berapa brp promo jual dijual beli pesan mau bisa cari lihat punya " +
    "nggak enggak gak ga gk tidak ya yah kah dong sih kok kan kak min admin bang mas mbak halo " +
    "toko cabang katalog aplikasi kemasan ukuran merk merek per gram kilo sekilo kiloan " +
    "kalau kalo lewat kirim dikirim kapan masuk tinggal produk seperti kayak " +
    "ukurannya varian variannya ecer eceran diecer ketengan literan butir biji setengah seperempat dibeli membeli belinya dijualnya satuan berapaan"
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

const ECER_WORDS = /\b(?:di)?ecer(?:an)?\b|\bketengan\b|\bkiloan\b|\bliteran\b/;
const ASKS_SIZES = /\bukuran(?:nya)?\b|\bvarian(?:nya)?\b|\bkemasan\s+apa\b|\bada\s+apa\s+(?:aja|saja)\b|\bapa\s+(?:aja|saja)\b/;

export interface Question {
  /** The question without the size it asked for. */
  text: string;
  size: Size | null;
  asksSizes: boolean;
  /** Said "ecer" or a word like it. */
  saysEcer: boolean;
  /** `saysEcer`, or asked for a fraction of a pack. */
  asksEcer: boolean;
}

export function readQuestion(masked: string): Question {
  const lower = masked.toLowerCase();
  const { size, rest } = splitSize(lower);
  const saysEcer = ECER_WORDS.test(lower) || /\bper\s+(?:butir|biji)\b/.test(lower);
  const fraction = /½|¼|¾|\b\d\/\d\b|\bsetengah\b|\bseperempat\b/.test(lower);
  return { text: rest, size, asksSizes: ASKS_SIZES.test(lower), saysEcer, asksEcer: saysEcer || fraction };
}

/** Asks which sizes there are, or for "ecer" or a fraction of a pack. */
export function asksVariant(masked: string): boolean {
  const { asksSizes, asksEcer } = readQuestion(masked);
  return asksSizes || asksEcer;
}

const SAID: Record<StockStatus, string> = { available: "tersedia", low: "sisa sedikit", out: "habis" };

type Variant = VariantRow & { status: StockStatus };

const listed = (variants: Variant[], markEcer = true): string =>
  variants.map((v) => `${v.variant_label}${markEcer && v.is_ecer ? " ecer" : ""} (${SAID[v.status]})`).join(", ");

// A label word the customer used ("beras medium") narrows the group to the variants carrying it.
function narrowed(variants: Variant[], query: string): Variant[] {
  const asked = new Set(query.split(" "));
  const named = variants.filter((v) =>
    (v.variant_label.toLowerCase().match(/[a-z]{4,}/g) ?? []).some((w) => asked.has(w) && !QUESTION_WORDS.has(w)),
  );
  return named.length ? named : variants;
}

/** The sentence about one group, and the variants it is mostly about (shown first in the card). */
function groupAnswer(question: Question, variants: Variant[]): { text: string; about: Variant[] } {
  const group = variants[0]!.group_name;
  const { size, saysEcer, asksEcer } = question;
  const sized = size
    ? variants.find((v) => {
        const own = parseSize(v.variant_label);
        return own !== null && sameSize(own, size);
      })
    : undefined;

  // "kiloan atau cuma 1 kg?" is about ecer, unless the size asked for is not an ordinary pack here.
  if (size && !(saysEcer && sized && !sized.is_ecer)) {
    const others = variants.filter((v) => v !== sized);
    if (!sized) {
      return { text: `${group} belum dijual ukuran ${formatSize(size)} di cabang ini. Yang ada: ${listed(variants)}.`, about: variants };
    }
    const name = `${group} ${sized.variant_label}`;
    if (sized.status === "out") {
      const rest = others.length ? ` Ukuran lain: ${listed(others)}.` : "";
      return { text: `${name} sedang habis di cabang ini.${rest}`, about: [sized, ...others] };
    }
    const packed = sized.is_ecer ? ", ecer dibungkus toko" : "";
    return { text: `${name} ada di cabang ini (${SAID[sized.status]})${packed}.`, about: [sized] };
  }

  if (asksEcer) {
    const loose = variants.filter((v) => v.is_ecer);
    if (!loose.length) {
      return { text: `${group} belum dijual ecer di cabang ini. Yang ada: ${listed(variants)}.`, about: variants };
    }
    const whole = variants.filter((v) => !v.is_ecer);
    const rest = whole.length ? ` Kemasan utuh: ${listed(whole)}.` : "";
    return { text: `${group} bisa dibeli ecer: ${listed(loose, false)}.${rest}`, about: [...loose, ...whole] };
  }

  const count = variants.length > 1 ? `ada ${variants.length} ukuran` : "ada ukuran";
  return { text: `${group} di cabang ini ${count}: ${listed(variants)}.`, about: variants };
}

type StockItem = Extract<AssistantCard, { type: "stock" }>["items"][number];

const itemOf = (p: Pick<ProductRow, "id" | "name" | "variant_label" | "is_ecer">, status: StockStatus): StockItem => ({
  product_id: p.id,
  name: p.name,
  status,
  variant_label: p.variant_label,
  is_ecer: p.is_ecer,
});

const plainSentence = (items: StockItem[]): string =>
  `Di cabang ini: ${items.map((i) => `${i.name} ${SAID[i.status]}`).join(", ")}.`;

export const stockAnswer: Handler = async ({ channel, branchId, message }) => {
  // Stock is per branch, and only the app knows which one the customer is shopping at.
  if (channel !== "app" || !branchId) return null;

  const question = readQuestion(message);
  const aboutVariants = question.size !== null || question.asksSizes || question.asksEcer;
  // The size is not part of the search: "gula setengah kilo" must still find gula.
  const query = productQuery(question.text);
  const asTyped = productQuery(message);
  let products = await searchProducts(pool, branchId, aboutVariants ? query : asTyped, MAX_PRODUCTS);
  const groupIds = aboutVariants
    ? [...new Set(products.flatMap((p) => (p.group_id ? [p.group_id] : [])))].slice(0, MAX_GROUPS)
    : [];

  // Without a group to speak for, the name as the customer typed it (size included) wins.
  if (!groupIds.length && aboutVariants) {
    const exact = await searchProducts(pool, branchId, asTyped, MAX_PRODUCTS);
    if (exact.length || !(question.asksSizes || question.asksEcer)) products = exact;
  }
  if (!products.length) return null;

  const variants = await listVariants(pool, branchId, groupIds);
  const loose = products.filter((p) => !p.group_id || !groupIds.includes(p.group_id));
  const statuses = await stockProvider.statusFor(branchId, [...variants, ...loose].map((p) => p.id));
  const statusOf = (id: string): StockStatus => statuses.get(id) ?? "out";

  const sentences: string[] = [];
  const answered: Variant[][] = groupIds.map((id) => {
    const own = variants.filter((v) => v.group_id === id).map((v) => ({ ...v, status: statusOf(v.id) }));
    const { text, about } = groupAnswer(question, narrowed(own, query));
    sentences.push(text);
    return about;
  });

  const others = loose.map((p) => itemOf(p, statusOf(p.id)));
  if (others.length) sentences.push(plainSentence(others));
  if (!groupIds.length && others.length === 1 && (question.asksSizes || question.asksEcer)) {
    sentences.push("Saat ini hanya ada ukuran ini.");
  }

  // Two groups share the card's three rows, so take them in turns.
  const turns = answered.flatMap((about, group) => about.map((v, i) => ({ v, order: i * MAX_GROUPS + group })));
  const items = [...turns.sort((a, b) => a.order - b.order).map(({ v }) => itemOf(v, v.status)), ...others].slice(
    0,
    MAX_PRODUCTS,
  );
  return {
    answer: sentences.join(" "),
    card: {
      type: "stock",
      branch_id: branchId,
      group_name: groupIds.length === 1 ? (answered[0]![0]?.group_name ?? null) : null,
      items,
    },
  };
};
