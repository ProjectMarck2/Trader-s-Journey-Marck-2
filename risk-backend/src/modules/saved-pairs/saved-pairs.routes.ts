import type { FastifyPluginAsync } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { NotFoundError } from '../../common/errors';
import { parseUuidParam, parseWithSchema } from '../../common/validation';
import { withUserContext } from '../../db/pool';
import { DEFAULT_SAVED_PAIRS, normalizeAndClassifyPair } from '../../domain/pair-classifier';
import type { createAuthHook } from '../../plugins/auth';

const createSavedPairBody = z
  .object({
    symbol: z.string().trim().min(2).max(24),
  })
  .strict();

interface SavedPairRow {
  id: string;
  symbol: string;
  asset_class: string;
  display_icon_key: string;
  is_default: boolean;
  created_at: Date;
}

function mapPair(r: SavedPairRow) {
  return {
    id: r.id,
    symbol: r.symbol,
    asset_class: r.asset_class,
    display_icon_key: r.display_icon_key,
    is_default: r.is_default,
    created_at: r.created_at.toISOString(),
  };
}

export interface SavedPairsRoutesOptions {
  pool: Pool;
  authenticate: ReturnType<typeof createAuthHook>;
}

export const savedPairsRoutes: FastifyPluginAsync<SavedPairsRoutesOptions> = async (app, opts) => {
  app.addHook('preHandler', opts.authenticate);

  app.get('/saved', async (request) => {
    const rows = await withUserContext(opts.pool, request.userId, async (c) => {
      const existing = await c.query<SavedPairRow>(
        `SELECT id, symbol, asset_class, display_icon_key, is_default, created_at
           FROM user_saved_pairs
          WHERE user_id = $1
          ORDER BY is_default DESC, created_at ASC`,
        [request.userId],
      );
      if (existing.rows.length > 0) return existing.rows;

      for (const def of DEFAULT_SAVED_PAIRS) {
        await c.query(
          `INSERT INTO user_saved_pairs (user_id, symbol, asset_class, display_icon_key, is_default)
           VALUES ($1, $2, $3, $4, true)
           ON CONFLICT (user_id, symbol) DO NOTHING`,
          [request.userId, def.symbol, def.assetClass, def.displayIconKey],
        );
      }
      const seeded = await c.query<SavedPairRow>(
        `SELECT id, symbol, asset_class, display_icon_key, is_default, created_at
           FROM user_saved_pairs
          WHERE user_id = $1
          ORDER BY is_default DESC, created_at ASC`,
        [request.userId],
      );
      return seeded.rows;
    });
    return { items: rows.map(mapPair) };
  });

  app.post('/saved', async (request, reply) => {
    const body = parseWithSchema(createSavedPairBody, request.body);
    const info = normalizeAndClassifyPair(body.symbol);

    const row = await withUserContext(opts.pool, request.userId, async (c) => {
      const res = await c.query<SavedPairRow>(
        `INSERT INTO user_saved_pairs (user_id, symbol, asset_class, display_icon_key, is_default)
         VALUES ($1, $2, $3, $4, false)
         ON CONFLICT (user_id, symbol)
         DO UPDATE SET asset_class = EXCLUDED.asset_class, display_icon_key = EXCLUDED.display_icon_key
         RETURNING id, symbol, asset_class, display_icon_key, is_default, created_at`,
        [request.userId, info.symbol, info.assetClass, info.displayIconKey],
      );
      return res.rows[0];
    });
    return reply.status(201).send(mapPair(row));
  });

  app.delete('/saved/:id', async (request, reply) => {
    const id = parseUuidParam((request.params as { id: string }).id);
    const deleted = await withUserContext(opts.pool, request.userId, async (c) => {
      const res = await c.query('DELETE FROM user_saved_pairs WHERE user_id = $1 AND id = $2', [request.userId, id]);
      return res.rowCount ?? 0;
    });
    if (deleted === 0) throw new NotFoundError('Saved pair not found');
    return reply.status(204).send();
  });
};
