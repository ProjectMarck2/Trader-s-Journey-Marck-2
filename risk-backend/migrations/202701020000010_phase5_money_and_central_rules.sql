-- Up Migration
-- Phase 5: Centralized Rules & Settings, Account Money Risk cashflow entries,
-- and Portfolio Money Risk buckets. Strictly additive; no existing tables altered.

CREATE TABLE user_rule_settings (
  id                              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                         uuid          NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  display_currency                text          NOT NULL DEFAULT 'INR',
  risk_sensitivity_profile        text          NOT NULL DEFAULT 'strict',
  -- Journal Toggles
  auto_expense_tagging            boolean       NOT NULL DEFAULT true,
  daily_log_reminder_enabled      boolean       NOT NULL DEFAULT true,
  daily_log_reminder_time         text          NOT NULL DEFAULT '21:00',
  receipt_required_above          numeric(20,2) NOT NULL DEFAULT 5000,
  -- Account Rules
  total_account_balance           numeric(20,2) NOT NULL DEFAULT 0,
  min_balance_floor               numeric(20,2) NOT NULL DEFAULT 0,
  weekly_expense_limit            numeric(20,2) NOT NULL DEFAULT 22000,
  monthly_expense_limit           numeric(20,2) NOT NULL DEFAULT 90000,
  single_expense_alert            numeric(20,2) NOT NULL DEFAULT 15000,
  warning_trigger_pct             numeric(5,2)  NOT NULL DEFAULT 80,
  -- Portfolio Rules
  max_investment_pct              numeric(5,2)  NOT NULL DEFAULT 60,
  backup_target_months            integer       NOT NULL DEFAULT 6,
  rebalance_drift_pct             numeric(5,2)  NOT NULL DEFAULT 5,
  freeze_non_essential_on_low_backup boolean    NOT NULL DEFAULT true,
  -- 6 Alert Toggles
  alert_low_min_balance           boolean       NOT NULL DEFAULT true,
  alert_weekly_expense_cap        boolean       NOT NULL DEFAULT true,
  alert_monthly_expense_cap       boolean       NOT NULL DEFAULT true,
  alert_investment_exposure       boolean       NOT NULL DEFAULT true,
  alert_backup_shortfall          boolean       NOT NULL DEFAULT true,
  alert_portfolio_drift           boolean       NOT NULL DEFAULT true,
  created_at                      timestamptz   NOT NULL DEFAULT now(),
  updated_at                      timestamptz   NOT NULL DEFAULT now(),
  CONSTRAINT user_rule_settings_user_key UNIQUE (user_id),
  CONSTRAINT user_rule_settings_currency CHECK (display_currency IN ('INR', 'USD', 'EUR')),
  CONSTRAINT user_rule_settings_profile CHECK (risk_sensitivity_profile IN ('conservative', 'balanced', 'strict')),
  CONSTRAINT user_rule_settings_reminder_time CHECK (daily_log_reminder_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  CONSTRAINT user_rule_settings_receipt_nonneg CHECK (receipt_required_above >= 0),
  CONSTRAINT user_rule_settings_total_bal_nonneg CHECK (total_account_balance >= 0),
  CONSTRAINT user_rule_settings_min_bal_nonneg CHECK (min_balance_floor >= 0),
  CONSTRAINT user_rule_settings_weekly_pos CHECK (weekly_expense_limit > 0),
  CONSTRAINT user_rule_settings_monthly_pos CHECK (monthly_expense_limit > 0),
  CONSTRAINT user_rule_settings_single_pos CHECK (single_expense_alert > 0),
  CONSTRAINT user_rule_settings_warning_pct CHECK (warning_trigger_pct >= 10 AND warning_trigger_pct <= 100),
  CONSTRAINT user_rule_settings_max_inv_pct CHECK (max_investment_pct >= 10 AND max_investment_pct <= 100),
  CONSTRAINT user_rule_settings_backup_months CHECK (backup_target_months >= 1 AND backup_target_months <= 24),
  CONSTRAINT user_rule_settings_drift_pct CHECK (rebalance_drift_pct >= 1 AND rebalance_drift_pct <= 30)
);

CREATE TRIGGER user_rule_settings_set_updated_at
  BEFORE UPDATE ON user_rule_settings FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER user_rule_settings_immutable
  BEFORE UPDATE ON user_rule_settings
  FOR EACH ROW EXECUTE FUNCTION forbid_column_update('id', 'user_id', 'created_at');

CREATE TABLE money_cashflow_entries (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid          NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  entry_type  text          NOT NULL,
  category    text          NOT NULL,
  amount      numeric(20,2) NOT NULL,
  note        text,
  receipt_ref text,
  entry_date  date          NOT NULL,
  created_at  timestamptz   NOT NULL DEFAULT now(),
  CONSTRAINT money_cashflow_entry_type CHECK (entry_type IN ('income', 'expense', 'backup_transfer')),
  CONSTRAINT money_cashflow_category CHECK (
    category IN ('housing', 'food', 'utilities', 'transport', 'income', 'other')
  ),
  CONSTRAINT money_cashflow_amount_pos CHECK (amount > 0),
  CONSTRAINT money_cashflow_note_len CHECK (note IS NULL OR char_length(note) <= 500),
  CONSTRAINT money_cashflow_receipt_len CHECK (receipt_ref IS NULL OR char_length(receipt_ref) <= 255)
);

CREATE INDEX money_cashflow_user_date_idx
  ON money_cashflow_entries (user_id, entry_date DESC, created_at DESC);

CREATE TABLE portfolio_buckets (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid          NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  bucket_key  text          NOT NULL,
  label       text          NOT NULL,
  amount      numeric(20,2) NOT NULL DEFAULT 0,
  target_pct  numeric(5,2)  NOT NULL DEFAULT 0,
  updated_at  timestamptz   NOT NULL DEFAULT now(),
  CONSTRAINT portfolio_buckets_user_key UNIQUE (user_id, bucket_key),
  CONSTRAINT portfolio_buckets_key_check CHECK (
    bucket_key IN ('growth_index', 'fixed_income', 'liquid_savings', 'backup_vault', 'operating_cash')
  ),
  CONSTRAINT portfolio_buckets_label_len CHECK (char_length(label) BETWEEN 1 AND 80),
  CONSTRAINT portfolio_buckets_amount_nonneg CHECK (amount >= 0),
  CONSTRAINT portfolio_buckets_target_pct_range CHECK (target_pct >= 0 AND target_pct <= 100)
);

CREATE TRIGGER portfolio_buckets_set_updated_at
  BEFORE UPDATE ON portfolio_buckets FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER portfolio_buckets_immutable
  BEFORE UPDATE ON portfolio_buckets
  FOR EACH ROW EXECUTE FUNCTION forbid_column_update('id', 'user_id', 'bucket_key');

-- Enable strict Row-Level Security on all 3 new tables
ALTER TABLE user_rule_settings     ENABLE ROW LEVEL SECURITY;
ALTER TABLE money_cashflow_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE portfolio_buckets      ENABLE ROW LEVEL SECURITY;

CREATE POLICY user_rule_settings_isolation ON user_rule_settings FOR ALL TO risk_app
  USING (user_id = app_current_user_id())
  WITH CHECK (user_id = app_current_user_id());

CREATE POLICY money_cashflow_entries_isolation ON money_cashflow_entries FOR ALL TO risk_app
  USING (user_id = app_current_user_id())
  WITH CHECK (user_id = app_current_user_id());

CREATE POLICY portfolio_buckets_isolation ON portfolio_buckets FOR ALL TO risk_app
  USING (user_id = app_current_user_id())
  WITH CHECK (user_id = app_current_user_id());

-- Least-privilege grants to runtime role risk_app
GRANT SELECT, INSERT ON user_rule_settings TO risk_app;
GRANT UPDATE (
  display_currency, risk_sensitivity_profile,
  auto_expense_tagging, daily_log_reminder_enabled, daily_log_reminder_time, receipt_required_above,
  total_account_balance, min_balance_floor, weekly_expense_limit, monthly_expense_limit,
  single_expense_alert, warning_trigger_pct,
  max_investment_pct, backup_target_months, rebalance_drift_pct, freeze_non_essential_on_low_backup,
  alert_low_min_balance, alert_weekly_expense_cap, alert_monthly_expense_cap,
  alert_investment_exposure, alert_backup_shortfall, alert_portfolio_drift,
  updated_at
) ON user_rule_settings TO risk_app;

GRANT SELECT, INSERT, DELETE ON money_cashflow_entries TO risk_app;

GRANT SELECT, INSERT, DELETE ON portfolio_buckets TO risk_app;
GRANT UPDATE (label, amount, target_pct, updated_at) ON portfolio_buckets TO risk_app;

-- Down Migration
DROP POLICY portfolio_buckets_isolation ON portfolio_buckets;
DROP POLICY money_cashflow_entries_isolation ON money_cashflow_entries;
DROP POLICY user_rule_settings_isolation ON user_rule_settings;
REVOKE ALL ON portfolio_buckets FROM risk_app;
REVOKE ALL ON money_cashflow_entries FROM risk_app;
REVOKE ALL ON user_rule_settings FROM risk_app;
DROP TABLE portfolio_buckets;
DROP TABLE money_cashflow_entries;
DROP TABLE user_rule_settings;
