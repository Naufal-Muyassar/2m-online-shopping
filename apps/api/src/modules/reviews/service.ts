import type { AdminReviewsResponse, CreateReviewRequest, CustomerReview, ReviewPeriodDays } from "@2m/shared";
import { AppError } from "../../shared/errors";
import { logger } from "../../shared/logger";
import { mlConfigured, mlSentiment } from "../ai-gateway/client";
import { maskPii } from "../ai-gateway/mask";
import { knownPii } from "../ai-gateway/repo";
import * as repo from "./repo";

// ReviewSentiment text limit in the ml-api contract, in characters (not UTF-16 units).
const ML_TEXT_MAX = 500;
const BACKFILL_BATCH = 20;
const NEGATIVE_SHOWN = 20;

export async function submit(
  userId: string,
  orderId: string,
  req: CreateReviewRequest,
): Promise<{ review: CustomerReview; replayed: boolean }> {
  const comment = req.comment || null;
  const inserted = await repo.insertReview(userId, orderId, req.rating, comment);
  if (inserted) {
    // Not awaited: the review is saved whether or not ml-api answers, and a sleeping instance takes a minute to boot.
    if (comment) void classifyPending(orderId);
    return { review: repo.toCustomerReview(inserted), replayed: false };
  }
  const existing = await repo.orderWithReview(userId, orderId);
  if (!existing) throw new AppError(404, "ORDER_NOT_FOUND", "Order not found");
  if (existing.status !== "DELIVERED") throw new AppError(409, "ORDER_NOT_DELIVERED", "Only delivered orders can be reviewed");
  // The same review sent again (a lost response) is answered with what was stored.
  if (existing.created_at && existing.rating === req.rating && existing.comment === comment) {
    return { review: repo.toCustomerReview({ rating: req.rating, comment, created_at: existing.created_at }), replayed: true };
  }
  throw new AppError(409, "REVIEW_EXISTS", "This order already has a review");
}

/**
 * Asks ml-api about comments that have no sentiment yet: the one just written, or the oldest waiting ones. Best effort:
 * it never throws, and what it could not do stays NULL for the next run. Returns how many it filled in.
 */
export async function classifyPending(orderId?: string): Promise<number> {
  let done = 0;
  try {
    if (!mlConfigured()) return 0;
    for (const row of await repo.unclassified(BACKFILL_BATCH, orderId)) {
      const masked = maskPii(row.comment, await knownPii(row.customer_id));
      try {
        const result = await mlSentiment(Array.from(masked).slice(0, ML_TEXT_MAX).join(""));
        await repo.setSentiment(row.order_id, result.sentiment, result.model_version);
        done++;
      } catch (err) {
        logger.warn({ order_id: row.order_id, code: err instanceof AppError ? err.code : "unknown" }, "review sentiment failed");
        // ml-api is down: the rest of the batch would fail the same way.
        if (!(err instanceof AppError) || err.status >= 500) break;
      }
    }
  } catch (err) {
    logger.error({ err }, "review sentiment run failed");
  }
  return done;
}

export function startSentimentLoop(intervalMs: number): { stop: () => void } {
  let running = false;
  const timer = setInterval(() => {
    if (running) return;
    running = true;
    void classifyPending().finally(() => {
      running = false;
    });
  }, intervalMs);
  return { stop: () => clearInterval(timer) };
}

const shiftDate = (day: string, back: number) => new Date(Date.parse(`${day}T00:00:00Z`) - back * 86_400_000).toISOString().slice(0, 10);

export async function branchSummary(branchId: string, days: ReviewPeriodDays): Promise<AdminReviewsResponse> {
  const size = days === 90 ? 7 : 1;
  const [{ today, ...totals }, buckets, negative] = await Promise.all([
    repo.branchTotals(branchId, days),
    repo.branchBuckets(branchId, days, size),
    repo.branchNegative(branchId, days, NEGATIVE_SHOWN),
  ]);
  const byIndex = new Map(buckets.map((b) => [b.bucket, b]));
  // Index 0 holds today; the list is returned oldest first, and the oldest bucket may be shorter than `size`.
  const trend = Array.from({ length: Math.ceil(days / size) }, (_, i) => {
    const found = byIndex.get(i);
    return {
      from: shiftDate(today, Math.min(i * size + size - 1, days - 1)),
      to: shiftDate(today, i * size),
      positive: found?.positive ?? 0,
      neutral: found?.neutral ?? 0,
      negative: found?.negative ?? 0,
    };
  }).reverse();
  return {
    days,
    totals,
    trend,
    latest_negative: negative.map((r) => ({ ...r, created_at: r.created_at.toISOString() })),
  };
}
