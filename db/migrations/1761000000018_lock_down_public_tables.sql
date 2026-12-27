-- Up Migration

-- Security audit 2026-12-01. Supabase exposes the public schema through its REST API to the anon and authenticated
-- roles. The app never uses that API (the Node API connects as the owner of these tables), so nothing outside the
-- owner should reach them. RLS with no policy denies every non-owner role; the owner (and BYPASSRLS roles) is
-- unaffected. Only tables this role owns are touched, so extension tables (for example spatial_ref_sys) are skipped.
-- It works on the schema the migrations run in (DATABASE_SCHEMA): public can hold another application's tables.
DO $$
DECLARE
  t record;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = current_schema() AND tableowner = current_user LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t.tablename);
  END LOOP;
END $$;

-- The Supabase API roles exist only on Supabase, not on the local stack.
DO $$
DECLARE
  r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA %I FROM %I', current_schema(), r);
      EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA %I FROM %I', current_schema(), r);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA %I REVOKE ALL ON TABLES FROM %I', current_schema(), r);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA %I REVOKE ALL ON SEQUENCES FROM %I', current_schema(), r);
    END IF;
  END LOOP;
END $$;

-- The money ledgers are append-only: a balance is SUM(amount), so editing or deleting a row would change it with
-- no trace. Corrections are new rows.
CREATE OR REPLACE FUNCTION reject_ledger_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
END $$;

DROP TRIGGER IF EXISTS courier_ledger_append_only ON courier_ledger_entries;
CREATE TRIGGER courier_ledger_append_only BEFORE UPDATE OR DELETE ON courier_ledger_entries
  FOR EACH ROW EXECUTE FUNCTION reject_ledger_change();

DROP TRIGGER IF EXISTS platform_wallet_append_only ON platform_wallet_entries;
CREATE TRIGGER platform_wallet_append_only BEFORE UPDATE OR DELETE ON platform_wallet_entries
  FOR EACH ROW EXECUTE FUNCTION reject_ledger_change();

-- Down Migration

DROP TRIGGER IF EXISTS platform_wallet_append_only ON platform_wallet_entries;
DROP TRIGGER IF EXISTS courier_ledger_append_only ON courier_ledger_entries;
DROP FUNCTION IF EXISTS reject_ledger_change();
