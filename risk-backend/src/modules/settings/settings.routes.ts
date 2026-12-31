import type { FastifyPluginAsync } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { D, roundPct, roundRatio, toDbDecimal } from '../../common/decimal';
import { NotFoundError, ValidationError } from '../../common/errors';
import { decimalStringOrNumber, parseUuidParam, parseWithSchema } from '../../common/validation';
import { withUserContext } from '../../db/pool';
import type { createAuthHook } from '../../plugins/auth';
import type { AlertEvaluator } from '../alerts/alert-evaluator';
import type { AlertNotifier } from '../alerts/alert-notifier';
import { loadAccountSettings } from '../risk-common/risk-metrics.loader';

const updateSettingsBody = z
  .object({
    riskPerTradePct: decimalStringOrNumber.optional(),
    maxRiskLimitPct: decimalStringOrNumber.optional(),
    maxDailyLossPct: decimalStringOrNumber.optional(),
    maxDrawdownLimitPct: decimalStringOrNumber.optional(),
    rrTarget: decimalStringOrNumber.optional(),
    positionSizingMode: z.enum(['auto', 'manual']).optional(),
  })
  .strict()
  .refine(
    (v) =>
      v.riskPerTradePct !== undefined ||
      v.maxRiskLimitPct !== undefined ||
      v.maxDailyLossPct !== undefined ||
      v.maxDrawdownLimitPct !== undefined ||
      v.rrTarget !== undefined ||
      v.positionSizingMode !== undefined,
    { message: 'At least one setting must be provided' },
  );

function mapSettings(s: Awaited<ReturnType<typeof loadAccountSettings>>) {
  return {
    accountId: s.accountId,
    riskPerTradePct: roundPct(s.riskPerTradePct),
    maxRiskLimitPct: roundPct(s.maxRiskLimitPct),
    maxDailyLossPct: roundPct(s.maxDailyLossPct),
    maxDrawdownLimitPct: roundPct(s.maxDrawdownLimitPct),
    rrTarget: roundRatio(s.rrTarget),
    positionSizingMode: s.positionSizingMode,
    positionSizeLabel: s.positionSizingMode === 'auto' ? 'Auto (Calculated)' : 'Manual',
    rulesActive: true,
    statusMessage: 'All settings are OK.',
    updatedAt: s.updatedAt.toISOString(),
  };
}

export interface SettingsRoutesOptions {
  pool: Pool;
  authenticate: ReturnType<typeof createAuthHook>;
  alertEvaluator: AlertEvaluator;
  alertNotifier: AlertNotifier;
}

export const settingsRoutes: FastifyPluginAsync<SettingsRoutesOptions> = async (app, opts) => {
  app.addHook('preHandler', opts.authenticate);

  app.get('/:id/risk/settings', async (request) => {
    const accountId = parseUuidParam((request.params as { id: string }).id);
    const settings = await withUserContext(opts.pool, request.userId, (c) =>
      loadAccountSettings(c, request.userId, accountId),
    );
    return mapSettings(settings);
  });

  app.patch('/:id/risk/settings', async (request) => {
    const accountId = parseUuidParam((request.params as { id: string }).id);
    const body = parseWithSchema(updateSettingsBody, request.body);

    const { settings, alertEvents } = await withUserContext(opts.pool, request.userId, async (c) => {
      const current = await loadAccountSettings(c, request.userId, accountId);

      const nextRpt = D(body.riskPerTradePct ?? current.riskPerTradePct);
      const nextMrl = D(body.maxRiskLimitPct ?? current.maxRiskLimitPct);
      const nextMdl = D(body.maxDailyLossPct ?? current.maxDailyLossPct);
      const nextMdd = D(body.maxDrawdownLimitPct ?? current.maxDrawdownLimitPct);
      const nextRr = D(body.rrTarget ?? current.rrTarget);
      const nextMode = body.positionSizingMode ?? current.positionSizingMode;

      const errors: Array<{ field: string; message: string }> = [];
      if (nextRpt.lte(0) || nextRpt.gt(10)) errors.push({ field: 'riskPerTradePct', message: 'Must be > 0 and <= 10' });
      if (nextMrl.lte(0) || nextMrl.gt(10)) errors.push({ field: 'maxRiskLimitPct', message: 'Must be > 0 and <= 10' });
      if (nextMdl.lte(0) || nextMdl.gt(20)) errors.push({ field: 'maxDailyLossPct', message: 'Must be > 0 and <= 20' });
      if (nextMdd.lte(0) || nextMdd.gt(50)) errors.push({ field: 'maxDrawdownLimitPct', message: 'Must be > 0 and <= 50' });
      if (nextRr.lte(0) || nextRr.gt(100)) errors.push({ field: 'rrTarget', message: 'Must be > 0 and <= 100' });
      if (nextRpt.gt(nextMrl)) {
        errors.push({ field: 'riskPerTradePct', message: 'Must not exceed maxRiskLimitPct' });
      }
      if (errors.length > 0) throw new ValidationError(errors);

      const upd = await c.query(
        `UPDATE risk_settings
            SET risk_per_trade_pct = $3,
                max_risk_limit_pct = $4,
                max_daily_loss_pct = $5,
                max_drawdown_limit_pct = $6,
                rr_target = $7,
                position_sizing_mode = $8
          WHERE user_id = $1 AND account_id = $2`,
        [
          request.userId,
          accountId,
          toDbDecimal(nextRpt, 4),
          toDbDecimal(nextMrl, 4),
          toDbDecimal(nextMdl, 4),
          toDbDecimal(nextMdd, 4),
          toDbDecimal(nextRr, 4),
          nextMode,
        ],
      );
      if ((upd.rowCount ?? 0) === 0) throw new NotFoundError('Risk settings not found for account');

      const updated = await loadAccountSettings(c, request.userId, accountId);
      const events = await opts.alertEvaluator.evaluateAccount(c, request.userId, accountId);
      return { settings: updated, alertEvents: events };
    });

    void opts.alertNotifier.notify(request.userId, alertEvents);
    return mapSettings(settings);
  });
};
