import { z } from "zod";
import { ASSISTANT_INTENTS, assistantSourceSchema } from "@2m/shared";
import { env } from "../../config/env";
import { AppError } from "../../shared/errors";
import { logger } from "../../shared/logger";

// Mirrors POST /v1/chat in contracts/ml-api.openapi.json.
export interface MlChatRequest {
  message: string;
  history?: { role: "user" | "assistant"; text: string }[];
  context?: { branch_id: string };
}

const chatResponseSchema = z.object({
  answer: z.string().min(1),
  intent: z.enum(ASSISTANT_INTENTS),
  sources: z.array(assistantSourceSchema),
  fallback_used: z.boolean(),
  usage: z.object({
    model: z.string(),
    prompt_version: z.string(),
    input_tokens: z.number().int().min(0),
    output_tokens: z.number().int().min(0),
    latency_ms: z.number().int().min(0),
    cached: z.boolean(),
  }),
});
export type MlChatResponse = z.infer<typeof chatResponseSchema>;

// Mirrors POST /v1/intent in contracts/ml-api.openapi.json.
const intentScoreSchema = z.object({ intent: z.enum(ASSISTANT_INTENTS), confidence: z.number().min(0).max(1) });
const intentResponseSchema = intentScoreSchema.extend({
  alternatives: z.array(intentScoreSchema).max(2),
  model_version: z.string(),
});
export type MlIntentResponse = z.infer<typeof intentResponseSchema>;

const RETRY_DELAY_MS = 200;

export const unavailable = () => new AppError(503, "AI_UNAVAILABLE", "Assistant is unavailable");
const timedOut = () => new AppError(504, "AI_TIMEOUT", "Assistant took too long");

export const mlConfigured = () => Boolean(env.ML_API_URL && env.ML_API_KEY);

function errorForStatus(status: number): AppError {
  if (status === 413) return new AppError(413, "AI_INPUT_TOO_LONG", "Message is too long");
  if (status === 429) return new AppError(429, "AI_BUDGET_EXCEEDED", "Assistant budget used up", { scope: "service" });
  if (status === 504) return timedOut();
  return unavailable();
}

// One retry, only for network errors and 5xx. A timeout is not retried: it would double the wait and the LLM cost.
interface PostOptions {
  timeoutMs?: number;
  attempts?: number;
}

async function mlPost<T>(path: string, body: unknown, schema: z.ZodType<T>, options: PostOptions = {}): Promise<T> {
  const { timeoutMs = env.ML_API_TIMEOUT_MS, attempts = 2 } = options;
  const url = new URL(path, env.ML_API_URL);
  // A sleeping instance needs far longer than ML_API_TIMEOUT_MS to boot; wait for that here, not in the call.
  if (asleep()) await wake();
  for (let attempt = 1; ; attempt++) {
    const last = attempt === attempts;
    let status: number;
    let payload: unknown;
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Internal-Key": env.ML_API_KEY! },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
      status = res.status;
      lastContact = Date.now();
      payload = res.ok ? await res.json() : await res.text();
    } catch (err) {
      if (err instanceof Error && err.name === "TimeoutError") throw timedOut();
      logger.warn({ attempt, reason: err instanceof Error ? err.message : "unknown" }, "ml-api call failed");
      if (last) throw unavailable();
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
      continue;
    }
    if (status === 200) {
      const parsed = schema.safeParse(payload);
      if (parsed.success) return parsed.data;
      logger.error("ml-api answered outside the contract");
      throw unavailable();
    }
    logger.warn({ attempt, status }, "ml-api returned an error");
    if (status < 500 || last) throw errorForStatus(status);
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
  }
}

export const mlChat = (body: MlChatRequest) => mlPost("/v1/chat", body, chatResponseSchema);

// Render's free plan puts ml-api to sleep after 15 idle minutes, and booting it takes far longer than
// ML_API_TIMEOUT_MS. Before a call to an instance that may be asleep, /health (which never calls the LLM)
// is awaited first, so the question waits for the boot instead of timing out. Opening the assistant starts
// the same wake-up early, while the customer is still typing. One wake-up at a time is shared by every caller.
const IDLE_SLEEP_MS = 10 * 60_000;
const WAKE_TIMEOUT_MS = 60_000;
let lastContact = 0;
let waking: Promise<void> | undefined;

const asleep = () => Date.now() - lastContact > IDLE_SLEEP_MS;

function wake(): Promise<void> {
  waking ??= fetch(new URL("/health", env.ML_API_URL), { signal: AbortSignal.timeout(WAKE_TIMEOUT_MS) })
    .then(() => {
      lastContact = Date.now();
    })
    .catch(() => {
      logger.warn("ml-api did not wake up");
    })
    .finally(() => {
      waking = undefined;
    });
  return waking;
}

export function mlWarmup(): void {
  if (mlConfigured() && asleep()) void wake();
}

/** Tests only: makes the next call treat ml-api as asleep again. */
export function forgetMlContact(): void {
  lastContact = 0;
}

// `text` must already be masked (mask.ts), like every message that leaves for ml-api.
export const mlIntent = (text: string, options?: PostOptions) =>
  mlPost("/v1/intent", { text }, intentResponseSchema, options);

// Mirrors POST /v1/predict/eta in contracts/ml-api.openapi.json. No customer data: only the order's shape.
export interface MlEtaRequest {
  distance_km: number;
  weight_kg: number | null;
  item_count: number;
  hour: number;
  dow: number;
  motor_cluster: "A" | "B" | null;
}

const etaResponseSchema = z.object({
  eta_minutes: z.number().int().min(1),
  eta_range_minutes: z.tuple([z.number().int().min(1), z.number().int().min(1)]),
  weight_imputed: z.boolean(),
  model_version: z.string(),
});
export type MlEtaResponse = z.infer<typeof etaResponseSchema>;

export const mlPredictEta = (body: MlEtaRequest) => mlPost("/v1/predict/eta", body, etaResponseSchema);

// Mirrors POST /v1/sentiment in contracts/ml-api.openapi.json. `text` must already be masked (mask.ts).
const sentimentResponseSchema = z.object({
  sentiment: z.enum(["positif", "negatif"]),
  confidence: z.number().min(0).max(1),
  model_version: z.string(),
});
export type MlSentimentResponse = z.infer<typeof sentimentResponseSchema>;

export const mlSentiment = (text: string) => mlPost("/v1/sentiment", { text }, sentimentResponseSchema);
