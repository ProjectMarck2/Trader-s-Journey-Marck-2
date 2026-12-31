-- Up Migration
-- One row per account. Defaults come from the approved design:
-- Risk Per Trade 1%, Max Risk Limit 2%, Max Daily Loss 3%, Max Drawdown 10%.
CREATE TABLE risk_settings (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id              uuid        NOT NULL,
  user_id                 uuid        NOT NULL,
  risk_per_trade_pct      numeric(7,4) NOT NULL DEFAULT 1.0,
  max_risk_limit_pct      numeric(7,4) NOT NULL DEFAULT 2.0,
  max_daily_loss_pct      numeric(7,4) NOT NULL DEFAULT 3.0,
  max_drawdown_limit_pct  numeric(7,4) NOT NULL DEFAULT 10.0,
  rr_target               numeric(7,4) NOT NULL DEFAULT 2.0,
  position_sizing_mode    text        NOT NULL DEFAULT 'auto',
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT risk_settings_account_fk FOREIGN KEY (account_id, user_id)
    REFERENCES accounts (id, user_id) ON DELETE CASCADE,
  CONSTRAINT risk_settings_account_key UNIQUE (account_id),
  CONSTRAINT risk_settings_id_user_key UNIQUE (id, user_id),
  CONSTRAINT risk_settings_risk_per_trade_range CHECK (risk_per_trade_pct > 0 AND risk_per_trade_pct <= 10),
  CONSTRAINT risk_settings_max_risk_range CHECK (max_risk_limit_pct > 0 AND max_risk_limit_pct <= 10),
  CONSTRAINT risk_settings_daily_loss_range CHECK (max_daily_loss_pct > 0 AND max_daily_loss_pct <= 20),
  CONSTRAINT risk_settings_drawdown_range CHECK (max_drawdown_limit_pct > 0 AND max_drawdown_limit_pct <= 50),
  CONSTRAINT risk_settings_rr_range CHECK (rr_target > 0 AND rr_target <= 100),
  CONSTRAINT risk_settings_per_trade_within_cap CHECK (risk_per_trade_pct <= max_risk_limit_pct),
  CONSTRAINT risk_settings_sizing_mode CHECK (position_sizing_mode IN ('auto', 'manual'))
);

CREATE TRIGGER risk_settings_set_updated_at
  BEFORE UPDATE ON risk_settings FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER risk_settings_immutable
  BEFORE UPDATE ON risk_settings
  FOR EACH ROW EXECUTE FUNCTION forbid_column_update('id', 'account_id', 'user_id', 'created_at');

-- Insert-only audit trail of every settings state.
CREATE TABLE risk_settings_history (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id              uuid        NOT NULL,
  user_id                 uuid        NOT NULL,
  risk_per_trade_pct      numeric(7,4) NOT NULL,
  max_risk_limit_pct      numeric(7,4) NOT NULL,
  max_daily_loss_pct      numeric(7,4) NOT NULL,
  max_drawdown_limit_pct  numeric(7,4) NOT NULL,
  rr_target               numeric(7,4) NOT NULL,
  position_sizing_mode    text        NOT NULL,
  -- clock_timestamp (not now) so several changes in one transaction stay ordered
  changed_at              timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT risk_settings_history_account_fk FOREIGN KEY (account_id, user_id)
    REFERENCES accounts (id, user_id) ON DELETE CASCADE
);
CREATE INDEX risk_settings_history_account_time_idx
  ON risk_settings_history (account_id, changed_at DESC);

-- SECURITY DEFINER: the runtime role cannot insert into these tables directly.
CREATE FUNCTION create_default_risk_settings() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
BEGIN
  INSERT INTO risk_settings (account_id, user_id) VALUES (NEW.id, NEW.user_id);
  RETURN NEW;
END
$$;
CREATE TRIGGER accounts_create_default_settings
  AFTER INSERT ON accounts FOR EACH ROW EXECUTE FUNCTION create_default_risk_settings();

CREATE FUNCTION record_risk_settings_history() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
BEGIN
  INSERT INTO risk_settings_history
    (account_id, user_id, risk_per_trade_pct, max_risk_limit_pct, max_daily_loss_pct,
     max_drawdown_limit_pct, rr_target, position_sizing_mode)
  VALUES
    (NEW.account_id, NEW.user_id, NEW.risk_per_trade_pct, NEW.max_risk_limit_pct,
     NEW.max_daily_loss_pct, NEW.max_drawdown_limit_pct, NEW.rr_target,
     NEW.position_sizing_mode);
  RETURN NEW;
END
$$;
CREATE TRIGGER risk_settings_record_history
  AFTER INSERT OR UPDATE ON risk_settings
  FOR EACH ROW EXECUTE FUNCTION record_risk_settings_history();

-- Down Migration
DROP TRIGGER accounts_create_default_settings ON accounts;
DROP TABLE risk_settings_history;
DROP TABLE risk_settings;
DROP FUNCTION record_risk_settings_history();
DROP FUNCTION create_default_risk_settings();
