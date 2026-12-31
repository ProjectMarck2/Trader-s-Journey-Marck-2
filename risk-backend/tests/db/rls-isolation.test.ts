import { Client } from 'pg';
import {
  asAuth, asUser, createAccount, createTrade, createUser, dbError, Instrument, systemInstrument, tradeInsert, withTx,
} from './helpers';

const PERMISSION_DENIED = '42501';
const FK = '23503';

interface Tenant { user: string; account: string; trade: string; alert: string }
interface World { a: Tenant; b: Tenant; eurusd: Instrument }

/** Two fully populated users, created with owner privileges. */
async function world(c: Client): Promise<World> {
  const eurusd = await systemInstrument(c, 'EURUSD');
  const make = async (): Promise<Tenant> => {
    const user = await createUser(c);
    const account = await createAccount(c, user, { initial: '1245.50' });
    await c.query("INSERT INTO account_transactions (account_id, user_id, type, amount) VALUES ($1,$2,'deposit',100)", [account, user]);
    const trade = await createTrade(c, { accountId: account, userId: user, instrument: eurusd });
    const alert = (await c.query(
      `INSERT INTO risk_alerts (account_id, user_id, type, severity, scope_key, title, message)
       VALUES ($1,$2,'DAILY_LOSS','warning','day:2026-12-30','t','m') RETURNING id`, [account, user])).rows[0].id;
    await c.query("INSERT INTO device_tokens (user_id, token) VALUES ($1,$2)", [user, `tok-${user}`.padEnd(40, 'z')]);
    await c.query('INSERT INTO alert_deliveries (alert_id, user_id, event) VALUES ($1,$2,$3)', [alert, user, 'created']);
    return { user, account, trade, alert };
  };
  return { a: await make(), b: await make(), eurusd };
}

const TENANT_TABLES = [
  'accounts', 'account_transactions', 'risk_settings', 'risk_settings_history', 'trades',
  'risk_alerts', 'alert_deliveries', 'device_tokens',
];

describe('row-level security: read isolation', () => {
  it.each(TENANT_TABLES)('%s: each user sees only their own rows', (table) =>
    withTx(async (c) => {
      const w = await world(c);
      const ids = async (userId: string | null) =>
        asUser(c, userId, async () => (await c.query(`SELECT DISTINCT user_id FROM ${table}`)).rows.map((r) => r.user_id));
      expect(await ids(w.a.user)).toEqual([w.a.user]);
      expect(await ids(w.b.user)).toEqual([w.b.user]);
      expect(await ids(null)).toEqual([]);
    }));

  it('returns nothing when the user context is missing, empty or a random UUID', () =>
    withTx(async (c) => {
      await world(c);
      for (const id of [null, '00000000-0000-0000-0000-000000000000']) {
        const n = await asUser(c, id, async () => (await c.query('SELECT count(*)::int n FROM trades')).rows[0].n);
        expect(n).toBe(0);
      }
    }));

  it('account_equity view only shows the caller\'s accounts and the right equity', () =>
    withTx(async (c) => {
      const w = await world(c);
      const rows = await asUser(c, w.a.user, async () => (await c.query('SELECT account_id, equity FROM account_equity')).rows);
      expect(rows).toEqual([{ account_id: w.a.account, equity: '1345.50000000' }]);
    }));

  it('instruments: system rows visible to all, custom rows only to their owner', () =>
    withTx(async (c) => {
      const w = await world(c);
      await c.query(
        `INSERT INTO instruments (user_id, symbol, name, asset_class, base_currency, quote_currency, pip_size, contract_size)
         VALUES ($1,'ASECRET','x','stock','AAA','USD',0.01,1)`, [w.a.user]);
      const symbols = (u: string) => asUser(c, u, async () =>
        (await c.query("SELECT symbol FROM instruments WHERE symbol IN ('EURUSD','ASECRET') ORDER BY symbol")).rows.map((r) => r.symbol));
      expect(await symbols(w.a.user)).toEqual(['ASECRET', 'EURUSD']);
      expect(await symbols(w.b.user)).toEqual(['EURUSD']);
    }));
});

describe('row-level security: write isolation', () => {
  it('cannot insert rows owned by someone else', () =>
    withTx(async (c) => {
      const w = await world(c);
      await asUser(c, w.a.user, async () => {
        const e = await dbError(c, 'INSERT INTO accounts (user_id, name, currency, initial_balance) VALUES ($1,$2,$3,$4)', [w.b.user, 'steal', 'USD', '1']);
        expect(e.code).toBe(PERMISSION_DENIED);
        const t = tradeInsert({ accountId: w.b.account, userId: w.b.user, instrument: w.eurusd });
        expect((await dbError(c, t.sql, t.params)).code).toBe(PERMISSION_DENIED);
        const dep = await dbError(c, "INSERT INTO account_transactions (account_id, user_id, type, amount) VALUES ($1,$2,'deposit',999)", [w.b.account, w.b.user]);
        expect(dep.code).toBe(PERMISSION_DENIED);
      });
    }));

  it('cannot attach own rows to someone else\'s account (composite foreign key)', () =>
    withTx(async (c) => {
      const w = await world(c);
      await asUser(c, w.a.user, async () => {
        const t = tradeInsert({ accountId: w.b.account, userId: w.a.user, instrument: w.eurusd });
        expect((await dbError(c, t.sql, t.params)).code).toBe(FK);
      });
    }));

  it('updates of other users\' rows affect zero rows', () =>
    withTx(async (c) => {
      const w = await world(c);
      await asUser(c, w.a.user, async () => {
        const upd = async (sql: string, p: unknown[]) => (await c.query(sql, p)).rowCount;
        expect(await upd("UPDATE accounts SET name='hacked' WHERE id=$1", [w.b.account])).toBe(0);
        expect(await upd('UPDATE risk_settings SET risk_per_trade_pct = 1.9 WHERE account_id=$1', [w.b.account])).toBe(0);
        expect(await upd('UPDATE trades SET notes=$2 WHERE id=$1', [w.b.trade, 'x'])).toBe(0);
        expect(await upd("UPDATE risk_alerts SET status='dismissed', dismissed_at=now() WHERE id=$1", [w.b.alert])).toBe(0);
        // own rows still work
        expect(await upd('UPDATE risk_settings SET risk_per_trade_pct = 1.5 WHERE account_id=$1', [w.a.account])).toBe(1);
        expect(await upd('UPDATE trades SET notes=$2 WHERE id=$1', [w.a.trade, 'mine'])).toBe(1);
      });
      const b = await c.query('SELECT risk_per_trade_pct::float8 AS r FROM risk_settings WHERE account_id=$1', [w.b.account]);
      expect(b.rows[0].r).toBe(1);
    }));

  it('cannot move a row to another owner', () =>
    withTx(async (c) => {
      const w = await world(c);
      await asUser(c, w.a.user, async () => {
        const e = await dbError(c, 'UPDATE trades SET user_id=$2 WHERE id=$1', [w.a.trade, w.b.user]);
        expect(e.code).toBe(PERMISSION_DENIED); // column not updatable by the runtime role
      });
    }));
});

describe('least privilege for the runtime role', () => {
  it('has no DELETE on financial history', () =>
    withTx(async (c) => {
      const w = await world(c);
      await asUser(c, w.a.user, async () => {
        for (const [table, id] of [
          ['accounts', w.a.account], ['trades', w.a.trade], ['risk_alerts', w.a.alert],
        ] as const) {
          expect((await dbError(c, `DELETE FROM ${table} WHERE id=$1`, [id])).code).toBe(PERMISSION_DENIED);
        }
        expect((await dbError(c, 'DELETE FROM account_transactions WHERE account_id=$1', [w.a.account])).code).toBe(PERMISSION_DENIED);
        expect((await dbError(c, 'DELETE FROM instruments')).code).toBe(PERMISSION_DENIED);
      });
    }));

  it('keeps the cash ledger append-only', () =>
    withTx(async (c) => {
      const w = await world(c);
      await asUser(c, w.a.user, async () => {
        expect((await dbError(c, 'UPDATE account_transactions SET amount = 1')).code).toBe(PERMISSION_DENIED);
      });
    }));

  it('cannot rewrite the immutable risk snapshot columns', () =>
    withTx(async (c) => {
      const w = await world(c);
      await asUser(c, w.a.user, async () => {
        for (const col of ['entry_price = 1.1', 'quote_to_account_rate = 2', 'initial_risk_amount = 1', 'equity_at_open = 1']) {
          expect((await dbError(c, `UPDATE trades SET ${col} WHERE id=$1`, [w.a.trade])).code).toBe(PERMISSION_DENIED);
        }
      });
    }));

  it('cannot create settings or history rows directly, but accounts create them via trigger', () =>
    withTx(async (c) => {
      const w = await world(c);
      await asUser(c, w.a.user, async () => {
        expect((await dbError(c, 'INSERT INTO risk_settings (account_id, user_id) VALUES ($1,$2)', [w.a.account, w.a.user])).code).toBe(PERMISSION_DENIED);
        expect((await dbError(c, 'INSERT INTO risk_settings_history (account_id, user_id, risk_per_trade_pct, max_risk_limit_pct, max_daily_loss_pct, max_drawdown_limit_pct, rr_target, position_sizing_mode) VALUES ($1,$2,1,2,3,10,2,$3)', [w.a.account, w.a.user, 'auto'])).code).toBe(PERMISSION_DENIED);
        const acc = await c.query("INSERT INTO accounts (user_id, name, currency, initial_balance) VALUES ($1,'second','EUR',500) RETURNING id", [w.a.user]);
        const s = await c.query('SELECT risk_per_trade_pct::float8 AS r FROM risk_settings WHERE account_id=$1', [acc.rows[0].id]);
        expect(s.rows[0].r).toBe(1);
      });
    }));

  it('cannot modify system instruments or create system-owned ones', () =>
    withTx(async (c) => {
      const w = await world(c);
      await asUser(c, w.a.user, async () => {
        const upd = await c.query("UPDATE instruments SET contract_size = 1 WHERE user_id IS NULL AND symbol='EURUSD'");
        expect(upd.rowCount).toBe(0);
        const ins = await dbError(c,
          `INSERT INTO instruments (user_id, symbol, name, asset_class, base_currency, quote_currency, pip_size, contract_size)
           VALUES (NULL,'FAKESYS','x','stock','AAA','USD',0.01,1)`);
        expect(ins.code).toBe(PERMISSION_DENIED);
        // but a custom instrument for itself is fine
        await c.query(
          `INSERT INTO instruments (user_id, symbol, name, asset_class, base_currency, quote_currency, pip_size, contract_size)
           VALUES ($1,'MINE','x','stock','AAA','USD',0.01,1)`, [w.a.user]);
      });
    }));

  it('cannot read migration bookkeeping or create objects', () =>
    withTx(async (c) => {
      await asUser(c, null, async () => {
        expect((await dbError(c, 'SELECT * FROM pgmigrations')).code).toBe(PERMISSION_DENIED);
        expect((await dbError(c, 'CREATE TABLE evil (id int)')).code).toBe(PERMISSION_DENIED);
      });
    }));
});

describe('authentication context', () => {
  it('users can read only themselves without the auth context', () =>
    withTx(async (c) => {
      const w = await world(c);
      const seen = await asUser(c, w.a.user, async () => (await c.query('SELECT id FROM users')).rows.map((r) => r.id));
      expect(seen).toEqual([w.a.user]);
      const anon = await asUser(c, null, async () => (await c.query('SELECT id FROM users')).rowCount);
      expect(anon).toBe(0);
    }));

  it('registration and login lookups work only in the pre-auth context', () =>
    withTx(async (c) => {
      const email = 'new.user@test.dev';
      const ins = 'INSERT INTO users (email, password_hash) VALUES ($1,$2) RETURNING id';
      await asUser(c, null, async () => {
        expect((await dbError(c, ins, [email, 'h'.repeat(40)])).code).toBe(PERMISSION_DENIED);
      });
      const id = await asAuth(c, async () => (await c.query(ins, [email, 'h'.repeat(40)])).rows[0].id);
      const found = await asAuth(c, async () => (await c.query('SELECT id FROM users WHERE email=$1', [email])).rows);
      expect(found).toEqual([{ id }]);
      // an authenticated tenant cannot look people up by email
      const other = await createUser(c);
      const probe = await asUser(c, other, async () => (await c.query('SELECT id FROM users WHERE email=$1', [email])).rowCount);
      expect(probe).toBe(0);
    }));

  it('refresh and reset tokens are reachable by hash in auth context and by owner otherwise', () =>
    withTx(async (c) => {
      const w = await world(c);
      const hashA = 'a'.repeat(64);
      await asAuth(c, async () => {
        await c.query("INSERT INTO refresh_tokens (user_id, family_id, token_hash, expires_at) VALUES ($1, gen_random_uuid(), $2, now() + interval '30 days')", [w.a.user, hashA]);
        await c.query("INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES ($1,$2, now() + interval '30 minutes')", [w.a.user, 'e'.repeat(64)]);
      });
      const byAuth = await asAuth(c, async () => (await c.query('SELECT user_id FROM refresh_tokens WHERE token_hash=$1', [hashA])).rows);
      expect(byAuth).toEqual([{ user_id: w.a.user }]);
      const asB = await asUser(c, w.b.user, async () => (await c.query('SELECT count(*)::int n FROM refresh_tokens')).rows[0].n);
      expect(asB).toBe(0);
      const asA = await asUser(c, w.a.user, async () => (await c.query('SELECT count(*)::int n FROM refresh_tokens')).rows[0].n);
      expect(asA).toBe(1);
      // revoke + delete (logout) allowed for the owner
      await asUser(c, w.a.user, async () => {
        await c.query('UPDATE refresh_tokens SET revoked_at = now() WHERE user_id=$1', [w.a.user]);
        const d = await c.query('DELETE FROM refresh_tokens WHERE user_id=$1', [w.a.user]);
        expect(d.rowCount).toBe(1);
      });
    }));

  it('login lockout columns can be updated in auth context only for the targeted user', () =>
    withTx(async (c) => {
      const w = await world(c);
      await asAuth(c, async () => {
        const r = await c.query("UPDATE users SET failed_login_attempts = 5, locked_until = now() + interval '15 minutes' WHERE id=$1", [w.a.user]);
        expect(r.rowCount).toBe(1);
        expect((await dbError(c, 'UPDATE users SET password_hash = NULL WHERE id=$1', [w.a.user])).code).toBe('23502');
      });
      const unaffected = await c.query('SELECT failed_login_attempts FROM users WHERE id=$1', [w.b.user]);
      expect(unaffected.rows[0].failed_login_attempts).toBe(0);
    }));

  it('device registration through the function is scoped to the caller', () =>
    withTx(async (c) => {
      const w = await world(c);
      await asUser(c, w.a.user, async () => {
        await c.query('SELECT register_device_token($1,$2)', ['fresh-device-token-'.padEnd(50, 'q'), 'android']);
        const mine = await c.query('SELECT count(*)::int n FROM device_tokens');
        expect(mine.rows[0].n).toBe(2);
      });
      const e = await asUser(c, null, async () => dbError(c, 'SELECT register_device_token($1,$2)', ['another-token-'.padEnd(50, 'q'), 'android']));
      expect(e.code).toBe(PERMISSION_DENIED);
    }));
});
