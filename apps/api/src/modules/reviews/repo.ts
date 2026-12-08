import type { CustomerReview, ReviewCounts } from "@2m/shared";
import { pool } from "../../shared/db";

type ReviewRow = { rating: number; comment: string | null; created_at: Date };

export const toCustomerReview = (r: ReviewRow): CustomerReview => ({
  rating: r.rating,
  comment: r.comment,
  created_at: r.created_at.toISOString(),
});

// The caller has already checked that the order is the customer's.
export async function customerReview(orderId: string): Promise<CustomerReview | null> {
  const res = await pool.query<ReviewRow>(`SELECT rating, comment, created_at FROM order_reviews WHERE order_id = $1`, [orderId]);
  return res.rows[0] ? toCustomerReview(res.rows[0]) : null;
}

// One statement, so ownership, status and "one per order" cannot change between a check and the write.
export async function insertReview(
  userId: string,
  orderId: string,
  rating: number,
  comment: string | null,
): Promise<ReviewRow | undefined> {
  const res = await pool.query<ReviewRow>(
    `INSERT INTO order_reviews (order_id, branch_id, rating, comment)
     SELECT o.id, o.branch_id, $3, $4 FROM orders o
      WHERE o.id = $1 AND o.customer_id = $2 AND o.status = 'DELIVERED'
     ON CONFLICT (order_id) DO NOTHING
     RETURNING rating, comment, created_at`,
    [orderId, userId, rating, comment],
  );
  return res.rows[0];
}

export async function orderWithReview(userId: string, orderId: string) {
  const res = await pool.query<{ status: string; rating: number | null; comment: string | null; created_at: Date | null }>(
    `SELECT o.status, r.rating, r.comment, r.created_at
       FROM orders o LEFT JOIN order_reviews r ON r.order_id = o.id
      WHERE o.id = $1 AND o.customer_id = $2`,
    [orderId, userId],
  );
  return res.rows[0];
}

// Comments still waiting for the model, oldest first. `orderId` narrows it to the one just written.
export async function unclassified(limit: number, orderId?: string) {
  const res = await pool.query<{ order_id: string; comment: string; customer_id: string }>(
    `SELECT r.order_id, r.comment, o.customer_id
       FROM order_reviews r JOIN orders o ON o.id = r.order_id
      WHERE r.sentiment IS NULL AND r.comment IS NOT NULL AND ($2::uuid IS NULL OR r.order_id = $2)
      ORDER BY r.created_at
      LIMIT $1`,
    [limit, orderId ?? null],
  );
  return res.rows;
}

export async function setSentiment(orderId: string, sentiment: string, modelVersion: string): Promise<void> {
  await pool.query(`UPDATE order_reviews SET sentiment = $2, sentiment_model_version = $3 WHERE order_id = $1`, [
    orderId,
    sentiment,
    modelVersion,
  ]);
}

const WIB_TODAY = `(now() AT TIME ZONE 'Asia/Jakarta')::date`;
// Days ago in WIB: 0 is today.
const AGE = `(${WIB_TODAY} - (r.created_at AT TIME ZONE 'Asia/Jakarta')::date)`;
const COUNTS = `count(*) FILTER (WHERE r.rating >= 4)::int AS positive,
                count(*) FILTER (WHERE r.rating = 3)::int AS neutral,
                count(*) FILTER (WHERE r.rating <= 2)::int AS negative`;

export async function branchTotals(branchId: string, days: number) {
  const res = await pool.query<ReviewCounts & { count: number; average_rating: number | null; today: string }>(
    `SELECT count(*)::int AS count, round(avg(r.rating), 2)::float8 AS average_rating, ${COUNTS},
            to_char(${WIB_TODAY}, 'YYYY-MM-DD') AS today
       FROM order_reviews r
      WHERE r.branch_id = $1 AND ${AGE} < $2`,
    [branchId, days],
  );
  return res.rows[0]!;
}

export async function branchBuckets(branchId: string, days: number, size: number) {
  const res = await pool.query<ReviewCounts & { bucket: number }>(
    `SELECT ${AGE} / $3::int AS bucket, ${COUNTS}
       FROM order_reviews r
      WHERE r.branch_id = $1 AND ${AGE} < $2
      GROUP BY bucket`,
    [branchId, days, size],
  );
  return res.rows;
}

export async function branchNegative(branchId: string, days: number, limit: number) {
  const res = await pool.query<{
    order_id: string;
    order_code: string;
    rating: number;
    comment: string | null;
    sentiment: "positif" | "negatif" | null;
    created_at: Date;
  }>(
    `SELECT r.order_id, o.code AS order_code, r.rating, r.comment, r.sentiment, r.created_at
       FROM order_reviews r JOIN orders o ON o.id = r.order_id
      WHERE r.branch_id = $1 AND ${AGE} < $2 AND (r.rating <= 2 OR r.sentiment = 'negatif')
      ORDER BY r.created_at DESC
      LIMIT $3`,
    [branchId, days, limit],
  );
  return res.rows;
}
