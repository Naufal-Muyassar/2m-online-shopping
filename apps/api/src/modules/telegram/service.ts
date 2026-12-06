import { createHmac, timingSafeEqual } from "node:crypto";
import type { IncomingHttpHeaders } from "node:http";
import { z } from "zod";
import { ASSISTANT_MESSAGE_MAX } from "@2m/shared";
import { env } from "../../config/env";
import { AppError } from "../../shared/errors";
import { logger } from "../../shared/logger";
import { getRedis } from "../../shared/redis";
import type { MlChatResponse } from "../ai-gateway/client";
import { askFromChat } from "../ai-gateway/service";
import { sendMessage, sendTyping, telegramConfigured } from "./client";

// Only what the bot reads. Telegram sends far more; zod drops the rest.
const updateSchema = z.object({
  update_id: z.number().int(),
  message: z
    .object({
      chat: z.object({ id: z.number().int(), type: z.string() }),
      text: z.string().optional(),
    })
    .optional(),
});

export const WELCOME =
  "Halo, aku Asisten 2M. Tanyakan seputar belanja di 2M: ongkos kirim, jam buka, cara bayar, atau refund. " +
  "Jawaban diambil dari FAQ toko.\n\n" +
  "Asisten di Telegram tidak bisa melihat pesanan atau akunmu. Untuk itu, buka aplikasi 2M.";
export const ORDER_IN_APP =
  "Asisten di Telegram tidak bisa melihat pesanan. Cek status pesanan di menu Pesanan pada aplikasi 2M, " +
  "atau hubungi admin toko lewat menu Chat di aplikasi.";
export const COMPLAINT_NOTE = "Untuk keluhan tentang pesananmu, hubungi admin toko lewat menu Chat di aplikasi 2M.";
export const TEXT_ONLY = "Kirim pertanyaan dalam bentuk teks, ya.";
export const SLOW_DOWN = "Pesanmu terlalu cepat. Tunggu sebentar, lalu kirim lagi.";
export const QUOTA_CHAT = "Kuota pertanyaan untuk chat ini hari ini sudah habis. Coba lagi besok, atau buka aplikasi 2M.";
export const QUOTA_ALL = "Asisten sedang menerima terlalu banyak pertanyaan hari ini. Coba lagi besok, atau buka aplikasi 2M.";
export const TOO_LONG = `Pertanyaannya terlalu panjang. Tulis paling banyak ${ASSISTANT_MESSAGE_MAX} karakter.`;
export const DOWN = "Asisten sedang tidak bisa dihubungi. Coba lagi sebentar lagi, atau tanyakan admin toko di aplikasi 2M.";

const DEDUP_TTL_S = 24 * 60 * 60;

// Updates still being answered, so tests (and a graceful shutdown) can wait for them.
const inFlight = new Set<Promise<void>>();
export const settled = () => Promise.all([...inFlight]).then(() => undefined);

function secretMatches(header: string | string[] | undefined): boolean {
  const expected = Buffer.from(env.TELEGRAM_WEBHOOK_SECRET!);
  const given = Buffer.from(typeof header === "string" ? header : "");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

// A stable, opaque thread id per chat: the chat id itself is never stored, and it cannot be read back from this.
export function chatThreadId(chatId: number): string {
  const h = createHmac("sha256", env.TELEGRAM_WEBHOOK_SECRET!).update(`telegram-chat:${chatId}`).digest("hex");
  const variant = ((parseInt(h[16]!, 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

// What a public chat may be told: no order lookups, and complaints go to a person in the app.
export function shapeForTelegram(r: MlChatResponse): MlChatResponse {
  if (r.intent === "cek_pesanan") return { ...r, answer: ORDER_IN_APP, sources: [] };
  if (r.intent === "komplain") return { ...r, answer: `${r.answer}\n\n${COMPLAINT_NOTE}` };
  return r;
}

// Redis is a guard, not a dependency: when it is down the bot still answers (the daily cap in Postgres holds).
async function firstDelivery(updateId: number): Promise<boolean> {
  try {
    return (await getRedis().set(`tg:update:${updateId}`, "1", "EX", DEDUP_TTL_S, "NX")) === "OK";
  } catch {
    return true;
  }
}

async function messagesThisMinute(threadId: string): Promise<number> {
  try {
    const key = `tg:rate:${threadId}:${Math.floor(Date.now() / 60_000)}`;
    const n = await getRedis().incr(key);
    if (n === 1) await getRedis().expire(key, 60);
    return n;
  } catch {
    return 0;
  }
}

function failureText(err: unknown): string {
  if (err instanceof AppError) {
    if (err.code === "AI_BUDGET_EXCEEDED") return (err.details as { scope?: string } | undefined)?.scope === "user" ? QUOTA_CHAT : QUOTA_ALL;
    if (err.code === "AI_INPUT_TOO_LONG") return TOO_LONG;
    if (err.code === "AI_UNAVAILABLE" || err.code === "AI_TIMEOUT") return DOWN;
  }
  logger.error({ err }, "telegram answer failed");
  return DOWN;
}

async function answer(chatId: number, text: string): Promise<void> {
  const threadId = chatThreadId(chatId);
  const n = await messagesThisMinute(threadId);
  if (n > env.TELEGRAM_MESSAGES_PER_MINUTE) {
    // Said once per minute; later messages in that minute are dropped without a reply.
    if (n === env.TELEGRAM_MESSAGES_PER_MINUTE + 1) await sendMessage(chatId, SLOW_DOWN);
    return;
  }
  const trimmed = text.trim();
  if (trimmed.startsWith("/")) {
    await sendMessage(chatId, WELCOME);
    return;
  }
  void sendTyping(chatId);
  let reply: string;
  try {
    reply = (await askFromChat(threadId, trimmed, shapeForTelegram)).answer;
  } catch (err) {
    reply = failureText(err);
  }
  await sendMessage(chatId, reply);
}

/**
 * Checks and accepts one webhook call, returning the HTTP status at once; the answer is sent afterwards through
 * sendMessage, because Telegram waits on the webhook and retries a slow one. Message text and chat ids are never
 * logged.
 */
export async function handleTelegramWebhook(rawBody: string, headers: IncomingHttpHeaders): Promise<number> {
  if (!telegramConfigured()) return 404;
  if (!secretMatches(headers["x-telegram-bot-api-secret-token"])) return 401;

  let json: unknown;
  try {
    json = JSON.parse(rawBody);
  } catch {
    return 400;
  }
  const parsed = updateSchema.safeParse(json);
  // A shape the bot does not read (an edit, a channel post): accepted, so Telegram does not resend it.
  if (!parsed.success || !parsed.data.message) return 200;
  const { update_id, message } = parsed.data;
  if (message.chat.type !== "private") return 200;
  if (!(await firstDelivery(update_id))) return 200;

  const work =
    message.text === undefined || !message.text.trim()
      ? sendMessage(message.chat.id, TEXT_ONLY).then(() => undefined)
      : answer(message.chat.id, message.text);
  const tracked = work
    .catch((err) => logger.error({ err }, "telegram update failed"))
    .finally(() => inFlight.delete(tracked));
  inFlight.add(tracked);
  return 200;
}
