-- Up Migration

-- Found by a local load test: with a year of orders (100k orders, 3M pings) the shop stalled at 300 concurrent
-- shoppers, because three reads grew with the order history.

-- 1. Held stock. COMMITTED reservations of delivered orders were summed on every catalogue read, for ever. SETTLED
--    means the units have left the shop: the row no longer counts as held and stock_snapshots.qty has been lowered by
--    the same amount, so the sellable quantity does not change. The worker settles delivered orders, old ones
--    included (inventory/service.ts), so no row is rewritten here. Code that does not know SETTLED yet ignores these
--    rows, which is right: old and new versions can run side by side.
ALTER TYPE reservation_status ADD VALUE IF NOT EXISTS 'SETTLED';

-- 2. Latest courier position of an order (customer tracking asks every 5 s). The existing index is per courier.
CREATE INDEX IF NOT EXISTS courier_pings_order_idx ON courier_pings (order_id, server_ts DESC, id DESC)
  WHERE order_id IS NOT NULL;

-- 3. A customer's order history, newest first; same order as its cursor.
CREATE INDEX IF NOT EXISTS orders_customer_created_idx ON orders (customer_id, created_at DESC, id DESC);

-- Down Migration

DROP INDEX IF EXISTS orders_customer_created_idx;
DROP INDEX IF EXISTS courier_pings_order_idx;
-- Postgres cannot drop an enum value; an unused 'SETTLED' is harmless.
