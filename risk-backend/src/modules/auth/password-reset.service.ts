import { isIP } from 'net';
import type { FastifyBaseLogger } from 'fastify';
import type { Pool } from 'pg';
import { InvalidResetTokenError, ValidationError } from '../../common/errors';
import { generateToken, hashToken, isWellFormedToken } from '../../common/tokens';
import { withAuthContext } from '../../db/pool';
import { MailMessage, MailTransport } from '../mail/mail-transport';
import { buildPasswordChangedEmail, buildPasswordResetEmail } from '../mail/templates';
import { checkPasswordPolicy, hashPassword } from './password';

export type Logger = Pick<FastifyBaseLogger, 'info' | 'warn' | 'error'>;

export interface PasswordResetSettings {
  ttlMinutes: number;
  maxPerHour: number;
  resetUrlBase: string;
}

export interface PasswordResetDeps {
  pool: Pool;
  mail: MailTransport;
  logger: Logger;
  settings: PasswordResetSettings;
}

export class PasswordResetService {
  constructor(private readonly deps: PasswordResetDeps) {}

  /**
   * Starts a reset. The outcome is identical whether or not the email belongs to
   * an account (no account enumeration). The email is sent in the background:
   * `delivery` never rejects and callers must not await it before responding,
   * otherwise response time would reveal whether the account exists.
   */
  async requestReset(rawEmail: string, requestedIp?: string): Promise<{ delivery: Promise<void> }> {
    const email = rawEmail.trim().toLowerCase();
    const { pool, settings, logger } = this.deps;
    // Generated for unknown emails too, so both paths do the same cryptographic work.
    const token = generateToken();
    const tokenHash = hashToken(token);
    const ip = requestedIp && isIP(requestedIp) ? requestedIp : null;

    const issued = await withAuthContext(pool, async (c) => {
      const user = await c.query('SELECT id FROM users WHERE email = $1', [email]);
      if (user.rowCount === 0) return null;
      const userId: string = user.rows[0].id;

      // Per-account cap protects the mailbox owner from being flooded.
      const recent = await c.query(
        "SELECT count(*)::int AS n FROM password_reset_tokens WHERE user_id = $1 AND created_at > now() - interval '1 hour'",
        [userId],
      );
      if (recent.rows[0].n >= settings.maxPerHour) {
        logger.warn({ userId }, 'password reset skipped: hourly limit reached for account');
        return null;
      }

      // A newer request invalidates every older, still-usable token.
      await c.query(
        'UPDATE password_reset_tokens SET used_at = now() WHERE user_id = $1 AND used_at IS NULL AND expires_at > now()',
        [userId],
      );
      await c.query(
        `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at, requested_ip)
         VALUES ($1, $2, now() + make_interval(mins => $3), $4)`,
        [userId, tokenHash, settings.ttlMinutes, ip],
      );
      return { userId };
    });

    if (!issued) return { delivery: Promise.resolve() };

    const message = buildPasswordResetEmail({
      to: email,
      resetUrlBase: settings.resetUrlBase,
      token,
      ttlMinutes: settings.ttlMinutes,
    });
    return { delivery: this.deliver(message, issued.userId, 'password reset', token) };
  }

  /**
   * Completes a reset. Fails with the same generic error for malformed, unknown,
   * expired and already-used tokens. On success: password replaced, lockout
   * cleared, every refresh token revoked, every other reset token invalidated.
   */
  async resetPassword(token: string, newPassword: string): Promise<{ delivery: Promise<void> }> {
    const { pool, logger } = this.deps;

    const basic = checkPasswordPolicy(newPassword);
    if (basic.length > 0) throw new ValidationError(basic.map((message) => ({ field: 'newPassword', message })));
    if (!isWellFormedToken(token)) throw new InvalidResetTokenError();

    // Hash before opening the transaction so no row lock is held during the expensive work.
    const newHash = await hashPassword(newPassword);
    const tokenHash = hashToken(token);

    const done = await withAuthContext(pool, async (c) => {
      // FOR UPDATE serialises concurrent use of the same token: the loser re-checks
      // `used_at IS NULL` after the winner commits and finds nothing.
      const found = await c.query(
        `SELECT id, user_id FROM password_reset_tokens
          WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()
          FOR UPDATE`,
        [tokenHash],
      );
      if (found.rowCount === 0) throw new InvalidResetTokenError();
      const { id: tokenId, user_id: userId } = found.rows[0];

      const emailRow = await c.query('SELECT email FROM users WHERE id = $1', [userId]);
      const email: string = emailRow.rows[0].email;
      const withEmail = checkPasswordPolicy(newPassword, email);
      if (withEmail.length > 0) {
        // Thrown inside the transaction: it rolls back, so the token is NOT consumed.
        throw new ValidationError(withEmail.map((message) => ({ field: 'newPassword', message })));
      }

      await c.query('UPDATE password_reset_tokens SET used_at = now() WHERE id = $1', [tokenId]);
      await c.query(
        `UPDATE users
            SET password_hash = $2, password_changed_at = now(),
                failed_login_attempts = 0, locked_until = NULL
          WHERE id = $1`,
        [userId, newHash],
      );
      await c.query('UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [userId]);
      await c.query(
        'UPDATE password_reset_tokens SET used_at = now() WHERE user_id = $1 AND used_at IS NULL',
        [userId],
      );
      return { userId, email };
    });

    logger.info({ userId: done.userId }, 'password reset completed');
    const notice = buildPasswordChangedEmail({ to: done.email });
    return { delivery: this.deliver(notice, done.userId, 'password changed notice', token) };
  }

  /** Never rejects and never logs the token (even if a provider echoes it in an error). */
  private async deliver(message: MailMessage, userId: string, kind: string, secret: string): Promise<void> {
    try {
      await this.deps.mail.send(message);
      this.deps.logger.info({ userId }, `${kind} email sent`);
    } catch (err) {
      const e = err as { name?: string; code?: string; message?: string };
      this.deps.logger.error(
        { userId, errorName: e.name, errorCode: e.code, errorMessage: (e.message ?? '').split(secret).join('[REDACTED]') },
        `${kind} email failed`,
      );
    }
  }
}
