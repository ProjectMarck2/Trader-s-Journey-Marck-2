-- Up Migration
-- Phase 6: Custom saved pairs, trade screenshots + OCR metadata, and UI-only app preferences.
-- Strictly additive; no existing tables modified.

CREATE TABLE user_saved_pairs (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  symbol           text        NOT NULL,
  asset_class      text        NOT NULL,
  display_icon_key text        NOT NULL,
  is_default       boolean     NOT NULL DEFAULT false,
  created_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT user_saved_pairs_user_symbol_key UNIQUE (user_id, symbol),
  CONSTRAINT user_saved_pairs_symbol_len CHECK (char_length(symbol) BETWEEN 2 AND 24),
  CONSTRAINT user_saved_pairs_asset_class CHECK (
    asset_class IN ('FOREX', 'CRYPTO', 'METAL', 'OIL', 'INDEX', 'CUSTOM')
  ),
  CONSTRAINT user_saved_pairs_icon_len CHECK (char_length(display_icon_key) BETWEEN 1 AND 40)
);
CREATE INDEX user_saved_pairs_user_idx ON user_saved_pairs (user_id, created_at ASC);

CREATE TABLE trade_screenshots (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  trade_id        uuid        NOT NULL,
  mime_type       text        NOT NULL,
  file_size_bytes integer     NOT NULL,
  storage_key     text,
  image_base64    text,
  ocr_raw_text    text,
  ocr_parsed_json jsonb,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT trade_screenshots_trade_fk FOREIGN KEY (trade_id, user_id)
    REFERENCES trades (id, user_id) ON DELETE CASCADE,
  CONSTRAINT trade_screenshots_trade_key UNIQUE (trade_id),
  CONSTRAINT trade_screenshots_mime_check CHECK (
    mime_type IN ('image/png', 'image/jpeg', 'image/webp')
  ),
  CONSTRAINT trade_screenshots_size_check CHECK (file_size_bytes > 0 AND file_size_bytes <= 5242880),
  CONSTRAINT trade_screenshots_payload_present CHECK (
    storage_key IS NOT NULL OR image_base64 IS NOT NULL
  )
);
CREATE INDEX trade_screenshots_user_idx ON trade_screenshots (user_id);

CREATE TABLE user_app_preferences (
  user_id          uuid        PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  accent_theme     text        NOT NULL DEFAULT 'red',
  display_currency text        NOT NULL DEFAULT 'USD',
  timezone         text        NOT NULL DEFAULT 'UTC',
  app_lock_enabled boolean     NOT NULL DEFAULT false,
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT user_app_prefs_accent CHECK (accent_theme IN ('red', 'green', 'grey')),
  CONSTRAINT user_app_prefs_currency CHECK (display_currency ~ '^[A-Z]{3}$')
);
CREATE TRIGGER user_app_preferences_validate_tz
  BEFORE INSERT OR UPDATE OF timezone ON user_app_preferences
  FOR EACH ROW EXECUTE FUNCTION validate_timezone();
CREATE TRIGGER user_app_preferences_set_updated_at
  BEFORE UPDATE ON user_app_preferences
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Strict Row-Level Security
ALTER TABLE user_saved_pairs     ENABLE ROW LEVEL SECURITY;
ALTER TABLE trade_screenshots    ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_app_preferences ENABLE ROW LEVEL SECURITY;

CREATE POLICY user_saved_pairs_isolation ON user_saved_pairs FOR ALL TO risk_app
  USING (user_id = app_current_user_id())
  WITH CHECK (user_id = app_current_user_id());

CREATE POLICY trade_screenshots_isolation ON trade_screenshots FOR ALL TO risk_app
  USING (user_id = app_current_user_id())
  WITH CHECK (user_id = app_current_user_id());

CREATE POLICY user_app_preferences_isolation ON user_app_preferences FOR ALL TO risk_app
  USING (user_id = app_current_user_id())
  WITH CHECK (user_id = app_current_user_id());

-- Least-privilege grants to runtime role risk_app
GRANT SELECT, INSERT, DELETE ON user_saved_pairs TO risk_app;
GRANT UPDATE (asset_class, display_icon_key, is_default) ON user_saved_pairs TO risk_app;

GRANT SELECT, INSERT, DELETE ON trade_screenshots TO risk_app;
GRANT UPDATE (mime_type, file_size_bytes, storage_key, image_base64, ocr_raw_text, ocr_parsed_json)
  ON trade_screenshots TO risk_app;

GRANT SELECT, INSERT ON user_app_preferences TO risk_app;
GRANT UPDATE (accent_theme, display_currency, timezone, app_lock_enabled, updated_at)
  ON user_app_preferences TO risk_app;

-- Down Migration
DROP POLICY user_app_preferences_isolation ON user_app_preferences;
DROP POLICY trade_screenshots_isolation ON trade_screenshots;
DROP POLICY user_saved_pairs_isolation ON user_saved_pairs;
REVOKE ALL ON user_app_preferences FROM risk_app;
REVOKE ALL ON trade_screenshots FROM risk_app;
REVOKE ALL ON user_saved_pairs FROM risk_app;
DROP TABLE user_app_preferences;
DROP TABLE trade_screenshots;
DROP TABLE user_saved_pairs;
