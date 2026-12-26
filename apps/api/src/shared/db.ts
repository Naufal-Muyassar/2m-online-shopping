import { Pool, type PoolClient } from "pg";
import { env } from "../config/env";
import { logger } from "./logger";

// A new connection to the hosted database costs about half a second (TLS plus the pooler's login), and pg closes idle
// ones after 10 s by default, so nearly every visitor paid for one. These stay open; more are opened under load, up to
// `max`, and closed again when idle. Supabase's session pooler allows 15 clients by default, and two instances overlap
// during a deploy, so keep POOL_MIN low.
const POOL_MIN = 4;

export const pool = new Pool({
  connectionString: env.DATABASE_URL,
  ssl: env.DATABASE_SSL ? { rejectUnauthorized: false } : undefined,
  min: POOL_MIN,
  max: 10,
  idleTimeoutMillis: 60_000,
  // Fail instead of hanging when the database cannot be reached.
  connectionTimeoutMillis: 15_000,
  keepAlive: true,
});

// The server or the pooler may drop an idle connection. The pool replaces it, but without a listener the error event
// would end the process.
pool.on("error", (err) => logger.warn({ err }, "idle database connection lost"));

// Opens the connections the pool keeps, so the first visitors after a start do not wait for them.
export async function warmPool(): Promise<void> {
  const clients = await Promise.allSettled(Array.from({ length: POOL_MIN }, () => pool.connect()));
  for (const c of clients) {
    if (c.status === "fulfilled") c.value.release();
    else logger.warn({ err: c.reason as unknown }, "could not open a database connection at start");
  }
}

export type Tx = PoolClient;

export async function withTransaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  // The pool listens for errors on idle connections only. One that drops here fails the next statement below.
  const onError = (err: Error) => logger.warn({ err }, "database connection lost during a transaction");
  client.on("error", onError);
  let broken: Error | undefined;
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch((e: Error) => {
      broken = e;
    });
    throw err;
  } finally {
    client.removeListener("error", onError);
    // A connection that could not even roll back is closed instead of reused.
    client.release(broken);
  }
}
