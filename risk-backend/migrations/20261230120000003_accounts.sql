-- Up Migration
CREATE TABLE accounts (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  name            text        NOT NULL,
  currency        text        NOT NULL,
  initial_balance numeric(20,8) NOT NULL,
  is_default      boolean     NOT NULL DEFAULT false,
  archived_at     timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  -- Target of composite foreign keys: children must belong to the SAME user.
  CONSTRAINT accounts_id_user_key UNIQUE (id, user_id),
  CONSTRAINT accounts_user_name_key UNIQUE (user_id, name),
  CONSTRAINT accounts_name_len CHECK (char_length(name) BETWEEN 1 AND 100),
  CONSTRAINT accounts_currency_format CHECK (currency ~ '^[A-Z]{3}$'),
  CONSTRAINT accounts_initial_balance_nonneg CHECK (initial_balance >= 0)
);
-- The initial UI uses one account per user; at most one default is allowed.
CREATE UNIQUE INDEX accounts_one_default_per_user ON accounts (user_id)
  WHERE is_default AND archived_at IS NULL;
CREATE INDEX accounts_user_idx ON accounts (user_id);

CREATE TRIGGER accounts_set_updated_at
  BEFORE UPDATE ON accounts FOR EACH ROW EXECUTE FUNCTION set_updated_at();
-- Currency and starting balance anchor every historical calculation.
CREATE TRIGGER accounts_immutable
  BEFORE UPDATE ON accounts
  FOR EACH ROW EXECUTE FUNCTION forbid_column_update(
    'id', 'user_id', 'currency', 'initial_balance', 'created_at');

-- Append-only cash ledger. `amount` is signed: deposits > 0, withdrawals < 0.
CREATE TABLE account_transactions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id  uuid        NOT NULL,
  user_id     uuid        NOT NULL,
  type        text        NOT NULL,
  amount      numeric(20,8) NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  note        text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT account_transactions_account_fk FOREIGN KEY (account_id, user_id)
    REFERENCES accounts (id, user_id) ON DELETE CASCADE,
  CONSTRAINT account_transactions_type CHECK (type IN ('deposit', 'withdrawal', 'adjustment')),
  CONSTRAINT account_transactions_amount_sign CHECK (
       (type = 'deposit'    AND amount > 0)
    OR (type = 'withdrawal' AND amount < 0)
    OR (type = 'adjustment' AND amount <> 0)),
  CONSTRAINT account_transactions_note_len CHECK (note IS NULL OR char_length(note) <= 500)
);
CREATE INDEX account_transactions_account_time_idx
  ON account_transactions (account_id, occurred_at);
CREATE INDEX account_transactions_user_idx ON account_transactions (user_id);

-- Down Migration
DROP TABLE account_transactions;
DROP TABLE accounts;
