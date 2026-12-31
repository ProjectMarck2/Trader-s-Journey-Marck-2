-- Up Migration
-- Trades are the data source for every risk calculation. Values that define a
-- trade's risk (contract size, quote currency, exchange rate, equity, initial
-- stop and risk) are stored as an immutable snapshot so history never changes
-- when instruments, rates or settings change later.
CREATE TABLE trades (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id            uuid        NOT NULL,
  user_id               uuid        NOT NULL,
  instrument_id         uuid        NOT NULL REFERENCES instruments (id) ON DELETE RESTRICT,
  side                  text        NOT NULL,
  status                text        NOT NULL DEFAULT 'open',
  sizing_mode           text        NOT NULL,
  entry_price           numeric(20,10) NOT NULL,
  stop_loss             numeric(20,10) NOT NULL,   -- current stop (amendable while open)
  take_profit           numeric(20,10),            -- current target (amendable while open)
  lots                  numeric(14,4)  NOT NULL,
  -- snapshot of instrument and FX data at open time
  contract_size         numeric(20,8)  NOT NULL,
  quote_currency        text        NOT NULL,
  quote_to_account_rate numeric(20,10) NOT NULL,
  rate_source           text        NOT NULL,
  equity_at_open        numeric(20,8)  NOT NULL,
  -- risk
  risk_amount           numeric(20,8)  NOT NULL,   -- current open risk, account currency
  initial_stop_loss     numeric(20,10) NOT NULL,
  initial_risk_amount   numeric(20,8)  NOT NULL,
  initial_risk_pct      numeric(12,6)  NOT NULL,   -- of equity_at_open
  -- lifecycle
  opened_at             timestamptz NOT NULL DEFAULT now(),
  closed_at             timestamptz,
  exit_price            numeric(20,10),
  realized_pnl          numeric(20,8),             -- account currency
  -- provenance (future Journal import writes source = 'journal')
  source                text        NOT NULL DEFAULT 'manual',
  external_ref          text,
  notes                 text,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT trades_account_fk FOREIGN KEY (account_id, user_id)
    REFERENCES accounts (id, user_id) ON DELETE CASCADE,
  CONSTRAINT trades_id_user_key UNIQUE (id, user_id),
  CONSTRAINT trades_side CHECK (side IN ('buy', 'sell')),
  CONSTRAINT trades_status CHECK (status IN ('open', 'closed')),
  CONSTRAINT trades_sizing_mode CHECK (sizing_mode IN ('auto', 'manual')),
  CONSTRAINT trades_prices_positive CHECK (
    entry_price > 0 AND stop_loss > 0 AND initial_stop_loss > 0
    AND (take_profit IS NULL OR take_profit > 0)
    AND (exit_price IS NULL OR exit_price > 0)),
  CONSTRAINT trades_lots_positive CHECK (lots > 0),
  CONSTRAINT trades_contract_size_positive CHECK (contract_size > 0),
  CONSTRAINT trades_quote_currency_format CHECK (quote_currency ~ '^[A-Z]{3}$'),
  -- exchange-rate snapshot: always explicit, always positive
  CONSTRAINT trades_rate_positive CHECK (quote_to_account_rate > 0),
  CONSTRAINT trades_rate_source CHECK (rate_source IN ('same_currency', 'client_supplied')),
  CONSTRAINT trades_rate_same_currency CHECK (
    rate_source <> 'same_currency' OR quote_to_account_rate = 1),
  CONSTRAINT trades_equity_positive CHECK (equity_at_open > 0),
  CONSTRAINT trades_risk_positive CHECK (risk_amount > 0 AND initial_risk_amount > 0 AND initial_risk_pct > 0),
  -- stop on the losing side of entry, target on the winning side
  CONSTRAINT trades_price_sides CHECK (
    (side = 'buy'  AND stop_loss < entry_price AND initial_stop_loss < entry_price
                   AND (take_profit IS NULL OR take_profit > entry_price))
 OR (side = 'sell' AND stop_loss > entry_price AND initial_stop_loss > entry_price
                   AND (take_profit IS NULL OR take_profit < entry_price))),
  -- stored risk must equal |entry - stop| * contract * lots * rate (rounding tolerance 5e-9)
  CONSTRAINT trades_risk_formula CHECK (
    abs(risk_amount - abs(entry_price - stop_loss) * contract_size * lots * quote_to_account_rate) <= 0.000000005),
  CONSTRAINT trades_initial_risk_formula CHECK (
    abs(initial_risk_amount - abs(entry_price - initial_stop_loss) * contract_size * lots * quote_to_account_rate) <= 0.000000005),
  CONSTRAINT trades_initial_risk_pct_formula CHECK (
    abs(initial_risk_pct - initial_risk_amount / equity_at_open * 100) <= 0.000001),
  CONSTRAINT trades_lifecycle CHECK (
    (status = 'open'   AND closed_at IS NULL AND exit_price IS NULL AND realized_pnl IS NULL)
 OR (status = 'closed' AND closed_at IS NOT NULL AND exit_price IS NOT NULL
                       AND realized_pnl IS NOT NULL AND closed_at >= opened_at)),
  CONSTRAINT trades_source CHECK (source IN ('manual', 'journal')),
  CONSTRAINT trades_external_ref CHECK (
    (source = 'manual' OR external_ref IS NOT NULL)
    AND (external_ref IS NULL OR char_length(external_ref) BETWEEN 1 AND 255)),
  CONSTRAINT trades_notes_len CHECK (notes IS NULL OR char_length(notes) <= 2000)
);
CREATE UNIQUE INDEX trades_external_ref_key ON trades (account_id, source, external_ref)
  WHERE external_ref IS NOT NULL;
CREATE INDEX trades_user_idx ON trades (user_id);
CREATE INDEX trades_account_opened_idx ON trades (account_id, opened_at DESC);
CREATE INDEX trades_open_idx ON trades (account_id) WHERE status = 'open';
CREATE INDEX trades_closed_idx ON trades (account_id, closed_at DESC) WHERE status = 'closed';
CREATE INDEX trades_instrument_idx ON trades (instrument_id);

-- Insert validation tied to the instrument and account:
--  * instrument is a system instrument or belongs to the same user
--  * snapshot matches the instrument (contract size, quote currency)
--  * the exchange rate is 'same_currency' exactly when quote currency == account currency
--  * lots respect min / max / step
CREATE FUNCTION validate_trade_insert() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
DECLARE
  ins instruments%ROWTYPE;
  acc_currency text;
BEGIN
  SELECT * INTO ins FROM instruments WHERE id = NEW.instrument_id;
  IF NOT FOUND OR (ins.user_id IS NOT NULL AND ins.user_id <> NEW.user_id) THEN
    RAISE EXCEPTION 'instrument not available to this user' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT ins.is_active THEN
    RAISE EXCEPTION 'instrument is inactive' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.contract_size <> ins.contract_size OR NEW.quote_currency <> ins.quote_currency THEN
    RAISE EXCEPTION 'trade snapshot does not match instrument' USING ERRCODE = 'check_violation';
  END IF;

  SELECT currency INTO acc_currency FROM accounts WHERE id = NEW.account_id;
  IF (ins.quote_currency = acc_currency) <> (NEW.rate_source = 'same_currency') THEN
    RAISE EXCEPTION 'rate_source must be same_currency exactly when quote currency equals account currency'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.lots < ins.min_lot OR NEW.lots > ins.max_lot OR mod(NEW.lots, ins.lot_step) <> 0 THEN
    RAISE EXCEPTION 'lots outside instrument min/max/step' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER trades_validate_insert
  BEFORE INSERT ON trades FOR EACH ROW EXECUTE FUNCTION validate_trade_insert();

-- Closed trades are history: they can never change.
CREATE FUNCTION forbid_closed_trade_update() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
BEGIN
  IF OLD.status = 'closed' THEN
    RAISE EXCEPTION 'closed trades are immutable' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER trades_closed_immutable
  BEFORE UPDATE ON trades FOR EACH ROW EXECUTE FUNCTION forbid_closed_trade_update();

-- Open trades: the snapshot and identity columns are frozen.
CREATE TRIGGER trades_snapshot_immutable
  BEFORE UPDATE ON trades
  FOR EACH ROW EXECUTE FUNCTION forbid_column_update(
    'id', 'account_id', 'user_id', 'instrument_id', 'side', 'sizing_mode',
    'entry_price', 'lots', 'contract_size', 'quote_currency',
    'quote_to_account_rate', 'rate_source', 'equity_at_open',
    'initial_stop_loss', 'initial_risk_amount', 'initial_risk_pct',
    'opened_at', 'source', 'external_ref', 'created_at');
CREATE TRIGGER trades_set_updated_at
  BEFORE UPDATE ON trades FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Down Migration
DROP TABLE trades;
DROP FUNCTION forbid_closed_trade_update();
DROP FUNCTION validate_trade_insert();
