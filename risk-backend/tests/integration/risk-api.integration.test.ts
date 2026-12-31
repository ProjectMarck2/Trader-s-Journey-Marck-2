import type { FastifyInstance } from 'fastify';
import { Pool } from 'pg';
import { buildApp } from '../../src/app';
import { loadConfig } from '../../src/config/env';
import { appUrl, TEST_DB, truncateAll } from '../db/helpers';
import { MemoryMailTransport } from '../support/memory-mail';

describe('Phase 4 Risk Management API (integration)', () => {
  let pool: Pool;
  let app: FastifyInstance;

  beforeAll(async () => {
    pool = new Pool({ connectionString: appUrl(TEST_DB) });
    const config = loadConfig({
      NODE_ENV: 'test',
      APP_DATABASE_URL: appUrl(TEST_DB),
      JWT_SECRET: 'integration-test-jwt-secret-minimum-32-characters',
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
  });

  beforeEach(async () => {
    await truncateAll();
  });

  async function registerUser(email: string, timezone = 'UTC') {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { email, password: 'Strong-Password-123!', timezone },
    });
    expect(res.statusCode).toBe(201);
    return res.json() as { accessToken: string; refreshToken: string; user: { id: string } };
  }

  test('end-to-end flow: auth, account, worked EURUSD trade, all 6 risk modules, and user isolation', async () => {
    const userA = await registerUser('trader-a@example.com', 'Asia/Kolkata');
    const userB = await registerUser('trader-b@example.com', 'UTC');
    const authA = { authorization: `Bearer ${userA.accessToken}` };
    const authB = { authorization: `Bearer ${userB.accessToken}` };

    // Refresh token rotation + reuse revocation
    const refreshed = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      payload: { refreshToken: userA.refreshToken },
    });
    expect(refreshed.statusCode).toBe(200);
    const replay = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      payload: { refreshToken: userA.refreshToken },
    });
    expect(replay.statusCode).toBe(401);

    // Re-login to get a fresh session for remaining checks
    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'trader-a@example.com', password: 'Strong-Password-123!' },
    });
    expect(login.statusCode).toBe(200);
    const tokenA = (login.json() as { accessToken: string }).accessToken;
    const headersA = { authorization: `Bearer ${tokenA}` };

    // Create account with $1,245.50 USD
    const acctRes = await app.inject({
      method: 'POST',
      url: '/api/v1/accounts',
      headers: headersA,
      payload: { name: 'Main Account', currency: 'USD', initialBalance: '1245.50' },
    });
    expect(acctRes.statusCode).toBe(201);
    const accountId = (acctRes.json() as { id: string }).id;

    // Cross-user isolation: user B gets 404 on user A's account
    const iso = await app.inject({
      method: 'GET',
      url: `/api/v1/accounts/${accountId}/risk/dashboard`,
      headers: authB,
    });
    expect(iso.statusCode).toBe(404);

    // Module 3: Settings defaults & validation
    const setGet = await app.inject({
      method: 'GET',
      url: `/api/v1/accounts/${accountId}/risk/settings`,
      headers: headersA,
    });
    expect(setGet.statusCode).toBe(200);
    expect(setGet.json().riskPerTradePct).toBe(1);
    expect(setGet.json().maxRiskLimitPct).toBe(2);

    // Module 6: Guidelines & pre-trade validation
    const gd = await app.inject({
      method: 'GET',
      url: `/api/v1/accounts/${accountId}/risk/guidelines`,
      headers: headersA,
    });
    expect(gd.statusCode).toBe(200);
    expect(gd.json().guidelines).toHaveLength(4);

    // Module 4: Position size calculator (worked EURUSD example)
    const calc = await app.inject({
      method: 'POST',
      url: `/api/v1/accounts/${accountId}/risk/position-size`,
      headers: headersA,
      payload: {
        symbol: 'EURUSD',
        side: 'buy',
        sizingMode: 'auto',
        entryPrice: '1.0850',
        stopLoss: '1.0820',
        takeProfit: '1.0910',
      },
    });
    console.log("POSITION SIZE RESPONSE:", calc.statusCode, calc.body);
    expect(calc.statusCode).toBe(200);
    expect(calc.json().lots).toBe(0.04);
    expect(calc.json().riskAmount).toBe(12);

    // Open worked EURUSD trade
    const tradeRes = await app.inject({
      method: 'POST',
      url: `/api/v1/accounts/${accountId}/trades`,
      headers: headersA,
      payload: {
        symbol: 'EURUSD',
        side: 'buy',
        sizingMode: 'auto',
        entryPrice: '1.0850',
        stopLoss: '1.0820',
        takeProfit: '1.0910',
      },
    });
    expect(tradeRes.statusCode).toBe(201);
    const tradeId = tradeRes.json().id as string;
    console.log("TRADE CREATED:", { accountId, tradeId, userId: tradeRes.json().userId });

    // Hard cap exceeded (422)
    const overCap = await app.inject({
      method: 'POST',
      url: `/api/v1/accounts/${accountId}/trades`,
      headers: headersA,
      payload: {
        symbol: 'EURUSD',
        side: 'buy',
        sizingMode: 'manual',
        lots: '0.10',
        entryPrice: '1.0850',
        stopLoss: '1.0820',
      },
    });
    expect(overCap.statusCode).toBe(422);

    // Module 1: Dashboard
    const dash = await app.inject({
      method: 'GET',
      url: `/api/v1/accounts/${accountId}/risk/dashboard`,
      headers: headersA,
    });
    expect(dash.statusCode).toBe(200);
    expect(dash.json().overallStatus.status).toBe('Safe');
    expect(dash.json().riskOverview.totalEquity).toBe(1245.5);

    // Module 4: Trade Risk Details
    const tr = await app.inject({
      method: 'GET',
      url: `/api/v1/accounts/${accountId}/risk/trades`,
      headers: headersA,
    });
    expect(tr.statusCode).toBe(200);
    expect(tr.json().instrumentCount).toBe(1);
    expect(tr.json().trades[0].id).toBe(tradeId);

    // Close trade at loss to trigger DAILY_LOSS alert (Module 5)
    const closeRes = await app.inject({
      method: 'POST',
      url: `/api/v1/accounts/${accountId}/trades/${tradeId}/close`,
      headers: headersA,
      payload: { exitPrice: '1.0800', realizedPnl: '-40.00' },
    });console.log("CLOSE RESPONSE:", closeRes.statusCode, closeRes.body);
    expect(closeRes.statusCode).toBe(200);

    const alertsRes = await app.inject({
      method: 'GET',
      url: `/api/v1/accounts/${accountId}/risk/alerts`,
      headers: headersA,
    });
    expect(alertsRes.statusCode).toBe(200);
    expect(alertsRes.json().unreadCount).toBeGreaterThanOrEqual(1);
    expect(alertsRes.json().items.some((a: { type: string }) => a.type === 'DAILY_LOSS')).toBe(true);

    // Module 2: Risk Analysis
    const analysisRes = await app.inject({
      method: 'GET',
      url: `/api/v1/accounts/${accountId}/risk/analysis?window=30`,
      headers: headersA,
    });
    expect(analysisRes.statusCode).toBe(200);
    expect(analysisRes.json().winRate.value).toBe(0);
    expect(analysisRes.json().riskTrend).toHaveLength(1);
    expect(authA.authorization).toBeDefined();
  });
});
