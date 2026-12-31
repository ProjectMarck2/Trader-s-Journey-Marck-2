import type { FastifyInstance } from 'fastify';
import { Pool } from 'pg';
import { buildApp } from '../../src/app';
import { loadConfig } from '../../src/config/env';
import { appUrl, TEST_DB } from '../db/helpers';
import { MemoryMailTransport } from '../support/memory-mail';

describe('Swagger UI and OpenAPI 3.1 documentation', () => {
  let pool: Pool;
  let app: FastifyInstance;

  beforeAll(async () => {
    pool = new Pool({ connectionString: appUrl(TEST_DB) });
    const config = loadConfig({
      NODE_ENV: 'test',
      APP_DATABASE_URL: appUrl(TEST_DB),
      JWT_SECRET: 'swagger-test-jwt-secret-minimum-32-characters',
      MAIL_TRANSPORT: 'console',
      PASSWORD_RESET_URL_BASE: 'https://app.example.com/reset-password',
      ALERT_SWEEP_INTERVAL_SECONDS: '0',
    });
    app = await buildApp({ config, pool, mail: new MemoryMailTransport() });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  test('GET /api/docs/openapi.json returns valid OpenAPI 3.1 spec covering all six risk modules', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/docs/openapi.json' });
    expect(res.statusCode).toBe(200);
    const doc = res.json() as {
      openapi: string;
      components: { securitySchemes: Record<string, unknown> };
      paths: Record<string, unknown>;
    };
    expect(doc.openapi).toBe('3.1.0');
    expect(doc.components.securitySchemes.bearerAuth).toBeDefined();

    const expectedPaths = [
      '/health',
      '/ready',
      '/api/v1/auth/register',
      '/api/v1/auth/login',
      '/api/v1/auth/refresh',
      '/api/v1/auth/logout',
      '/api/v1/auth/password/forgot',
      '/api/v1/auth/password/reset',
      '/api/v1/me',
      '/api/v1/accounts',
      '/api/v1/instruments',
      '/api/v1/accounts/{id}/trades',
      '/api/v1/accounts/{id}/risk/dashboard',
      '/api/v1/accounts/{id}/risk/analysis',
      '/api/v1/accounts/{id}/risk/settings',
      '/api/v1/accounts/{id}/risk/trades',
      '/api/v1/accounts/{id}/risk/position-size',
      '/api/v1/accounts/{id}/risk/alerts',
      '/api/v1/accounts/{id}/risk/guidelines',
      '/api/v1/accounts/{id}/risk/validate-trade',
    ];
    for (const p of expectedPaths) {
      expect(doc.paths[p]).toBeDefined();
    }
  });

  test('GET /api/docs serves Swagger UI HTML referencing /api/docs/openapi.json', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/docs' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
    expect(res.body).toContain('swagger-ui');
    expect(res.body).toContain('/api/docs/openapi.json');
  });
});
