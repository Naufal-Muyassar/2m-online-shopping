import { ASSISTANT_MESSAGE_MAX, type AssistantAskResponse } from "@2m/shared";
import { assistantTooLongMessage, errorCode, errorMessage } from "../../lib/api";

/**
 * What went wrong with one question, so the page can show a different message and a fitting next step.
 * - `down`: the service is off or too slow (AI_UNAVAILABLE, AI_TIMEOUT, or no response at all). Retry or ask the admin.
 * - `quota`: the daily limit is used up (AI_BUDGET_EXCEEDED). Retrying today will not help; ask the admin.
 * - `too_long`: the question is over the limit (AI_INPUT_TOO_LONG). Shorten it.
 * - `other`: anything else from the API (a validation error, a lost session). Retry.
 */
export type AssistantFailure = "down" | "quota" | "too_long" | "other";

export function assistantFailure(err: unknown): AssistantFailure {
  const code = errorCode(err);
  if (code === "AI_UNAVAILABLE" || code === "AI_TIMEOUT") return "down";
  if (code === "AI_BUDGET_EXCEEDED") return "quota";
  if (code === "AI_INPUT_TOO_LONG") return "too_long";
  // No API error body: the network dropped or a proxy timed out, which reads the same as the service being down.
  if (code === undefined) return "down";
  return "other";
}

const DOWN_MESSAGE = "Asisten sedang tidak bisa dihubungi. Coba lagi sebentar lagi, atau tanyakan langsung ke admin toko.";

export function assistantFailureMessage(err: unknown): string {
  // A dropped connection has no API code; axios's own English text ("Network Error") is not for customers.
  if (errorCode(err) === undefined) return DOWN_MESSAGE;
  return errorMessage(err);
}

/** A refusal: ml-api found nothing in the FAQ to answer from. A greeting also has no source, but is not one. */
export const isNoAnswer = (res: Pick<AssistantAskResponse, "sources" | "intent">) =>
  res.intent === "di_luar_konteks" && res.sources.length === 0;

/** A complaint: whatever the FAQ says, only the admin can look at the order, so the page offers the chat. */
export const isComplaint = (res: Pick<AssistantAskResponse, "intent">) => res.intent === "komplain";

/** The page's own "ask the admin" box, unless the answer's card already carries that button. */
export const needsAdminNotice = (res: Pick<AssistantAskResponse, "sources" | "intent" | "card">) =>
  (isNoAnswer(res) || isComplaint(res)) && res.card?.type !== "handoff" && res.card?.type !== "order_status";

export const COMPLAINT_MESSAGE = "Ada masalah dengan pesananmu? Admin toko bisa langsung memeriksanya lewat chat.";

export const NO_ANSWER_MESSAGE ="Asisten belum menemukan jawabannya di FAQ toko. Tanyakan langsung ke admin toko.";

/** Checked before sending, so an over-long question never costs a request (the API would answer AI_INPUT_TOO_LONG). */
export function tooLongMessage(text: string): string | null {
  return text.trim().length > ASSISTANT_MESSAGE_MAX ? assistantTooLongMessage(ASSISTANT_MESSAGE_MAX) : null;
}
