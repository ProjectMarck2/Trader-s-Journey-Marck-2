import type { FastifyPluginAsync } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { D, roundMoney, roundPct, roundRatio } from '../../common/decimal';
import { NotFoundError, ValidationError } from '../../common/errors';
import { decimalStringOrNumber, parseUuidParam, parseWithSchema } from '../../common/validation';
import { withUserContext } from '../../db/pool';
import { buildRiskGuidelines, evaluatePreTradeGuidelines } from '../../domain/guideline-checks';
import {
  calculateExposureNotional,
  calculatePlannedRR,
  calculatePositionSize,
  calculateRiskAmount,
  calculateStopDistancePips,
  resolveExchangeRate,
  validatePriceSides,
} from '../../domain/position-sizing';
import type { createAuthHook } from '../../plugins/auth';
import { InstrumentsRepository } from '../instruments/instruments.repository';
import { loadAccountRiskSnapshot, loadAccountSettings } from '../risk-common/risk-metrics.loader';

const validateTradeBody = z
  .object({
    instrumentId: z.string().uuid().optional(),
    symbol: z.string().trim().toUpperCase().min(2).max(20).optional(),
    side: z.enum(['buy', 'sell']),
    sizingMode: z.enum(['auto', 'manual']).optional(),
    entryPrice: decimalStringOrNumber,
    stopLoss: decimalStringOrNumber,
    takeProfit: decimalStringOrNumber.nullable().optional(),
    lots: decimalStringOrNumber.optional(),
    riskPct: decimalStringOrNumber.optional(),
    quoteToAccountRate: decimalStringOrNumber.optional(),
  })
  .strict()
  .refine((v) => Boolean(v.instrumentId || v.symbol), { message: 'Either instrumentId or symbol is required' });

export interface GuidelinesRoutesOptions {
  pool: Pool;
  authenticate: ReturnType<typeof createAuthHook>;
}

export const guidelinesRoutes: FastifyPluginAsync<GuidelinesRoutesOptions> = async (app, opts) => {
  const instrumentsRepo = new InstrumentsRepository();
  app.addHook('preHandler', opts.authenticate);

  app.get('/:id/risk/guidelines', async (request) => {
    const accountId = parseUuidParam((request.params as { id: string }).id);
    const settings = await withUserContext(opts.pool, request.userId, (c) =>
      loadAccountSettings(c, request.userId, accountId),
    );
    return {
      accountId,
      guidelines: buildRiskGuidelines(settings),
    };
  });

  app.post('/:id/risk/validate-trade', async (request) => {
    const accountId = parseUuidParam((request.params as { id: string }).id);
    const body = parseWithSchema(validateTradeBody, request.body);

    return withUserContext(opts.pool, request.userId, async (c) => {
      const snap = await loadAccountRiskSnapshot(c, request.userId, accountId);
      const ins = await instrumentsRepo.findByIdOrSymbol(c, request.userId, body.instrumentId, body.symbol);
      if (!ins || !ins.is_active) throw new NotFoundError('Instrument not found');

      validatePriceSides(body.side, body.entryPrice, body.stopLoss, body.takeProfit);
      const { rate, rateSource } = resolveExchangeRate(ins.quote_currency, snap.currency, body.quoteToAccountRate);
      const sizingMode = body.sizingMode ?? snap.settings.positionSizingMode;

      let lots: ReturnType<typeof D>;
      let riskAmount: ReturnType<typeof D>;
      let riskPct: ReturnType<typeof D>;

      if (sizingMode === 'manual') {
        if (!body.lots) throw new ValidationError([{ field: 'lots', message: 'lots is required for manual mode' }]);
        lots = D(body.lots);
        riskAmount = calculateRiskAmount({
          entryPrice: body.entryPrice,
          stopLoss: body.stopLoss,
          contractSize: ins.contract_size,
          lots,
          quoteToAccountRate: rate,
        });
        riskPct = snap.overview.totalEquity.gt(0) ? riskAmount.div(snap.overview.totalEquity).mul(100) : D(0);
      } else {
        // Compute auto-sized lots without throwing on hard cap so pre-trade validator can return 'blocked'.
        const targetPct = D(body.riskPct ?? snap.settings.riskPerTradePct);
        const priceDist = D(body.entryPrice).minus(D(body.stopLoss)).abs();
        const riskPerLot = priceDist.mul(D(ins.contract_size)).mul(rate);
        if (targetPct.gt(D(snap.settings.maxRiskLimitPct))) {
          const targetRiskAmt = snap.overview.totalEquity.mul(targetPct).div(100);
          lots = targetRiskAmt.div(riskPerLot).toDecimalPlaces(4);
          riskAmount = targetRiskAmt;
          riskPct = targetPct;
        } else {
          const sized = calculatePositionSize({
            equity: snap.overview.totalEquity,
            accountCurrency: snap.currency,
            instrument: {
              quoteCurrency: ins.quote_currency,
              contractSize: ins.contract_size,
              pipSize: ins.pip_size,
              lotStep: ins.lot_step,
              minLot: ins.min_lot,
              maxLot: ins.max_lot,
            },
            side: body.side,
            sizingMode: 'auto',
            entryPrice: body.entryPrice,
            stopLoss: body.stopLoss,
            takeProfit: body.takeProfit,
            riskPerTradePct: snap.settings.riskPerTradePct,
            maxRiskLimitPct: snap.settings.maxRiskLimitPct,
            overrideRiskPct: body.riskPct,
            quoteToAccountRate: body.quoteToAccountRate,
          });
          lots = sized.lots;
          riskAmount = sized.riskAmount;
          riskPct = sized.riskPct;
        }
      }

      const plannedRR = calculatePlannedRR(body.entryPrice, body.stopLoss, body.takeProfit);
      const evaluation = evaluatePreTradeGuidelines({
        settings: snap.settings,
        plannedRiskPct: riskPct,
        dailyLossPct: snap.dailyLoss.dailyLossPct,
        currentDrawdownPct: snap.drawdown.currentDrawdownPct,
        plannedRR,
      });

      return {
        symbol: ins.symbol,
        sizingMode,
        lots: Number(lots.toFixed(4)),
        riskAmount: roundMoney(riskAmount),
        riskPct: roundPct(riskPct),
        stopDistancePips: roundRatio(calculateStopDistancePips(body.entryPrice, body.stopLoss, ins.pip_size)),
        exposureNotional: roundMoney(calculateExposureNotional(lots, ins.contract_size, body.entryPrice)),
        plannedRR: plannedRR !== null ? roundRatio(plannedRR) : null,
        rateSource,
        verdict: evaluation.verdict,
        checks: evaluation.checks,
      };
    });
  });
};
