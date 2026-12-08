-- Up Migration

-- WP-52: one review per delivered order. `sentiment` is the model's reading of the comment: NULL until ml-api has
-- answered, and always NULL without a comment. The rating stays the main signal.
CREATE TABLE order_reviews (
  order_id                uuid PRIMARY KEY REFERENCES orders (id),
  branch_id               uuid NOT NULL REFERENCES branches (id),
  rating                  smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment                 text CHECK (char_length(comment) BETWEEN 1 AND 500),
  sentiment               text CHECK (sentiment IN ('positif', 'negatif')),
  sentiment_model_version text,
  created_at              timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX order_reviews_branch_created_idx ON order_reviews (branch_id, created_at DESC);
CREATE INDEX order_reviews_unclassified_idx ON order_reviews (created_at) WHERE sentiment IS NULL AND comment IS NOT NULL;
ALTER TABLE order_reviews ENABLE ROW LEVEL SECURITY;

-- Down Migration

DROP TABLE order_reviews;
