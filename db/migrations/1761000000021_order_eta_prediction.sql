-- Up Migration

-- WP-45: the ETA model's prediction for an order, written once when a courier claims it (ACCEPTED to PICKING).
-- Minutes from the claim to DELIVERED; the model is trained on simulated orders, so it is shown as an estimate.
ALTER TABLE orders
  ADD COLUMN eta_predicted_minutes smallint,
  ADD COLUMN eta_range_low smallint,
  ADD COLUMN eta_range_high smallint,
  ADD COLUMN eta_model_version text,
  ADD COLUMN eta_predicted_at timestamptz,
  ADD CONSTRAINT orders_eta_predicted_minutes_check CHECK (eta_predicted_minutes >= 1),
  ADD CONSTRAINT orders_eta_range_check CHECK (eta_range_low >= 1 AND eta_range_high >= eta_range_low);

-- Down Migration

ALTER TABLE orders
  DROP CONSTRAINT orders_eta_range_check,
  DROP CONSTRAINT orders_eta_predicted_minutes_check,
  DROP COLUMN eta_predicted_at,
  DROP COLUMN eta_model_version,
  DROP COLUMN eta_range_high,
  DROP COLUMN eta_range_low,
  DROP COLUMN eta_predicted_minutes;
