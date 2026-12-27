import type { Pool } from "pg";
import type { Branch, ProductSpec } from "@2m/shared";
import type { Tx } from "../../shared/db";
import { SELLABLE_EXPR, SELLABLE_JOINS } from "../inventory/repo";
import { coverUrlSql, imageUrlsSql } from "../../shared/storage";

type Db = Pool | Tx;

export const PAGE_SIZE = 20;

export interface ProductRow {
  id: string;
  sku: string;
  name: string;
  unit: string;
  category: string;
  weight_kg: number;
  price: number;
  compare_at_price: number | null;
  sellable_qty: number;
  image_url: string | null;
  group_id: string | null;
  variant_label: string | null;
  is_ecer: boolean;
  variant_count: number;
}

export interface VariantRow {
  id: string;
  name: string;
  group_id: string;
  group_name: string;
  variant_label: string;
  price: number;
  sellable_qty: number;
  is_ecer: boolean;
}

// Needs `p` and `bp` in scope.
const VARIANT_COLUMNS = `p.group_id, p.variant_label, p.is_ecer,
  CASE WHEN p.group_id IS NULL THEN 1
       ELSE (SELECT count(*)::int FROM products v JOIN branch_products vb ON vb.product_id = v.id
             WHERE v.group_id = p.group_id AND vb.branch_id = bp.branch_id AND vb.is_active)
  END AS variant_count`;

// A discount counts only while the old price is above the current one.
export const DISCOUNTED = "bp.compare_at_price > bp.price";

// Needs `p`, `bp` and SELLABLE_JOINS in scope.
const PRODUCT_COLUMNS = `p.id, p.sku, p.name, p.unit, p.category, p.weight_kg::float8 AS weight_kg, bp.price,
  CASE WHEN ${DISCOUNTED} THEN bp.compare_at_price END AS compare_at_price,
  GREATEST(${SELLABLE_EXPR}, 0) AS sellable_qty, ${coverUrlSql("p")} AS image_url, ${VARIANT_COLUMNS}`;

export interface ProductDetailRow extends ProductRow {
  description: string;
  specs: ProductSpec[];
  image_urls: string[];
}

export async function listActiveBranches(db: Db): Promise<Branch[]> {
  const res = await db.query<Branch>(
    "SELECT id, name, lat, lng, service_radius_m FROM branches WHERE is_active ORDER BY name",
  );
  return res.rows;
}

export async function getActiveBranch(db: Db, branchId: string): Promise<Branch | null> {
  const res = await db.query<Branch>(
    "SELECT id, name, lat, lng, service_radius_m FROM branches WHERE id = $1 AND is_active",
    [branchId],
  );
  return res.rows[0] ?? null;
}

export async function branchIsActive(db: Db, branchId: string): Promise<boolean> {
  const res = await db.query("SELECT 1 FROM branches WHERE id = $1 AND is_active", [branchId]);
  return res.rowCount === 1;
}

const escapeLike = (s: string): string => s.replace(/[\\%_]/g, (c) => `\\${c}`);

const MAX_SEARCH_WORDS = 8;
// Shorter words have too few trigrams to tell a typo from another word, so they must appear as typed.
const FUZZY_MIN_LENGTH = 4;
// word_similarity() of most one-letter typos is 0.5 or more ("telor"/"telur"). At 0.4 "sapu" would find "sampo",
// so the few common spellings that score lower ("bras") are synonyms instead.
const FUZZY_THRESHOLD = 0.45;

// "Beras 5KG" -> ["beras", "5", "kg"]. Product names are split the same way in SQL.
const searchWords = (text: string): string[] =>
  (text.toLowerCase().replace(/(\d)(?=[a-z])/g, "$1 ").match(/[a-z0-9]+/g) ?? []).slice(0, MAX_SEARCH_WORDS);

// The table is small and only a migration changes it, so searches (one per few keystrokes) share a copy.
const SYNONYMS_TTL_MS = 5 * 60_000;
let synonymCache: { at: number; byTerm: ReadonlyMap<string, string> } | undefined;

async function loadSynonyms(db: Db): Promise<ReadonlyMap<string, string>> {
  if (!synonymCache || Date.now() - synonymCache.at > SYNONYMS_TTL_MS) {
    const res = await db.query<{ term: string; canonical: string }>("SELECT term, canonical FROM search_synonyms");
    synonymCache = { at: Date.now(), byTerm: new Map(res.rows.map((r) => [r.term, r.canonical] as const)) };
  }
  return synonymCache.byTerm;
}

// The words as typed, plus a second reading with synonyms applied (two-word terms first) when any matches.
async function searchVariants(db: Db, text: string): Promise<string[][]> {
  const words = searchWords(text);
  if (words.length === 0) return [];
  const terms = words.flatMap((w, i) => (i + 1 < words.length ? [w, `${w} ${words[i + 1]}`] : [w]));
  const synonyms = await loadSynonyms(db);
  if (!terms.some((t) => synonyms.has(t))) return [words];
  const replaced: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const pair = i + 1 < words.length ? synonyms.get(`${words[i]} ${words[i + 1]}`) : undefined;
    if (pair) {
      replaced.push(...searchWords(pair));
      i++;
    } else {
      replaced.push(...searchWords(synonyms.get(words[i]!) ?? words[i]!));
    }
  }
  return [words, replaced];
}

interface ProductFilter {
  category?: string;
  discounted?: boolean;
  limit: number;
  offset?: number;
}

// With no text, the branch's own display order; with text, the best match first. Typo matches are returned only
// when nothing matches as typed, so "gula" does not also list "Tisu Gulung".
// Ranking reads every product of the branch, so it carries only what it sorts by; stock, photo and variant count are
// looked up for the one page that is returned, and the slow typo comparison runs only when nothing matched as typed.
async function queryProducts(db: Db, branchId: string, text: string, opts: ProductFilter): Promise<ProductRow[]> {
  const params: unknown[] = [branchId];
  const param = (value: unknown): string => `$${params.push(value)}`;
  let sold = `FROM branch_products bp JOIN products p ON p.id = bp.product_id WHERE bp.branch_id = $1 AND bp.is_active`;
  if (opts.category) sold += ` AND p.category = ${param(opts.category)}`;
  if (opts.discounted) sold += ` AND ${DISCOUNTED}`;

  let found = `found AS (SELECT p.id, p.name, bp.display_order, false AS whole_word, 0::real AS score ${sold})`;
  if (text) {
    const like = param(`%${escapeLike(text)}%`);
    const asTyped = [`n.name ILIKE ${like}`, `n.sku ILIKE ${like}`];
    const withTypos: string[] = [];
    const fullText: string[] = [];
    const similarity: string[] = [];
    for (const words of await searchVariants(db, text)) {
      const conditions = words.map((word) => {
        const w = `${param(word)}::text`;
        // A number must stand alone: "5" is not a match for "500 g".
        const exact = /^\d+$/.test(word) ? `n.plain ~ ('\\m' || ${w} || '\\M')` : `strpos(n.plain, ${w}) > 0`;
        const fuzzy =
          /^\d+$/.test(word) || word.length < FUZZY_MIN_LENGTH
            ? exact
            : `(${exact} OR word_similarity(${w}, n.plain) >= ${FUZZY_THRESHOLD})`;
        return { exact, fuzzy };
      });
      asTyped.push(`(${conditions.map((c) => c.exact).join(" AND ")})`);
      withTypos.push(`(${conditions.map((c) => c.fuzzy).join(" AND ")})`);
      const phrase = `${param(words.join(" "))}::text`;
      fullText.push(`to_tsvector('simple', n.plain) @@ plainto_tsquery('simple', ${phrase})`);
      similarity.push(`word_similarity(${phrase}, n.plain)`);
    }
    const matching = (conditions: string[]): string =>
      `SELECT n.id, n.name, n.display_order,
              ${fullText.length ? `(${fullText.join(" OR ")})` : "false"} AS whole_word,
              ${similarity.length ? `GREATEST(${similarity.join(", ")})` : "0::real"} AS score
       FROM names n WHERE (${conditions.length ? conditions.join(" OR ") : "false"})`;
    found = `names AS MATERIALIZED (
         SELECT p.id, p.name, p.sku, bp.display_order,
                regexp_replace(lower(p.name), '([0-9])([a-z])', '\\1 \\2', 'g') AS plain ${sold}
       ),
       typed AS MATERIALIZED (${matching(asTyped)}),
       found AS (SELECT * FROM typed UNION ALL ${matching(withTypos)} AND NOT EXISTS (SELECT 1 FROM typed))`;
  }

  const order = (t: string) => `${t}.whole_word DESC, ${t}.score DESC, ${t}.display_order, ${t}.name, ${t}.id`;
  const res = await db.query<ProductRow>(
    `WITH ${found},
     page AS (SELECT * FROM found ORDER BY ${order("found")} LIMIT ${param(opts.limit)} OFFSET ${param(opts.offset ?? 0)})
     SELECT ${PRODUCT_COLUMNS}
     FROM page
     JOIN branch_products bp ON bp.branch_id = $1 AND bp.product_id = page.id
     JOIN products p ON p.id = page.id${SELLABLE_JOINS}
     ORDER BY ${order("page")}`,
    params,
  );
  return res.rows;
}

// The branch's products matching what a customer typed, tolerant of typos and synonyms; no LLM involved.
// Shared by the catalog and the assistant. Blank text matches nothing.
export async function searchProducts(
  db: Db,
  branchId: string,
  text: string,
  limit: number,
  opts: Omit<ProductFilter, "limit"> = {},
): Promise<ProductRow[]> {
  const query = text.trim();
  return query ? queryProducts(db, branchId, query, { ...opts, limit }) : [];
}

export async function listProducts(
  db: Db,
  branchId: string,
  opts: { category?: string; q?: string; discounted?: boolean; page: number },
): Promise<{ rows: ProductRow[]; hasMore: boolean }> {
  const filter = { category: opts.category, discounted: opts.discounted, limit: PAGE_SIZE + 1, offset: (opts.page - 1) * PAGE_SIZE };
  const rows = opts.q
    ? await searchProducts(db, branchId, opts.q, filter.limit, filter)
    : await queryProducts(db, branchId, "", filter);
  return { rows: rows.slice(0, PAGE_SIZE), hasMore: rows.length > PAGE_SIZE };
}

// The products this branch sells among these, in the given order.
export async function listProductsByIds(db: Db, branchId: string, ids: readonly string[]): Promise<ProductRow[]> {
  if (ids.length === 0) return [];
  const res = await db.query<ProductRow>(
    `SELECT ${PRODUCT_COLUMNS}
     FROM branch_products bp JOIN products p ON p.id = bp.product_id${SELLABLE_JOINS}
     WHERE bp.branch_id = $1 AND bp.product_id = ANY($2::uuid[]) AND bp.is_active
     ORDER BY array_position($2::uuid[], bp.product_id)`,
    [branchId, ids],
  );
  return res.rows;
}

// One product as the branch's customers see it; null when the branch does not sell it, hides it or is closed.
export async function getProduct(db: Db, branchId: string, productId: string): Promise<ProductDetailRow | null> {
  const res = await db.query<ProductDetailRow>(
    `SELECT ${PRODUCT_COLUMNS}, p.description, p.specs, ${imageUrlsSql("p")} AS image_urls
     FROM branch_products bp JOIN products p ON p.id = bp.product_id
     JOIN branches b ON b.id = bp.branch_id AND b.is_active${SELLABLE_JOINS}
     WHERE bp.branch_id = $1 AND bp.product_id = $2 AND bp.is_active`,
    [branchId, productId],
  );
  return res.rows[0] ?? null;
}

const variantsWhere = (groups: string) => `
  SELECT p.id, p.name, g.id AS group_id, g.name AS group_name, p.variant_label, bp.price,
         GREATEST(${SELLABLE_EXPR}, 0) AS sellable_qty, p.is_ecer
  FROM branch_products bp JOIN products p ON p.id = bp.product_id
  JOIN product_groups g ON g.id = p.group_id${SELLABLE_JOINS}
  WHERE bp.branch_id = $1 AND bp.is_active AND p.group_id ${groups}
  ORDER BY p.variant_sort, p.weight_kg, p.name`;

// The variants this branch sells in the given groups, in button order.
export async function listVariants(db: Db, branchId: string, groupIds: readonly string[]): Promise<VariantRow[]> {
  if (groupIds.length === 0) return [];
  return (await db.query<VariantRow>(variantsWhere("= ANY($2)"), [branchId, groupIds])).rows;
}

// The same for the group a product belongs to; empty when it has none.
export async function listVariantsOf(db: Db, branchId: string, productId: string): Promise<VariantRow[]> {
  const ofProduct = "= (SELECT group_id FROM products WHERE id = $2)";
  return (await db.query<VariantRow>(variantsWhere(ofProduct), [branchId, productId])).rows;
}

// Empty for a closed or unknown branch, so callers need to ask whether the branch is active only when this is empty.
export async function listCategories(db: Db, branchId: string): Promise<string[]> {
  const res = await db.query<{ category: string }>(
    `SELECT DISTINCT p.category FROM branches b
     JOIN branch_products bp ON bp.branch_id = b.id AND bp.is_active JOIN products p ON p.id = bp.product_id
     WHERE b.id = $1 AND b.is_active ORDER BY p.category`,
    [branchId],
  );
  return res.rows.map((r) => r.category);
}
