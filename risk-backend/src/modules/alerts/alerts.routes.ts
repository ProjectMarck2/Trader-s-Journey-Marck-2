import type { FastifyPluginAsync } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { NotFoundError } from '../../common/errors';
import { buildPage, decodeCursor, paginationQuerySchema } from '../../common/pagination';
import { parseUuidParam, parseWithSchema } from '../../common/validation';
import { withUserContext } from '../../db/pool';
import type { createAuthHook } from '../../plugins/auth';

const listAlertsQuery = paginationQuerySchema
  .extend({
    status: z.enum(['new', 'read', 'dismissed', 'resolved']).optional(),
    type: z.enum(['DAILY_LOSS', 'MAX_DRAWDOWN', 'TRADE_RISK', 'RR_BELOW_TARGET']).optional(),
    severity: z.enum(['warning', 'critical']).optional(),
  })
  .strict();

interface AlertRow {
  id: string;
  account_id: string;
  type: string;
  severity: string;
  status: string;
  scope_key: string;
  trade_id: string | null;
  title: string;
  message: string;
  metric_value: string | null;
  limit_value: string | null;
  utilization_pct: string | null;
  payload: Record<string, unknown>;
  occurrence_count: number;
  first_triggered_at: Date;
  last_triggered_at: Date;
  read_at: Date | null;
  dismissed_at: Date | null;
  resolved_at: Date | null;
  created_at: Date;
}

function mapAlert(r: AlertRow) {
  return {
    id: r.id,
    accountId: r.account_id,
    type: r.type,
    severity: r.severity,
    status: r.status,
    scopeKey: r.scope_key,
    tradeId: r.trade_id,
    title: r.title,
    message: r.message,
    metricValue: r.metric_value !== null ? Number(r.metric_value) : null,
    limitValue: r.limit_value !== null ? Number(r.limit_value) : null,
    utilizationPct: r.utilization_pct !== null ? Number(r.utilization_pct) : null,
    payload: r.payload,
    occurrenceCount: r.occurrence_count,
    firstTriggeredAt: r.first_triggered_at.toISOString(),
    lastTriggeredAt: r.last_triggered_at.toISOString(),
    readAt: r.read_at ? r.read_at.toISOString() : null,
    dismissedAt: r.dismissed_at ? r.dismissed_at.toISOString() : null,
    resolvedAt: r.resolved_at ? r.resolved_at.toISOString() : null,
    createdAt: r.created_at.toISOString(),
  };
}

export interface AlertsRoutesOptions {
  pool: Pool;
  authenticate: ReturnType<typeof createAuthHook>;
}

export const alertsRoutes: FastifyPluginAsync<AlertsRoutesOptions> = async (app, opts) => {
  app.addHook('preHandler', opts.authenticate);

  const ensureAccount = async (userId: string, accountId: string) => {
    const ok = await withUserContext(opts.pool, userId, async (c) => {
      const r = await c.query('SELECT 1 FROM accounts WHERE user_id = $1 AND id = $2', [userId, accountId]);
      return (r.rowCount ?? 0) > 0;
    });
    if (!ok) throw new NotFoundError('Account not found');
  };

  app.get('/:id/risk/alerts', async (request) => {
    const accountId = parseUuidParam((request.params as { id: string }).id);
    const q = parseWithSchema(listAlertsQuery, request.query);
    const cursor = q.cursor ? decodeCursor(q.cursor) : undefined;
    await ensureAccount(request.userId, accountId);

    const { rows, unreadCount } = await withUserContext(opts.pool, request.userId, async (c) => {
      const params: unknown[] = [request.userId, accountId];
      const clauses = ['user_id = $1', 'account_id = $2'];
      if (q.status) {
        params.push(q.status);
        clauses.push(`status = $${params.length}`);
      }
      if (q.type) {
        params.push(q.type);
        clauses.push(`type = $${params.length}`);
      }
      if (q.severity) {
        params.push(q.severity);
        clauses.push(`severity = $${params.length}`);
      }
      if (cursor) {
        params.push(cursor.ts, cursor.id);
        clauses.push(`(created_at, id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`);
      }
      params.push(q.limit + 1);
      const listRes = await c.query<AlertRow>(
        `SELECT * FROM risk_alerts
          WHERE ${clauses.join(' AND ')}
          ORDER BY created_at DESC, id DESC
          LIMIT $${params.length}`,
        params,
      );
      const countRes = await c.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM risk_alerts WHERE user_id = $1 AND account_id = $2 AND status = 'new'`,
        [request.userId, accountId],
      );
      return { rows: listRes.rows, unreadCount: countRes.rows[0]?.n ?? 0 };
    });

    const page = buildPage(rows.map(mapAlert), q.limit, (a) => ({ ts: a.createdAt, id: a.id }));
    return {
      ...page,
      unreadCount,
      allSettingsOk: page.items.every((a) => a.status === 'resolved' || a.severity !== 'critical'),
    };
  });

  app.get('/:id/risk/alerts/unread-count', async (request) => {
    const accountId = parseUuidParam((request.params as { id: string }).id);
    await ensureAccount(request.userId, accountId);

    const unreadCount = await withUserContext(opts.pool, request.userId, async (c) => {
      const r = await c.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM risk_alerts WHERE user_id = $1 AND account_id = $2 AND status = 'new'`,
        [request.userId, accountId],
      );
      return r.rows[0]?.n ?? 0;
    });
    return { unreadCount };
  });

  app.post('/:id/risk/alerts/:alertId/read', async (request) => {
    const p = request.params as { id: string; alertId: string };
    const accountId = parseUuidParam(p.id);
    const alertId = parseUuidParam(p.alertId, 'alertId');

    const row = await withUserContext(opts.pool, request.userId, async (c) => {
      const res = await c.query<AlertRow>(
        `UPDATE risk_alerts
            SET status = CASE WHEN status = 'new' THEN 'read' ELSE status END,
                read_at = COALESCE(read_at, now())
          WHERE user_id = $1 AND account_id = $2 AND id = $3 AND status <> 'resolved'
          RETURNING *`,
        [request.userId, accountId, alertId],
      );
      return res.rows[0] ?? null;
    });
    if (!row) throw new NotFoundError('Alert not found or already resolved');
    return mapAlert(row);
  });

  app.post('/:id/risk/alerts/:alertId/dismiss', async (request) => {
    const p = request.params as { id: string; alertId: string };
    const accountId = parseUuidParam(p.id);
    const alertId = parseUuidParam(p.alertId, 'alertId');

    const row = await withUserContext(opts.pool, request.userId, async (c) => {
      const res = await c.query<AlertRow>(
        `UPDATE risk_alerts
            SET status = 'dismissed',
                dismissed_at = COALESCE(dismissed_at, now())
          WHERE user_id = $1 AND account_id = $2 AND id = $3 AND status <> 'resolved'
          RETURNING *`,
        [request.userId, accountId, alertId],
      );
      return res.rows[0] ?? null;
    });
    if (!row) throw new NotFoundError('Alert not found or already resolved');
    return mapAlert(row);
  });

  app.post('/:id/risk/alerts/read-all', async (request) => {
    const accountId = parseUuidParam((request.params as { id: string }).id);
    await ensureAccount(request.userId, accountId);

    const updated = await withUserContext(opts.pool, request.userId, async (c) => {
      const res = await c.query(
        `UPDATE risk_alerts
            SET status = 'read', read_at = COALESCE(read_at, now())
          WHERE user_id = $1 AND account_id = $2 AND status = 'new'`,
        [request.userId, accountId],
      );
      return res.rowCount ?? 0;
    });
    return { markedRead: updated };
  });
};
