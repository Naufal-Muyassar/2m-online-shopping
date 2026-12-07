// Points the Telegram bot at the API, or shows/removes its webhook. Reads TELEGRAM_BOT_TOKEN and
// TELEGRAM_WEBHOOK_SECRET from the environment; prints Telegram's answer, never the token.
//   pnpm --filter api telegram:webhook set https://<public API host>
//   pnpm --filter api telegram:webhook info
//   pnpm --filter api telegram:webhook delete
import { env } from "../src/config/env";

const [command, publicUrl] = process.argv.slice(2);

async function call(method: string, body: Record<string, unknown> = {}) {
  const res = await fetch(`${env.TELEGRAM_API_URL}/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return res.json();
}

async function main() {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_WEBHOOK_SECRET) {
    throw new Error("Set TELEGRAM_BOT_TOKEN and TELEGRAM_WEBHOOK_SECRET first");
  }
  if (command === "set") {
    if (!publicUrl?.startsWith("https://")) throw new Error("Give the public https URL of the API");
    const url = `${publicUrl.replace(/\/+$/, "")}/api/v1/webhooks/telegram`;
    console.log(
      await call("setWebhook", {
        url,
        secret_token: env.TELEGRAM_WEBHOOK_SECRET,
        allowed_updates: ["message"],
        drop_pending_updates: true,
      }),
    );
    console.log(`webhook: ${url}`);
  } else if (command === "info") {
    console.log(await call("getWebhookInfo"));
  } else if (command === "delete") {
    console.log(await call("deleteWebhook", { drop_pending_updates: true }));
  } else {
    throw new Error("Usage: telegram:webhook set <https URL> | info | delete");
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
