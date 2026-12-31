import { Client } from 'pg';
import { createAccount, createUser, dbError, withTx } from './helpers';

const CHECK = '23514';
const UNIQUE = '23505';
const FK = '23503';

describe('users and auth tables', () => {
  it('stores a valid user with UTC timezone by default', () =>
    withTx(async (c) => {
      const id = await createUser(c);
      const r = await c.query('SELECT timezone, failed_login_attempts FROM users WHERE id = $1', [id]);
      expect(r.rows[0]).toEqual({ timezone: 'UTC', failed_login_attempts: 0 });
    }));

  it('rejects upper-case and malformed emails', () =>
    withTx(async (c) => {
      const ins = 'INSERT INTO users (email, password_hash) VALUES ($1, $2)';
      const hash = 'h'.repeat(40);
      expect((await dbError(c, ins, ['Mixed@Case.com', hash])).constraint).toBe('users_email_lowercase');
      expect((await dbError(c, ins, ['not-an-email', hash])).constraint).toBe('users_email_format');
      expect((await dbError(c, ins, ['a b@c.com', hash])).constraint).toBe('users_email_format');
    }));

  it('rejects duplicate emails and too-short password hashes', () =>
    withTx(async (c) => {
      const ins = 'INSERT INTO users (email, password_hash) VALUES ($1, $2)';
      await c.query(ins, ['dup@test.dev', 'h'.repeat(40)]);
      expect((await dbError(c, ins, ['dup@test.dev', 'h'.repeat(40)])).code).toBe(UNIQUE);
      expect((await dbError(c, ins, ['short@test.dev', 'tiny'])).constraint).toBe('users_password_hash_len');
    }));

  it('accepts real IANA timezones and rejects invalid ones (insert and update)', () =>
    withTx(async (c) => {
      const id = await createUser(c, 'America/New_York');
      await c.query("UPDATE users SET timezone = 'Asia/Karachi' WHERE id = $1", [id]);
      const ins = 'INSERT INTO users (email, password_hash, timezone) VALUES ($1,$2,$3)';
      const e1 = await dbError(c, ins, ['tz1@test.dev', 'h'.repeat(40), 'Mars/Olympus']);
      expect(e1.code).toBe(CHECK);
      expect(e1.message).toMatch(/invalid timezone/);
      const e2 = await dbError(c, "UPDATE users SET timezone = 'Not/AZone' WHERE id = $1", [id]);
      expect(e2.code).toBe(CHECK);
    }));

  it('keeps user id and created_at immutable and maintains updated_at', () =>
    withTx(async (c) => {
      const id = await createUser(c);
      expect((await dbError(c, 'UPDATE users SET created_at = now() - interval \'1 day\' WHERE id=$1', [id])).code).toBe(CHECK);
      const before = await c.query('SELECT updated_at FROM users WHERE id=$1', [id]);
      await c.query("SELECT pg_sleep(0.01)");
      await c.query("UPDATE users SET display_name='Ada' WHERE id=$1", [id]);
      const after = await c.query('SELECT updated_at FROM users WHERE id=$1', [id]);
      expect(after.rows[0].updated_at.getTime()).toBeGreaterThanOrEqual(before.rows[0].updated_at.getTime());
    }));

  it('stores only well-formed SHA-256 hashes for refresh and reset tokens', () =>
    withTx(async (c) => {
      const user = await createUser(c);
      const goodHash = 'a'.repeat(64);
      await c.query(
        "INSERT INTO refresh_tokens (user_id, family_id, token_hash, expires_at) VALUES ($1, gen_random_uuid(), $2, now() + interval '30 days')",
        [user, goodHash],
      );
      const bad = "INSERT INTO refresh_tokens (user_id, family_id, token_hash, expires_at) VALUES ($1, gen_random_uuid(), $2, now() + interval '30 days')";
      expect((await dbError(c, bad, [user, 'plaintext-token'])).constraint).toBe('refresh_tokens_hash_format');
      expect((await dbError(c, bad, [user, 'A'.repeat(64)])).constraint).toBe('refresh_tokens_hash_format');
      expect((await dbError(c, bad, [user, goodHash])).code).toBe(UNIQUE);
      expect(
        (await dbError(c,
          "INSERT INTO refresh_tokens (user_id, family_id, token_hash, expires_at) VALUES ($1, gen_random_uuid(), $2, now() - interval '1 day')",
          [user, 'b'.repeat(64)])).constraint,
      ).toBe('refresh_tokens_expiry');

      const reset = "INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES ($1,$2, now() + interval '30 minutes')";
      await c.query(reset, [user, 'c'.repeat(64)]);
      expect((await dbError(c, reset, [user, 'not-a-hash'])).constraint).toBe('password_reset_hash_format');
      expect((await dbError(c, reset, [user, 'c'.repeat(64)])).code).toBe(UNIQUE);
    }));

  it('deletes tokens when the user is deleted', () =>
    withTx(async (c) => {
      const user = await createUser(c);
      await c.query("INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES ($1,$2, now() + interval '30 minutes')", [user, 'd'.repeat(64)]);
      await c.query('DELETE FROM users WHERE id = $1', [user]);
      const r = await c.query('SELECT count(*)::int n FROM password_reset_tokens WHERE user_id=$1', [user]);
      expect(r.rows[0].n).toBe(0);
    }));
});

describe('accounts (multi-account support)', () => {
  it('supports several accounts per user with different currencies', () =>
    withTx(async (c) => {
      const user = await createUser(c);
      await createAccount(c, user, { currency: 'USD' });
      await createAccount(c, user, { currency: 'EUR' });
      await createAccount(c, user, { currency: 'GBP' });
      const r = await c.query('SELECT count(*)::int n FROM accounts WHERE user_id=$1', [user]);
      expect(r.rows[0].n).toBe(3);
    }));

  it('validates currency format and non-negative balance', () =>
    withTx(async (c) => {
      const user = await createUser(c);
      const ins = 'INSERT INTO accounts (user_id, name, currency, initial_balance) VALUES ($1,$2,$3,$4)';
      expect((await dbError(c, ins, [user, 'a', 'usd', '10'])).constraint).toBe('accounts_currency_format');
      expect((await dbError(c, ins, [user, 'b', 'USDT', '10'])).constraint).toBe('accounts_currency_format');
      expect((await dbError(c, ins, [user, 'c', 'USD', '-0.01'])).constraint).toBe('accounts_initial_balance_nonneg');
      expect((await dbError(c, ins, [user, '', 'USD', '10'])).constraint).toBe('accounts_name_len');
      await c.query(ins, [user, 'zero ok', 'USD', '0']);
    }));

  it('enforces unique names per user but allows the same name for another user', () =>
    withTx(async (c) => {
      const u1 = await createUser(c);
      const u2 = await createUser(c);
      await createAccount(c, u1, { name: 'Main' });
      expect((await dbError(c, 'INSERT INTO accounts (user_id,name,currency,initial_balance) VALUES ($1,$2,$3,$4)', [u1, 'Main', 'USD', '1'])).code).toBe(UNIQUE);
      await createAccount(c, u2, { name: 'Main' });
    }));

  it('allows one active default account per user', () =>
    withTx(async (c) => {
      const user = await createUser(c);
      const first = await createAccount(c, user, { isDefault: true });
      const ins = 'INSERT INTO accounts (user_id,name,currency,initial_balance,is_default) VALUES ($1,$2,$3,$4,true)';
      expect((await dbError(c, ins, [user, 'second', 'USD', '1'])).code).toBe(UNIQUE);
      await c.query('UPDATE accounts SET archived_at = now() WHERE id=$1', [first]);
      await c.query(ins, [user, 'second', 'USD', '1']);
    }));

  it('locks currency, starting balance and owner after creation', () =>
    withTx(async (c) => {
      const u1 = await createUser(c);
      const u2 = await createUser(c);
      const acc = await createAccount(c, u1, { currency: 'USD', initial: '500' });
      expect((await dbError(c, "UPDATE accounts SET currency='EUR' WHERE id=$1", [acc])).code).toBe(CHECK);
      expect((await dbError(c, 'UPDATE accounts SET initial_balance=1 WHERE id=$1', [acc])).code).toBe(CHECK);
      expect((await dbError(c, 'UPDATE accounts SET user_id=$2 WHERE id=$1', [acc, u2])).code).toBe(CHECK);
      await c.query("UPDATE accounts SET name='Renamed' WHERE id=$1", [acc]);
    }));
});

describe('default risk settings and validation limits', () => {
  async function settingsFor(c: Client, accountId: string) {
    const r = await c.query(
      `SELECT risk_per_trade_pct::float8 AS rpt, max_risk_limit_pct::float8 AS mrl, max_daily_loss_pct::float8 AS mdl,
              max_drawdown_limit_pct::float8 AS mdd, rr_target::float8 AS rr, position_sizing_mode AS mode
         FROM risk_settings WHERE account_id=$1`, [accountId]);
    return r.rows;
  }

  it('creates settings with the approved defaults for every new account', () =>
    withTx(async (c) => {
      const user = await createUser(c);
      const a1 = await createAccount(c, user);
      const a2 = await createAccount(c, user);
      for (const a of [a1, a2]) {
        expect(await settingsFor(c, a)).toEqual([{ rpt: 1, mrl: 2, mdl: 3, mdd: 10, rr: 2, mode: 'auto' }]);
      }
    }));

  it('records the initial state and every change in the history table', () =>
    withTx(async (c) => {
      const user = await createUser(c);
      const acc = await createAccount(c, user);
      await c.query('UPDATE risk_settings SET risk_per_trade_pct = 1.5 WHERE account_id=$1', [acc]);
      await c.query("UPDATE risk_settings SET position_sizing_mode = 'manual' WHERE account_id=$1", [acc]);
      const h = await c.query('SELECT risk_per_trade_pct::float8 AS r, position_sizing_mode AS m FROM risk_settings_history WHERE account_id=$1 ORDER BY changed_at, id', [acc]);
      expect(h.rows).toHaveLength(3);
      expect(h.rows.map((r) => r.r)).toEqual([1, 1.5, 1.5]);
      expect(h.rows.map((r) => r.m)).toEqual(['auto', 'auto', 'manual']);
    }));

  it.each([
    ['Risk Per Trade', 'risk_per_trade_pct', '10', '10.0001', ['risk_settings_risk_per_trade_range', 'risk_settings_per_trade_within_cap'], 'max_risk_limit_pct = 10, '],
    ['Max Risk Limit', 'max_risk_limit_pct', '10', '10.0001', ['risk_settings_max_risk_range'], ''],
    ['Max Daily Loss', 'max_daily_loss_pct', '20', '20.0001', ['risk_settings_daily_loss_range'], ''],
    ['Max Drawdown', 'max_drawdown_limit_pct', '50', '50.0001', ['risk_settings_drawdown_range'], ''],
  ])('%s: accepts the maximum and rejects anything above it', (_n, col, max, over, constraint, pre) =>
    withTx(async (c) => {
      const user = await createUser(c);
      const acc = await createAccount(c, user);
      await c.query(`UPDATE risk_settings SET ${pre}${col} = ${max} WHERE account_id=$1`, [acc]);
      const e = await dbError(c, `UPDATE risk_settings SET ${pre}${col} = ${over} WHERE account_id=$1`, [acc]);
      expect(constraint).toContain(e.constraint);
    }));

  it.each([
    ['risk_per_trade_pct', 'risk_settings_risk_per_trade_range'],
    ['max_risk_limit_pct', 'risk_settings_max_risk_range'],
    ['max_daily_loss_pct', 'risk_settings_daily_loss_range'],
    ['max_drawdown_limit_pct', 'risk_settings_drawdown_range'],
    ['rr_target', 'risk_settings_rr_range'],
  ])('%s must be greater than zero', (col, constraint) =>
    withTx(async (c) => {
      const user = await createUser(c);
      const acc = await createAccount(c, user);
      expect((await dbError(c, `UPDATE risk_settings SET ${col} = 0 WHERE account_id=$1`, [acc])).constraint).toBe(constraint);
      expect((await dbError(c, `UPDATE risk_settings SET ${col} = -1 WHERE account_id=$1`, [acc])).constraint).toBe(constraint);
    }));

  it('never lets Risk Per Trade exceed Max Risk Limit', () =>
    withTx(async (c) => {
      const user = await createUser(c);
      const acc = await createAccount(c, user);
      const e = await dbError(c, 'UPDATE risk_settings SET risk_per_trade_pct = 2.5 WHERE account_id=$1', [acc]);
      expect(e.constraint).toBe('risk_settings_per_trade_within_cap');
      const e2 = await dbError(c, 'UPDATE risk_settings SET max_risk_limit_pct = 0.5 WHERE account_id=$1', [acc]);
      expect(e2.constraint).toBe('risk_settings_per_trade_within_cap');
      // equal is allowed; both can move together
      await c.query('UPDATE risk_settings SET risk_per_trade_pct = 2 WHERE account_id=$1', [acc]);
      await c.query('UPDATE risk_settings SET risk_per_trade_pct = 4, max_risk_limit_pct = 5 WHERE account_id=$1', [acc]);
    }));

  it('validates sizing mode and keeps the account link immutable', () =>
    withTx(async (c) => {
      const user = await createUser(c);
      const acc = await createAccount(c, user);
      const other = await createAccount(c, user);
      expect((await dbError(c, "UPDATE risk_settings SET position_sizing_mode='semi' WHERE account_id=$1", [acc])).constraint).toBe('risk_settings_sizing_mode');
      expect((await dbError(c, 'UPDATE risk_settings SET account_id=$2 WHERE account_id=$1', [acc, other])).code).toBe(CHECK);
      const err = await dbError(c, 'UPDATE risk_settings SET rr_target = 100.0001 WHERE account_id=$1', [acc]);
      expect(err.constraint).toBe('risk_settings_rr_range');
    }));

  it('allows only one settings row per account', () =>
    withTx(async (c) => {
      const user = await createUser(c);
      const acc = await createAccount(c, user);
      const e = await dbError(c, 'INSERT INTO risk_settings (account_id, user_id) VALUES ($1,$2)', [acc, user]);
      expect(e.code).toBe(UNIQUE);
    }));
});

describe('account cash ledger', () => {
  const ins = 'INSERT INTO account_transactions (account_id, user_id, type, amount) VALUES ($1,$2,$3,$4)';

  it('enforces the sign of each transaction type', () =>
    withTx(async (c) => {
      const user = await createUser(c);
      const acc = await createAccount(c, user);
      await c.query(ins, [acc, user, 'deposit', '100']);
      await c.query(ins, [acc, user, 'withdrawal', '-40']);
      await c.query(ins, [acc, user, 'adjustment', '-5']);
      await c.query(ins, [acc, user, 'adjustment', '5']);
      for (const [t, a] of [['deposit', '-1'], ['deposit', '0'], ['withdrawal', '1'], ['withdrawal', '0'], ['adjustment', '0']]) {
        expect((await dbError(c, ins, [acc, user, t, a])).constraint).toBe('account_transactions_amount_sign');
      }
      expect(['account_transactions_type', 'account_transactions_amount_sign']).toContain((await dbError(c, ins, [acc, user, 'bonus', '5'])).constraint);
    }));

  it('cannot attach a transaction to another user\'s account', () =>
    withTx(async (c) => {
      const owner = await createUser(c);
      const intruder = await createUser(c);
      const acc = await createAccount(c, owner);
      expect((await dbError(c, ins, [acc, intruder, 'deposit', '100'])).code).toBe(FK);
    }));
});

describe('instruments', () => {
  const ins = `INSERT INTO instruments (user_id, symbol, name, asset_class, base_currency, quote_currency, pip_size, contract_size, lot_step, min_lot, max_lot)
               VALUES ($1,$2,'Custom','stock','AAP','USD',0.01,1,1,1,1000)`;

  it('lets users define custom instruments, unique per user', () =>
    withTx(async (c) => {
      const u1 = await createUser(c);
      const u2 = await createUser(c);
      await c.query(ins, [u1, 'AAPL']);
      expect((await dbError(c, ins, [u1, 'AAPL'])).code).toBe(UNIQUE);
      await c.query(ins, [u2, 'AAPL']);
    }));

  it('protects system symbols from duplicates', () =>
    withTx(async (c) => {
      const e = await dbError(c, ins, [null, 'EURUSD']);
      expect(e.code).toBe(UNIQUE);
    }));

  it('validates symbol format, sizes and lot ranges', () =>
    withTx(async (c) => {
      const u = await createUser(c);
      expect((await dbError(c, ins, [u, 'lower'])).constraint).toBe('instruments_symbol_format');
      const bad = (set: string) =>
        dbError(c, `UPDATE instruments SET ${set} WHERE user_id IS NULL AND symbol='EURUSD'`);
      expect((await bad('contract_size = 0')).constraint).toBe('instruments_contract_size_pos');
      expect((await bad('pip_size = -1')).constraint).toBe('instruments_pip_size_pos');
      expect((await bad('lot_step = 0')).constraint).toBe('instruments_lot_step_pos');
      expect((await bad('max_lot = 0.001')).constraint).toBe('instruments_lot_range');
      expect((await bad("asset_class = 'nft'")).constraint).toBe('instruments_asset_class');
    }));
});
