-- Up Migration
CREATE TABLE users (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email                 text        NOT NULL,
  password_hash         text        NOT NULL,
  display_name          text,
  timezone              text        NOT NULL DEFAULT 'UTC',
  external_auth_id      text,
  failed_login_attempts integer     NOT NULL DEFAULT 0,
  locked_until          timestamptz,
  last_login_at         timestamptz,
  password_changed_at   timestamptz NOT NULL DEFAULT now(),
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_email_lowercase CHECK (email = lower(email)),
  CONSTRAINT users_email_format CHECK (
    char_length(email) <= 254 AND email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  CONSTRAINT users_password_hash_len CHECK (char_length(password_hash) >= 20),
  CONSTRAINT users_display_name_len CHECK (
    display_name IS NULL OR char_length(display_name) BETWEEN 1 AND 100),
  CONSTRAINT users_failed_attempts_nonneg CHECK (failed_login_attempts >= 0),
  CONSTRAINT users_external_auth_id_len CHECK (
    external_auth_id IS NULL OR char_length(external_auth_id) BETWEEN 1 AND 255)
);
CREATE UNIQUE INDEX users_email_key ON users (email);
CREATE UNIQUE INDEX users_external_auth_id_key ON users (external_auth_id)
  WHERE external_auth_id IS NOT NULL;

-- The timezone must be a real zone name; it drives the "today" boundary
-- for daily-loss calculations.
CREATE FUNCTION validate_timezone() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = NEW.timezone) THEN
    RAISE EXCEPTION 'invalid timezone: %', NEW.timezone USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER users_validate_timezone
  BEFORE INSERT OR UPDATE OF timezone ON users
  FOR EACH ROW EXECUTE FUNCTION validate_timezone();
CREATE TRIGGER users_set_updated_at
  BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER users_immutable
  BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION forbid_column_update('id', 'created_at');

-- Rotating refresh tokens. Only a SHA-256 hash is stored (hex, 64 chars).
-- A family is one login session; reuse of a rotated token revokes the family.
CREATE TABLE refresh_tokens (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  family_id      uuid        NOT NULL,
  token_hash     text        NOT NULL,
  expires_at     timestamptz NOT NULL,
  revoked_at     timestamptz,
  replaced_by_id uuid REFERENCES refresh_tokens (id) ON DELETE SET NULL,
  user_agent     text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT refresh_tokens_hash_format CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT refresh_tokens_expiry CHECK (expires_at > created_at),
  CONSTRAINT refresh_tokens_user_agent_len CHECK (
    user_agent IS NULL OR char_length(user_agent) <= 512)
);
CREATE UNIQUE INDEX refresh_tokens_hash_key ON refresh_tokens (token_hash);
CREATE INDEX refresh_tokens_user_idx ON refresh_tokens (user_id);
CREATE INDEX refresh_tokens_family_idx ON refresh_tokens (family_id);
CREATE INDEX refresh_tokens_expiry_idx ON refresh_tokens (expires_at);

-- Single-use password reset tokens (hash only).
CREATE TABLE password_reset_tokens (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  token_hash   text        NOT NULL,
  expires_at   timestamptz NOT NULL,
  used_at      timestamptz,
  requested_ip inet,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT password_reset_hash_format CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT password_reset_expiry CHECK (expires_at > created_at)
);
CREATE UNIQUE INDEX password_reset_tokens_hash_key ON password_reset_tokens (token_hash);
CREATE INDEX password_reset_tokens_user_idx ON password_reset_tokens (user_id);

-- Down Migration
DROP TABLE password_reset_tokens;
DROP TABLE refresh_tokens;
DROP TABLE users;
DROP FUNCTION validate_timezone();
