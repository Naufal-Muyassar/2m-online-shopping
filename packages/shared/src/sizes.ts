// Reads a pack size out of a customer's question or a variant label (docs/design/product-variants.md section 6.2).
// Weights are kept in grams, volumes in millilitres, counted items in pieces.

export type SizeUnit = "g" | "ml" | "pcs";
export interface Size {
  amount: number;
  unit: SizeUnit;
}

const UNITS: Record<string, [SizeUnit, number]> = {
  kg: ["g", 1000],
  kilogram: ["g", 1000],
  kilo: ["g", 1000],
  gram: ["g", 1],
  gr: ["g", 1],
  g: ["g", 1],
  liter: ["ml", 1000],
  ltr: ["ml", 1000],
  l: ["ml", 1000],
  ml: ["ml", 1],
  butir: ["pcs", 1],
  biji: ["pcs", 1],
};
const NUMBER = String.raw`\d+\/\d+|\d+(?:[.,]\d+)?`;
const SIZE = new RegExp(String.raw`(?<![\w/.,])(${NUMBER})\s*(${Object.keys(UNITS).join("|")})\b|\bisi\s*(\d+)\b`);

const normalize = (text: string): string =>
  text
    .toLowerCase()
    .replace(/½/g, " 1/2 ")
    .replace(/¼/g, " 1/4 ")
    .replace(/¾/g, " 3/4 ")
    .replace(/\bsetengah\b/g, "1/2")
    .replace(/\bseperempat\b/g, "1/4")
    .replace(/\bse(kilo|liter)\b/g, "1 $1")
    .replace(/\bsatu\s+(?=kilo|kg|liter)/g, "1 ");

function toNumber(raw: string): number {
  const [top, bottom] = raw.split("/");
  return bottom === undefined ? Number(raw.replace(",", ".")) : Number(top) / Number(bottom);
}

/** The first size in the text, and the text without it. */
export function splitSize(text: string): { size: Size | null; rest: string } {
  const normal = normalize(text);
  const found = SIZE.exec(normal);
  if (!found) return { size: null, rest: normal };
  const [matched, number, word, count] = found;
  const [unit, factor] = count === undefined ? UNITS[word!]! : (["pcs", 1] as const);
  const amount = Math.round(toNumber(count ?? number!) * factor * 100) / 100;
  if (!Number.isFinite(amount) || amount <= 0) return { size: null, rest: normal };
  return { size: { amount, unit }, rest: `${normal.slice(0, found.index)} ${normal.slice(found.index + matched.length)}` };
}

export const parseSize = (text: string): Size | null => splitSize(text).size;

/** Within 2%, so "0,5 kg" is "500 g" but "1/3 kg" is not forced onto "300 g". */
export const sameSize = (a: Size, b: Size): boolean =>
  a.unit === b.unit && Math.abs(a.amount - b.amount) <= 0.02 * Math.max(a.amount, b.amount);

const decimal = (n: number): string => String(Math.round(n * 100) / 100).replace(".", ",");

export function formatSize({ amount, unit }: Size): string {
  if (unit === "pcs") return `${decimal(amount)} butir`;
  const [big, small] = unit === "g" ? ["kg", "g"] : ["L", "ml"];
  if (amount === 500) return `½ ${big}`;
  if (amount === 250) return `¼ ${big}`;
  return amount >= 1000 ? `${decimal(amount / 1000)} ${big}` : `${decimal(amount)} ${small}`;
}
