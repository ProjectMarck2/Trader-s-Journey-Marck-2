import { Client } from 'pg';
import { ADMIN_URL, migrate, recreateDatabase, TEST_APP_PASSWORD, urlFor } from './helpers';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { provision } = require('../../scripts/provision-app-role');

const DB = 'risk_test_migrations';

const EXPECTED_TABLES = [
  'account_transactions', 'accounts', 'alert_deliveries', 'device_tokens', 'instruments',
  'money_cashflow_entries', 'password_reset_tokens', 'portfolio_buckets', 'refresh_tokens',
  'risk_alerts', 'risk_settings', 'risk_settings_history', 'trade_screenshots', 'trades',
  'user_app_preferences', 'user_rule_settings', 'user_saved_pairs', 'users',
];

async function query<T = any>(db: string, sql: string, params: unknown[] = []): Promise<T[]> {
  const c = new Client({ connectionString: urlFor(db) });
  await c.connect();
  try {
    return (await c.query(sql, params)).rows;
  } finally {
    await c.end();
  }
}

async function appTables(db: string): Promise<string[]> {
  const rows = await query(
    db,
    "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'pgmigrations' ORDER BY 1",
  );
  return rows.map((r) => r.tablename);
}

describe('migrations', () => {
  beforeAll(async () => {
    await recreateDatabase(DB);
    await migrate(DB, 'up');
  });

  it('creates every expected table', async () => {
    expect(await appTables(DB)).toEqual(EXPECTED_TABLES);
  });

  it('records all eleven migrations in order', async () => {
    const rows = await query(DB, 'SELECT name FROM pgmigrations ORDER BY name');
    expect(rows).toHaveLength(11);
    expect(rows[0].name).toMatch(/helpers_and_roles$/);
    expect(rows[10].name).toMatch(/phase6_journal_complete$/);
  });

  it('enables row-level security on every table', async () => {
    const rows = await query(
      DB,
      "SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname='public' AND tablename <> 'pgmigrations'",
    );
    expect(rows).toHaveLength(EXPECTED_TABLES.length);
    for (const r of rows) expect([r.tablename, r.rowsecurity]).toEqual([r.tablename, true]);
  });

  it('has an RLS policy on every table', async () => {
    const rows = await query(DB, "SELECT DISTINCT tablename FROM pg_policies WHERE schemaname='public'");
    expect(rows.map((r) => r.tablename).sort()).toEqual(EXPECTED_TABLES);
  });

  it('creates the key indexes', async () => {
    const rows = await query(DB, "SELECT indexname FROM pg_indexes WHERE schemaname='public'");
    const names = rows.map((r) => r.indexname);
    for (const n of [
      'users_email_key', 'refresh_tokens_hash_key', 'password_reset_tokens_hash_key',
      'accounts_one_default_per_user', 'account_transactions_account_time_idx',
      'instruments_system_symbol_key', 'trades_open_idx', 'trades_closed_idx',
      'trades_external_ref_key', 'risk_alerts_one_active_per_scope', 'risk_alerts_unread_idx',
      'device_tokens_token_key', 'risk_settings_history_account_time_idx',
    ]) {
      expect(names).toContain(n);
    }
  });

  it('seeds 12 system instruments with positive contract sizes', async () => {
    const rows = await query(DB, 'SELECT symbol, contract_size FROM instruments WHERE user_id IS NULL ORDER BY symbol');
    expect(rows).toHaveLength(12);
    expect(rows.map((r) => r.symbol)).toEqual(
      expect.arrayContaining(['EURUSD', 'GBPUSD', 'XAUUSD', 'USDJPY']),
    );
    expect(rows.find((r) => r.symbol === 'XAUUSD')!.contract_size).toBe('100.00000000');
  });

  it('creates a runtime role that cannot bypass RLS or administer the database', async () => {
    const [role] = await query(
      DB,
      "SELECT rolsuper, rolbypassrls, rolcreatedb, rolcreaterole, rolcanlogin FROM pg_roles WHERE rolname='risk_app'",
    );
    expect(role.rolsuper).toBe(false);
    expect(role.rolbypassrls).toBe(false);
    expect(role.rolcreatedb).toBe(false);
    expect(role.rolcreaterole).toBe(false);
  });

  it('rolls back completely and re-applies to an identical schema', async () => {
    const before = await appTables(DB);
    await migrate(DB, 'down');
    expect(await appTables(DB)).toEqual([]);
    const fns = await query(
      DB,
      "SELECT proname FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND proname IN ('app_current_user_id','validate_trade_insert','register_device_token')",
    );
    expect(fns).toEqual([]);
    await migrate(DB, 'up');
    expect(await appTables(DB)).toEqual(before);
    const [{ count }] = await query(DB, 'SELECT count(*)::int AS count FROM instruments');
    expect(count).toBe(12);
  });

  it('re-running up with nothing pending is a no-op', async () => {
    await migrate(DB, 'up');
    expect(await appTables(DB)).toEqual(EXPECTED_TABLES);
  });
});

describe('risk_app role provisioning', () => {
  // Same password the global setup uses: the role is cluster-wide, other suites rely on it.
  const password = TEST_APP_PASSWORD;

  it('refuses short passwords', async () => {
    await expect(provision(urlFor(DB), 'short')).rejects.toThrow(/at least 16/);
  });

  it('enables login and the role really connects with least privilege', async () => {
    await provision(urlFor(DB), password);
    const u = new URL(ADMIN_URL);
    u.username = 'risk_app';
    u.password = password;
    u.pathname = `/${DB}`;
    const c = new Client({ connectionString: u.toString() });
    await c.connect();
    try {
      const who = await c.query(
        'SELECT current_user AS u, (SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname = current_user) AS privileged',
      );
      expect(who.rows[0]).toEqual({ u: 'risk_app', privileged: false });
      await expect(c.query('SELECT * FROM pgmigrations')).rejects.toMatchObject({ code: '42501' });
      await expect(c.query('CREATE TABLE evil (id int)')).rejects.toMatchObject({ code: '42501' });
      // no user context => no rows
      const accounts = await c.query('SELECT count(*)::int AS n FROM accounts');
      expect(accounts.rows[0].n).toBe(0);
    } finally {
      await c.end();
    }
  });
});
