import { env } from "../../config/env";
import { logger } from "../../shared/logger";

const SEND_TIMEOUT_MS = 5000;

export const telegramConfigured = () => Boolean(env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_WEBHOOK_SECRET);

// Calls one Bot API method. The token sits in the URL, so neither the URL nor fetch's error (which may quote it)
// is ever logged: only the method and what kind of failure it was.
export async function callBotApi(method: string, body: Record<string, unknown>): Promise<unknown> {
  const url = `${env.TELEGRAM_API_URL}/bot${env.TELEGRAM_BOT_TOKEN}/${method}`;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
    const payload = (await res.json().catch(() => null)) as { ok?: boolean; description?: string } | null;
    if (!res.ok || !payload?.ok) {
      logger.warn({ method, status: res.status, description: payload?.description }, "telegram call refused");
      return null;
    }
    return payload;
  } catch (err) {
    logger.warn({ method, reason: err instanceof Error ? err.name : "unknown" }, "telegram call failed");
    return null;
  }
}

export const sendMessage = (chatId: number, text: string) => callBotApi("sendMessage", { chat_id: chatId, text });

export const sendTyping = (chatId: number) => callBotApi("sendChatAction", { chat_id: chatId, action: "typing" });
