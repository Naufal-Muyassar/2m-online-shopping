import { pool, withTransaction } from "../../shared/db";
import { logger } from "../../shared/logger";
import * as repo from "./repo";

export type OutboxHandler = (event: repo.OutboxEvent) => Promise<void>;

const BATCH_SIZE = 20;
const BACKOFF = { maxAttempts: 8, baseDelaySec: 5, maxDelaySec: 600 };

const handlers = new Map<string, OutboxHandler>();

export function registerHandler(eventType: string, handler: OutboxHandler): void {
  handlers.set(eventType, handler);
}

// Handlers must be idempotent: a crash between handler success and COMMIT re-delivers the event.
export async function processBatch(): Promise<number> {
  return withTransaction(async (tx) => {
    const events = await repo.claimPending(tx, BATCH_SIZE);
    for (const event of events) {
      try {
        const handler = handlers.get(event.event_type);
        if (!handler) throw new Error(`no handler for ${event.event_type}`);
        await handler(event);
        await repo.markProcessed(tx, event.id);
      } catch (err) {
        logger.warn({ err, event_id: event.id, event_type: event.event_type, attempts: event.attempts + 1 }, "outbox handler failed");
        await repo.markFailedAttempt(tx, event.id, BACKOFF);
      }
    }
    return events.length;
  });
}

// The longest an event written by another process waits; events of this process wake the loop themselves.
const IDLE_MAX_MS = 5_000;

let wake: (() => void) | undefined;

// Called when this process writes an event, before its transaction commits: the loop goes back to polling every
// intervalMs, so the event is picked up right after the commit.
export function wakeOutbox(): void {
  wake?.();
}

// Polls every intervalMs while there are events and ever slower, up to IDLE_MAX_MS, while there are none. An idle poll
// is one cheap statement; a transaction is opened only when something is due.
export function startOutboxLoop(intervalMs: number): { stop: () => void } {
  let stopped = false;
  let running = false;
  let woken = false;
  let delay = intervalMs;
  let timer: NodeJS.Timeout | undefined;
  const schedule = (ms: number) => {
    clearTimeout(timer);
    if (!stopped) timer = setTimeout(() => void tick(), ms);
  };
  const tick = async () => {
    running = true;
    woken = false;
    let processed = 0;
    try {
      if (await repo.hasDue(pool)) processed = await processBatch();
    } catch (err) {
      logger.error({ err }, "outbox batch failed");
    }
    running = false;
    delay = processed > 0 || woken ? intervalMs : Math.min(delay * 2, IDLE_MAX_MS);
    schedule(processed === BATCH_SIZE ? 0 : delay);
  };
  const wakeThis = () => {
    woken = true;
    // At intervalMs the next poll is close enough; restarting its timer on every event would postpone it for ever.
    if (running || delay <= intervalMs) return;
    delay = intervalMs;
    schedule(delay);
  };
  wake = wakeThis;
  schedule(0);
  return {
    stop: () => {
      stopped = true;
      clearTimeout(timer);
      if (wake === wakeThis) wake = undefined;
    },
  };
}
