import type { FastifyPluginAsync } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { D, roundMoney, roundPct, toDbDecimal } from '../../common/decimal';
import { ConflictError, NotFoundError, RiskLimitExceededError, ValidationError } from '../../common/errors';
import { buildPage, decodeCursor, paginationQuerySchema } from '../../common/pagination';
import { decimalStringOrNumber, parseUuidParam, parseWithSchema } from '../../common/validation';
import { withUserContext } from '../../db/pool';
import { calculatePositionSize, calculateRiskAmount, validatePriceSides } from '../../domain/position-sizing';
import type { createAuthHook } from '../../plugins/auth';
import type { AlertEvaluator } from '../alerts/alert-evaluator';
import type { AlertNotifier } from '../alerts/alert-notifier';
import { InstrumentsRepository } from '../instruments/instruments.repository';
import { loadAccountSettings } from '../risk-common/risk-metrics.loader';

const openTradeBody = z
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
    openedAt: z.string().datetime().optional(),
    source: z.enum(['manual', 'journal']).default('manual'),
    externalRef: z.string().trim().min(1).max(255).optional(),
    notes: z.string().max(2000).optional(),
  })
  .strict()
  .refine((v) => Boolean(v.instrumentId || v.symbol), { message: 'Either instrumentId or symbol is required' });

const amendTradeBody = z
  .object({
    stopLoss: decimalStringOrNumber.optional(),
    takeProfit: decimalStringOrNumber.nullable().optional(),
    notes: z.string().max(2000).nullable().optional(),
  })
  .strict()
  .refine((v) => v.stopLoss !== undefined || v.takeProfit !== undefined || v.notes !== undefined, {
    message: 'At least one field must be provided',
  });

const closeTradeBody = z
  .object({
    exitPrice: decimalStringOrNumber,
    realizedPnl: decimalStringOrNumber,
    closedAt: z.string().datetime().optional(),
    notes: z.string().max(2000).nullable().optional(),
  })
  .strict();

const listTradesQuery = paginationQuerySchema
  .extend({
    status: z.enum(['open', 'closed']).optional(),
  })
  .strict();

interface TradeRow {
  id: string;
  account_id: string;
  instrument_id: string;
  symbol: string;
  side: 'buy' | 'sell';
  status: 'open' | 'closed';
  sizing_mode: 'auto' | 'manual';
  entry_price: string;
  stop_loss: string;
  take_profit: string | null;
  lots: string;
  contract_size: string;
  quote_currency: string;
  quote_to_account_rate: string;
  rate_source: 'same_currency' | 'client_supplied';
  equity_at_open: string;
  risk_amount: string;
  initial_stop_loss: string;
  initial_risk_amount: string;
  initial_risk_pct: string;
  opened_at: Date;
  closed_at: Date | null;
  exit_price: string | null;
  realized_pnl: string | null;
  source: string;
  external_ref: string | null;
  notes: string | null;
  created_at: Date;
  updated_at: Date;
}

function mapTrade(r: TradeRow) {
  return {
    id: r.id,
    accountId: r.account_id,
    instrumentId: r.instrument_id,
    symbol: r.symbol,
    side: r.side,
    status: r.status,
    sizingMode: r.sizing_mode,
    entryPrice: Number(r.entry_price),
    stopLoss: Number(r.stop_loss),
    takeProfit: r.take_profit !== null ? Number(r.take_profit) : null,
    lots: Number(r.lots),
    contractSize: Number(r.contract_size),
    quoteCurrency: r.quote_currency,
    quoteToAccountRate: Number(r.quote_to_account_rate),
    rateSource: r.rate_source,
    equityAtOpen: roundMoney(r.equity_at_open),
    riskAmount: roundMoney(r.risk_amount),
    initialStopLoss: Number(r.initial_stop_loss),
    initialRiskAmount: roundMoney(r.initial_risk_amount),
    initialRiskPct: roundPct(r.initial_risk_pct),
    openedAt: r.opened_at.toISOString(),
    closedAt: r.closed_at ? r.closed_at.toISOString() : null,
    exitPrice: r.exit_price !== null ? Number(r.exit_price) : null,
    realizedPnl: r.realized_pnl !== null ? roundMoney(r.realized_pnl) : null,
    source: r.source,
    externalRef: r.external_ref,
    notes: r.notes,
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
  };
}

export interface TradesRoutesOptions {
  pool: Pool;
  authenticate: ReturnType<typeof createAuthHook>;
  alertEvaluator: AlertEvaluator;
  alertNotifier: AlertNotifier;
}

export const tradesRoutes: FastifyPluginAsync<TradesRoutesOptions> = async (app, opts) => {
  const instrumentsRepo = new InstrumentsRepository();
  app.addHook('preHandler', opts.authenticate);

  app.post('/:id/trades', async (request, reply) => {
    const accountId = parseUuidParam((request.params as { id: string }).id);
    const body = parseWithSchema(openTradeBody, request.body);

    const { trade, warnings, alertEvents } = await withUserContext(opts.pool, request.userId, async (c) => {
      const acctRes = await c.query<{ id: string; currency: string; equity: string }>(
        `SELECT a.id, a.currency, e.equity
           FROM accounts a JOIN account_equity e ON e.account_id = a.id
          WHERE a.user_id = $1 AND a.id = $2`,
        [request.userId, accountId],
      );
      if ((acctRes.rowCount ?? 0) === 0) throw new NotFoundError('Account not found');
      const acct = acctRes.rows[0];

      const ins = await instrumentsRepo.findByIdOrSymbol(c, request.userId, body.instrumentId, body.symbol);
      if (!ins || !ins.is_active) throw new NotFoundError('Instrument not found');

      const settings = await loadAccountSettings(c, request.userId, accountId);
      const sizingMode = body.sizingMode ?? settings.positionSizingMode;

      const sized = calculatePositionSize({
        equity: acct.equity,
        accountCurrency: acct.currency,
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
        riskPerTradePct: settings.riskPerTradePct,
        maxRiskLimitPct: settings.maxRiskLimitPct,
        overrideRiskPct: body.riskPct,
        manualLots: body.lots,
        quoteToAccountRate: body.quoteToAccountRate,
      });

      const riskAmountStr = toDbDecimal(sized.riskAmount, 8);
      const equityStr = toDbDecimal(acct.equity, 8);
      const initialRiskPctStr = toDbDecimal(D(riskAmountStr).div(D(equityStr)).mul(100), 6);

      let insertedId: string;
      try {
        const insRes = await c.query<{ id: string }>(
          `INSERT INTO trades
             (account_id, user_id, instrument_id, side, status, sizing_mode,
              entry_price, stop_loss, take_profit, lots,
              contract_size, quote_currency, quote_to_account_rate, rate_source, equity_at_open,
              risk_amount, initial_stop_loss, initial_risk_amount, initial_risk_pct,
              opened_at, source, external_ref, notes)
           VALUES ($1, $2, $3, $4, 'open', $5,
                   $6, $7, $8, $9,
                   $10, $11, $12, $13, $14,
                   $15, $7, $15, $16,
                   COALESCE($17::timestamptz, now()), $18, $19, $20)
           RETURNING id`,
          [
            accountId,
            request.userId,
            ins.id,
            body.side,
            sizingMode,
            toDbDecimal(body.entryPrice, 10),
            toDbDecimal(body.stopLoss, 10),
            body.takeProfit !== undefined && body.takeProfit !== null ? toDbDecimal(body.takeProfit, 10) : null,
            toDbDecimal(sized.lots, 4),
            ins.contract_size,
            ins.quote_currency,
            toDbDecimal(sized.rate, 10),
            sized.rateSource,
            equityStr,
            riskAmountStr,
            initialRiskPctStr,
            body.openedAt ?? null,
            body.source,
            body.externalRef ?? null,
            body.notes ?? null,
          ],
        );
        insertedId = insRes.rows[0].id;
      } catch (err) {
        const pgErr = err as { code?: string };
        if (pgErr.code === '23505') throw new ConflictError('Duplicate externalRef for this account and source');
        throw err;
      }

      const full = await c.query<TradeRow>(
        `SELECT t.*, i.symbol FROM trades t JOIN instruments i ON i.id = t.instrument_id WHERE t.id = $1`,
        [insertedId],
      );
      const events = await opts.alertEvaluator.evaluateAccount(c, request.userId, accountId);
      return { trade: full.rows[0], warnings: sized.warnings, alertEvents: events };
    });

    void opts.alertNotifier.notify(request.userId, alertEvents);
    return reply.status(201).send({ ...mapTrade(trade), warnings });
  });

  app.get('/:id/trades', async (request) => {
    const accountId = parseUuidParam((request.params as { id: string }).id);
    const q = parseWithSchema(listTradesQuery, request.query);
    const cursor = q.cursor ? decodeCursor(q.cursor) : undefined;

    const rows = await withUserContext(opts.pool, request.userId, async (c) => {
      const acct = await c.query('SELECT 1 FROM accounts WHERE user_id = $1 AND id = $2', [request.userId, accountId]);
      if ((acct.rowCount ?? 0) === 0) throw new NotFoundError('Account not found');

      const params: unknown[] = [request.userId, accountId];
      const clauses = ['t.user_id = $1', 't.account_id = $2'];
      if (q.status) {
        params.push(q.status);
        clauses.push(`t.status = $${params.length}`);
      }
      if (cursor) {
        params.push(cursor.ts, cursor.id);
        clauses.push(`(t.opened_at, t.id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`);
      }
      params.push(q.limit + 1);

      const res = await c.query<TradeRow>(
        `SELECT t.*, i.symbol
           FROM trades t JOIN instruments i ON i.id = t.instrument_id
          WHERE ${clauses.join(' AND ')}
          ORDER BY t.opened_at DESC, t.id DESC
          LIMIT $${params.length}`,
        params,
      );
      return res.rows;
    });

    return buildPage(rows.map(mapTrade), q.limit, (t) => ({ ts: t.openedAt, id: t.id }));
  });

  app.get('/:id/trades/:tradeId', async (request) => {
    const p = request.params as { id: string; tradeId: string };
    const accountId = parseUuidParam(p.id);
    const tradeId = parseUuidParam(p.tradeId, 'tradeId');

    const row = await withUserContext(opts.pool, request.userId, async (c) => {
      const res = await c.query<TradeRow>(
        `SELECT t.*, i.symbol FROM trades t JOIN instruments i ON i.id = t.instrument_id
          WHERE t.user_id = $1 AND t.account_id = $2 AND t.id = $3`,
        [request.userId, accountId, tradeId],
      );
      return res.rows[0] ?? null;
    });
    if (!row) throw new NotFoundError('Trade not found');
    return mapTrade(row);
  });

  app.patch('/:id/trades/:tradeId', async (request) => {
    const p = request.params as { id: string; tradeId: string };
    const accountId = parseUuidParam(p.id);
    const tradeId = parseUuidParam(p.tradeId, 'tradeId');
    const body = parseWithSchema(amendTradeBody, request.body);

    const { trade, alertEvents } = await withUserContext(opts.pool, request.userId, async (c) => {
      const existingRes = await c.query<TradeRow>(
        `SELECT t.*, i.symbol FROM trades t JOIN instruments i ON i.id = t.instrument_id
          WHERE t.user_id = $1 AND t.account_id = $2 AND t.id = $3 FOR UPDATE OF t`,
        [request.userId, accountId, tradeId],
      );
      const existing = existingRes.rows[0];
      if (!existing) throw new NotFoundError('Trade not found');
      if (existing.status === 'closed') throw new ConflictError('Closed trades cannot be modified');

      const nextStop = body.stopLoss ?? existing.stop_loss;
      const nextTp = body.takeProfit === undefined ? existing.take_profit : body.takeProfit;
      validatePriceSides(existing.side, existing.entry_price, nextStop, nextTp);

      const nextRisk = calculateRiskAmount({
        entryPrice: existing.entry_price,
        stopLoss: nextStop,
        contractSize: existing.contract_size,
        lots: existing.lots,
        quoteToAccountRate: existing.quote_to_account_rate,
      });

      const settings = await loadAccountSettings(c, request.userId, accountId);
      const nextRiskPct = nextRisk.div(D(existing.equity_at_open)).mul(100);
      if (nextRiskPct.gt(D(settings.maxRiskLimitPct))) {
        throw new RiskLimitExceededError(
          `Amended stop loss raises risk to ${nextRiskPct.toFixed(2)}%, exceeding Max Risk Limit (${D(settings.maxRiskLimitPct).toFixed(2)}%)`,
        );
      }

      await c.query(
        `UPDATE trades
            SET stop_loss = $4,
                take_profit = $5,
                risk_amount = $6,
                notes = CASE WHEN $7::boolean THEN $8 ELSE notes END
          WHERE user_id = $1 AND account_id = $2 AND id = $3`,
        [
          request.userId,
          accountId,
          tradeId,
          toDbDecimal(nextStop, 10),
          nextTp !== null ? toDbDecimal(nextTp, 10) : null,
          toDbDecimal(nextRisk, 8),
          body.notes !== undefined,
          body.notes ?? null,
        ],
      );

      const updated = await c.query<TradeRow>(
        `SELECT t.*, i.symbol FROM trades t JOIN instruments i ON i.id = t.instrument_id WHERE t.id = $1`,
        [tradeId],
      );
      const events = await opts.alertEvaluator.evaluateAccount(c, request.userId, accountId);
      return { trade: updated.rows[0], alertEvents: events };
    });

    void opts.alertNotifier.notify(request.userId, alertEvents);
    return mapTrade(trade);
  });

  app.post('/:id/trades/:tradeId/close', async (request) => {
    const p = request.params as { id: string; tradeId: string };
    const accountId = parseUuidParam(p.id);
    const tradeId = parseUuidParam(p.tradeId, 'tradeId');
    const body = parseWithSchema(closeTradeBody, request.body);

    const { trade, alertEvents } = await withUserContext(opts.pool, request.userId, async (c) => {
      const existingRes = await c.query<TradeRow>(
        `SELECT t.*, i.symbol FROM trades t JOIN instruments i ON i.id = t.instrument_id
          WHERE t.user_id = $1 AND t.account_id = $2 AND t.id = $3 FOR UPDATE OF t`,
        [request.userId, accountId, tradeId],
      );
      const existing = existingRes.rows[0];
      if (!existing) throw new NotFoundError('Trade not found');
      if (existing.status === 'closed') throw new ConflictError('Trade is already closed');
      if (D(body.exitPrice).lte(0)) {
        throw new ValidationError([{ field: 'exitPrice', message: 'Exit price must be positive' }]);
      }

      const closedAt = body.closedAt ? new Date(body.closedAt) : new Date();
      if (closedAt.getTime() < existing.opened_at.getTime()) {
        throw new ValidationError([{ field: 'closedAt', message: 'closedAt must not be earlier than openedAt' }]);
      }

      await c.query(
        `UPDATE trades
            SET status = 'closed',
                exit_price = $4,
                realized_pnl = $5,
                closed_at = $6,
                notes = CASE WHEN $7::boolean THEN $8 ELSE notes END
          WHERE user_id = $1 AND account_id = $2 AND id = $3`,
        [
          request.userId,
          accountId,
          tradeId,
          toDbDecimal(body.exitPrice, 10),
          toDbDecimal(body.realizedPnl, 8),
          closedAt,
          body.notes !== undefined,
          body.notes ?? null,
        ],
      );

      const updated = await c.query<TradeRow>(
        `SELECT t.*, i.symbol FROM trades t JOIN instruments i ON i.id = t.instrument_id WHERE t.id = $1`,
        [tradeId],
      );
      const events = await opts.alertEvaluator.evaluateAccount(c, request.userId, accountId);
      return { trade: updated.rows[0], alertEvents: events };
    });

    void opts.alertNotifier.notify(request.userId, alertEvents);
    return mapTrade(trade);
  });
};
