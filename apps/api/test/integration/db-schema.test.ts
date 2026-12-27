import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assertLocalDatabase, migrate, reset, seedDemo } from "../../scripts/db-tasks";
import { dbTarget, pool } from "../../src/shared/db";
import type { DbTarget } from "../../src/shared/db-schema";

const tag = randomUUID().slice(0, 8);
const target: DbTarget = { ...dbTarget, schema: `test_schema_${tag}` };
const otherRole = `test_role_${tag}`;
const otherTable = `test_other_${tag}`;

// Creating schemas and roles needs a superuser, which the role of the shared database is not.
const { rows } = await pool.query<{ rolsuper: boolean }>("SELECT rolsuper FROM pg_roles WHERE rolname = current_user");
const isSuperuser = rows[0]!.rolsuper;

const tablesOf = async (schema: string) =>
  (
    await pool.query<{ tablename: string; rowsecurity: boolean }>(
      "SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname = $1 AND tableowner = current_user ORDER BY tablename",
      [schema],
    )
  ).rows;

afterAll(async () => {
  await pool.end();
});

describe("reset guard", () => {
  it.each([
    "postgres://online_app:x@aws-1-ap-southeast-1.pooler.supabase.com:5432/postgres",
    "postgres://app:app@192.168.1.10:5432/sembako",
    // pg connects to the `host` parameter, not to localhost.
    "postgres://app:app@localhost:5432/sembako?host=db.example.com",
  ])("refuses %s", (url) => {
    expect(() => assertLocalDatabase(url)).toThrow(/not on localhost/);
  });

  it.each(["postgres://app:app@localhost:5432/sembako", "postgres://app:app@127.0.0.1:5432/sembako"])(
    "allows %s",
    (url) => {
      expect(() => assertLocalDatabase(url)).not.toThrow();
    },
  );

  it("refuses before it connects", async () => {
    // .invalid never resolves, so a connection attempt would fail with a DNS error instead.
    const url = "postgres://app:app@db.invalid:5432/sembako";
    await expect(reset({ ...target, url })).rejects.toThrow(/not on localhost/);
  });
});

describe("the schema the API uses", () => {
  it("has row level security on every table", async () => {
    const tables = await tablesOf(dbTarget.schema);
    expect(tables.length).toBeGreaterThan(30);
    expect(tables.filter((t) => !t.rowsecurity)).toEqual([]);
  });
});

describe.skipIf(!isSuperuser)("another schema in the same database", () => {
  beforeAll(async () => {
    await pool.query(`CREATE ROLE ${otherRole}`);
    await pool.query(`CREATE TABLE public.${otherTable} (id int)`);
    await pool.query(`INSERT INTO public.${otherTable} VALUES (1)`);
    await pool.query(`ALTER TABLE public.${otherTable} OWNER TO ${otherRole}`);
    await migrate(target);
  });

  afterAll(async () => {
    await pool.query(`DROP TABLE IF EXISTS public.${otherTable}`);
    await pool.query(`DROP SCHEMA IF EXISTS "${target.schema}" CASCADE`);
    await pool.query(`DROP ROLE IF EXISTS ${otherRole}`);
  });

  it("gets the same tables, all with row level security", async () => {
    const tables = await tablesOf(target.schema);
    expect(tables.map((t) => t.tablename)).toEqual((await tablesOf(dbTarget.schema)).map((t) => t.tablename));
    expect(tables.filter((t) => !t.rowsecurity)).toEqual([]);
  });

  it("pins the search_path of the append-only triggers", async () => {
    const res = await pool.query<{ proname: string; proconfig: string[] | null }>(
      `SELECT p.proname, p.proconfig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = $1 AND p.proname IN ('reject_mutation', 'reject_ledger_change') ORDER BY p.proname`,
      [target.schema],
    );
    expect(res.rows).toEqual([
      { proname: "reject_ledger_change", proconfig: ['search_path=""'] },
      { proname: "reject_mutation", proconfig: ['search_path=""'] },
    ]);
  });

  it("resets only itself and seeds only when empty", async () => {
    await seedDemo(target, "not-a-real-hash", true);
    await expect(seedDemo(target, "not-a-real-hash", false)).rejects.toThrow(/already has users or branches/);

    await reset(target);

    expect((await pool.query(`SELECT 1 FROM "${target.schema}".users`)).rowCount).toBe(0);
    expect((await pool.query(`SELECT 1 FROM public.${otherTable}`)).rowCount).toBe(1);
    expect((await tablesOf(dbTarget.schema)).length).toBeGreaterThan(30);
  });

  it("refuses to reset a schema that holds a table of another role", async () => {
    await pool.query(`CREATE TABLE "${target.schema}".${otherTable} (id int)`);
    await pool.query(`ALTER TABLE "${target.schema}".${otherTable} OWNER TO ${otherRole}`);
    await expect(reset(target)).rejects.toThrow(new RegExp(`${otherTable} belongs to ${otherRole}`));
    expect((await pool.query(`SELECT 1 FROM "${target.schema}".${otherTable}`)).rowCount).toBe(0);
  });
});
