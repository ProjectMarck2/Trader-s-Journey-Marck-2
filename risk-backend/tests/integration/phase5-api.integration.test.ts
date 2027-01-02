import type { FastifyInstance } from 'fastify';
import { Pool } from 'pg';
import { buildApp } from '../../src/app';
import { loadConfig } from '../../src/config/env';
import { appUrl, TEST_DB, urlFor } from '../db/helpers';
import { MemoryMailTransport } from '../support/memory-mail';

describe('Phase 5 API integration (rules-settings, account-money-risk, portfolio-money-risk)', () => {
  let pool: Pool;
  let adminPool: Pool;
  let app: FastifyInstance;

  beforeAll(async () => {
    pool = new Pool({ connectionString: appUrl(TEST_DB) });
    adminPool = new Pool({ connectionString: urlFor(TEST_DB) });
    const config = loadConfig({
      NODE_ENV: 'test',
      APP_DATABASE_URL: appUrl(TEST_DB),
      JWT_SECRET: 'phase5-integration-test-jwt-secret-min-32-chars',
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
      payload: { email, password: 'Strong-Password-123!', timezone: 'Asia/Kolkata' },
    });
    expect(res.statusCode).toBe(201);
    return res.json() as { accessToken: string; user: { id: string } };
  }

  test('happy path, Zod strict rejection, receipt warning, bucket upsert, and reset defaults', async () => {
    const userA = await register(`phase5_a_${Date.now()}@test.dev`);
    const authA = { authorization: `Bearer ${userA.accessToken}` };

    // Lazy default initialization on GET /rules-settings
    const rsGet = await app.inject({ method: 'GET', url: '/api/v1/rules-settings', headers: authA });
    expect(rsGet.statusCode).toBe(200);
    expect(rsGet.json().settings.display_currency).toBe('INR');
    expect(rsGet.json().live_rule_status).toHaveLength(6);

    // Reject unknown field (Zod .strict())
    const badPatch = await app.inject({
      method: 'PATCH',
      url: '/api/v1/rules-settings',
      headers: authA,
      payload: { accent_theme: 'red' },
    });
    expect(badPatch.statusCode).toBe(400);

    // Valid patch
    const rsPatch = await app.inject({
      method: 'PATCH',
      url: '/api/v1/rules-settings',
      headers: authA,
      payload: { display_currency: 'USD', total_account_balance: 500000, min_balance_floor: 100000 },
    });
    expect(rsPatch.statusCode).toBe(200);
    expect(rsPatch.json().settings.display_currency).toBe('USD');

    // Add cashflow expense > receipt_required_above without receipt_ref -> warning included
    const entryRes = await app.inject({
      method: 'POST',
      url: '/api/v1/account-money-risk/entries',
      headers: authA,
      payload: {
        entry_type: 'expense',
        category: 'housing',
        amount: 25000,
        note: 'Rent',
        entry_date: new Date().toISOString().slice(0, 10),
      },
    });
    expect(entryRes.statusCode).toBe(201);
    expect(entryRes.json().receipt_warning).toBeTruthy();

    // Account Money Risk dashboard & analysis
    const amDash = await app.inject({ method: 'GET', url: '/api/v1/account-money-risk/dashboard', headers: authA });
    expect(amDash.statusCode).toBe(200);
    expect(amDash.json().monthly_expenses).toBe(25000);

    const amAna = await app.inject({ method: 'GET', url: '/api/v1/account-money-risk/analysis?months=6', headers: authA });
    expect(amAna.statusCode).toBe(200);
    expect(amAna.json().spending_trends).toHaveLength(6);

    // Portfolio buckets atomic upsert
    const putBuckets = await app.inject({
      method: 'PUT',
      url: '/api/v1/portfolio-money-risk/buckets',
      headers: authA,
      payload: {
        buckets: [
          { bucket_key: 'growth_index', label: 'Growth Index', amount: 400000, target_pct: 40 },
          { bucket_key: 'backup_vault', label: 'Backup Vault', amount: 200000, target_pct: 20 },
        ],
      },
    });
    expect(putBuckets.statusCode).toBe(200);
    expect(putBuckets.json().total_portfolio_fund).toBe(600000);

    const pmDash = await app.inject({ method: 'GET', url: '/api/v1/portfolio-money-risk/dashboard', headers: authA });
    expect(pmDash.statusCode).toBe(200);
    expect(pmDash.json().health_checks).toBeDefined();

    const pmAna = await app.inject({ method: 'GET', url: '/api/v1/portfolio-money-risk/analysis', headers: authA });
    expect(pmAna.statusCode).toBe(200);
    expect(pmAna.json().expense_distribution.length).toBeGreaterThanOrEqual(1);

    // Reset defaults
    const rsReset = await app.inject({ method: 'POST', url: '/api/v1/rules-settings/reset', headers: authA });
    expect(rsReset.statusCode).toBe(200);
    expect(rsReset.json().settings.display_currency).toBe('INR');
    expect(rsReset.json().settings.weekly_expense_limit).toBe(22000);

    // OpenAPI includes Phase 5 paths
    const specRes = await app.inject({ method: 'GET', url: '/api/docs/openapi.json' });
    expect(specRes.statusCode).toBe(200);
    const paths = specRes.json().paths;
    expect(paths['/api/v1/rules-settings']).toBeDefined();
    expect(paths['/api/v1/account-money-risk/dashboard']).toBeDefined();
    expect(paths['/api/v1/portfolio-money-risk/buckets']).toBeDefined();

    // Cleanup user
    await adminPool.query('DELETE FROM users WHERE id = $1', [userA.user.id]);
  });
});
