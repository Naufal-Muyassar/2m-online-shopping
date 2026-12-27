import { z } from "zod";

// Empty values in .env count as unset.
const optionalString = z.string().optional().transform((v) => (v ? v : undefined));

const ROUTING_PROVIDER_NAMES = ["ors", "osrm"] as const;
function parseRoutingProviders(raw: string): (typeof ROUTING_PROVIDER_NAMES)[number][] {
  const names = raw.split(",").map((s) => s.trim().toLowerCase()).filter((s) => s && s !== "off");
  return [...new Set(names)].filter((n): n is (typeof ROUTING_PROVIDER_NAMES)[number] =>
    (ROUTING_PROVIDER_NAMES as readonly string[]).includes(n),
  );
}

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().default(3000),
  LOG_LEVEL: z.string().default("info"),
  DATABASE_URL: z.string().min(1),
  // Supabase poolers present a certificate chain Node does not trust; "true" encrypts without verifying it.
  DATABASE_SSL: z.enum(["true", "false"]).default("false").transform((v) => v === "true"),
  // Schema that holds this application's tables. On the shared Supabase project it is "online": public belongs to
  // another application there, with tables of the same names.
  DATABASE_SCHEMA: optionalString.pipe(z.string().max(63).regex(/^[a-z_][a-z0-9_]*$/).default("public")),
  // Connections per process. A worker running as its own process opens this many again.
  // At least 2: the outbox worker holds one connection while its handlers open another.
  DATABASE_POOL_MAX: optionalString.pipe(z.coerce.number().int().min(2).default(5)),
  // Stock counters live here (fast path of reservations). Falls back to a local Redis outside production.
  REDIS_URL: optionalString.pipe(z.string().url().optional()),
  JWT_ACCESS_SECRET: z.string().min(16),
  ACCESS_TOKEN_TTL_SEC: z.coerce.number().int().default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().default(30),
  S3_ENDPOINT: z.string().min(1),
  S3_REGION: z.string().default("us-east-1"),
  S3_BUCKET: z.string().min(1),
  S3_ACCESS_KEY: z.string().min(1),
  S3_SECRET_KEY: z.string().min(1),
  S3_FORCE_PATH_STYLE: z.enum(["true", "false"]).default("true").transform((v) => v === "true"),
  MIDTRANS_SERVER_KEY: optionalString,
  MIDTRANS_IS_PRODUCTION: z.enum(["true", "false"]).default("false").transform((v) => v === "true"),
  // Defaults to mock outside production and to Midtrans in production.
  PAYMENT_PROVIDER: z.enum(["midtrans", "mock"]).optional(),
  // Simulated payments are the official demo path. Defaults to true outside production, false in production.
  DEMO_MODE: z.enum(["true", "false"]).optional().transform((v) => (v === undefined ? undefined : v === "true")),
  // Outbox worker, stock sweeper and payment reconciliation inside the API process. Defaults to true outside
  // production or in demo mode; a real production deployment runs worker.ts as its own process.
  RUN_WORKER_IN_PROCESS: z.enum(["true", "false"]).optional().transform((v) => (v === undefined ? undefined : v === "true")),
  // Public origin of customer-web; Midtrans or the mock pay page sends the customer back to it.
  CUSTOMER_WEB_URL: z.string().url().default("http://localhost:5171"),
  // Public origin of this API, for the live stock stream: static-site rewrites buffer a never-ending response, so
  // the browser opens the stream here directly. Render sets RENDER_EXTERNAL_URL on every web service.
  PUBLIC_API_URL: z.string().url().optional(),
  RENDER_EXTERNAL_URL: z.string().url().optional(),
  // A courier may mark an order DELIVERED only within this many metres of the delivery address (GPS accuracy up to
  // 100 m is added as slack). 0 turns the check off, for a hosted demo where testers are not at the seeded addresses.
  DELIVERY_GEOFENCE_M: z.coerce.number().int().min(0).default(300),
  // Average courier speed used only for the customer-facing ETA estimate.
  TRACKING_AVG_SPEED_KMH: z.coerce.number().positive().default(20),
  // Road routing for tracking distance/ETA, tried in order: "ors,osrm" (default), "osrm", or "off". ors is skipped
  // without ORS_API_KEY. Tests default to off so they never call out. Prices never use this (see ADR 0001).
  ROUTING_PROVIDERS: optionalString,
  ORS_API_KEY: optionalString,
  ORS_BASE_URL: z.string().url().default("https://api.heigit.org/openrouteservice"),
  OSRM_BASE_URL: z.string().url().default("https://router.project-osrm.org"),
  // Internal ML service. Without both, the assistant answers AI_UNAVAILABLE and the rest of the app is unaffected.
  ML_API_URL: optionalString.pipe(z.string().url().optional()),
  ML_API_KEY: optionalString,
  ML_API_TIMEOUT_MS: z.coerce.number().int().positive().default(8000),
  // Assistant questions allowed per day (Asia/Jakarta), counted from llm_usage.
  ASSISTANT_DAILY_LIMIT_PER_USER: z.coerce.number().int().min(0).default(20),
  ASSISTANT_DAILY_LIMIT_GLOBAL: z.coerce.number().int().min(0).default(500),
  // Intent router (docs/design/ds-ae-router.md). "false" sends every question straight to /v1/chat.
  ASSISTANT_ROUTER_ENABLED: z.enum(["true", "false"]).default("true").transform((v) => v === "true"),
  // Answers built from our own data cost no tokens and have their own daily cap per account or chat.
  ASSISTANT_DAILY_TEMPLATE_LIMIT: z.coerce.number().int().min(0).default(60),
  // Telegram bot (WP-40). Without both, POST /api/v1/webhooks/telegram answers 404. The secret is the
  // secret_token given to setWebhook: Telegram allows 1-256 characters of A-Z, a-z, 0-9, _ and -.
  TELEGRAM_BOT_TOKEN: optionalString,
  TELEGRAM_WEBHOOK_SECRET: optionalString.pipe(
    z.string().min(16).max(256).regex(/^[A-Za-z0-9_-]+$/).optional(),
  ),
  TELEGRAM_API_URL: z.string().url().default("https://api.telegram.org"),
  // A Telegram chat has no account, so its daily cap is counted per chat; it shares the global cap above.
  TELEGRAM_DAILY_LIMIT_PER_CHAT: z.coerce.number().int().min(0).default(20),
  TELEGRAM_MESSAGES_PER_MINUTE: z.coerce.number().int().min(1).default(6),
}).superRefine((e, ctx) => {
  const provider = e.PAYMENT_PROVIDER ?? (e.NODE_ENV === "production" ? "midtrans" : "mock");
  const demoMode = e.DEMO_MODE ?? e.NODE_ENV !== "production";
  if (provider === "mock" && !demoMode) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["PAYMENT_PROVIDER"], message: "mock requires DEMO_MODE=true" });
  }
  if (provider === "midtrans" && !e.MIDTRANS_SERVER_KEY) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["MIDTRANS_SERVER_KEY"], message: "required when PAYMENT_PROVIDER=midtrans" });
  }
  if (e.MIDTRANS_IS_PRODUCTION && e.MIDTRANS_SERVER_KEY?.startsWith("SB-")) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["MIDTRANS_IS_PRODUCTION"], message: "must be false with a sandbox (SB-) server key" });
  }
  if (e.NODE_ENV === "production" && !e.REDIS_URL) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["REDIS_URL"], message: "required in production" });
  }
}).transform((e) => {
  const demoMode = e.DEMO_MODE ?? e.NODE_ENV !== "production";
  return {
    ...e,
    DEMO_MODE: demoMode,
    PAYMENT_PROVIDER: e.PAYMENT_PROVIDER ?? (e.NODE_ENV === "production" ? ("midtrans" as const) : ("mock" as const)),
    RUN_WORKER_IN_PROCESS: e.RUN_WORKER_IN_PROCESS ?? (e.NODE_ENV !== "production" || demoMode),
    ROUTING_PROVIDERS: parseRoutingProviders(e.ROUTING_PROVIDERS ?? (e.NODE_ENV === "test" ? "off" : "ors,osrm")),
  };
});

// Throws a ZodError on an invalid environment.
export function parseEnv(source: NodeJS.ProcessEnv) {
  return schema.parse(source);
}

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error("Invalid environment:", parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;
