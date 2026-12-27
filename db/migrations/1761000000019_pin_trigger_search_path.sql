-- Up Migration

-- Supabase Security Advisor flags functions with a mutable search_path ("Function Search Path Mutable"): a role that
-- can create objects in a schema earlier on the path could shadow what the function calls. These two trigger
-- functions only raise an error and touch no table, so an empty search_path changes nothing about how they run.
-- The names carry no schema, so this also works when the tables are not in public (DATABASE_SCHEMA).
ALTER FUNCTION reject_mutation() SET search_path = '';
ALTER FUNCTION reject_ledger_change() SET search_path = '';

-- Down Migration

ALTER FUNCTION reject_ledger_change() RESET search_path;
ALTER FUNCTION reject_mutation() RESET search_path;
