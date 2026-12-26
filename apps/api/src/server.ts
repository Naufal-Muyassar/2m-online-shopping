import { env } from "./config/env";
import { createApp } from "./app";
import { warmPool } from "./shared/db";
import { logger } from "./shared/logger";
import { startWorker } from "./worker";

const server = createApp().listen(env.PORT, () => {
  logger.info({ port: env.PORT }, "api listening");
});

void warmPool();

if (env.RUN_WORKER_IN_PROCESS) {
  const worker = startWorker();
  logger.info("outbox worker, sweeper and reconciliation running in the API process");
  server.on("close", () => worker.stop());
}
