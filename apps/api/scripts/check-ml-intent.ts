// Calls POST /v1/intent on the configured ml-api the same way the API does.
//   pnpm --filter api ml:check ["pesan contoh"]
// Reads ML_API_URL and ML_API_KEY; variables already set in the shell win over .env.
import { env } from "../src/config/env";
import { mlConfigured, mlIntent } from "../src/modules/ai-gateway/client";
import { maskPii } from "../src/modules/ai-gateway/mask";

if (!mlConfigured()) {
  console.error("Set ML_API_URL and ML_API_KEY first.");
  process.exit(1);
}

// A sleeping free instance needs far longer than a request in the app is allowed to wait.
env.ML_API_TIMEOUT_MS = Math.max(env.ML_API_TIMEOUT_MS, 90_000);

const text = maskPii(process.argv[2] ?? "pesanan saya udah sampai mana ya");
const started = Date.now();
try {
  const result = await mlIntent(text);
  console.log(`${env.ML_API_URL} answered in ${Date.now() - started} ms`);
  console.log(JSON.stringify({ request: { text }, response: result }, null, 2));
} catch (err) {
  console.error(`${env.ML_API_URL} failed after ${Date.now() - started} ms:`, err instanceof Error ? err.message : err);
  process.exitCode = 1;
}
