-- Up Migration
-- user_id IS NULL  => system instrument (visible to everyone, read-only for the app)
-- user_id NOT NULL => custom instrument owned by that user
-- Risk is computed from PRICE distance: |entry - stop| * contract_size * lots * rate,
-- so `pip_size` is for display only and never enters a risk formula.
CREATE TABLE instruments (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid REFERENCES users (id) ON DELETE CASCADE,
  symbol         text        NOT NULL,
  name           text        NOT NULL,
  asset_class    text        NOT NULL,
  base_currency  text        NOT NULL,
  quote_currency text        NOT NULL,
  pip_size       numeric(20,10) NOT NULL,
  contract_size  numeric(20,8)  NOT NULL,
  lot_step       numeric(14,4)  NOT NULL DEFAULT 0.01,
  min_lot        numeric(14,4)  NOT NULL DEFAULT 0.01,
  max_lot        numeric(14,4)  NOT NULL DEFAULT 100,
  is_active      boolean     NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT instruments_symbol_format CHECK (symbol ~ '^[A-Z0-9._-]{2,20}$'),
  CONSTRAINT instruments_name_len CHECK (char_length(name) BETWEEN 1 AND 100),
  CONSTRAINT instruments_asset_class CHECK (
    asset_class IN ('forex', 'metal', 'index', 'crypto', 'commodity', 'stock')),
  CONSTRAINT instruments_base_currency_format CHECK (base_currency ~ '^[A-Z]{3,5}$'),
  CONSTRAINT instruments_quote_currency_format CHECK (quote_currency ~ '^[A-Z]{3}$'),
  CONSTRAINT instruments_pip_size_pos CHECK (pip_size > 0),
  CONSTRAINT instruments_contract_size_pos CHECK (contract_size > 0),
  CONSTRAINT instruments_lot_step_pos CHECK (lot_step > 0),
  CONSTRAINT instruments_min_lot_pos CHECK (min_lot > 0),
  CONSTRAINT instruments_lot_range CHECK (max_lot >= min_lot)
);
CREATE UNIQUE INDEX instruments_system_symbol_key ON instruments (symbol) WHERE user_id IS NULL;
CREATE UNIQUE INDEX instruments_user_symbol_key ON instruments (user_id, symbol) WHERE user_id IS NOT NULL;
CREATE INDEX instruments_user_idx ON instruments (user_id) WHERE user_id IS NOT NULL;

CREATE TRIGGER instruments_set_updated_at
  BEFORE UPDATE ON instruments FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER instruments_immutable
  BEFORE UPDATE ON instruments
  FOR EACH ROW EXECUTE FUNCTION forbid_column_update('id', 'user_id', 'symbol', 'created_at');

-- System instruments (standard contract sizes: 100,000 units per FX lot,
-- 100 oz gold, 5,000 oz silver).
INSERT INTO instruments
  (symbol, name, asset_class, base_currency, quote_currency, pip_size, contract_size) VALUES
  ('EURUSD', 'Euro / US Dollar',            'forex', 'EUR', 'USD', 0.0001, 100000),
  ('GBPUSD', 'British Pound / US Dollar',   'forex', 'GBP', 'USD', 0.0001, 100000),
  ('AUDUSD', 'Australian Dollar / US Dollar','forex', 'AUD', 'USD', 0.0001, 100000),
  ('NZDUSD', 'New Zealand Dollar / US Dollar','forex','NZD', 'USD', 0.0001, 100000),
  ('USDJPY', 'US Dollar / Japanese Yen',    'forex', 'USD', 'JPY', 0.01,   100000),
  ('USDCHF', 'US Dollar / Swiss Franc',     'forex', 'USD', 'CHF', 0.0001, 100000),
  ('USDCAD', 'US Dollar / Canadian Dollar', 'forex', 'USD', 'CAD', 0.0001, 100000),
  ('EURGBP', 'Euro / British Pound',        'forex', 'EUR', 'GBP', 0.0001, 100000),
  ('EURJPY', 'Euro / Japanese Yen',         'forex', 'EUR', 'JPY', 0.01,   100000),
  ('GBPJPY', 'British Pound / Japanese Yen','forex', 'GBP', 'JPY', 0.01,   100000),
  ('XAUUSD', 'Gold / US Dollar',            'metal', 'XAU', 'USD', 0.1,    100),
  ('XAGUSD', 'Silver / US Dollar',          'metal', 'XAG', 'USD', 0.01,   5000);

-- Down Migration
DROP TABLE instruments;
