import type { FastifyPluginAsync } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { parseWithSchema } from '../../common/validation';
import { withUserContext } from '../../db/pool';
import {
  buildCalendarMonth,
  buildPerformanceAnalytics,
  ClosedTradeRecord,
} from '../../domain/journal-analytics';
import type { createAuthHook } from '../../plugins/auth';

const calendarQuery = z
  .object({
    year: z.coerce.number().int().min(2000).max(2100),
    month: z.coerce.number().int().min(1).max(12),
  })
  .strict();

const performanceQuery = z
  .object({
    period: z.enum(['daily', 'weekly', 'monthly', 'yearly']).default('monthly'),
  })
  .strict();

export interface JournalAnalyticsRoutesOptions {
  pool: Pool;
  authenticate: ReturnType<typeof createAuthHook>;
}

export const journalAnalyticsRoutes: FastifyPluginAsync<JournalAnalyticsRoutesOptions> = async (app, opts) => {
  app.addHook('preHandler', opts.authenticate);

  const loadClosed = async (userId: string): Promise<ClosedTradeRecord[]> =>
    withUserContext(opts.pool, userId, async (c) => {
      const res = await c.query<{ id: string; symbol: string; realized_pnl: string; closed_at: Date }>(
        `SELECT t.id, i.symbol, t.realized_pnl::text, t.closed_at
           FROM trades t
           JOIN instruments i ON i.id = t.instrument_id
          WHERE t.user_id = $1 AND t.status = 'closed'
          ORDER BY t.closed_at ASC, t.id ASC`,
        [userId],
      );
      return res.rows.map((r) => ({
        id: r.id,
        symbol: r.symbol,
        realizedPnl: r.realized_pnl,
        closedAt: r.closed_at,
      }));
    });

  app.get('/calendar', async (request) => {
    const q = parseWithSchema(calendarQuery, request.query);
    const closed = await loadClosed(request.userId);
    return buildCalendarMonth(closed, q.year, q.month);
  });

  app.get('/performance', async (request) => {
    const q = parseWithSchema(performanceQuery, request.query);
    const closed = await loadClosed(request.userId);
    return buildPerformanceAnalytics(closed, q.period);
  });
};
