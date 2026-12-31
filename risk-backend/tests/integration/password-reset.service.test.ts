import { Pool } from 'pg';
import { InvalidResetTokenError, ValidationError } from '../../src/common/errors';
import { generateToken, hashToken } from '../../src/common/tokens';
import { verifyPassword } from '../../src/modules/auth/password';
import { PasswordResetService } from '../../src/modules/auth/password-reset.service';
import {
  addRefreshToken, admin, createUserWithPassword, NEW_PASSWORD, OLD_PASSWORD, runtimePool, uniqueEmail,
} from '../support/fixtures';
import { MemoryMailTransport, tokenFrom } from '../support/memory-mail';

let pool: Pool;
beforeAll(() => { pool = runtimePool(); });
afterAll(async () => { await pool.end(); });

function build(maxPerHour = 3) {
  const mail = new MemoryMailTransport();
  const logs: string[] = [];
  const record = (level: string) => (obj: unknown, msg?: string) => { logs.push(JSON.stringify({ level, obj, msg })); };
  const logger = { info: record('info'), warn: record('warn'), error: record('error') } as any;
  const service = new PasswordResetService({
    pool, mail, logger,
    settings: { ttlMinutes: 30, maxPerHour, resetUrlBase: 'https://app.tradersjourney.test/reset-password' },
  });
  return { service, mail, logs };
}

async function requestAndGetToken(service: PasswordResetService, mail: MemoryMailTransport, email: string): Promise<string> {
  const before = mail.sent.length;
  const { delivery } = await service.requestReset(email, '203.0.113.9');
  await delivery;
  expect(mail.sent.length).toBe(before + 1);
  return tokenFrom(mail.last);
}

const tokenRows = (userId: string) =>
  admin('SELECT * FROM password_reset_tokens WHERE user_id=$1 ORDER BY created_at, id', [userId]);

describe('requesting a reset', () => {
  it('stores only a hash, expires in 30 minutes, and emails the link to the account', async () => {
    const { service, mail } = build();
    const user = await createUserWithPassword();
    const token = await requestAndGetToken(service, mail, user.email);

    expect(mail.last.to).toBe(user.email);
    expect(mail.last.text).toContain(`https://app.tradersjourney.test/reset-password#token=${token}`);

    const rows = await tokenRows(user.id);
    expect(rows).toHaveLength(1);
    expect(rows[0].token_hash).toBe(hashToken(token));
    expect(rows[0].used_at).toBeNull();
    expect(String(rows[0].requested_ip)).toBe('203.0.113.9');
    const [{ seconds }] = await admin('SELECT extract(epoch FROM expires_at - created_at)::int AS seconds FROM password_reset_tokens WHERE id=$1', [rows[0].id]);
    expect(seconds).toBe(30 * 60);
    // the plaintext token is not stored anywhere in the row
    const [{ dump }] = await admin('SELECT t::text AS dump FROM password_reset_tokens t WHERE id=$1', [rows[0].id]);
    expect(dump).not.toContain(token);
  });

  it('treats email case and surrounding spaces as the same account', async () => {
    const { service, mail } = build();
    const user = await createUserWithPassword();
    await requestAndGetToken(service, mail, `  ${user.email.toUpperCase()} `);
  });

  it('does nothing visible for an unknown email: no token, no email, same return shape', async () => {
    const { service, mail } = build();
    const known = await createUserWithPassword();
    const a = await service.requestReset(uniqueEmail());
    const b = await service.requestReset(known.email);
    await Promise.all([a.delivery, b.delivery]);
    expect(Object.keys(a)).toEqual(Object.keys(b));
    expect(mail.sent).toHaveLength(1); // only the real account
    expect(mail.last.to).toBe(known.email);
  });

  it('a newer request invalidates the older token', async () => {
    const { service, mail } = build();
    const user = await createUserWithPassword();
    const first = await requestAndGetToken(service, mail, user.email);
    const second = await requestAndGetToken(service, mail, user.email);
    await expect(service.resetPassword(first, NEW_PASSWORD)).rejects.toBeInstanceOf(InvalidResetTokenError);
    await service.resetPassword(second, NEW_PASSWORD);
  });

  it('limits requests per account per hour without telling the caller', async () => {
    const { service, mail, logs } = build(3);
    const user = await createUserWithPassword();
    for (let i = 0; i < 3; i++) await requestAndGetToken(service, mail, user.email);
    const fourth = await service.requestReset(user.email);
    await fourth.delivery;
    expect(mail.sent).toHaveLength(3);
    expect(await tokenRows(user.id)).toHaveLength(3);
    expect(logs.some((l) => l.includes('hourly limit'))).toBe(true);
  });

  it('records no client IP when none or an invalid one is supplied', async () => {
    const { service, mail } = build();
    const user = await createUserWithPassword();
    await (await service.requestReset(user.email, 'not-an-ip')).delivery;
    expect(mail.sent).toHaveLength(1);
    expect((await tokenRows(user.id))[0].requested_ip).toBeNull();
  });
});

describe('completing a reset', () => {
  it('sets the new password, clears lockout, revokes sessions, invalidates other tokens, sends a notice', async () => {
    const { service, mail } = build();
    const user = await createUserWithPassword();
    await admin("UPDATE users SET failed_login_attempts = 5, locked_until = now() + interval '15 minutes' WHERE id=$1", [user.id]);
    const s1 = await addRefreshToken(user.id);
    const s2 = await addRefreshToken(user.id);
    const token = await requestAndGetToken(service, mail, user.email);
    // an unrelated unused token for the same user must also die
    await admin("INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES ($1,$2, now() + interval '10 minutes')", [user.id, hashToken(generateToken())]);

    const { delivery } = await service.resetPassword(token, NEW_PASSWORD);
    await delivery;

    const [u] = await admin('SELECT password_hash, failed_login_attempts, locked_until, password_changed_at, created_at FROM users WHERE id=$1', [user.id]);
    expect(await verifyPassword(u.password_hash, NEW_PASSWORD)).toBe(true);
    expect(await verifyPassword(u.password_hash, OLD_PASSWORD)).toBe(false);
    expect(u.failed_login_attempts).toBe(0);
    expect(u.locked_until).toBeNull();
    expect(u.password_changed_at.getTime()).toBeGreaterThan(u.created_at.getTime());

    const sessions = await admin('SELECT id, revoked_at FROM refresh_tokens WHERE user_id=$1', [user.id]);
    expect(sessions.map((s) => s.id).sort()).toEqual([s1, s2].sort());
    for (const s of sessions) expect(s.revoked_at).not.toBeNull();

    for (const r of await tokenRows(user.id)) expect(r.used_at).not.toBeNull();
    expect(mail.last.subject).toMatch(/password was changed/);
    expect(mail.last.text).not.toMatch(/https?:\/\//);
  });

  it('can be used only once', async () => {
    const { service, mail } = build();
    const user = await createUserWithPassword();
    const token = await requestAndGetToken(service, mail, user.email);
    await service.resetPassword(token, NEW_PASSWORD);
    await expect(service.resetPassword(token, 'Another-Passw0rd-2')).rejects.toBeInstanceOf(InvalidResetTokenError);
  });

  it('refuses an expired token', async () => {
    const { service, mail } = build();
    const user = await createUserWithPassword();
    const token = await requestAndGetToken(service, mail, user.email);
    await admin("UPDATE password_reset_tokens SET created_at = now() - interval '2 hours', expires_at = now() - interval '1 hour' WHERE token_hash=$1", [hashToken(token)]);
    await expect(service.resetPassword(token, NEW_PASSWORD)).rejects.toBeInstanceOf(InvalidResetTokenError);
    const [u] = await admin('SELECT password_hash FROM users WHERE id=$1', [user.id]);
    expect(await verifyPassword(u.password_hash, OLD_PASSWORD)).toBe(true);
  });

  it('returns the identical error for unknown, malformed, used and expired tokens', async () => {
    const { service } = build();
    const results = await Promise.all(
      [generateToken(), 'short', '', 'x'.repeat(43) + '!'].map((t) => service.resetPassword(t, NEW_PASSWORD).catch((e) => e)),
    );
    for (const e of results) {
      expect(e).toBeInstanceOf(InvalidResetTokenError);
      expect(e.message).toBe(results[0].message);
      expect(e.code).toBe('INVALID_RESET_TOKEN');
    }
  });

  it('rejects a weak password without consuming the token', async () => {
    const { service, mail } = build();
    const user = await createUserWithPassword();
    const token = await requestAndGetToken(service, mail, user.email);
    const err = await service.resetPassword(token, 'short1').catch((e) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect(err.details[0]).toMatchObject({ field: 'newPassword' });
    expect((await tokenRows(user.id))[0].used_at).toBeNull();
    await service.resetPassword(token, NEW_PASSWORD); // still usable
  });

  it('rejects a password that contains the account email without consuming the token', async () => {
    const { service, mail } = build();
    const user = await createUserWithPassword();
    const token = await requestAndGetToken(service, mail, user.email);
    const err = await service.resetPassword(token, `${user.email}-Xy9`).catch((e) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect(err.details[0].message).toMatch(/email/);
    expect((await tokenRows(user.id))[0].used_at).toBeNull();
    await service.resetPassword(token, NEW_PASSWORD);
  });

  it('lets exactly one of two simultaneous attempts win', async () => {
    const { service, mail } = build();
    const user = await createUserWithPassword();
    const token = await requestAndGetToken(service, mail, user.email);
    const results = await Promise.allSettled([
      service.resetPassword(token, 'Winner-Candidate-One-1'),
      service.resetPassword(token, 'Winner-Candidate-Two-2'),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const loser = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect(loser.reason).toBeInstanceOf(InvalidResetTokenError);
    const [u] = await admin('SELECT password_hash FROM users WHERE id=$1', [user.id]);
    const one = await verifyPassword(u.password_hash, 'Winner-Candidate-One-1');
    const two = await verifyPassword(u.password_hash, 'Winner-Candidate-Two-2');
    expect([one, two].filter(Boolean)).toHaveLength(1);
  });

  it('only affects the owner of the token', async () => {
    const { service, mail } = build();
    const a = await createUserWithPassword();
    const b = await createUserWithPassword();
    const sessionB = await addRefreshToken(b.id);
    const token = await requestAndGetToken(service, mail, a.email);
    await service.resetPassword(token, NEW_PASSWORD);
    const [ub] = await admin('SELECT password_hash FROM users WHERE id=$1', [b.id]);
    expect(await verifyPassword(ub.password_hash, OLD_PASSWORD)).toBe(true);
    const [sb] = await admin('SELECT revoked_at FROM refresh_tokens WHERE id=$1', [sessionB]);
    expect(sb.revoked_at).toBeNull();
  });
});

describe('email delivery problems and logging', () => {
  it('a mail outage never fails the request, and the failure is logged without the token', async () => {
    const { service, mail, logs } = build();
    const user = await createUserWithPassword();
    // A chatty provider that echoes the whole message (including the link) in its error.
    mail.failWith = (m) => Object.assign(new Error(`rejected: ${m.text}`), { code: 'EENVELOPE' });
    const { delivery } = await service.requestReset(user.email);
    await expect(delivery).resolves.toBeUndefined();
    expect(await tokenRows(user.id)).toHaveLength(1); // token exists; user can request again
    const failure = logs.find((l) => l.includes('email failed'))!;
    expect(failure).toContain('EENVELOPE');
    expect(failure).toContain('[REDACTED]');
    expect(failure).not.toMatch(/token=[A-Za-z0-9_-]{43}/);
  });

  it('no log line from request or completion contains a token, a hash or a password', async () => {
    const { service, mail, logs } = build();
    const user = await createUserWithPassword();
    const token = await requestAndGetToken(service, mail, user.email);
    await (await service.resetPassword(token, NEW_PASSWORD)).delivery;
    mail.failWith = new Error('down');
    await (await service.requestReset(user.email)).delivery;
    const all = logs.join('\n');
    expect(all.length).toBeGreaterThan(0);
    for (const secret of [token, hashToken(token), NEW_PASSWORD, OLD_PASSWORD]) expect(all).not.toContain(secret);
    expect(all).not.toContain(user.email);
  });
});
