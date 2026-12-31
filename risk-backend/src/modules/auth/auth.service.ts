import { randomUUID } from 'crypto';
import type { Pool } from 'pg';
import { ConflictError, NotFoundError, UnauthorizedError, ValidationError } from '../../common/errors';
import { generateToken, hashToken, isWellFormedToken } from '../../common/tokens';
import { withAuthContext, withUserContext } from '../../db/pool';
import { Hs256JwtService } from './jwt';
import { checkPasswordPolicy, hashPassword, verifyPassword } from './password';

export interface AuthSettings {
  refreshTokenTtlDays: number;
  maxFailedAttempts: number;
  lockoutMinutes: number;
}

export interface UserProfile {
  id: string;
  email: string;
  displayName: string | null;
  timezone: string;
  createdAt: string;
}

export interface AuthTokensResponse {
  accessToken: string;
  refreshToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
  user: UserProfile;
}

function mapUser(row: {
  id: string;
  email: string;
  display_name: string | null;
  timezone: string;
  created_at: Date | string;
}): UserProfile {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    timezone: row.timezone,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : new Date(row.created_at).toISOString(),
  };
}

export class AuthService {
  constructor(
    private readonly pool: Pool,
    private readonly jwt: Hs256JwtService,
    private readonly accessTokenTtlSeconds: number,
    private readonly settings: AuthSettings,
  ) {}

  async register(input: {
    email: string;
    password: string;
    displayName?: string;
    timezone?: string;
    userAgent?: string;
  }): Promise<AuthTokensResponse> {
    const email = input.email.trim().toLowerCase();
    const timezone = input.timezone ?? 'UTC';
    const policyIssues = checkPasswordPolicy(input.password, email);
    if (policyIssues.length > 0) {
      throw new ValidationError(policyIssues.map((message) => ({ field: 'password', message })));
    }

    const passwordHash = await hashPassword(input.password);
    const refreshToken = generateToken();
    const refreshHash = hashToken(refreshToken);
    const familyId = randomUUID();

    const user = await withAuthContext(this.pool, async (c) => {
      const existing = await c.query('SELECT 1 FROM users WHERE email = $1', [email]);
      if ((existing.rowCount ?? 0) > 0) {
        throw new ConflictError('An account with this email already exists');
      }

      try {
        const inserted = await c.query(
          `INSERT INTO users (email, password_hash, display_name, timezone)
           VALUES ($1, $2, $3, $4)
           RETURNING id, email, display_name, timezone, created_at`,
          [email, passwordHash, input.displayName ?? null, timezone],
        );
        const row = inserted.rows[0];
        await c.query(
          `INSERT INTO refresh_tokens (user_id, family_id, token_hash, expires_at, user_agent)
           VALUES ($1, $2, $3, now() + make_interval(days => $4), $5)`,
          [row.id, familyId, refreshHash, this.settings.refreshTokenTtlDays, input.userAgent?.slice(0, 512) ?? null],
        );
        return row;
      } catch (err) {
        const pgErr = err as { code?: string; message?: string };
        if (pgErr.code === '23505') throw new ConflictError('An account with this email already exists');
        if (pgErr.code === '23514' && pgErr.message?.includes('invalid timezone')) {
          throw new ValidationError([{ field: 'timezone', message: 'Invalid IANA timezone' }]);
        }
        throw err;
      }
    });

    return {
      accessToken: this.jwt.signAccessToken(user.id),
      refreshToken,
      tokenType: 'Bearer',
      expiresIn: this.accessTokenTtlSeconds,
      user: mapUser(user),
    };
  }

  async login(input: { email: string; password: string; userAgent?: string }): Promise<AuthTokensResponse> {
    const email = input.email.trim().toLowerCase();
    const invalidMsg = 'Invalid email or password';

    const lookup = await withAuthContext(this.pool, async (c) => {
      const res = await c.query(
        `SELECT id, email, password_hash, display_name, timezone, created_at,
                failed_login_attempts, locked_until,
                (locked_until IS NOT NULL AND locked_until > now()) AS is_locked
           FROM users WHERE email = $1`,
        [email],
      );
      return res.rows[0] ?? null;
    });

    if (!lookup) {
      // Perform dummy work so missing accounts are not dramatically faster.
      await hashPassword(input.password);
      throw new UnauthorizedError(invalidMsg);
    }

    if (lookup.is_locked) {
      throw new UnauthorizedError('Account temporarily locked due to repeated failed sign-in attempts');
    }

    const ok = await verifyPassword(lookup.password_hash, input.password);
    if (!ok) {
      await withAuthContext(this.pool, async (c) => {
        const nextAttempts = Number(lookup.failed_login_attempts) + 1;
        if (nextAttempts >= this.settings.maxFailedAttempts) {
          await c.query(
            `UPDATE users
                SET failed_login_attempts = $2,
                    locked_until = now() + make_interval(mins => $3)
              WHERE id = $1`,
            [lookup.id, nextAttempts, this.settings.lockoutMinutes],
          );
        } else {
          await c.query('UPDATE users SET failed_login_attempts = $2 WHERE id = $1', [lookup.id, nextAttempts]);
        }
      });
      throw new UnauthorizedError(invalidMsg);
    }

    const refreshToken = generateToken();
    const refreshHash = hashToken(refreshToken);
    const familyId = randomUUID();

    await withAuthContext(this.pool, async (c) => {
      await c.query(
        `UPDATE users
            SET failed_login_attempts = 0, locked_until = NULL, last_login_at = now()
          WHERE id = $1`,
        [lookup.id],
      );
      await c.query(
        `INSERT INTO refresh_tokens (user_id, family_id, token_hash, expires_at, user_agent)
         VALUES ($1, $2, $3, now() + make_interval(days => $4), $5)`,
        [lookup.id, familyId, refreshHash, this.settings.refreshTokenTtlDays, input.userAgent?.slice(0, 512) ?? null],
      );
    });

    return {
      accessToken: this.jwt.signAccessToken(lookup.id),
      refreshToken,
      tokenType: 'Bearer',
      expiresIn: this.accessTokenTtlSeconds,
      user: mapUser(lookup),
    };
  }

  async refresh(rawToken: string, userAgent?: string): Promise<AuthTokensResponse> {
    if (!isWellFormedToken(rawToken)) {
      throw new UnauthorizedError('Invalid refresh token');
    }
    const tokenHash = hashToken(rawToken);
    const newRefreshToken = generateToken();
    const newRefreshHash = hashToken(newRefreshToken);

    const result = await withAuthContext(this.pool, async (c) => {
      const found = await c.query(
        `SELECT id, user_id, family_id, revoked_at, replaced_by_id,
                (expires_at <= now()) AS is_expired
           FROM refresh_tokens
          WHERE token_hash = $1
          FOR UPDATE`,
        [tokenHash],
      );
      if ((found.rowCount ?? 0) === 0) {
        throw new UnauthorizedError('Invalid refresh token');
      }
      const row = found.rows[0];

      // Reuse detection: if an already-rotated/revoked token is replayed, revoke the entire family.
      if (row.revoked_at !== null || row.replaced_by_id !== null) {
        await c.query('UPDATE refresh_tokens SET revoked_at = now() WHERE family_id = $1 AND revoked_at IS NULL', [
          row.family_id,
        ]);
        throw new UnauthorizedError('Refresh token has been revoked');
      }
      if (row.is_expired) {
        await c.query('UPDATE refresh_tokens SET revoked_at = now() WHERE id = $1', [row.id]);
        throw new UnauthorizedError('Refresh token expired');
      }

      const inserted = await c.query(
        `INSERT INTO refresh_tokens (user_id, family_id, token_hash, expires_at, user_agent)
         VALUES ($1, $2, $3, now() + make_interval(days => $4), $5)
         RETURNING id`,
        [row.user_id, row.family_id, newRefreshHash, this.settings.refreshTokenTtlDays, userAgent?.slice(0, 512) ?? null],
      );
      await c.query('UPDATE refresh_tokens SET revoked_at = now(), replaced_by_id = $2 WHERE id = $1', [
        row.id,
        inserted.rows[0].id,
      ]);

      const userRes = await c.query(
        'SELECT id, email, display_name, timezone, created_at FROM users WHERE id = $1',
        [row.user_id],
      );
      return userRes.rows[0];
    });

    return {
      accessToken: this.jwt.signAccessToken(result.id),
      refreshToken: newRefreshToken,
      tokenType: 'Bearer',
      expiresIn: this.accessTokenTtlSeconds,
      user: mapUser(result),
    };
  }

  async logout(rawRefreshToken: string): Promise<void> {
    if (!isWellFormedToken(rawRefreshToken)) return;
    const tokenHash = hashToken(rawRefreshToken);
    await withAuthContext(this.pool, async (c) => {
      const found = await c.query('SELECT family_id FROM refresh_tokens WHERE token_hash = $1', [tokenHash]);
      if ((found.rowCount ?? 0) === 0) return;
      await c.query('UPDATE refresh_tokens SET revoked_at = now() WHERE family_id = $1 AND revoked_at IS NULL', [
        found.rows[0].family_id,
      ]);
    });
  }

  async getMe(userId: string): Promise<UserProfile> {
    return withUserContext(this.pool, userId, async (c) => {
      const res = await c.query(
        'SELECT id, email, display_name, timezone, created_at FROM users WHERE id = $1',
        [userId],
      );
      if ((res.rowCount ?? 0) === 0) throw new NotFoundError('User not found');
      return mapUser(res.rows[0]);
    });
  }

  async updateMe(userId: string, patch: { displayName?: string | null; timezone?: string }): Promise<UserProfile> {
    return withUserContext(this.pool, userId, async (c) => {
      try {
        const res = await c.query(
          `UPDATE users
              SET display_name = CASE WHEN $2::boolean THEN $3 ELSE display_name END,
                  timezone     = COALESCE($4, timezone)
            WHERE id = $1
            RETURNING id, email, display_name, timezone, created_at`,
          [userId, patch.displayName !== undefined, patch.displayName ?? null, patch.timezone ?? null],
        );
        if ((res.rowCount ?? 0) === 0) throw new NotFoundError('User not found');
        return mapUser(res.rows[0]);
      } catch (err) {
        const pgErr = err as { code?: string; message?: string };
        if (pgErr.code === '23514' && pgErr.message?.includes('invalid timezone')) {
          throw new ValidationError([{ field: 'timezone', message: 'Invalid IANA timezone' }]);
        }
        throw err;
      }
    });
  }
}
