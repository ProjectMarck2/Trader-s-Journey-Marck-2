import type { FastifyPluginAsync } from 'fastify';
import type { Pool } from 'pg';
import { roundMoney, roundPct } from '../../common/decimal';
import { parseUuidParam } from '../../common/validation';
import { withUserContext } from '../../db/pool';
import type { createAuthHook } from '../../plugins/auth';
import { loadAccountRiskSnapshot, loadRiskTrend } from '../risk-common/risk-metrics.loader';

export interface DashboardRoutesOptions {
  pool: Pool;
  authenticate: ReturnType<typeof createAuthHook>;
}

export const dashboardRoutes: FastifyPluginAsync<DashboardRoutesOptions> = async (app, opts) => {
  app.addHook('preHandler', opts.authenticate);

  app.get('/:id/risk/dashboard', async (request) => {
    const accountId = parseUuidParam((request.params as { id: string }).id);

    return withUserContext(opts.pool, request.userId, async (c) => {
      const snap = await loadAccountRiskSnapshot(c, request.userId, accountId);
      const riskTrend = await loadRiskTrend(c, request.userId, accountId, 30);

      return {
        accountId,
        currency: snap.currency,
        overallStatus: snap.status,
        riskPerTradePct: roundPct(snap.settings.riskPerTradePct),
        maxRiskLimitPct: roundPct(snap.settings.maxRiskLimitPct),
        currentRiskPerTradePct: roundPct(snap.settings.riskPerTradePct),
        accountRiskPct: roundPct(snap.overview.openRiskPct),
        riskOverview: {
          accountRiskPct: roundPct(snap.overview.openRiskPct),
          openRiskPct: roundPct(snap.overview.openRiskPct),
          availablePct: roundPct(snap.overview.availablePct),
          totalEquity: roundMoney(snap.overview.totalEquity),
          currency: snap.currency,
        },
        riskTrend,
        manageRisk: {
          settingsActive: true,
          openTradeCount: snap.overview.openTradeCount,
          unreadAlertCount: snap.unreadAlertCount,
        },
      };
    });
  });
};
