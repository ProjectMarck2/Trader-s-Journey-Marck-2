import type { FastifyPluginAsync } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { ValidationError } from '../../common/errors';
import { parseWithSchema } from '../../common/validation';
import { withUserContext } from '../../db/pool';
import type { createAuthHook } from '../../plugins/auth';

const patchPrefsSchema = z
  .object({
    accent_theme: z.enum(['red', 'green', 'grey']).optional(),
    display_currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).optional(),
    timezone: z.string().trim().min(1).max(100).optional(),
    app_lock_enabled: z.boolean().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'At least one preference must be provided' });

interface PrefsRow {
  accent_theme: 'red' | 'green' | 'grey';
  display_currency: string;
  timezone: string;
  app_lock_enabled: boolean;
  updated_at: Date;
}

function mapPrefs(r: PrefsRow) {
  return {
    accent_theme: r.accent_theme,
    display_currency: r.display_currency,
    timezone: r.timezone,
    app_lock_enabled: r.app_lock_enabled,
    updated_at: r.updated_at.toISOString(),
  };
}

export interface AppPreferencesRoutesOptions {
  pool: Pool;
  authenticate: ReturnType<typeof createAuthHook>;
}

export const appPreferencesRoutes: FastifyPluginAsync<AppPreferencesRoutesOptions> = async (app, opts) => {
  app.addHook('preHandler', opts.authenticate);

  app.get('/', async (request) => {
    const row = await withUserContext(opts.pool, request.userId, async (c) => {
      await c.query(
        `INSERT INTO user_app_preferences (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING`,
        [request.userId],
      );
      const res = await c.query<PrefsRow>(
        `SELECT accent_theme, display_currency, timezone, app_lock_enabled, updated_at
           FROM user_app_preferences WHERE user_id = $1`,
        [request.userId],
      );
      return res.rows[0];
    });
    return mapPrefs(row);
  });

  app.patch('/', async (request) => {
    const body = parseWithSchema(patchPrefsSchema, request.body);
    const row = await withUserContext(opts.pool, request.userId, async (c) => {
      await c.query(
        `INSERT INTO user_app_preferences (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING`,
        [request.userId],
      );
      try {
        const res = await c.query<PrefsRow>(
          `UPDATE user_app_preferences
              SET accent_theme = COALESCE($2, accent_theme),
                  display_currency = COALESCE($3, display_currency),
                  timezone = COALESCE($4, timezone),
                  app_lock_enabled = COALESCE($5, app_lock_enabled)
            WHERE user_id = $1
            RETURNING accent_theme, display_currency, timezone, app_lock_enabled, updated_at`,
          [
            request.userId,
            body.accent_theme ?? null,
            body.display_currency ?? null,
            body.timezone ?? null,
            body.app_lock_enabled ?? null,
          ],
        );
        return res.rows[0];
      } catch (err) {
        const pgErr = err as { code?: string; message?: string };
        if (pgErr.code === '23514' && pgErr.message?.includes('invalid timezone')) {
          throw new ValidationError([{ field: 'timezone', message: 'Invalid IANA timezone' }]);
        }
        throw err;
      }
    });
    return mapPrefs(row);
  });
};
