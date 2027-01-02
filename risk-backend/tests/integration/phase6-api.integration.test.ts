import type { FastifyInstance } from 'fastify';
import { Pool } from 'pg';
import { buildApp } from '../../src/app';
import { loadConfig } from '../../src/config/env';
import { appUrl, TEST_DB, urlFor } from '../db/helpers';
import { MemoryMailTransport } from '../support/memory-mail';

describe('Phase 6 API integration', () => {
  let pool: Pool;
  let adminPool: Pool;
  let app: FastifyInstance;

  beforeAll(async () => {
    pool = new Pool({ connectionString: appUrl(TEST_DB) });
    adminPool = new Pool({ connectionString: urlFor(TEST_DB) });
    const config = loadConfig({
      NODE_ENV: 'test',
      APP_DATABASE_URL: appUrl(TEST_DB),
      JWT_SECRET: 'phase6-integration-test-jwt-secret-min-32-chars',
      MAIL_TRANSPORT: 'console',
      PASSWORD_RESET_URL_BASE: 'https://app.example.com/reset-password',
      ALERT_SWEEP_INTERVAL_SECONDS: '0',
      AUTH_RATE_LIMIT_PER_MINUTE: '100',
    });
    app = await buildApp({ config, pool, mail: new MemoryMailTransport() });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
    await pool.end();
    await adminPool.end();
  });

  async function register(email: string) {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { email, password: 'Strong-Password-123!', timezone: 'UTC' },
    });
    expect(res.statusCode).toBe(201);
    return res.json() as { accessToken: string; user: { id: string } };
  }

  test('saved pairs, app preferences, OCR parse, screenshot CRUD, analytics, and CSV/JSON import-export', async () => {
    const user = await register(`phase6_${Date.now()}@test.dev`);
    const headers = { authorization: `Bearer ${user.accessToken}` };

    // Saved pairs lazy seed + custom pair save
    const seedPairs = await app.inject({ method: 'GET', url: '/api/v1/instruments/saved', headers });
    expect(seedPairs.statusCode).toBe(200);
    expect(seedPairs.json().items).toHaveLength(3);

    const addPair = await app.inject({
      method: 'POST',
      url: '/api/v1/instruments/saved',
      headers,
      payload: { symbol: 'xauusd' },
    });
    expect(addPair.statusCode).toBe(201);
    expect(addPair.json().symbol).toBe('XAU/USD');
    expect(addPair.json().asset_class).toBe('METAL');

    // App preferences
    const prefsGet = await app.inject({ method: 'GET', url: '/api/v1/settings/preferences', headers });
    expect(prefsGet.statusCode).toBe(200);
    expect(prefsGet.json().accent_theme).toBe('red');

    const prefsPatch = await app.inject({
      method: 'PATCH',
      url: '/api/v1/settings/preferences',
      headers,
      payload: { accent_theme: 'green', app_lock_enabled: true },
    });
    expect(prefsPatch.statusCode).toBe(200);
    expect(prefsPatch.json().accent_theme).toBe('green');

    // Create account + import CSV trade with NEGATIVE P&L
    const acctRes = await app.inject({
      method: 'POST',
      url: '/api/v1/accounts',
      headers,
      payload: { name: 'Journal Main', currency: 'USD', initialBalance: '5000' },
    });
    expect(acctRes.statusCode).toBe(201);
    const accountId = acctRes.json().id as string;

    const csv = [
      'symbol,side,entry_price,stop_loss,take_profit,exit_price,lots,realized_pnl,opened_at,closed_at,notes',
      'EURUSD,buy,1.0850,1.0820,1.0910,1.0820,0.10,-30.00,2027-01-02T08:00:00Z,2027-01-02T09:00:00Z,SL hit',
    ].join('\n');
    const imp = await app.inject({
      method: 'POST',
      url: '/api/v1/journal/import',
      headers,
      payload: { account_id: accountId, csv },
    });
    expect(imp.statusCode).toBe(201);
    expect(imp.json().imported_count).toBe(1);

    // Calendar & Performance reflect negative loss P&L
    const cal = await app.inject({ method: 'GET', url: '/api/v1/journal/calendar?year=2027&month=1', headers });
    expect(cal.statusCode).toBe(200);
    expect(cal.json().monthly_net_pnl).toBe(-30);

    const perf = await app.inject({ method: 'GET', url: '/api/v1/journal/performance?period=yearly', headers });
    expect(perf.statusCode).toBe(200);
    expect(perf.json().net_pnl).toBe(-30);

    // OCR parse endpoint
    const ocr = await app.inject({
      method: 'POST',
      url: '/api/v1/journal/ocr-parse',
      headers,
      payload: { raw_text: 'GBPUSD sell 0.20 1.2700 -> 1.2750 S/L 1.2750 Profit: -100.00' },
    });
    expect(ocr.statusCode).toBe(200);
    expect(ocr.json().pnl).toBe('-100');

    // JSON export
    const exp = await app.inject({ method: 'GET', url: '/api/v1/journal/export?format=json', headers });
    expect(exp.statusCode).toBe(200);
    expect(exp.json().trades).toHaveLength(1);

    // Screenshot attach/read/delete on the imported trade
    const tradesRes = await app.inject({ method: 'GET', url: `/api/v1/accounts/${accountId}/trades`, headers });
    const tradeId = tradesRes.json().items[0].id as string;

    const attach = await app.inject({
      method: 'POST',
      url: `/api/v1/trades/${tradeId}/screenshot`,
      headers,
      payload: { mime_type: 'image/png', image_base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=' },
    });
    expect(attach.statusCode).toBe(201);
    const getShot = await app.inject({ method: 'GET', url: `/api/v1/trades/${tradeId}/screenshot`, headers });
    expect(getShot.statusCode).toBe(200);
    const delShot = await app.inject({ method: 'DELETE', url: `/api/v1/trades/${tradeId}/screenshot`, headers });
    expect(delShot.statusCode).toBe(204);

    // Cleanup user
    await adminPool.query('DELETE FROM users WHERE id = $1', [user.user.id]);
  });
});
