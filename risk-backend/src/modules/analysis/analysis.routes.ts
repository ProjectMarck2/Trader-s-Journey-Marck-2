import type { FastifyPluginAsync } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { parseUuidParam, parseWithSchema } from '../../common/validation';
import { withUserContext } from '../../db/pool';
import { buildAnalysisResult } from '../../domain/analysis-metrics';
import type { createAuthHook } from '../../plugins/auth';
import {
  loadAccountSettings,
  loadClosedTradesForMetrics,
  loadRiskTrend,
} from '../risk-common/risk-metrics.loader';

const analysisQuery = z
  .object({
    window: z.coerce.number().int().min(1).max(200).default(30),
  })
  .strict();

export interface AnalysisRoutesOptions {
  pool: Pool;
  authenticate: ReturnType<typeof createAuthHook>;
}

export const analysisRoutes: FastifyPluginAsync<AnalysisRoutesOptions> = async (app, opts) => {
  app.addHook('preHandler', opts.authenticate);

  app.get('/:id/risk/analysis', async (request) => {
    const accountId = parseUuidParam((request.params as { id: string }).id);
    const { window: windowSize } = parseWithSchema(analysisQuery, request.query);

    return withUserContext(opts.pool, request.userId, async (c) => {
      const settings = await loadAccountSettings(c, request.userId, accountId);
      const riskTrend = await loadRiskTrend(c, request.userId, accountId, windowSize);
      const closedTrades = await loadClosedTradesForMetrics(c, request.userId, accountId);
      return buildAnalysisResult({
        windowSize,
        rrTarget: settings.rrTarget,
        riskTrend,
        allClosedTradesAsc: closedTrades,
      });
    });
  });
};
