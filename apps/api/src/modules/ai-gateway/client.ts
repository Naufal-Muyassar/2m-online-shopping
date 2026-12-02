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
async function mlPost<T>(path: string, body: unknown, schema: z.ZodType<T>): Promise<T> {
  const url = new URL(path, env.ML_API_URL);
  for (let attempt = 1; ; attempt++) {
    const last = attempt === 2;
    let status: number;
    let payload: unknown;
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Internal-Key": env.ML_API_KEY! },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(env.ML_API_TIMEOUT_MS),
      });
      status = res.status;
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

// Render's free plan puts ml-api to sleep when idle, and waking it takes longer than ML_API_TIMEOUT_MS.
// Opening the assistant wakes it while the customer is still typing. /health never calls the LLM.
const WARMUP_EVERY_MS = 5 * 60_000;
const WARMUP_TIMEOUT_MS = 90_000;
let lastWarmup = 0;

export function mlWarmup(): void {
  if (!mlConfigured() || Date.now() - lastWarmup < WARMUP_EVERY_MS) return;
  lastWarmup = Date.now();
  fetch(new URL("/health", env.ML_API_URL), { signal: AbortSignal.timeout(WARMUP_TIMEOUT_MS) }).catch(() => {
    lastWarmup = 0;
  });
}

// `text` must already be masked (mask.ts), like every message that leaves for ml-api.
export const mlIntent = (text: string) => mlPost("/v1/intent", { text }, intentResponseSchema);
