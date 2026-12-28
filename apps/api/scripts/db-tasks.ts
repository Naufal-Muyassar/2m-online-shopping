import { fileURLToPath } from "node:url";
import { Client } from "pg";
import runner from "node-pg-migrate";
import { connectClient } from "../src/shared/db";
import { clientConfig, searchPath, type DbTarget } from "../src/shared/db-schema";
import { seedBase, seedDemoOrders } from "../../../db/seeds/demo";

const migrationsDir = fileURLToPath(new URL("../../../db/migrations", import.meta.url));
const LOCAL_HOSTS = ["localhost", "127.0.0.1"];

async function withClient<T>(target: DbTarget, fn: (c: Client) => Promise<T>): Promise<T> {
  const client = await connectClient(target);
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

export async function migrate(target: DbTarget): Promise<void> {
  // Looked up first because CREATE SCHEMA IF NOT EXISTS needs CREATE on the database even when the schema exists,
  // and the application's role on the shared database does not have it.
  await withClient(target, async (c) => {
    const found = await c.query("SELECT 1 FROM pg_namespace WHERE nspname = $1", [target.schema]);
    if (found.rowCount === 0) await c.query(`CREATE SCHEMA "${target.schema}"`);
  });
  await runner({
    databaseUrl: clientConfig(target),
    dir: migrationsDir,
    direction: "up",
    schema: searchPath(target.schema),
    migrationsSchema: target.schema,
    migrationsTable: "pgmigrations",
    count: Infinity,
    log: () => {},
  });
}

// Other applications can live in the same database, so a reset is only for a database on this machine. This reads
// the host pg itself would connect to: a `?host=` parameter or PGHOST can differ from the host in the URL.
export function assertLocalDatabase(url: string): void {
  const { host } = new Client({ connectionString: url });
  if (!LOCAL_HOSTS.includes(host)) {
    throw new Error(`Refusing to reset a database that is not on localhost (host: ${host})`);
  }
}

// Drops and recreates the application's own schema, then migrates it. Other schemas are never touched.
export async function reset(target: DbTarget): Promise<void> {
  assertLocalDatabase(target.url);
  await withClient(target, async (c) => {
    const foreign = await c.query<{ relname: string; owner: string }>(
      `SELECT c.relname, pg_get_userbyid(c.relowner) AS owner
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = $1 AND pg_get_userbyid(c.relowner) <> current_user
       LIMIT 1`,
      [target.schema],
    );
    const other = foreign.rows[0];
    if (other) {
      throw new Error(`Refusing to reset schema ${target.schema}: ${other.relname} belongs to ${other.owner}`);
    }
    await c.query(`DROP SCHEMA IF EXISTS "${target.schema}" CASCADE; CREATE SCHEMA "${target.schema}";`);
  });
  await migrate(target);
}

// Fills an empty, migrated schema. It never deletes anything, so it is also the way to seed a hosted demo.
export async function seedDemo(target: DbTarget, passwordHash: string, withOrders: boolean): Promise<void> {
  await withClient(target, async (c) => {
    await c.query("BEGIN");
    try {
      const used = await c.query("SELECT 1 FROM users UNION ALL SELECT 1 FROM branches LIMIT 1");
      if (used.rowCount) throw new Error(`Refusing to seed: schema ${target.schema} already has users or branches`);
      await seedBase(c, passwordHash);
      if (withOrders) await seedDemoOrders(c);
      await c.query("COMMIT");
    } catch (err) {
      await c.query("ROLLBACK");
      throw err;
    }
  });
}
