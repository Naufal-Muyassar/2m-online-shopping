-- Up Migration

-- From the query audit of 2026-12-26: reads that scanned a whole table, most of them polled every few seconds, measured
-- on a year of data (100k orders). Each index names the query it serves.

-- Courier app (every 10 s) and the admin's courier list (every 5 s on the live map): the orders a courier holds now.
-- Only open orders are in it, so it stays tiny.
CREATE INDEX IF NOT EXISTS orders_courier_open_idx ON orders (assigned_courier_id)
  WHERE status IN ('PICKING', 'ON_DELIVERY') OR return_pending;
-- Courier app: the ten latest finished orders.
CREATE INDEX IF NOT EXISTS orders_courier_updated_idx ON orders (assigned_courier_id, updated_at DESC)
  WHERE assigned_courier_id IS NOT NULL;

-- Live board (every 10 s): open orders of a branch, plus everything touched in the last 24 hours.
CREATE INDEX IF NOT EXISTS orders_branch_open_idx ON orders (branch_id)
  WHERE status NOT IN ('DELIVERED', 'FAILED', 'CANCELLED') OR return_pending;
CREATE INDEX IF NOT EXISTS orders_branch_updated_idx ON orders (branch_id, updated_at);
-- Board of one day.
CREATE INDEX IF NOT EXISTS orders_branch_created_idx ON orders (branch_id, created_at);
-- Only the two board queries used this one; the indexes above replace it.
DROP INDEX IF EXISTS orders_branch_status_created_idx;

-- Deleting an address checks that no order uses it; the assistant looks up the address used last.
CREATE INDEX IF NOT EXISTS orders_address_idx ON orders (address_id);

-- "Order dilepas" of a courier.
CREATE INDEX IF NOT EXISTS order_state_transitions_release_idx ON order_state_transitions (actor_id, server_ts DESC)
  WHERE from_status = 'PICKING' AND to_status = 'ACCEPTED';

-- Courier balance = sum of the ledger, on every poll. With the amount in the index the table is not read. It also
-- serves the history, so it replaces the old index.
CREATE INDEX IF NOT EXISTS courier_ledger_recent_amount_idx
  ON courier_ledger_entries (courier_id, created_at DESC, id DESC) INCLUDE (amount);
DROP INDEX IF EXISTS courier_ledger_recent;

-- Chat list of a customer or courier (every 15 s); the unique indexes start with branch_id or order_id.
CREATE INDEX IF NOT EXISTS chat_threads_customer_idx ON chat_threads (customer_id) WHERE customer_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS chat_threads_courier_idx ON chat_threads (courier_id) WHERE courier_id IS NOT NULL;

-- Outbox worker: the next pending events in order. The old one was not in seq order, so a backlog had to be sorted.
CREATE INDEX IF NOT EXISTS outbox_events_pending_seq_idx ON outbox_events (seq) WHERE status = 'PENDING';
DROP INDEX IF EXISTS outbox_events_pending_idx;
-- Exact copies of what a UNIQUE constraint already provides: pure write cost.
DROP INDEX IF EXISTS outbox_events_seq_idx;
DROP INDEX IF EXISTS refunds_order_idx;

-- Refunds already paid out, newest first (admin).
CREATE INDEX IF NOT EXISTS refunds_branch_completed_idx ON refunds (branch_id, completed_at DESC) WHERE status = 'COMPLETED';

-- Admin accounts of a branch. Customers have no branch, so only staff are in it.
CREATE INDEX IF NOT EXISTS users_branch_idx ON users (branch_id) WHERE branch_id IS NOT NULL;

-- Down Migration

DROP INDEX IF EXISTS users_branch_idx;
DROP INDEX IF EXISTS refunds_branch_completed_idx;
CREATE INDEX IF NOT EXISTS refunds_order_idx ON refunds (order_id);
CREATE INDEX IF NOT EXISTS outbox_events_seq_idx ON outbox_events (seq);
CREATE INDEX IF NOT EXISTS outbox_events_pending_idx ON outbox_events (next_retry_at) WHERE status = 'PENDING';
DROP INDEX IF EXISTS outbox_events_pending_seq_idx;
DROP INDEX IF EXISTS chat_threads_courier_idx;
DROP INDEX IF EXISTS chat_threads_customer_idx;
CREATE INDEX IF NOT EXISTS courier_ledger_recent ON courier_ledger_entries (courier_id, created_at DESC, id DESC);
DROP INDEX IF EXISTS courier_ledger_recent_amount_idx;
DROP INDEX IF EXISTS order_state_transitions_release_idx;
DROP INDEX IF EXISTS orders_address_idx;
CREATE INDEX IF NOT EXISTS orders_branch_status_created_idx ON orders (branch_id, status, created_at);
DROP INDEX IF EXISTS orders_branch_created_idx;
DROP INDEX IF EXISTS orders_branch_updated_idx;
DROP INDEX IF EXISTS orders_branch_open_idx;
DROP INDEX IF EXISTS orders_courier_updated_idx;
DROP INDEX IF EXISTS orders_courier_open_idx;
