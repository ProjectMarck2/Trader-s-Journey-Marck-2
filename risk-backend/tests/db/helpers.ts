import path from 'path';
import { Client } from 'pg';
import runner from 'node-pg-migrate';
import Decimal from 'decimal.js';

export const ADMIN_URL =
  process.env.TEST_ADMIN_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/postgres';
export const TEST_DB = 'risk_test';
/** Login password given to the restricted runtime role in the test cluster. */
export const TEST_APP_PASSWORD = 'Test-Only-Runtime-Role-Passw0rd';

/** Connection string that logs in as the restricted runtime role (not the owner). */
export function appUrl(db: string): string {
  const u = new URL(ADMIN_URL);
  u.username = 'risk_app';
  u.password = TEST_APP_PASSWORD;
  u.pathname = `/${db}`;
  return u.toString();
}

export function urlFor(db: string): string {
  const u = new URL(ADMIN_URL);
  u.pathname = `/${db}`;
  return u.toString();
}

export async function truncateAll(): Promise<void> {
  const c = new Client({ connectionString: urlFor(TEST_DB) });
  await c.connect();
  try {
    await c.query(`
      TRUNCATE TABLE
        alert_deliveries,
        risk_alerts,
        device_tokens,
        trades,
        risk_settings_history,
        risk_settings,
        account_transactions,
        accounts,
        password_reset_tokens,
        refresh_tokens
      RESTART IDENTITY CASCADE
    `);
    await c.query('DELETE FROM users');
  } finally {
    await c.end();
  }
}

export async function recreateDatabase(name: string): Promise<void> {
  const admin = new Client({ connectionString: ADMIN_URL });
  await admin.connect();
  try {
    await admin.query(
      'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()',
      [name],
    );
    await admin.query(`DROP DATABASE IF EXISTS ${name}`);
    await admin.query(`CREATE DATABASE ${name}`);
  } finally {
    await admin.end();
  }
}

export async function migrate(db: string, direction: 'up' | 'down'): Promise<void> {
  await runner({
    databaseUrl: urlFor(db),
    dir: path.join(__dirname, '..', '..', 'migrations'),
    direction,
    count: Infinity,
    migrationsTable: 'pgmigrations',
    log: () => undefined,
  });
}

/** Runs fn on a connection inside a transaction that is always rolled back. */
export async function withTx<T>(fn: (c: Client) => Promise<T>, db = TEST_DB): Promise<T> {
  const c = new Client({ connectionString: urlFor(db) });
  await c.connect();
  try {
    await c.query('BEGIN');
    return await fn(c);
  } finally {
    await c.query('ROLLBACK').catch(() => undefined);
    await c.end();
  }
}

/** Runs fn as the runtime role `risk_app` with the given authenticated user. */
export async function asUser<T>(c: Client, userId: string | null, fn: () => Promise<T>): Promise<T> {
  await c.query('SET LOCAL ROLE risk_app');
  await c.query("SELECT set_config('app.user_id', $1, true)", [userId ?? '']);
  try {
    return await fn();
  } finally {
    await c.query('RESET ROLE');
    await c.query("SELECT set_config('app.user_id', '', true)");
  }
}

/** Runs fn as risk_app in the pre-authentication context. */
export async function asAuth<T>(c: Client, fn: () => Promise<T>): Promise<T> {
  await c.query('SET LOCAL ROLE risk_app');
  await c.query("SELECT set_config('app.auth_mode', 'on', true)");
  try {
    return await fn();
  } finally {
    await c.query('RESET ROLE');
    await c.query("SELECT set_config('app.auth_mode', '', true)");
  }
}

export interface DbError {
  code: string;
  message: string;
  constraint?: string;
}

/** Asserts that a statement fails and returns the PostgreSQL error. */
export async function dbError(c: Client, sql: string, params: unknown[] = []): Promise<DbError> {
  await c.query('SAVEPOINT expect_error');
  try {
    await c.query(sql, params);
  } catch (e: any) {
    await c.query('ROLLBACK TO SAVEPOINT expect_error');
    return { code: e.code, message: e.message, constraint: e.constraint };
  }
  await c.query('RELEASE SAVEPOINT expect_error');
  throw new Error(`expected statement to fail but it succeeded: ${sql}`);
}

let counter = 0;
const uniq = () => `${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export async function createUser(c: Client, timezone = 'UTC'): Promise<string> {
  const r = await c.query(
    'INSERT INTO users (email, password_hash, timezone) VALUES ($1, $2, $3) RETURNING id',
    [`user_${uniq()}@test.dev`, 'x'.repeat(60), timezone],
  );
  return r.rows[0].id;
}

export async function createAccount(
  c: Client,
  userId: string,
  o: { currency?: string; initial?: string; name?: string; isDefault?: boolean } = {},
): Promise<string> {
  const r = await c.query(
    'INSERT INTO accounts (user_id, name, currency, initial_balance, is_default) VALUES ($1,$2,$3,$4,$5) RETURNING id',
    [userId, o.name ?? `acct_${uniq()}`, o.currency ?? 'USD', o.initial ?? '1000', o.isDefault ?? false],
  );
  return r.rows[0].id;
}

export interface Instrument {
  id: string;
  contract_size: string;
  quote_currency: string;
}

export async function systemInstrument(c: Client, symbol: string): Promise<Instrument> {
  const r = await c.query(
    'SELECT id, contract_size, quote_currency FROM instruments WHERE symbol = $1 AND user_id IS NULL',
    [symbol],
  );
  return r.rows[0];
}

export interface TradeOpts {
  accountId: string;
  userId: string;
  instrument: Instrument;
  side?: 'buy' | 'sell';
  entry?: string;
  stop?: string;
  takeProfit?: string | null;
  lots?: string;
  rate?: string;
  rateSource?: 'same_currency' | 'client_supplied';
  equity?: string;
  sizingMode?: 'auto' | 'manual';
  source?: 'manual' | 'journal';
  externalRef?: string | null;
  status?: 'open' | 'closed';
  openedAt?: string;
  closedAt?: string | null;
  exitPrice?: string | null;
  pnl?: string | null;
  riskAmountOverride?: string;
  initialRiskPctOverride?: string;
}

export function riskAmount(entry: string, stop: string, contract: string, lots: string, rate: string): Decimal {
  return new Decimal(entry).minus(stop).abs().times(contract).times(lots).times(rate);
}

/** Builds the INSERT for a trade with a stored risk that follows the documented formula. */
export function tradeInsert(o: TradeOpts): { sql: string; params: unknown[] } {
  const entry = o.entry ?? '1.0850';
  const stop = o.stop ?? '1.0820';
  const lots = o.lots ?? '0.04';
  const rate = o.rate ?? '1';
  const equity = o.equity ?? '1245.50';
  const risk = riskAmount(entry, stop, o.instrument.contract_size, lots, rate).toDecimalPlaces(8, Decimal.ROUND_HALF_UP);
  const pct = risk.div(equity).times(100).toDecimalPlaces(6, Decimal.ROUND_HALF_UP);
  const status = o.status ?? 'open';
  const sql = `INSERT INTO trades
    (account_id, user_id, instrument_id, side, status, sizing_mode, entry_price, stop_loss, take_profit,
     lots, contract_size, quote_currency, quote_to_account_rate, rate_source, equity_at_open,
     risk_amount, initial_stop_loss, initial_risk_amount, initial_risk_pct,
     opened_at, closed_at, exit_price, realized_pnl, source, external_ref)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$8,$16,$17,
            COALESCE($18::timestamptz, now() - interval '1 hour'),$19,$20,$21,$22,$23)
    RETURNING id`;
  const params = [
    o.accountId, o.userId, o.instrument.id, o.side ?? 'buy', status, o.sizingMode ?? 'auto',
    entry, stop, o.takeProfit === undefined ? '1.0910' : o.takeProfit,
    lots, o.instrument.contract_size, o.instrument.quote_currency, rate,
    o.rateSource ?? 'same_currency', equity,
    o.riskAmountOverride ?? risk.toFixed(8),
    o.initialRiskPctOverride ?? pct.toFixed(6),
    o.openedAt ?? null,
    status === 'closed' ? (o.closedAt === undefined ? new Date().toISOString() : o.closedAt) : o.closedAt ?? null,
    status === 'closed' ? (o.exitPrice === undefined ? '1.0900' : o.exitPrice) : o.exitPrice ?? null,
    status === 'closed' ? (o.pnl === undefined ? '10' : o.pnl) : o.pnl ?? null,
    o.source ?? 'manual', o.externalRef ?? null,
  ];
  return { sql, params };
}

export async function createTrade(c: Client, o: TradeOpts): Promise<string> {
  const { sql, params } = tradeInsert(o);
  const r = await c.query(sql, params);
  return r.rows[0].id;
}
