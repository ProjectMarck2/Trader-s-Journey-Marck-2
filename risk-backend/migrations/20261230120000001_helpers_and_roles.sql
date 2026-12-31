-- Up Migration
-- Shared helpers, the runtime role, and request-context functions used by
-- Row-Level Security. The API connects as `risk_app` (never as the owner).

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'risk_app') THEN
    CREATE ROLE risk_app NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
END
$$;

-- Authenticated user for the current transaction. The API sets it with
--   SELECT set_config('app.user_id', '<uuid>', true)
-- An unset or empty value yields NULL, which matches no rows.
CREATE FUNCTION app_current_user_id() RETURNS uuid
  LANGUAGE sql STABLE
  AS $$ SELECT NULLIF(current_setting('app.user_id', true), '')::uuid $$;

-- Pre-authentication context (register, login, refresh, password reset).
-- Only the auth module sets this; it opens the three auth tables to lookups
-- by token/email and nothing else.
CREATE FUNCTION app_auth_mode() RETURNS boolean
  LANGUAGE sql STABLE
  AS $$ SELECT COALESCE(current_setting('app.auth_mode', true), '') = 'on' $$;

CREATE FUNCTION set_updated_at() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END
$$;

-- Generic guard: BEFORE UPDATE trigger with column names as arguments.
-- Raises check_violation if any named column changes.
CREATE FUNCTION forbid_column_update() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
DECLARE
  col text;
BEGIN
  FOREACH col IN ARRAY TG_ARGV LOOP
    IF to_jsonb(OLD) -> col IS DISTINCT FROM to_jsonb(NEW) -> col THEN
      RAISE EXCEPTION 'column % of table % is immutable', col, TG_TABLE_NAME
        USING ERRCODE = 'check_violation';
    END IF;
  END LOOP;
  RETURN NEW;
END
$$;

-- Down Migration
DROP FUNCTION forbid_column_update();
DROP FUNCTION set_updated_at();
DROP FUNCTION app_auth_mode();
DROP FUNCTION app_current_user_id();
-- The risk_app role is intentionally kept: roles are cluster-wide objects.
