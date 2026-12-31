import { Client, Pool } from 'pg';
import { AppConfig, loadConfig } from '../../src/config/env';
import { hashPassword } from '../../src/modules/auth/password';
import { ADMIN_URL, appUrl, TEST_DB, urlFor } from '../db/helpers';

export const OLD_PASSWORD = 'Old-Password-12345';
export const NEW_PASSWORD = 'Brand-New-Passw0rd!';

let n = 0;
export const uniqueEmail = () => `reset_${Date.now().toString(36)}_${n++}_${Math.random().toString(36).slice(2, 7)}@test.dev`;

export function testConfig(overrides: Record<string, string> = {}): AppConfig {
  return loadConfig({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    APP_DATABASE_URL: appUrl(TEST_DB),
    MAIL_TRANSPORT: 'console',
    PASSWORD_RESET_URL_BASE: 'https://app.tradersjourney.test/reset-password',
    PASSWORD_RESET_TTL_MINUTES: '30',
    PASSWORD_RESET_MAX_PER_HOUR: '3',
    AUTH_RATE_LIMIT_PER_MINUTE: '1000',
    ...overrides,
  });
}

/** Pool that logs in as the restricted runtime role, exactly like production. */
export function runtimePool(): Pool {
  return new Pool({ connectionString: appUrl(TEST_DB), max: 5 });
}

/** Runs a statement as the database owner (test setup / inspection only). Data is committed. */
export async function admin<T = any>(sql: string, params: unknown[] = []): Promise<T[]> {
  const c = new Client({ connectionString: urlFor(TEST_DB) });
  await c.connect();
  try {
    return (await c.query(sql, params)).rows;
  } finally {
    await c.end();
  }
}

export async function createUserWithPassword(email = uniqueEmail(), password = OLD_PASSWORD): Promise<{ id: string; email: string }> {
  const hash = await hashPassword(password);
  const rows = await admin('INSERT INTO users (email, password_hash) VALUES ($1,$2) RETURNING id', [email, hash]);
  return { id: rows[0].id, email };
}

export async function addRefreshToken(userId: string): Promise<string> {
  const hash = [...Array(64)].map(() => Math.floor(Math.random() * 16).toString(16)).join('');
  const rows = await admin(
    "INSERT INTO refresh_tokens (user_id, family_id, token_hash, expires_at) VALUES ($1, gen_random_uuid(), $2, now() + interval '30 days') RETURNING id",
    [userId, hash],
  );
  return rows[0].id;
}

export { ADMIN_URL };
