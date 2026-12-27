import type { ClientBase, ClientConfig } from "pg";

// On the shared Supabase project, extensions (pg_trgm for word_similarity()) live in this schema. Postgres skips a
// schema that does not exist, so it is safe to list it everywhere.
const EXTENSIONS_SCHEMA = "extensions";

export interface DbTarget {
  url: string;
  ssl: boolean;
  schema: string;
}

export function clientConfig(target: Pick<DbTarget, "url" | "ssl">): ClientConfig {
  return {
    connectionString: target.url,
    ssl: target.ssl ? { rejectUnauthorized: false } : undefined,
  };
}

export const searchPath = (schema: string): string[] => [schema, EXTENSIONS_SCHEMA];

// The name is quoted, not escaped: DATABASE_SCHEMA only allows a-z, 0-9 and underscores (config/env.ts).
export async function useSchema(client: ClientBase, schema: string): Promise<void> {
  // The default keeps the search_path the server gives, as before DATABASE_SCHEMA existed.
  if (schema === "public") return;
  await client.query(`SET search_path TO ${searchPath(schema).map((s) => `"${s}"`).join(", ")}`);
}
