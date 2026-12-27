-- Up Migration

-- The courier photographs the goods at the shop before leaving (manager's request, 2026-12-27; docs/design/pickup-proof.md).
-- Kept apart from proof_of_delivery on purpose: that table means "there is a photo at the address", which pays the full
-- wage, so a pickup photo must never count as one. Released orders lose their row, the next courier takes a new photo.
CREATE TABLE proof_of_pickup (
  order_id   uuid PRIMARY KEY REFERENCES orders (id),
  branch_id  uuid NOT NULL REFERENCES branches (id),
  courier_id uuid NOT NULL REFERENCES couriers (user_id),
  photo_key  text NOT NULL,
  lat        double precision NOT NULL,
  lng        double precision NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE proof_of_pickup ENABLE ROW LEVEL SECURITY;

-- Down Migration

DROP TABLE proof_of_pickup;
