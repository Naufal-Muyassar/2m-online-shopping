import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pool } from "../../src/shared/db";
import { createFixture, type Fixture } from "../../src/modules/orders/test-fixtures";
import { listProducts, searchProducts } from "../../src/modules/catalog/repo";

let fx: Fixture;
let other: Fixture;
const tag = randomUUID().slice(0, 8);
const skuOf = (name: string) => `S-${tag}-${name}`;

beforeAll(async () => {
  fx = await createFixture(pool);
  other = await createFixture(pool);
  const names = [
    "Beras Medium 10 kg",
    "Beras Premium 5kg",
    "Gula Pasir 1 kg",
    "Minyak Goreng 2 L",
    "Telur Ayam 1 kg",
    "Sabun Cuci Piring 800 ml",
    "Garam Dapur 500 g",
    "Kecap Manis 275 ml",
    "Tisu Gulung isi 4",
  ];
  for (const name of [...names, "Beras Disembunyikan"]) {
    const id = (
      await pool.query<{ id: string }>(
        "INSERT INTO products (sku, name, unit, category, weight_kg) VALUES ($1, $2, 'pcs', 'test', 1) RETURNING id",
        [skuOf(name), name],
      )
    ).rows[0]!.id;
    await pool.query("INSERT INTO branch_products (branch_id, product_id, price, is_active) VALUES ($1, $2, 1000, $3)", [
      fx.branchId,
      id,
      names.includes(name),
    ]);
  }
});

afterAll(async () => {
  await pool.end();
});

const found = async (text: string, limit = 10) => (await searchProducts(pool, fx.branchId, text, limit)).map((p) => p.name);

describe("catalog search", () => {
  it.each([
    ["telor", "Telur Ayam 1 kg"],
    ["bras premium", "Beras Premium 5kg"],
    ["minyk goreng", "Minyak Goreng 2 L"],
    ["kecpa manis", "Kecap Manis 275 ml"],
  ])("tolerates the typo %s", async (text, name) => {
    expect((await found(text))[0]).toBe(name);
  });

  it.each([
    ["migor", "Minyak Goreng 2 L"],
    ["migor 2l", "Minyak Goreng 2 L"],
    ["gula putih", "Gula Pasir 1 kg"],
    ["sunlight", "Sabun Cuci Piring 800 ml"],
    ["endog", "Telur Ayam 1 kg"],
    ["minyak 2 liter", "Minyak Goreng 2 L"],
  ])("understands the synonym in %s", async (text, name) => {
    expect(await found(text)).toEqual([name]);
  });

  it("reads sizes written with or without a space, and keeps numbers whole", async () => {
    expect(await found("beras 5 kg")).toEqual(["Beras Premium 5kg"]);
    expect(await found("BERAS 10KG")).toEqual(["Beras Medium 10 kg"]);
    expect(await found("garam 5")).toEqual([]);
  });

  it("still matches part of a name and the SKU", async () => {
    expect((await found("ber")).sort()).toEqual(["Beras Medium 10 kg", "Beras Premium 5kg"]);
    expect(await found(skuOf("Gula Pasir 1 kg"))).toEqual(["Gula Pasir 1 kg"]);
  });

  it("leaves typo matches out when something matches as typed", async () => {
    expect(await found("gula")).toEqual(["Gula Pasir 1 kg"]);
  });

  it("returns nothing for unknown words, blank text, or wildcard characters", async () => {
    for (const text of ["semen", "beras semen", "   ", "%", "_"]) expect(await found(text)).toEqual([]);
  });

  it("stays inside the branch and respects the limit", async () => {
    expect(await searchProducts(pool, other.branchId, "beras", 10)).toEqual([]);
    expect(await found("beras", 1)).toHaveLength(1);
  });

  it("is what the catalog list uses", async () => {
    const { rows, hasMore } = await listProducts(pool, fx.branchId, { q: "migor", page: 1 });
    expect(rows.map((r) => r.name)).toEqual(["Minyak Goreng 2 L"]);
    expect(hasMore).toBe(false);
    expect((await listProducts(pool, fx.branchId, { q: "migor", category: "beras", page: 1 })).rows).toEqual([]);
  });
});
