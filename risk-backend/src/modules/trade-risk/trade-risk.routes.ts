import type { FastifyPluginAsync } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { D, Decimal, roundMoney, roundPct, roundRatio } from '../../common/decimal';
import { NotFoundError } from '../../common/errors';
import { decimalStringOrNumber, parseUuidParam, parseWithSchema } from '../../common/validation';
import { withUserContext } from '../../db/pool';
import { calculatePositionSize } from '../../domain/position-sizing';
import type { createAuthHook } from '../../plugins/auth';
import { InstrumentsRepository } from '../instruments/instruments.repository';
import { LoadedOpenTrade, loadAccountRiskSnapshot } from '../risk-common/risk-metrics.loader';

const positionSizeBody = z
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

function mapTradeRiskDetail(t: LoadedOpenTrade, totalEquity: Decimal) {
  const riskPct = totalEquity.gt(0) ? roundPct(D(t.riskAmount).div(totalEquity).mul(100)) : 0;
  return {
    id: t.id,
    instrumentId: t.instrumentId,
    symbol: t.symbol,
    instrumentName: t.instrumentName,
    side: t.side,
    sizingMode: t.sizingMode,
    entryPrice: Number(t.entryPrice),
    stopLoss: Number(t.stopLoss),
    takeProfit: t.takeProfit !== null ? Number(t.takeProfit) : null,
    lots: Number(t.lots),
    stopDistancePips: roundRatio(t.stopDistancePips),
    riskAmount: roundMoney(t.riskAmount),
    riskPct,
    initialRiskPct: roundPct(t.initialRiskPct),
    exposureNotional: roundMoney(t.exposureNotional),
    plannedRR: t.plannedRR !== null ? roundRatio(t.plannedRR) : null,
    quoteCurrency: t.quoteCurrency,
    quoteToAccountRate: Number(t.quoteToAccountRate),
    rateSource: t.rateSource,
    openedAt: t.openedAt.toISOString(),
  };
}

export interface TradeRiskRoutesOptions {
  pool: Pool;
  authenticate: ReturnType<typeof createAuthHook>;
}

export const tradeRiskRoutes: FastifyPluginAsync<TradeRiskRoutesOptions> = async (app, opts) => {
  const instrumentsRepo = new InstrumentsRepository();
  app.addHook('preHandler', opts.authenticate);

  app.get('/:id/risk/trades', async (request) => {
    const accountId = parseUuidParam((request.params as { id: string }).id);
    const snap = await withUserContext(opts.pool, request.userId, (c) =>
      loadAccountRiskSnapshot(c, request.userId, accountId),
    );

    return {
      riskOverview: {
        accountRiskPct: roundPct(snap.overview.openRiskPct),
        openRiskPct: roundPct(snap.overview.openRiskPct),
        availablePct: roundPct(snap.overview.availablePct),
        totalEquity: roundMoney(snap.overview.totalEquity),
        currency: snap.currency,
      },
      instrumentCount: snap.overview.byInstrument.length,
      instruments: snap.overview.byInstrument,
      trades: snap.openTrades.map((t) => mapTradeRiskDetail(t, snap.overview.totalEquity)),
    };
  });

  app.get('/:id/risk/trades/:tradeId', async (request) => {
    const p = request.params as { id: string; tradeId: string };
    const accountId = parseUuidParam(p.id);
    const tradeId = parseUuidParam(p.tradeId, 'tradeId');
    const snap = await withUserContext(opts.pool, request.userId, (c) =>
      loadAccountRiskSnapshot(c, request.userId, accountId),
    );

    const trade = snap.openTrades.find((t) => t.id === tradeId);
    if (!trade) throw new NotFoundError('Open trade not found');
    return mapTradeRiskDetail(trade, snap.overview.totalEquity);
  });

  app.post('/:id/risk/position-size', async (request) => {
    const accountId = parseUuidParam((request.params as { id: string }).id);
    const body = parseWithSchema(positionSizeBody, request.body);

    return withUserContext(opts.pool, request.userId, async (c) => {
      const snap = await loadAccountRiskSnapshot(c, request.userId, accountId);
      const ins = await instrumentsRepo.findByIdOrSymbol(c, request.userId, body.instrumentId, body.symbol);
      if (!ins || !ins.is_active) throw new NotFoundError('Instrument not found');

      const sizingMode = body.sizingMode ?? snap.settings.positionSizingMode;
      const result = calculatePositionSize({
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
        sizingMode,
        entryPrice: body.entryPrice,
        stopLoss: body.stopLoss,
        takeProfit: body.takeProfit,
        riskPerTradePct: snap.settings.riskPerTradePct,
        maxRiskLimitPct: snap.settings.maxRiskLimitPct,
        overrideRiskPct: body.riskPct,
        manualLots: body.lots,
        quoteToAccountRate: body.quoteToAccountRate,
      });

      return {
        symbol: ins.symbol,
        sizingMode,
        lots: Number(result.lots.toFixed(4)),
        riskAmount: roundMoney(result.riskAmount),
        riskPct: roundPct(result.riskPct),
        stopDistancePips: roundRatio(result.stopDistancePips),
        exposureNotional: roundMoney(result.exposureNotional),
        plannedRR: result.plannedRR !== null ? roundRatio(result.plannedRR) : null,
        quoteToAccountRate: Number(result.rate.toFixed(10)),
        rateSource: result.rateSource,
        equityUsed: roundMoney(snap.overview.totalEquity),
        warnings: result.warnings,
      };
    });
  });
};
