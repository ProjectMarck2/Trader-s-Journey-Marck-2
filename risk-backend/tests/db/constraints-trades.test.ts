import { Client } from 'pg';
import Decimal from 'decimal.js';
import {
  createAccount, createTrade, createUser, dbError, Instrument, systemInstrument, tradeInsert, withTx,
} from './helpers';

const CHECK = '23514';
const UNIQUE = '23505';
const FK = '23503';

interface Ctx { user: string; account: string; eurusd: Instrument; xauusd: Instrument; usdjpy: Instrument }

async function setup(c: Client, currency = 'USD'): Promise<Ctx> {
  const user = await createUser(c);
  const account = await createAccount(c, user, { currency, initial: '1000' });
  return {
    user, account,
    eurusd: await systemInstrument(c, 'EURUSD'),
    xauusd: await systemInstrument(c, 'XAUUSD'),
    usdjpy: await systemInstrument(c, 'USDJPY'),
  };
}

describe('trades: valid records and stored risk', () => {
  it('stores the documented worked example: 0.04 lots, 30-pip stop => $12.00 risk', () =>
    withTx(async (c) => {
      const x = await setup(c);
      const id = await createTrade(c, { accountId: x.account, userId: x.user, instrument: x.eurusd });
      const r = await c.query(
        'SELECT risk_amount, initial_risk_amount, initial_risk_pct, status, quote_to_account_rate, rate_source FROM trades WHERE id=$1', [id]);
      expect(r.rows[0].risk_amount).toBe('12.00000000');
      expect(r.rows[0].initial_risk_amount).toBe('12.00000000');
      expect(new Decimal(r.rows[0].initial_risk_pct).toFixed(4)).toBe('0.9635');
      expect(r.rows[0].status).toBe('open');
      expect(r.rows[0].rate_source).toBe('same_currency');
    }));

  it('accepts a sell trade and a gold trade with the same formula', () =>
    withTx(async (c) => {
      const x = await setup(c);
      const sell = await createTrade(c, { accountId: x.account, userId: x.user, instrument: x.eurusd, side: 'sell', entry: '1.0850', stop: '1.0880', takeProfit: '1.0790' });
      const gold = await createTrade(c, { accountId: x.account, userId: x.user, instrument: x.xauusd, entry: '2650.00', stop: '2645.00', takeProfit: '2665.00', lots: '0.10' });
      const r = await c.query('SELECT id, risk_amount FROM trades WHERE id = ANY($1)', [[sell, gold]]);
      const byId = Object.fromEntries(r.rows.map((row) => [row.id, row.risk_amount]));
      expect(byId[sell]).toBe('12.00000000');
      expect(byId[gold]).toBe('50.00000000'); // 5.00 * 100 oz * 0.10 lots
    }));

  it('allows a trade without take-profit', () =>
    withTx(async (c) => {
      const x = await setup(c);
      await createTrade(c, { accountId: x.account, userId: x.user, instrument: x.eurusd, takeProfit: null });
    }));
});

describe('trades: exchange-rate snapshot', () => {
  it('stores a client-supplied rate for a non-account-currency quote and applies it to risk', () =>
    withTx(async (c) => {
      const x = await setup(c);
      const id = await createTrade(c, {
        accountId: x.account, userId: x.user, instrument: x.usdjpy,
        entry: '150.00', stop: '149.50', takeProfit: '151.00', lots: '0.10',
        rate: '0.0066667', rateSource: 'client_supplied',
      });
      const r = await c.query('SELECT risk_amount, quote_to_account_rate, quote_currency FROM trades WHERE id=$1', [id]);
      // 0.50 price * 100000 * 0.10 lots * 0.0066667 = 33.3335
      expect(r.rows[0].risk_amount).toBe('33.33350000');
      expect(r.rows[0].quote_to_account_rate).toBe('0.0066667000');
      expect(r.rows[0].quote_currency).toBe('JPY');
    }));

  it('rejects zero and negative rates', () =>
    withTx(async (c) => {
      const x = await setup(c);
      for (const rate of ['0', '-0.0066667']) {
        const { sql, params } = tradeInsert({
          accountId: x.account, userId: x.user, instrument: x.usdjpy, entry: '150.00', stop: '149.50',
          takeProfit: '151.00', lots: '0.10', rate, rateSource: 'client_supplied',
        });
        const e = await dbError(c, sql, params);
        expect(e.code).toBe(CHECK);
        expect(e.constraint).toBe('trades_rate_positive');
      }
    }));

  it('never silently assumes a rate: a different quote currency cannot be marked same_currency', () =>
    withTx(async (c) => {
      const x = await setup(c);
      const { sql, params } = tradeInsert({
        accountId: x.account, userId: x.user, instrument: x.usdjpy, entry: '150.00', stop: '149.50',
        takeProfit: '151.00', lots: '0.10', rate: '1', rateSource: 'same_currency',
      });
      const e = await dbError(c, sql, params);
      expect(e.code).toBe(CHECK);
      expect(e.message).toMatch(/rate_source must be same_currency/);
    }));

  it('rejects a client rate when the quote currency equals the account currency', () =>
    withTx(async (c) => {
      const x = await setup(c);
      const { sql, params } = tradeInsert({
        accountId: x.account, userId: x.user, instrument: x.eurusd, rate: '1.1', rateSource: 'client_supplied',
      });
      expect((await dbError(c, sql, params)).message).toMatch(/rate_source must be same_currency/);
    }));

  it('requires rate 1 when the source is same_currency', () =>
    withTx(async (c) => {
      const x = await setup(c);
      const { sql, params } = tradeInsert({ accountId: x.account, userId: x.user, instrument: x.eurusd, rate: '2' });
      expect((await dbError(c, sql, params)).constraint).toBe('trades_rate_same_currency');
    }));

  it('supports multi-currency accounts: EURUSD on a EUR account needs a supplied rate', () =>
    withTx(async (c) => {
      const x = await setup(c, 'EUR');
      const id = await createTrade(c, {
        accountId: x.account, userId: x.user, instrument: x.eurusd, rate: '0.92', rateSource: 'client_supplied',
      });
      const r = await c.query('SELECT risk_amount FROM trades WHERE id=$1', [id]);
      expect(r.rows[0].risk_amount).toBe('11.04000000'); // 12 USD * 0.92
    }));

  it('preserves the historical rate: it cannot be changed after the trade is opened', () =>
    withTx(async (c) => {
      const x = await setup(c);
      const id = await createTrade(c, {
        accountId: x.account, userId: x.user, instrument: x.usdjpy, entry: '150.00', stop: '149.50',
        takeProfit: '151.00', lots: '0.10', rate: '0.0066667', rateSource: 'client_supplied',
      });
      const e = await dbError(c, 'UPDATE trades SET quote_to_account_rate = 0.0070000 WHERE id=$1', [id]);
      expect(e.code).toBe(CHECK);
      expect(e.message).toMatch(/quote_to_account_rate of table trades is immutable/);
    }));
});

describe('trades: integrity rules', () => {
  it('requires the stop on the losing side and the target on the winning side', () =>
    withTx(async (c) => {
      const x = await setup(c);
      const bad = async (o: object) => {
        const { sql, params } = tradeInsert({ accountId: x.account, userId: x.user, instrument: x.eurusd, ...o });
        return dbError(c, sql, params);
      };
      expect((await bad({ side: 'buy', stop: '1.0880' })).constraint).toBe('trades_price_sides');
      expect((await bad({ side: 'sell', stop: '1.0820', takeProfit: null })).constraint).toBe('trades_price_sides');
      expect((await bad({ side: 'buy', takeProfit: '1.0800' })).constraint).toBe('trades_price_sides');
      expect((await bad({ side: 'buy', stop: '1.0850' })).constraint).toBe('trades_price_sides');
    }));

  it('rejects a stored risk that does not follow |entry - stop| x contract x lots x rate', () =>
    withTx(async (c) => {
      const x = await setup(c);
      const bad = (o: object) => {
        const { sql, params } = tradeInsert({ accountId: x.account, userId: x.user, instrument: x.eurusd, ...o });
        return dbError(c, sql, params);
      };
      const e1 = await bad({ riskAmountOverride: '12.01000000' });
      expect(e1.code).toBe(CHECK);
      expect(['trades_risk_formula', 'trades_initial_risk_formula']).toContain(e1.constraint);
      const e2 = await bad({ initialRiskPctOverride: '1.000000' });
      expect(e2.constraint).toBe('trades_initial_risk_pct_formula');
    }));

  it('enforces lot minimum, maximum and step from the instrument', () =>
    withTx(async (c) => {
      const x = await setup(c);
      for (const lots of ['0.005', '101', '0.045']) {
        const { sql, params } = tradeInsert({ accountId: x.account, userId: x.user, instrument: x.eurusd, lots });
        const e = await dbError(c, sql, params);
        expect(e.message).toMatch(/lots outside instrument min\/max\/step/);
      }
      await createTrade(c, { accountId: x.account, userId: x.user, instrument: x.eurusd, lots: '0.07' });
    }));

  it('only allows instruments available to the trade owner and matching their snapshot', () =>
    withTx(async (c) => {
      const x = await setup(c);
      const other = await createUser(c);
      const custom = await c.query(
        `INSERT INTO instruments (user_id, symbol, name, asset_class, base_currency, quote_currency, pip_size, contract_size)
         VALUES ($1,'MYCFD','Mine','index','IDX','USD',1,10) RETURNING id, contract_size, quote_currency`, [other]);
      const foreign = custom.rows[0] as Instrument;
      const t1 = tradeInsert({ accountId: x.account, userId: x.user, instrument: foreign, entry: '100', stop: '99', takeProfit: '102', lots: '1' });
      expect((await dbError(c, t1.sql, t1.params)).message).toMatch(/not available to this user/);

      const wrongSize = { ...x.eurusd, contract_size: '50000.00000000' };
      const t2 = tradeInsert({ accountId: x.account, userId: x.user, instrument: wrongSize });
      expect((await dbError(c, t2.sql, t2.params)).message).toMatch(/snapshot does not match/);

      await c.query("UPDATE instruments SET is_active = false WHERE user_id IS NULL AND symbol='EURUSD'");
      const t3 = tradeInsert({ accountId: x.account, userId: x.user, instrument: x.eurusd });
      expect((await dbError(c, t3.sql, t3.params)).message).toMatch(/inactive/);
    }));

  it('cannot create a trade in another user\'s account', () =>
    withTx(async (c) => {
      const owner = await setup(c);
      const intruder = await createUser(c);
      const { sql, params } = tradeInsert({ accountId: owner.account, userId: intruder, instrument: owner.eurusd });
      expect((await dbError(c, sql, params)).code).toBe(FK);
    }));

  it('tracks provenance and rejects duplicate external references per account', () =>
    withTx(async (c) => {
      const x = await setup(c);
      const second = await createAccount(c, x.user);
      const mk = (account: string, ref: string | null, source: 'manual' | 'journal' = 'journal') =>
        tradeInsert({ accountId: account, userId: x.user, instrument: x.eurusd, source, externalRef: ref });
      await createTrade(c, { accountId: x.account, userId: x.user, instrument: x.eurusd, source: 'journal', externalRef: 'J-1' });
      const dup = mk(x.account, 'J-1');
      expect((await dbError(c, dup.sql, dup.params)).code).toBe(UNIQUE);
      const noRef = mk(x.account, null);
      expect((await dbError(c, noRef.sql, noRef.params)).constraint).toBe('trades_external_ref');
      const other = mk(second, 'J-1');
      await c.query(other.sql, other.params);
    }));
});

describe('trades: lifecycle and immutability', () => {
  it('closes a trade with exit price and realized P&L, then freezes it', () =>
    withTx(async (c) => {
      const x = await setup(c);
      const id = await createTrade(c, { accountId: x.account, userId: x.user, instrument: x.eurusd });
      await c.query("UPDATE trades SET status='closed', closed_at=now(), exit_price=1.0900, realized_pnl=20 WHERE id=$1", [id]);
      const e = await dbError(c, 'UPDATE trades SET notes = $2 WHERE id=$1', [id, 'edit after close']);
      expect(e.message).toMatch(/closed trades are immutable/);
      expect((await dbError(c, "UPDATE trades SET status='open' WHERE id=$1", [id])).message).toMatch(/immutable/);
    }));

  it('requires exit price, close time and P&L together', () =>
    withTx(async (c) => {
      const x = await setup(c);
      const id = await createTrade(c, { accountId: x.account, userId: x.user, instrument: x.eurusd });
      const close = (set: string) => dbError(c, `UPDATE trades SET ${set} WHERE id=$1`, [id]);
      expect((await close("status='closed', closed_at=now(), exit_price=1.09")).constraint).toBe('trades_lifecycle');
      expect((await close("status='closed', exit_price=1.09, realized_pnl=5")).constraint).toBe('trades_lifecycle');
      expect((await close('exit_price=1.09')).constraint).toBe('trades_lifecycle');
      expect((await close("status='closed', closed_at=opened_at - interval '1 hour', exit_price=1.09, realized_pnl=5")).constraint).toBe('trades_lifecycle');
    }));

  it('allows historical closed trades to be inserted directly (journal import path)', () =>
    withTx(async (c) => {
      const x = await setup(c);
      await createTrade(c, {
        accountId: x.account, userId: x.user, instrument: x.eurusd, status: 'closed', pnl: '-12.00',
        openedAt: '2026-12-01T10:00:00Z', closedAt: '2026-12-01T12:00:00Z', exitPrice: '1.0820',
      });
    }));

  it('allows moving the stop only when the stored risk is recalculated, keeping the initial values', () =>
    withTx(async (c) => {
      const x = await setup(c);
      const id = await createTrade(c, { accountId: x.account, userId: x.user, instrument: x.eurusd });
      // stop only: stored risk no longer matches the formula
      expect((await dbError(c, 'UPDATE trades SET stop_loss = 1.0830 WHERE id=$1', [id])).constraint).toBe('trades_risk_formula');
      // wrong side of entry
      expect((await dbError(c, 'UPDATE trades SET stop_loss = 1.0900, risk_amount = 20 WHERE id=$1', [id])).constraint).toBe('trades_price_sides');
      // stop + recalculated risk: 0.0020 * 100000 * 0.04 = 8.00
      await c.query('UPDATE trades SET stop_loss = 1.0830, risk_amount = 8.00 WHERE id=$1', [id]);
      const r = await c.query('SELECT stop_loss, risk_amount, initial_stop_loss, initial_risk_amount FROM trades WHERE id=$1', [id]);
      expect(r.rows[0]).toEqual({
        stop_loss: '1.0830000000', risk_amount: '8.00000000',
        initial_stop_loss: '1.0820000000', initial_risk_amount: '12.00000000',
      });
    }));

  it('freezes identity and snapshot columns on open trades', () =>
    withTx(async (c) => {
      const x = await setup(c);
      const id = await createTrade(c, { accountId: x.account, userId: x.user, instrument: x.eurusd });
      for (const set of [
        'entry_price = 1.0860', 'lots = 0.05', 'side = \'sell\'', 'equity_at_open = 2000',
        'initial_risk_amount = 1', 'contract_size = 1000', "source = 'journal'", 'opened_at = now()',
      ]) {
        expect((await dbError(c, `UPDATE trades SET ${set} WHERE id=$1`, [id])).code).toBe(CHECK);
      }
    }));
});

describe('risk alerts', () => {
  const insertAlert = (c: Client, o: { account: string; user: string; type: string; scope: string; trade?: string | null; severity?: string; status?: string }) =>
    c.query(
      `INSERT INTO risk_alerts (account_id, user_id, type, severity, scope_key, trade_id, title, message, status)
       VALUES ($1,$2,$3,$4,$5,$6,'Daily Loss Limit','Keep an eye on your daily loss (3.0%).',$7) RETURNING id`,
      [o.account, o.user, o.type, o.severity ?? 'warning', o.scope, o.trade ?? null, o.status ?? 'new'],
    );
  const tryInsert = (c: Client, o: Parameters<typeof insertAlert>[1]) =>
    dbError(c,
      `INSERT INTO risk_alerts (account_id, user_id, type, severity, scope_key, trade_id, title, message, status)
       VALUES ($1,$2,$3,$4,$5,$6,'t','m',$7)`,
      [o.account, o.user, o.type, o.severity ?? 'warning', o.scope, o.trade ?? null, o.status ?? 'new']);

  it('accepts all four alert types with the right scope', () =>
    withTx(async (c) => {
      const x = await setup(c);
      const trade = await createTrade(c, { accountId: x.account, userId: x.user, instrument: x.eurusd });
      await insertAlert(c, { account: x.account, user: x.user, type: 'DAILY_LOSS', scope: 'day:2026-12-30' });
      await insertAlert(c, { account: x.account, user: x.user, type: 'MAX_DRAWDOWN', scope: 'account', severity: 'critical' });
      await insertAlert(c, { account: x.account, user: x.user, type: 'TRADE_RISK', scope: `trade:${trade}`, trade });
      await insertAlert(c, { account: x.account, user: x.user, type: 'RR_BELOW_TARGET', scope: `trade:${trade}`, trade });
      const r = await c.query("SELECT count(*)::int n FROM risk_alerts WHERE account_id=$1 AND status='new'", [x.account]);
      expect(r.rows[0].n).toBe(4);
    }));

  it('validates type, severity, status and trade scope', () =>
    withTx(async (c) => {
      const x = await setup(c);
      const trade = await createTrade(c, { accountId: x.account, userId: x.user, instrument: x.eurusd });
      const base = { account: x.account, user: x.user, scope: 's' };
      // an unknown type also breaks the trade-scope rule; PostgreSQL reports the first failing name
      expect(['risk_alerts_type', 'risk_alerts_trade_scope']).toContain((await tryInsert(c, { ...base, type: 'OTHER' })).constraint);
      expect((await tryInsert(c, { ...base, type: 'DAILY_LOSS', severity: 'info' })).constraint).toBe('risk_alerts_severity');
      expect((await tryInsert(c, { ...base, type: 'DAILY_LOSS', status: 'snoozed' })).constraint).toBe('risk_alerts_status');
      expect((await tryInsert(c, { ...base, type: 'TRADE_RISK' })).constraint).toBe('risk_alerts_trade_scope');
      expect((await tryInsert(c, { ...base, type: 'DAILY_LOSS', trade })).constraint).toBe('risk_alerts_trade_scope');
      expect((await tryInsert(c, { ...base, type: 'DAILY_LOSS', status: 'read' })).constraint).toBe('risk_alerts_status_timestamps');
    }));

  it('keeps one live alert per account/type/scope, even when dismissed, until it is resolved', () =>
    withTx(async (c) => {
      const x = await setup(c);
      const o = { account: x.account, user: x.user, type: 'DAILY_LOSS', scope: 'day:2026-12-30' };
      const first = (await insertAlert(c, o)).rows[0].id;
      expect((await tryInsert(c, o)).code).toBe(UNIQUE);
      await c.query("UPDATE risk_alerts SET status='dismissed', dismissed_at=now() WHERE id=$1", [first]);
      expect((await tryInsert(c, o)).code).toBe(UNIQUE);
      await c.query("UPDATE risk_alerts SET status='resolved', resolved_at=now() WHERE id=$1", [first]);
      await insertAlert(c, o); // condition returned => a fresh alert is allowed
      await insertAlert(c, { ...o, scope: 'day:2026-12-31' }); // another day is independent
    }));

  it('makes resolved alerts immutable and locks identity columns', () =>
    withTx(async (c) => {
      const x = await setup(c);
      const id = (await insertAlert(c, { account: x.account, user: x.user, type: 'MAX_DRAWDOWN', scope: 'account' })).rows[0].id;
      expect((await dbError(c, "UPDATE risk_alerts SET type='DAILY_LOSS' WHERE id=$1", [id])).code).toBe(CHECK);
      expect((await dbError(c, "UPDATE risk_alerts SET scope_key='x' WHERE id=$1", [id])).code).toBe(CHECK);
      await c.query("UPDATE risk_alerts SET severity='critical', occurrence_count=2 WHERE id=$1", [id]);
      await c.query("UPDATE risk_alerts SET status='resolved', resolved_at=now() WHERE id=$1", [id]);
      expect((await dbError(c, "UPDATE risk_alerts SET status='new' WHERE id=$1", [id])).message).toMatch(/resolved alerts are immutable/);
    }));

  it('cannot reference another user\'s trade', () =>
    withTx(async (c) => {
      const a = await setup(c);
      const b = await setup(c);
      const tradeOfA = await createTrade(c, { accountId: a.account, userId: a.user, instrument: a.eurusd });
      const e = await tryInsert(c, { account: b.account, user: b.user, type: 'TRADE_RISK', scope: 'trade:x', trade: tradeOfA });
      expect(e.code).toBe(FK);
    }));

  it('logs push deliveries per alert and removes them with the alert', () =>
    withTx(async (c) => {
      const x = await setup(c);
      const alert = (await insertAlert(c, { account: x.account, user: x.user, type: 'DAILY_LOSS', scope: 'd' })).rows[0].id;
      const ins = "INSERT INTO alert_deliveries (alert_id, user_id, event, status) VALUES ($1,$2,$3,$4)";
      await c.query(ins, [alert, x.user, 'created', 'sent']);
      await c.query(ins, [alert, x.user, 'escalated', 'failed']);
      expect((await dbError(c, ins, [alert, x.user, 'updated', 'sent'])).constraint).toBe('alert_deliveries_event');
      expect((await dbError(c, ins, [alert, x.user, 'created', 'retrying'])).constraint).toBe('alert_deliveries_status');
      const stranger = await createUser(c);
      expect((await dbError(c, ins, [alert, stranger, 'created', 'sent'])).code).toBe(FK);
      await c.query('DELETE FROM risk_alerts WHERE id=$1', [alert]);
      const r = await c.query('SELECT count(*)::int n FROM alert_deliveries WHERE alert_id=$1', [alert]);
      expect(r.rows[0].n).toBe(0);
    }));
});

describe('device tokens', () => {
  const token = (n: string) => `fcm-token-${n}-`.padEnd(60, 'x');

  it('registers a token and moves ownership when another user signs in on the same device', () =>
    withTx(async (c) => {
      const u1 = await createUser(c);
      const u2 = await createUser(c);
      const t = token('shared');
      await c.query("SELECT set_config('app.user_id', $1, true)", [u1]);
      await c.query('SELECT register_device_token($1, $2)', [t, 'android']);
      await c.query('SELECT register_device_token($1, $2)', [t, 'android']); // idempotent
      await c.query("SELECT set_config('app.user_id', $1, true)", [u2]);
      await c.query('SELECT register_device_token($1, $2)', [t, 'android']);
      const r = await c.query('SELECT user_id FROM device_tokens WHERE token=$1', [t]);
      expect(r.rows).toEqual([{ user_id: u2 }]);
    }));

  it('refuses registration without an authenticated user and validates input', () =>
    withTx(async (c) => {
      const u = await createUser(c);
      expect((await dbError(c, 'SELECT register_device_token($1,$2)', [token('anon'), 'android'])).code).toBe('42501');
      await c.query("SELECT set_config('app.user_id', $1, true)", [u]);
      expect((await dbError(c, 'SELECT register_device_token($1,$2)', ['short', 'android'])).constraint).toBe('device_tokens_token_len');
      expect((await dbError(c, 'SELECT register_device_token($1,$2)', [token('web'), 'blackberry'])).constraint).toBe('device_tokens_platform');
    }));
});

describe('account_equity view (equity = initial + cash flows + realized P&L)', () => {
  it('reproduces the design\'s $1,245.50 and ignores open trades', () =>
    withTx(async (c) => {
      const x = await setup(c); // initial 1000
      const tx = 'INSERT INTO account_transactions (account_id, user_id, type, amount) VALUES ($1,$2,$3,$4)';
      await c.query(tx, [x.account, x.user, 'deposit', '300']);
      await c.query(tx, [x.account, x.user, 'withdrawal', '-100']);
      await createTrade(c, {
        accountId: x.account, userId: x.user, instrument: x.eurusd, status: 'closed', pnl: '45.50',
        openedAt: '2026-12-01T10:00:00Z', closedAt: '2026-12-01T12:00:00Z',
      });
      await createTrade(c, { accountId: x.account, userId: x.user, instrument: x.eurusd }); // open: no effect
      const r = await c.query('SELECT initial_balance, net_cash_flows, realized_pnl, equity FROM account_equity WHERE account_id=$1', [x.account]);
      expect(r.rows[0]).toEqual({
        initial_balance: '1000.00000000', net_cash_flows: '200.00000000', realized_pnl: '45.50000000', equity: '1245.50000000',
      });
    }));

  it('equals the initial balance for an untouched account and handles losses', () =>
    withTx(async (c) => {
      const x = await setup(c);
      const empty = await c.query('SELECT equity FROM account_equity WHERE account_id=$1', [x.account]);
      expect(empty.rows[0].equity).toBe('1000.00000000');
      await createTrade(c, {
        accountId: x.account, userId: x.user, instrument: x.eurusd, status: 'closed', pnl: '-12.00',
        openedAt: '2026-12-01T10:00:00Z', closedAt: '2026-12-01T11:00:00Z',
      });
      const after = await c.query('SELECT equity FROM account_equity WHERE account_id=$1', [x.account]);
      expect(after.rows[0].equity).toBe('988.00000000');
    }));
});
