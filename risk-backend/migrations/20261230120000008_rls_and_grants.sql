-- Up Migration
-- Defense in depth for user isolation. Every user-owned table has RLS keyed on
-- app.user_id. The runtime role (risk_app) has no BYPASSRLS and only the
-- privileges listed here. Table owners bypass RLS (needed for migrations and
-- SECURITY DEFINER triggers), so the API must NEVER connect as the owner.

ALTER TABLE users                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE refresh_tokens        ENABLE ROW LEVEL SECURITY;
ALTER TABLE password_reset_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE accounts              ENABLE ROW LEVEL SECURITY;
ALTER TABLE account_transactions  ENABLE ROW LEVEL SECURITY;
ALTER TABLE instruments           ENABLE ROW LEVEL SECURITY;
ALTER TABLE risk_settings         ENABLE ROW LEVEL SECURITY;
ALTER TABLE risk_settings_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE trades                ENABLE ROW LEVEL SECURITY;
ALTER TABLE risk_alerts           ENABLE ROW LEVEL SECURITY;
ALTER TABLE alert_deliveries      ENABLE ROW LEVEL SECURITY;
ALTER TABLE device_tokens         ENABLE ROW LEVEL SECURITY;

-- Auth tables: own rows, or pre-authentication context.
CREATE POLICY users_isolation ON users FOR ALL TO risk_app
  USING (id = app_current_user_id() OR app_auth_mode())
  WITH CHECK (id = app_current_user_id() OR app_auth_mode());
CREATE POLICY refresh_tokens_isolation ON refresh_tokens FOR ALL TO risk_app
  USING (user_id = app_current_user_id() OR app_auth_mode())
  WITH CHECK (user_id = app_current_user_id() OR app_auth_mode());
CREATE POLICY password_reset_tokens_isolation ON password_reset_tokens FOR ALL TO risk_app
  USING (user_id = app_current_user_id() OR app_auth_mode())
  WITH CHECK (user_id = app_current_user_id() OR app_auth_mode());

-- Tenant tables: strictly own rows.
CREATE POLICY accounts_isolation ON accounts FOR ALL TO risk_app
  USING (user_id = app_current_user_id()) WITH CHECK (user_id = app_current_user_id());
CREATE POLICY account_transactions_isolation ON account_transactions FOR ALL TO risk_app
  USING (user_id = app_current_user_id()) WITH CHECK (user_id = app_current_user_id());
CREATE POLICY risk_settings_isolation ON risk_settings FOR ALL TO risk_app
  USING (user_id = app_current_user_id()) WITH CHECK (user_id = app_current_user_id());
CREATE POLICY risk_settings_history_read ON risk_settings_history FOR SELECT TO risk_app
  USING (user_id = app_current_user_id());
CREATE POLICY trades_isolation ON trades FOR ALL TO risk_app
  USING (user_id = app_current_user_id()) WITH CHECK (user_id = app_current_user_id());
CREATE POLICY risk_alerts_isolation ON risk_alerts FOR ALL TO risk_app
  USING (user_id = app_current_user_id()) WITH CHECK (user_id = app_current_user_id());
CREATE POLICY alert_deliveries_isolation ON alert_deliveries FOR ALL TO risk_app
  USING (user_id = app_current_user_id()) WITH CHECK (user_id = app_current_user_id());
CREATE POLICY device_tokens_isolation ON device_tokens FOR ALL TO risk_app
  USING (user_id = app_current_user_id()) WITH CHECK (user_id = app_current_user_id());

-- Instruments: system rows readable by all; custom rows only by their owner.
CREATE POLICY instruments_select ON instruments FOR SELECT TO risk_app
  USING (user_id IS NULL OR user_id = app_current_user_id());
CREATE POLICY instruments_insert ON instruments FOR INSERT TO risk_app
  WITH CHECK (user_id = app_current_user_id());
CREATE POLICY instruments_update ON instruments FOR UPDATE TO risk_app
  USING (user_id = app_current_user_id()) WITH CHECK (user_id = app_current_user_id());

-- Privileges (least privilege; no DELETE on financial history).
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO risk_app;

GRANT SELECT, INSERT ON users TO risk_app;
GRANT UPDATE (email, password_hash, display_name, timezone, external_auth_id,
              failed_login_attempts, locked_until, last_login_at,
              password_changed_at, updated_at) ON users TO risk_app;

GRANT SELECT, INSERT, DELETE ON refresh_tokens TO risk_app;
GRANT UPDATE (revoked_at, replaced_by_id) ON refresh_tokens TO risk_app;
GRANT SELECT, INSERT, DELETE ON password_reset_tokens TO risk_app;
GRANT UPDATE (used_at) ON password_reset_tokens TO risk_app;

GRANT SELECT, INSERT ON accounts TO risk_app;
GRANT UPDATE (name, is_default, archived_at, updated_at) ON accounts TO risk_app;

-- Append-only ledger: corrections are made with 'adjustment' entries.
GRANT SELECT, INSERT ON account_transactions TO risk_app;

GRANT SELECT, INSERT ON instruments TO risk_app;
GRANT UPDATE (name, asset_class, base_currency, quote_currency, pip_size,
              contract_size, lot_step, min_lot, max_lot, is_active, updated_at)
  ON instruments TO risk_app;

-- Settings rows are created by a trigger when an account is created.
GRANT SELECT ON risk_settings TO risk_app;
GRANT UPDATE (risk_per_trade_pct, max_risk_limit_pct, max_daily_loss_pct,
              max_drawdown_limit_pct, rr_target, position_sizing_mode, updated_at)
  ON risk_settings TO risk_app;
GRANT SELECT ON risk_settings_history TO risk_app;

GRANT SELECT, INSERT ON trades TO risk_app;
GRANT UPDATE (stop_loss, take_profit, risk_amount, status, exit_price, closed_at,
              realized_pnl, notes, updated_at) ON trades TO risk_app;

GRANT SELECT, INSERT ON risk_alerts TO risk_app;
GRANT UPDATE (severity, status, title, message, metric_value, limit_value,
              utilization_pct, payload, occurrence_count, last_triggered_at,
              read_at, dismissed_at, resolved_at, updated_at) ON risk_alerts TO risk_app;

GRANT SELECT, INSERT ON alert_deliveries TO risk_app;
GRANT UPDATE (status, error_code, provider_message_id, attempted_at, device_token_id)
  ON alert_deliveries TO risk_app;

GRANT SELECT, DELETE ON device_tokens TO risk_app;
GRANT EXECUTE ON FUNCTION register_device_token(text, text) TO risk_app;

-- Down Migration
DROP POLICY instruments_update ON instruments;
DROP POLICY instruments_insert ON instruments;
DROP POLICY instruments_select ON instruments;
DROP POLICY device_tokens_isolation ON device_tokens;
DROP POLICY alert_deliveries_isolation ON alert_deliveries;
DROP POLICY risk_alerts_isolation ON risk_alerts;
DROP POLICY trades_isolation ON trades;
DROP POLICY risk_settings_history_read ON risk_settings_history;
DROP POLICY risk_settings_isolation ON risk_settings;
DROP POLICY account_transactions_isolation ON account_transactions;
DROP POLICY accounts_isolation ON accounts;
DROP POLICY password_reset_tokens_isolation ON password_reset_tokens;
DROP POLICY refresh_tokens_isolation ON refresh_tokens;
DROP POLICY users_isolation ON users;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM risk_app;
REVOKE ALL ON FUNCTION register_device_token(text, text) FROM risk_app;
REVOKE USAGE ON SCHEMA public FROM risk_app;
