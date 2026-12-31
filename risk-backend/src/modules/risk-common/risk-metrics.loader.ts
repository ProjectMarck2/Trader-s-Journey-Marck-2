import type { PoolClient } from 'pg';
import { D, Decimal, roundPct } from '../../common/decimal';
import { NotFoundError } from '../../common/errors';
import { getLocalDateKey, getStartOfLocalDay } from '../../common/time';
import { AccountRiskOverview, calculateAccountRisk } from '../../domain/account-risk';
import { ClosedTradeMetricInput, RiskTrendPoint } from '../../domain/analysis-metrics';
import { calculateDailyLoss, DailyLossResult } from '../../domain/daily-loss';
import { calculateDrawdown, DrawdownResult, EquityEvent } from '../../domain/drawdown';
import { calculatePlannedRR, calculateStopDistancePips, calculateExposureNotional } from '../../domain/position-sizing';
import { evaluateRiskStatus, RiskStatusResult } from '../../domain/risk-status';

export interface LoadedSettings {
  id: string;
  accountId: string;
  riskPerTradePct: string;
  maxRiskLimitPct: string;
  maxDailyLossPct: string;
  maxDrawdownLimitPct: string;
  rrTarget: string;
  positionSizingMode: 'auto' | 'manual';
  updatedAt: Date;
}

export interface LoadedOpenTrade {
  id: string;
  instrumentId: string;
  symbol: string;
  instrumentName: string;
  pipSize: string;
  side: 'buy' | 'sell';
  sizingMode: 'auto' | 'manual';
  entryPrice: string;
  stopLoss: string;
  takeProfit: string | null;
  lots: string;
  contractSize: string;
  quoteCurrency: string;
  quoteToAccountRate: string;
  rateSource: 'same_currency' | 'client_supplied';
  equityAtOpen: string;
  riskAmount: string;
  initialStopLoss: string;
  initialRiskAmount: string;
  initialRiskPct: string;
  openedAt: Date;
  notes: string | null;
  plannedRR: Decimal | null;
  stopDistancePips: Decimal;
  exposureNotional: Decimal;
}

export interface AccountRiskSnapshot {
  accountId: string;
  currency: string;
  initialBalance: Decimal;
  timezone: string;
  localDateKey: string;
  settings: LoadedSettings;
  openTrades: LoadedOpenTrade[];
  overview: AccountRiskOverview;
  dailyLoss: DailyLossResult;
  drawdown: DrawdownResult;
  status: RiskStatusResult;
  unreadAlertCount: number;
}

export async function loadAccountSettings(
  client: PoolClient,
  userId: string,
  accountId: string,
): Promise<LoadedSettings> {
  const res = await client.query<{
    id: string;
    account_id: string;
    risk_per_trade_pct: string;
    max_risk_limit_pct: string;
    max_daily_loss_pct: string;
    max_drawdown_limit_pct: string;
    rr_target: string;
    position_sizing_mode: 'auto' | 'manual';
    updated_at: Date;
  }>(
    `SELECT id, account_id, risk_per_trade_pct, max_risk_limit_pct, max_daily_loss_pct,
            max_drawdown_limit_pct, rr_target, position_sizing_mode, updated_at
       FROM risk_settings
      WHERE user_id = $1 AND account_id = $2`,
    [userId, accountId],
  );
  if ((res.rowCount ?? 0) === 0) throw new NotFoundError('Risk settings not found for account');
  const r = res.rows[0];
  return {
    id: r.id,
    accountId: r.account_id,
    riskPerTradePct: r.risk_per_trade_pct,
    maxRiskLimitPct: r.max_risk_limit_pct,
    maxDailyLossPct: r.max_daily_loss_pct,
    maxDrawdownLimitPct: r.max_drawdown_limit_pct,
    rrTarget: r.rr_target,
    positionSizingMode: r.position_sizing_mode,
    updatedAt: r.updated_at,
  };
}

export async function loadAccountRiskSnapshot(
  client: PoolClient,
  userId: string,
  accountId: string,
  now = new Date(),
): Promise<AccountRiskSnapshot> {
  const acctRes = await client.query<{
    id: string;
    currency: string;
    initial_balance: string;
    equity: string;
  }>(
    `SELECT a.id, a.currency, a.initial_balance, e.equity
       FROM accounts a
       JOIN account_equity e ON e.account_id = a.id
      WHERE a.user_id = $1 AND a.id = $2`,
    [userId, accountId],
  );
  if ((acctRes.rowCount ?? 0) === 0) throw new NotFoundError('Account not found');
  const acct = acctRes.rows[0];

  const userRes = await client.query<{ timezone: string }>('SELECT timezone FROM users WHERE id = $1', [userId]);
  const timezone = userRes.rows[0]?.timezone ?? 'UTC';
  const localDateKey = getLocalDateKey(now, timezone);
  const startOfDay = getStartOfLocalDay(now, timezone);

  const settings = await loadAccountSettings(client, userId, accountId);

  const openRes = await client.query<{
    id: string;
    instrument_id: string;
    symbol: string;
    instrument_name: string;
    pip_size: string;
    side: 'buy' | 'sell';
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
    notes: string | null;
  }>(
    `SELECT t.id, t.instrument_id, i.symbol, i.name AS instrument_name, i.pip_size,
            t.side, t.sizing_mode, t.entry_price, t.stop_loss, t.take_profit,
            t.lots, t.contract_size, t.quote_currency, t.quote_to_account_rate,
            t.rate_source, t.equity_at_open, t.risk_amount, t.initial_stop_loss,
            t.initial_risk_amount, t.initial_risk_pct, t.opened_at, t.notes
       FROM trades t
       JOIN instruments i ON i.id = t.instrument_id
      WHERE t.user_id = $1 AND t.account_id = $2 AND t.status = 'open'
      ORDER BY t.opened_at DESC`,
    [userId, accountId],
  );

  const openTrades: LoadedOpenTrade[] = openRes.rows.map((r) => ({
    id: r.id,
    instrumentId: r.instrument_id,
    symbol: r.symbol,
    instrumentName: r.instrument_name,
    pipSize: r.pip_size,
    side: r.side,
    sizingMode: r.sizing_mode,
    entryPrice: r.entry_price,
    stopLoss: r.stop_loss,
    takeProfit: r.take_profit,
    lots: r.lots,
    contractSize: r.contract_size,
    quoteCurrency: r.quote_currency,
    quoteToAccountRate: r.quote_to_account_rate,
    rateSource: r.rate_source,
    equityAtOpen: r.equity_at_open,
    riskAmount: r.risk_amount,
    initialStopLoss: r.initial_stop_loss,
    initialRiskAmount: r.initial_risk_amount,
    initialRiskPct: r.initial_risk_pct,
    openedAt: r.opened_at,
    notes: r.notes,
    plannedRR: calculatePlannedRR(r.entry_price, r.stop_loss, r.take_profit),
    stopDistancePips: calculateStopDistancePips(r.entry_price, r.stop_loss, r.pip_size),
    exposureNotional: calculateExposureNotional(r.lots, r.contract_size, r.entry_price),
  }));

  const overview = calculateAccountRisk(
    acct.equity,
    openTrades.map((t) => ({
      id: t.id,
      instrumentId: t.instrumentId,
      symbol: t.symbol,
      instrumentName: t.instrumentName,
      riskAmount: t.riskAmount,
    })),
  );

  // Daily loss: realized P&L of trades closed on/after startOfDay ÷ equity at startOfDay.
  const todayPnlRes = await client.query<{ total: string }>(
    `SELECT COALESCE(SUM(realized_pnl), 0)::text AS total
       FROM trades
      WHERE user_id = $1 AND account_id = $2 AND status = 'closed' AND closed_at >= $3`,
    [userId, accountId, startOfDay],
  );
  const realizedPnlToday = D(todayPnlRes.rows[0].total);

  const priorCashRes = await client.query<{ total: string }>(
    `SELECT COALESCE(SUM(amount), 0)::text AS total
       FROM account_transactions
      WHERE user_id = $1 AND account_id = $2 AND occurred_at < $3`,
    [userId, accountId, startOfDay],
  );
  const priorPnlRes = await client.query<{ total: string }>(
    `SELECT COALESCE(SUM(realized_pnl), 0)::text AS total
       FROM trades
      WHERE user_id = $1 AND account_id = $2 AND status = 'closed' AND closed_at < $3`,
    [userId, accountId, startOfDay],
  );
  const startOfDayEquity = D(acct.initial_balance).plus(priorCashRes.rows[0].total).plus(priorPnlRes.rows[0].total);
  const dailyLoss = calculateDailyLoss(realizedPnlToday, startOfDayEquity);

  // Drawdown curve adjusted for cash flows.
  const cashEventsRes = await client.query<{ occurred_at: Date; amount: string }>(
    `SELECT occurred_at, amount FROM account_transactions
      WHERE user_id = $1 AND account_id = $2 ORDER BY occurred_at ASC`,
    [userId, accountId],
  );
  const pnlEventsRes = await client.query<{ closed_at: Date; realized_pnl: string }>(
    `SELECT closed_at, realized_pnl FROM trades
      WHERE user_id = $1 AND account_id = $2 AND status = 'closed' ORDER BY closed_at ASC`,
    [userId, accountId],
  );
  const equityEvents: EquityEvent[] = [
    ...cashEventsRes.rows.map((r) => ({ occurredAt: r.occurred_at, kind: 'cash' as const, amount: r.amount })),
    ...pnlEventsRes.rows.map((r) => ({ occurredAt: r.closed_at, kind: 'pnl' as const, amount: r.realized_pnl })),
  ];
  const drawdown = calculateDrawdown(acct.initial_balance, equityEvents);

  const status = evaluateRiskStatus({
    dailyLossPct: dailyLoss.dailyLossPct,
    maxDailyLossPct: settings.maxDailyLossPct,
    currentDrawdownPct: drawdown.currentDrawdownPct,
    maxDrawdownLimitPct: settings.maxDrawdownLimitPct,
    largestOpenTradeRiskPct: overview.largestTradeRiskPct,
    maxRiskLimitPct: settings.maxRiskLimitPct,
  });

  const unreadRes = await client.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM risk_alerts
      WHERE user_id = $1 AND account_id = $2 AND status = 'new'`,
    [userId, accountId],
  );

  return {
    accountId,
    currency: acct.currency,
    initialBalance: D(acct.initial_balance),
    timezone,
    localDateKey,
    settings,
    openTrades,
    overview,
    dailyLoss,
    drawdown,
    status,
    unreadAlertCount: unreadRes.rows[0]?.n ?? 0,
  };
}

/**
 * Risk Trend (last N trades): point i = open risk % at the moment trade i was opened
 * (including trade i), ÷ equity_at_open of trade i (Requirement A13).
 */
export async function loadRiskTrend(
  client: PoolClient,
  userId: string,
  accountId: string,
  limit = 30,
): Promise<RiskTrendPoint[]> {
  const res = await client.query<{
    id: string;
    opened_at: Date;
    closed_at: Date | null;
    equity_at_open: string;
    initial_risk_amount: string;
  }>(
    `SELECT id, opened_at, closed_at, equity_at_open, initial_risk_amount
       FROM trades
      WHERE user_id = $1 AND account_id = $2
      ORDER BY opened_at ASC, id ASC`,
    [userId, accountId],
  );

  const all = res.rows;
  const startIdx = Math.max(0, all.length - limit);
  const points: RiskTrendPoint[] = [];

  for (let i = startIdx; i < all.length; i++) {
    const t = all[i];
    const eq = D(t.equity_at_open);
    let openRiskAtMoment = D(0);
    for (const other of all) {
      if (other.opened_at.getTime() <= t.opened_at.getTime()) {
        if (other.closed_at === null || other.closed_at.getTime() > t.opened_at.getTime()) {
          openRiskAtMoment = openRiskAtMoment.plus(other.initial_risk_amount);
        }
      }
    }
    const pct = eq.gt(0) ? roundPct(openRiskAtMoment.div(eq).mul(100)) : 0;
    points.push({
      tradeId: t.id,
      index: points.length + 1,
      openedAt: t.opened_at.toISOString(),
      riskPct: pct,
    });
  }

  return points;
}

/** Loads closed trades ordered chronologically with equity immediately before each trade closed. */
export async function loadClosedTradesForMetrics(
  client: PoolClient,
  userId: string,
  accountId: string,
): Promise<ClosedTradeMetricInput[]> {
  const acctRes = await client.query<{ initial_balance: string }>(
    'SELECT initial_balance FROM accounts WHERE user_id = $1 AND id = $2',
    [userId, accountId],
  );
  if ((acctRes.rowCount ?? 0) === 0) throw new NotFoundError('Account not found');

  const cashRes = await client.query<{ occurred_at: Date; amount: string }>(
    `SELECT occurred_at, amount FROM account_transactions
      WHERE user_id = $1 AND account_id = $2 ORDER BY occurred_at ASC`,
    [userId, accountId],
  );
  const tradesRes = await client.query<{ id: string; closed_at: Date; realized_pnl: string }>(
    `SELECT id, closed_at, realized_pnl FROM trades
      WHERE user_id = $1 AND account_id = $2 AND status = 'closed'
      ORDER BY closed_at ASC, id ASC`,
    [userId, accountId],
  );

  let runningEquity = D(acctRes.rows[0].initial_balance);
  let cashIdx = 0;
  const result: ClosedTradeMetricInput[] = [];

  for (const t of tradesRes.rows) {
    while (cashIdx < cashRes.rows.length && cashRes.rows[cashIdx].occurred_at.getTime() <= t.closed_at.getTime()) {
      runningEquity = runningEquity.plus(cashRes.rows[cashIdx].amount);
      cashIdx += 1;
    }
    result.push({
      id: t.id,
      closedAt: t.closed_at,
      realizedPnl: t.realized_pnl,
      equityBeforeTrade: runningEquity,
    });
    runningEquity = runningEquity.plus(t.realized_pnl);
  }

  return result;
}
