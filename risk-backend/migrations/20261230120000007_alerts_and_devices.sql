-- Up Migration
CREATE TABLE risk_alerts (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id         uuid        NOT NULL,
  user_id            uuid        NOT NULL,
  type               text        NOT NULL,
  severity           text        NOT NULL,
  status             text        NOT NULL DEFAULT 'new',
  -- Identifies WHAT the alert is about so one condition = one alert:
  -- 'day:2026-12-30' (daily loss), 'account' (drawdown), 'trade:<uuid>' (trade alerts)
  scope_key          text        NOT NULL,
  trade_id           uuid,
  title              text        NOT NULL,
  message            text        NOT NULL,
  metric_value       numeric(20,8),
  limit_value        numeric(20,8),
  utilization_pct    numeric(12,4),
  payload            jsonb       NOT NULL DEFAULT '{}'::jsonb,
  occurrence_count   integer     NOT NULL DEFAULT 1,
  first_triggered_at timestamptz NOT NULL DEFAULT now(),
  last_triggered_at  timestamptz NOT NULL DEFAULT now(),
  read_at            timestamptz,
  dismissed_at       timestamptz,
  resolved_at        timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT risk_alerts_account_fk FOREIGN KEY (account_id, user_id)
    REFERENCES accounts (id, user_id) ON DELETE CASCADE,
  CONSTRAINT risk_alerts_trade_fk FOREIGN KEY (trade_id, user_id)
    REFERENCES trades (id, user_id) ON DELETE CASCADE,
  CONSTRAINT risk_alerts_id_user_key UNIQUE (id, user_id),
  CONSTRAINT risk_alerts_type CHECK (
    type IN ('DAILY_LOSS', 'MAX_DRAWDOWN', 'TRADE_RISK', 'RR_BELOW_TARGET')),
  CONSTRAINT risk_alerts_severity CHECK (severity IN ('warning', 'critical')),
  CONSTRAINT risk_alerts_status CHECK (status IN ('new', 'read', 'dismissed', 'resolved')),
  CONSTRAINT risk_alerts_scope_len CHECK (char_length(scope_key) BETWEEN 1 AND 100),
  CONSTRAINT risk_alerts_title_len CHECK (char_length(title) BETWEEN 1 AND 200),
  CONSTRAINT risk_alerts_message_len CHECK (char_length(message) BETWEEN 1 AND 1000),
  -- trade-level alerts must point at a trade; account-level alerts must not
  CONSTRAINT risk_alerts_trade_scope CHECK (
    (type IN ('TRADE_RISK', 'RR_BELOW_TARGET') AND trade_id IS NOT NULL)
 OR (type IN ('DAILY_LOSS', 'MAX_DRAWDOWN') AND trade_id IS NULL)),
  CONSTRAINT risk_alerts_status_timestamps CHECK (
    (status <> 'read'      OR read_at IS NOT NULL)
AND (status <> 'dismissed' OR dismissed_at IS NOT NULL)
AND (status <> 'resolved'  OR resolved_at IS NOT NULL)),
  CONSTRAINT risk_alerts_occurrence_pos CHECK (occurrence_count >= 1)
);
-- Exactly one live alert per (account, type, scope). A dismissed alert stays
-- dismissed until the condition clears (resolved), then a new one may open.
CREATE UNIQUE INDEX risk_alerts_one_active_per_scope
  ON risk_alerts (account_id, type, scope_key) WHERE status <> 'resolved';
CREATE INDEX risk_alerts_account_created_idx ON risk_alerts (account_id, created_at DESC);
CREATE INDEX risk_alerts_unread_idx ON risk_alerts (account_id) WHERE status = 'new';
CREATE INDEX risk_alerts_user_idx ON risk_alerts (user_id);
CREATE INDEX risk_alerts_trade_idx ON risk_alerts (trade_id) WHERE trade_id IS NOT NULL;

CREATE TRIGGER risk_alerts_set_updated_at
  BEFORE UPDATE ON risk_alerts FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER risk_alerts_immutable
  BEFORE UPDATE ON risk_alerts
  FOR EACH ROW EXECUTE FUNCTION forbid_column_update(
    'id', 'account_id', 'user_id', 'type', 'scope_key', 'trade_id',
    'first_triggered_at', 'created_at');
CREATE FUNCTION forbid_resolved_alert_update() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
BEGIN
  IF OLD.status = 'resolved' THEN
    RAISE EXCEPTION 'resolved alerts are immutable' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER risk_alerts_resolved_immutable
  BEFORE UPDATE ON risk_alerts FOR EACH ROW EXECUTE FUNCTION forbid_resolved_alert_update();

CREATE TABLE device_tokens (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  token        text        NOT NULL,
  platform     text        NOT NULL DEFAULT 'android',
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  created_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT device_tokens_token_len CHECK (char_length(token) BETWEEN 20 AND 4096),
  CONSTRAINT device_tokens_platform CHECK (platform IN ('android', 'ios'))
);
CREATE UNIQUE INDEX device_tokens_token_key ON device_tokens (token);
CREATE INDEX device_tokens_user_idx ON device_tokens (user_id);

-- A physical device token belongs to one user at a time. If a different user
-- signs in on the same device, ownership moves. This needs SECURITY DEFINER
-- because the new user cannot (and must not) see the previous owner's row.
CREATE FUNCTION register_device_token(p_token text, p_platform text) RETURNS uuid
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
DECLARE
  v_user uuid := app_current_user_id();
  v_id   uuid;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'no authenticated user context' USING ERRCODE = 'insufficient_privilege';
  END IF;
  INSERT INTO device_tokens (user_id, token, platform)
  VALUES (v_user, p_token, p_platform)
  ON CONFLICT (token) DO UPDATE
    SET user_id = EXCLUDED.user_id, platform = EXCLUDED.platform, last_seen_at = now()
  RETURNING id INTO v_id;
  RETURN v_id;
END
$$;
REVOKE ALL ON FUNCTION register_device_token(text, text) FROM PUBLIC;

-- Push delivery log (in-app notification = the risk_alerts row itself).
CREATE TABLE alert_deliveries (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  alert_id            uuid        NOT NULL,
  user_id             uuid        NOT NULL,
  device_token_id     uuid REFERENCES device_tokens (id) ON DELETE SET NULL,
  channel             text        NOT NULL DEFAULT 'fcm',
  event               text        NOT NULL,
  status              text        NOT NULL DEFAULT 'pending',
  error_code          text,
  provider_message_id text,
  attempted_at        timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT alert_deliveries_alert_fk FOREIGN KEY (alert_id, user_id)
    REFERENCES risk_alerts (id, user_id) ON DELETE CASCADE,
  CONSTRAINT alert_deliveries_channel CHECK (channel IN ('fcm')),
  CONSTRAINT alert_deliveries_event CHECK (event IN ('created', 'escalated')),
  CONSTRAINT alert_deliveries_status CHECK (status IN ('pending', 'sent', 'failed', 'skipped'))
);
CREATE INDEX alert_deliveries_alert_idx ON alert_deliveries (alert_id);
CREATE INDEX alert_deliveries_user_idx ON alert_deliveries (user_id);
CREATE INDEX alert_deliveries_pending_idx ON alert_deliveries (created_at) WHERE status = 'pending';

-- Down Migration
DROP TABLE alert_deliveries;
DROP FUNCTION register_device_token(text, text);
DROP TABLE device_tokens;
DROP TABLE risk_alerts;
DROP FUNCTION forbid_resolved_alert_update();
