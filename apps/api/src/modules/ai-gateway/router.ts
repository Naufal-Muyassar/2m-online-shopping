// Picks who answers a question, following docs/design/ds-ae-router.md: ml-api names the intent, then either a
// template handler in Node answers from our own data, or the question goes on to /v1/chat.
import type { AssistantCard, AssistantIntent } from "@2m/shared";
import { env } from "../../config/env";
import { logger } from "../../shared/logger";
import { mlIntent, type MlIntentResponse } from "./client";
import { complaintHandoff, handoffCard } from "./complaint-handoff";
import { ORDER_CODE } from "./mask";
import { orderStatus } from "./order-status";
import { shippingAnswer } from "./shipping-answer";
import { asksVariant, stockAnswer } from "./stock-answer";

// The thresholds below were measured on this model. Another model may spread its confidence very differently, so
// until they are calibrated again every question goes to chat.
export const INTENT_MODEL_VERSION = "intent-v1-a-45ada3d9";
const INTENT_TIMEOUT_MS = 1500;
const MAX_CODES = 3;

export type Channel = "app" | "telegram";
export type HandlerName = "cek_pesanan" | "tanya_produk" | "tanya_ongkir" | "komplain";

export interface RouteRequest {
  channel: Channel;
  userId: string | null;
  branchId: string | null;
  // Already masked. Order codes are only in `codes`, which lives no longer than the request.
  message: string;
  codes: string[];
}

export interface TemplateReply {
  answer: string;
  card?: AssistantCard;
}

// Null means "not mine after all" (no matching product, no branch): the question goes to chat.
export type Handler = (req: RouteRequest) => Promise<TemplateReply | null>;

export const handlers: Record<HandlerName, Handler> = {
  cek_pesanan: orderStatus,
  tanya_produk: stockAnswer,
  tanya_ongkir: shippingAnswer,
  komplain: complaintHandoff,
};

interface Gate {
  confidence: number;
  margin?: number;
  channels: readonly Channel[];
}

export const GATES: Record<HandlerName, Gate> = {
  cek_pesanan: { confidence: 0.35, channels: ["app", "telegram"] },
  tanya_produk: { confidence: 0.3, channels: ["app"] },
  tanya_ongkir: { confidence: 0.35, channels: ["app"] },
  komplain: { confidence: 0.3, margin: 0.1, channels: ["app", "telegram"] },
};

// The model spreads size and "ecer" questions thinly (0.27 to 0.29 for plain ones). When it already ranks them as
// product questions, those words are evidence enough: the handler hands anything without a matching product to chat.
const VARIANT_CONFIDENCE = 0.25;

const isGated = (intent: AssistantIntent): intent is HandlerName => Object.hasOwn(GATES, intent);

/** The order codes in a raw message, in the official `ORD-YYMMDD-XXXX` form. Call it before masking. */
export function extractOrderCodes(raw: string): string[] {
  const codes = (raw.match(ORDER_CODE) ?? []).map((m) => {
    const bare = m.toUpperCase().replace(/[^A-Z0-9]/g, "");
    return `ORD-${bare.slice(3, 9)}-${bare.slice(9)}`;
  });
  return [...new Set(codes)].slice(0, MAX_CODES);
}

const onlyOrderCodes = (masked: string) =>
  masked.includes("[kode_pesanan]") && !/[\p{L}\p{N}]/u.test(masked.replaceAll("[kode_pesanan]", ""));

export interface Decision {
  handler: HandlerName | null;
  intent: AssistantIntent;
  confidence: number;
  margin: number;
  // True when the intent has a handler on this channel but its gate was not passed.
  belowThreshold: boolean;
}

export function decide(scored: MlIntentResponse, channel: Channel, masked: string): Decision {
  // A customer often replies with just the code, which the model scores too thinly to pass any gate.
  if (channel === "app" && onlyOrderCodes(masked)) {
    return { handler: "cek_pesanan", intent: "cek_pesanan", confidence: 1, margin: 1, belowThreshold: false };
  }
  const { intent, confidence } = scored;
  const margin = confidence - (scored.alternatives[0]?.confidence ?? 0);
  const base = { intent, confidence, margin };
  if (!isGated(intent) || !GATES[intent].channels.includes(channel)) {
    return { ...base, handler: null, belowThreshold: false };
  }
  const gate = GATES[intent];
  const needed = intent === "tanya_produk" && asksVariant(masked) ? VARIANT_CONFIDENCE : gate.confidence;
  const passed = confidence >= needed && margin >= (gate.margin ?? 0);
  return { ...base, handler: passed ? intent : null, belowThreshold: !passed };
}

// What gets logged for one question. Never the text, a code or an id.
export interface RouteTrace {
  route: string;
  intent?: AssistantIntent;
  confidence?: number;
  margin?: number;
  model_version?: string;
  intent_ms?: number;
}

export type RouteResult = { trace: RouteTrace } & (
  | { reply: TemplateReply; intent: AssistantIntent }
  // `card` goes along with the chat answer.
  | { reply: null; card?: AssistantCard }
);

let warnedModel = false;
const round = (n: number) => Math.round(n * 100) / 100;

/** Never throws: whatever goes wrong here, the question can still be answered by chat. */
export async function route(req: RouteRequest): Promise<RouteResult> {
  if (!env.ASSISTANT_ROUTER_ENABLED) return { reply: null, trace: { route: "off" } };

  const started = Date.now();
  let scored: MlIntentResponse;
  try {
    scored = await mlIntent(req.message, { timeoutMs: INTENT_TIMEOUT_MS, attempts: 1 });
  } catch {
    return { reply: null, trace: { route: "chat:intent_failed", intent_ms: Date.now() - started } };
  }
  const timing = { model_version: scored.model_version, intent_ms: Date.now() - started };

  if (scored.model_version !== INTENT_MODEL_VERSION) {
    if (!warnedModel) {
      warnedModel = true;
      logger.warn({ model_version: scored.model_version }, "unknown intent model, routing everything to chat");
    }
    return { reply: null, trace: { route: "chat:model_mismatch", ...timing } };
  }

  const d = decide(scored, req.channel, req.message);
  const scores = { intent: d.intent, confidence: round(d.confidence), margin: round(d.margin), ...timing };
  if (!d.handler) {
    // A complaint too unsure to answer from a template still gets the admin button: a wrong one costs nothing.
    const soft = d.intent === "komplain" && req.channel === "app";
    return {
      reply: null,
      card: soft ? await handoffCard(req).catch(() => undefined) : undefined,
      trace: { route: d.belowThreshold ? "chat:below_threshold" : "chat", ...scores },
    };
  }
  try {
    const reply = await handlers[d.handler](req);
    if (!reply) return { reply: null, trace: { route: "chat:handler_null", ...scores } };
    return { reply, intent: d.intent, trace: { route: `template:${d.intent}`, ...scores } };
  } catch (err) {
    logger.warn({ handler: d.handler, reason: err instanceof Error ? err.name : "unknown" }, "assistant handler failed");
    return { reply: null, trace: { route: "chat:handler_error", ...scores } };
  }
}
