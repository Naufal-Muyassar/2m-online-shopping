import { randomUUID } from "node:crypto";
import {
  ASSISTANT_MESSAGE_MAX,
  type AssistantAskRequest,
  type AssistantAskResponse,
  type AssistantCard,
  type AssistantHistoryQuery,
  type AssistantHistoryResponse,
} from "@2m/shared";
import { env } from "../../config/env";
import { withTransaction } from "../../shared/db";
import { AppError } from "../../shared/errors";
import { logger } from "../../shared/logger";
import { mlChat, mlConfigured, mlWarmup, unavailable, type MlChatResponse } from "./client";
import { maskPii, type KnownPii } from "./mask";
import * as repo from "./repo";
import { extractOrderCodes, route } from "./router";

// ChatTurn.text limit in the ml-api contract.
const TURN_MAX = 1000;

export async function ask(userId: string, req: AssistantAskRequest): Promise<AssistantAskResponse> {
  if (req.message.length > ASSISTANT_MESSAGE_MAX) {
    throw new AppError(413, "AI_INPUT_TOO_LONG", "Message is too long", { max: ASSISTANT_MESSAGE_MAX });
  }
  // Checked before reserving, so a missing configuration does not use up anyone's quota.
  if (!mlConfigured()) throw unavailable();

  const started = Date.now();
  // Taken from the raw message: masking hides the codes from everything after this line.
  const codes = extractOrderCodes(req.message);
  // Masking can lengthen a message (a short name becomes "[nama]"), hence the slice.
  const message = maskPii(req.message, await repo.knownPii(userId)).slice(0, ASSISTANT_MESSAGE_MAX);
  const threadId = req.thread_id ?? randomUUID();
  const branchId = req.branch_id ? await repo.existingBranch(req.branch_id) : null;
  const { result, remaining, card } = await respond(
    { userId, branchId, threadId, input: message, channel: "app" },
    { perUser: env.ASSISTANT_DAILY_LIMIT_PER_USER, global: env.ASSISTANT_DAILY_LIMIT_GLOBAL },
    { codes, started, known: () => repo.knownPii(userId), past: () => repo.recentExchanges(userId, threadId) },
  );

  return {
    ...(card ? { card } : {}),
    answer: result.answer,
    intent: result.intent,
    sources: result.sources,
    fallback_used: result.fallback_used,
    thread_id: threadId,
    remaining_today: remaining,
  };
}

/**
 * A question from a public channel (Telegram): no account, so no account PII to mask and no branch. `threadId`
 * stands for the chat and carries its daily cap. `shape` turns ml-api's answer into what the channel sends, so
 * llm_usage keeps the text the customer actually received.
 */
export async function askFromChat(
  threadId: string,
  rawMessage: string,
  shape: (r: MlChatResponse) => MlChatResponse = (r) => r,
): Promise<{ answer: string }> {
  if (rawMessage.length > ASSISTANT_MESSAGE_MAX) {
    throw new AppError(413, "AI_INPUT_TOO_LONG", "Message is too long", { max: ASSISTANT_MESSAGE_MAX });
  }
  if (!mlConfigured()) throw unavailable();
  const started = Date.now();
  const codes = extractOrderCodes(rawMessage);
  const message = maskPii(rawMessage).slice(0, ASSISTANT_MESSAGE_MAX);
  const { result } = await respond(
    { userId: null, branchId: null, threadId, input: message, channel: "telegram" },
    { perUser: env.TELEGRAM_DAILY_LIMIT_PER_CHAT, global: env.ASSISTANT_DAILY_LIMIT_GLOBAL },
    { codes, started, past: () => repo.recentChatExchanges(threadId), shape },
  );
  return result;
}

type Answer = Pick<MlChatResponse, "answer" | "intent" | "sources" | "fallback_used">;

interface Question {
  codes: string[];
  started: number;
  known?: () => Promise<KnownPii>;
  past: () => Promise<{ input_text: string; output_text: string }[]>;
  shape?: (r: MlChatResponse) => MlChatResponse;
}

// Template handler or chat (router.ts). The templates are tried before any LLM quota is reserved.
async function respond(
  start: repo.UsageStart,
  limits: repo.Limits,
  q: Question,
): Promise<{ result: Answer; remaining: number; card?: AssistantCard }> {
  const routed = await route({
    channel: start.channel,
    userId: start.userId,
    branchId: start.branchId,
    message: start.input,
    codes: q.codes,
  });
  try {
    if (!routed.reply) return { ...(await run(start, limits, await q.past(), q.shape)), card: routed.card };

    // Templates are free, but without a cap one account could add queries and log rows without end.
    if ((await repo.templatesToday(start)) >= env.ASSISTANT_DAILY_TEMPLATE_LIMIT) {
      throw new AppError(429, "AI_BUDGET_EXCEEDED", "Daily assistant limit reached", { scope: "user" });
    }
    const { answer, card } = routed.reply;
    await repo.insertTemplate(start, {
      intent: routed.intent,
      // A safety net: templates are written without names, addresses or order codes in the first place.
      output: maskPii(answer, await q.known?.()),
      latencyMs: Date.now() - q.started,
    });
    return {
      result: { answer, intent: routed.intent, sources: [], fallback_used: false },
      remaining: await repo.llmRemaining(start, limits),
      card,
    };
  } finally {
    logger.info(
      { ...routed.trace, total_ms: Date.now() - q.started, channel: start.channel },
      "assistant question routed",
    );
  }
}

// Reserve a slot, call ml-api, record the outcome. Shared by every channel so the caps and the log stay one.
async function run(
  start: repo.UsageStart,
  limits: repo.Limits,
  past: { input_text: string; output_text: string }[],
  shape: (r: MlChatResponse) => MlChatResponse = (r) => r,
): Promise<{ result: MlChatResponse; remaining: number }> {
  const history = past.flatMap((e) => [
    { role: "user" as const, text: e.input_text.slice(0, TURN_MAX) },
    { role: "assistant" as const, text: e.output_text.slice(0, TURN_MAX) },
  ]);
  const slot = await withTransaction((tx) => repo.reserve(tx, start, limits));
  if ("exceeded" in slot) {
    throw new AppError(429, "AI_BUDGET_EXCEEDED", "Daily assistant limit reached", { scope: slot.exceeded });
  }

  const started = Date.now();
  let result: MlChatResponse;
  try {
    result = shape(
      await mlChat({
        message: start.input,
        ...(history.length ? { history } : {}),
        ...(start.branchId ? { context: { branch_id: start.branchId } } : {}),
      }),
    );
  } catch (err) {
    await repo.finishError(slot.id, err instanceof AppError ? err.code : "INTERNAL", Date.now() - started);
    throw err;
  }
  await repo.finishOk(slot.id, result, Date.now() - started);
  return { result, remaining: slot.remaining };
}

export async function history(userId: string, query: AssistantHistoryQuery): Promise<AssistantHistoryResponse> {
  // The assistant page loads its history first, so this is where a sleeping ml-api gets woken.
  if (!query.cursor) mlWarmup();
  const rows = await repo.history(userId, query.limit + 1, query.cursor);
  const page = rows.slice(0, query.limit);
  return {
    items: page.map((r) => ({
      id: r.id,
      thread_id: r.thread_id,
      message: r.input_text,
      answer: r.output_text,
      intent: r.intent,
      fallback_used: r.fallback_used,
      created_at: r.created_at.toISOString(),
    })),
    next_cursor: rows.length > query.limit ? page[page.length - 1]!.id : null,
  };
}
