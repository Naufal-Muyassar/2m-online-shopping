import { z } from "zod";

// WP-52: a customer's rating of one delivered order.
export const REVIEW_COMMENT_MAX = 500;

export const createReviewRequestSchema = z
  .object({
    rating: z.number().int().min(1).max(5),
    comment: z.string().trim().max(REVIEW_COMMENT_MAX).optional(),
  })
  .strict();
export type CreateReviewRequest = z.infer<typeof createReviewRequestSchema>;

export const customerReviewSchema = z.object({
  rating: z.number().int().min(1).max(5),
  comment: z.string().nullable(),
  created_at: z.string(),
});
export type CustomerReview = z.infer<typeof customerReviewSchema>;

// GET /admin/reviews. Positive, neutral and negative come from the rating (4-5, 3, 1-2), not from the model.
export const REVIEW_PERIOD_DAYS = [7, 30, 90] as const;
export type ReviewPeriodDays = (typeof REVIEW_PERIOD_DAYS)[number];

export const adminReviewsQuerySchema = z.object({
  branch_id: z.string().uuid().optional(),
  days: z.coerce
    .number()
    .refine((n): n is ReviewPeriodDays => (REVIEW_PERIOD_DAYS as readonly number[]).includes(n))
    .default(30),
});
export type AdminReviewsQuery = z.infer<typeof adminReviewsQuerySchema>;

export interface ReviewCounts {
  positive: number;
  neutral: number;
  negative: number;
}

export interface AdminReviewsResponse {
  days: ReviewPeriodDays;
  totals: ReviewCounts & { count: number; average_rating: number | null };
  // Oldest first. A bucket is one day, or seven days in the 90 day view. `from` and `to` are WIB dates.
  trend: (ReviewCounts & { from: string; to: string })[];
  // Rated 1-2, or with a comment the model reads as negative.
  latest_negative: {
    order_id: string;
    order_code: string;
    rating: number;
    comment: string | null;
    sentiment: "positif" | "negatif" | null;
    created_at: string;
  }[];
}
