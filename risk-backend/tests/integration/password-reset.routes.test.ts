import { FastifyInstance } from 'fastify';
import { Pool } from 'pg';
import { Writable } from 'stream';
import { buildApp } from '../../src/app';
import { hashToken } from '../../src/common/tokens';
import { verifyPassword } from '../../src/modules/auth/password';
import {
  addRefreshToken, admin, createUserWithPassword, NEW_PASSWORD, OLD_PASSWORD, runtimePool, testConfig, uniqueEmail,
} from '../support/fixtures';
import { eventually, MemoryMailTransport, tokenFrom } from '../support/memory-mail';

let pool: Pool;
beforeAll(() => { pool = runtimePool(); });
afterAll(async () => { await pool.end(); });

async function makeApp(overrides: Record<string, string> = {}) {
  const mail = new MemoryMailTransport();
  const lines: string[] = [];
  const logStream = new Writable({ write(chunk, _e, cb) { lines.push(chunk.toString()); cb(); } });
  const app = await buildApp({ config: testConfig({ LOG_LEVEL: 'info', ...overrides }), pool, mail, logStream });
  await app.ready();
  return { app, mail, lines };
}

const post = (app: FastifyInstance, url: string, payload: unknown, headers: Record<string, string> = {}) =>
  app.inject({ method: 'POST', url, payload: payload as object, headers });

const FORGOT = '/api/v1/auth/password/forgot';
const RESET = '/api/v1/auth/password/reset';

describe('POST /api/v1/auth/password/forgot', () => {
  it('answers 202 with the same body for known and unknown emails', async () => {
    const { app, mail } = await makeApp();
    const user = await createUserWithPassword();
    const known = await post(app, FORGOT, { email: user.email });
    const unknown = await post(app, FORGOT, { email: uniqueEmail() });
    expect(known.statusCode).toBe(202);
    expect(unknown.statusCode).toBe(202);
    expect(known.json()).toEqual(unknown.json());
    await eventually(() => mail.sent.length === 1);
    expect(mail.last.to).toBe(user.email);
    expect(known.body).not.toMatch(/token/i);
    await app.close();
  });

  it('normalises the email (case and spaces)', async () => {
    const { app, mail } = await makeApp();
    const user = await createUserWithPassword();
    const res = await post(app, FORGOT, { email: `  ${user.email.toUpperCase()}  ` });
    expect(res.statusCode).toBe(202);
    await eventually(() => mail.sent.length === 1);
    await app.close();
  });

  it('rejects malformed input with the standard error envelope', async () => {
    const { app } = await makeApp();
    for (const body of [{}, { email: 'nope' }, { email: 42 }, { email: 'a@b' }, { email: `${'a'.repeat(250)}@x.dev` }]) {
      const res = await post(app, FORGOT, body);
      expect(res.statusCode).toBe(400);
      const e = res.json().error;
      expect(e.code).toBe('VALIDATION_ERROR');
      expect(e.requestId).toBeTruthy();
      expect(Array.isArray(e.details)).toBe(true);
    }
    await app.close();
  });

  it('rejects non-JSON bodies and oversized bodies', async () => {
    const { app } = await makeApp();
    const xml = await app.inject({ method: 'POST', url: FORGOT, payload: '<email>a@b.dev</email>', headers: { 'content-type': 'application/xml' } });
    expect(xml.statusCode).toBe(415);
    expect(xml.json().error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
    const text = await app.inject({ method: 'POST', url: FORGOT, payload: 'email=a@b.dev', headers: { 'content-type': 'text/plain' } });
    expect(text.statusCode).toBe(400); // accepted as a string, rejected by validation
    expect(text.json().error.code).toBe('VALIDATION_ERROR');
    const big = await post(app, FORGOT, { email: 'a@b.dev', pad: 'x'.repeat(20_000) });
    expect(big.statusCode).toBe(413);
    expect(big.json().error.code).toBe('PAYLOAD_TOO_LARGE');
    await app.close();
  });
});

describe('POST /api/v1/auth/password/reset', () => {
  it('completes the full flow: forgot -> email -> reset -> old password dead, token dead', async () => {
    const { app, mail } = await makeApp();
    const user = await createUserWithPassword();
    const session = await addRefreshToken(user.id);
    await post(app, FORGOT, { email: user.email });
    await eventually(() => mail.sent.length === 1);
    const token = tokenFrom(mail.last);

    const ok = await post(app, RESET, { token, newPassword: NEW_PASSWORD });
    expect(ok.statusCode).toBe(200);
    expect(ok.body).not.toContain(token);

    const [u] = await admin('SELECT password_hash FROM users WHERE id=$1', [user.id]);
    expect(await verifyPassword(u.password_hash, NEW_PASSWORD)).toBe(true);
    expect(await verifyPassword(u.password_hash, OLD_PASSWORD)).toBe(false);
    const [s] = await admin('SELECT revoked_at FROM refresh_tokens WHERE id=$1', [session]);
    expect(s.revoked_at).not.toBeNull();
    await eventually(() => mail.sent.length === 2);
    expect(mail.last.subject).toMatch(/password was changed/);

    const again = await post(app, RESET, { token, newPassword: 'Yet-Another-Passw0rd' });
    expect(again.statusCode).toBe(400);
    expect(again.json().error.code).toBe('INVALID_RESET_TOKEN');
    await app.close();
  });

  it('gives the same 400 for unknown, malformed and expired tokens', async () => {
    const { app, mail } = await makeApp();
    const user = await createUserWithPassword();
    await post(app, FORGOT, { email: user.email });
    await eventually(() => mail.sent.length === 1);
    const expired = tokenFrom(mail.last);
    await admin("UPDATE password_reset_tokens SET created_at = now() - interval '2 hours', expires_at = now() - interval '1 hour' WHERE token_hash=$1", [hashToken(expired)]);

    const bodies = [];
    for (const token of [expired, 'A'.repeat(43), 'garbage']) {
      const res = await post(app, RESET, { token, newPassword: NEW_PASSWORD });
      expect(res.statusCode).toBe(400);
      const { code, message } = res.json().error;
      bodies.push(`${code}|${message}`);
    }
    expect(new Set(bodies).size).toBe(1);
    expect(bodies[0]).toMatch(/^INVALID_RESET_TOKEN\|/);
    await app.close();
  });

  it('returns field-level details for a weak password and keeps the token usable', async () => {
    const { app, mail } = await makeApp();
    const user = await createUserWithPassword();
    await post(app, FORGOT, { email: user.email });
    await eventually(() => mail.sent.length === 1);
    const token = tokenFrom(mail.last);
    const weak = await post(app, RESET, { token, newPassword: 'short' });
    expect(weak.statusCode).toBe(400);
    expect(weak.json().error.code).toBe('VALIDATION_ERROR');
    expect(weak.json().error.details[0]).toMatchObject({ field: 'newPassword' });
    expect((await post(app, RESET, { token, newPassword: NEW_PASSWORD })).statusCode).toBe(200);
    await app.close();
  });

  it('validates the body shape', async () => {
    const { app } = await makeApp();
    for (const body of [{}, { token: 'x' }, { newPassword: NEW_PASSWORD }, { token: 5, newPassword: NEW_PASSWORD }]) {
      expect((await post(app, RESET, body)).statusCode).toBe(400);
    }
    await app.close();
  });
});

describe('abuse protection', () => {
  it('rate-limits both routes per IP with a 429 envelope and Retry-After', async () => {
    const { app } = await makeApp({ AUTH_RATE_LIMIT_PER_MINUTE: '3' });
    const codes: number[] = [];
    for (let i = 0; i < 5; i++) codes.push((await post(app, FORGOT, { email: uniqueEmail() })).statusCode);
    expect(codes).toEqual([202, 202, 202, 429, 429]);
    const limited = await post(app, FORGOT, { email: uniqueEmail() });
    expect(limited.json().error.code).toBe('RATE_LIMITED');
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
    // the reset route has its own counter
    expect((await post(app, RESET, { token: 'x', newPassword: NEW_PASSWORD })).statusCode).toBe(400);
    await app.close();
  });

  it('counts separate client IPs separately when behind a trusted proxy', async () => {
    const { app } = await makeApp({ AUTH_RATE_LIMIT_PER_MINUTE: '1', TRUST_PROXY: 'true' });
    const a = { 'x-forwarded-for': '198.51.100.1' };
    const b = { 'x-forwarded-for': '198.51.100.2' };
    expect((await post(app, FORGOT, { email: uniqueEmail() }, a)).statusCode).toBe(202);
    expect((await post(app, FORGOT, { email: uniqueEmail() }, a)).statusCode).toBe(429);
    expect((await post(app, FORGOT, { email: uniqueEmail() }, b)).statusCode).toBe(202);
    await app.close();
  });

  it('sets security headers and answers unknown routes with the envelope', async () => {
    const { app } = await makeApp();
    const health = await app.inject({ method: 'GET', url: '/health' });
    expect(health.json()).toEqual({ status: 'ok' });
    expect(health.headers['x-content-type-options']).toBe('nosniff');
    const missing = await app.inject({ method: 'GET', url: '/nope' });
    expect(missing.statusCode).toBe(404);
    expect(missing.json().error.code).toBe('NOT_FOUND');
    await app.close();
  });
});

describe('logging', () => {
  it('never writes tokens, passwords or query strings to the application log', async () => {
    const { app, mail, lines } = await makeApp();
    const user = await createUserWithPassword();
    await post(app, FORGOT, { email: user.email });
    await eventually(() => mail.sent.length === 1);
    const token = tokenFrom(mail.last);
    await post(app, `${RESET}?token=${token}&debug=QUERYSECRET`, { token, newPassword: NEW_PASSWORD });
    await post(app, RESET, { token: 'B'.repeat(43), newPassword: 'Leaked-Passw0rd-9' });
    await app.close();

    const log = lines.join('');
    expect(log.length).toBeGreaterThan(0);
    for (const secret of [token, hashToken(token), NEW_PASSWORD, 'Leaked-Passw0rd-9', 'QUERYSECRET', user.email]) {
      expect(log).not.toContain(secret);
    }
    expect(log).toContain('/api/v1/auth/password/reset'); // path is still logged
  });
});
