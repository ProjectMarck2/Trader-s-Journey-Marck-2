import { D, Decimal, DecimalInput, roundPct, roundRatio } from '../common/decimal';
import { calculateDrawdown, EquityEvent } from './drawdown';

export interface ClosedTradeMetricInput {
  id: string;
  closedAt: Date;
  realizedPnl: DecimalInput;
  equityBeforeTrade: DecimalInput;
}

export interface RiskTrendPoint {
  tradeId: string;
  index: number;
  openedAt: string;
  riskPct: number;
}

export interface MetricWithDelta {
  value: number | null;
  delta: number | null;
  dataSufficient: boolean;
}

export interface WindowMetrics {
  tradeCount: number;
  winRatePct: Decimal | null;
  profitFactor: Decimal | null;
  maxDrawdownPct: Decimal | null;
  sharpeRatio: Decimal | null;
  realizedRR: Decimal | null;
}

export interface AnalysisResult {
  windowSize: number;
  riskTrend: RiskTrendPoint[];
  winRate: MetricWithDelta;
  profitFactor: MetricWithDelta;
  maxDrawdown: MetricWithDelta;
  sharpeRatio: MetricWithDelta;
  riskReward: {
    realized: number | null;
    target: number;
    targetMet: boolean | null;
    dataSufficient: boolean;
  };
}

function sampleStdDev(values: Decimal[], mean: Decimal): Decimal {
  if (values.length < 2) return D(0);
  let sumSq = D(0);
  for (const v of values) {
    const diff = v.minus(mean);
    sumSq = sumSq.plus(diff.mul(diff));
  }
  return sumSq.div(values.length - 1).sqrt();
}

/**
 * Pure metrics over a single window of closed trades (Requirements D8, A10–A12).
 * - Win: P&L > 0; Loss: P&L < 0; Break-even counts in total trades only.
 * - Profit Factor: gross profit ÷ gross loss; null if no losses.
 * - Sharpe (per-trade, 0% risk-free): mean(r) ÷ sampleStdev(r), r = pnl ÷ equityBeforeTrade.
 *   null if < 2 trades or stdev == 0.
 * - Realized R/R: avg win ÷ avg loss; null if no wins or no losses.
 */
export function computeWindowMetrics(trades: ClosedTradeMetricInput[]): WindowMetrics {
  if (trades.length === 0) {
    return {
      tradeCount: 0,
      winRatePct: null,
      profitFactor: null,
      maxDrawdownPct: null,
      sharpeRatio: null,
      realizedRR: null,
    };
  }

  let wins = 0;
  let losses = 0;
  let grossProfit = D(0);
  let grossLoss = D(0);
  const returns: Decimal[] = [];

  for (const t of trades) {
    const pnl = D(t.realizedPnl);
    if (pnl.gt(0)) {
      wins += 1;
      grossProfit = grossProfit.plus(pnl);
    } else if (pnl.lt(0)) {
      losses += 1;
      grossLoss = grossLoss.plus(pnl.abs());
    }
    const eqBefore = D(t.equityBeforeTrade);
    if (eqBefore.gt(0)) {
      returns.push(pnl.div(eqBefore));
    }
  }

  const winRatePct = D(wins).div(trades.length).mul(100);
  const profitFactor = grossLoss.gt(0) ? grossProfit.div(grossLoss) : null;

  let realizedRR: Decimal | null = null;
  if (wins > 0 && losses > 0) {
    const avgWin = grossProfit.div(wins);
    const avgLoss = grossLoss.div(losses);
    realizedRR = avgLoss.gt(0) ? avgWin.div(avgLoss) : null;
  }

  let sharpeRatio: Decimal | null = null;
  if (returns.length >= 2) {
    const sum = returns.reduce((acc, r) => acc.plus(r), D(0));
    const mean = sum.div(returns.length);
    const sd = sampleStdDev(returns, mean);
    if (sd.gt(0)) sharpeRatio = mean.div(sd);
  }

  const baseEq = D(trades[0].equityBeforeTrade).gt(0) ? D(trades[0].equityBeforeTrade) : D(100);
  const events: EquityEvent[] = trades.map((t) => ({
    occurredAt: t.closedAt,
    kind: 'pnl',
    amount: t.realizedPnl,
  }));
  const dd = calculateDrawdown(baseEq, events);

  return {
    tradeCount: trades.length,
    winRatePct,
    profitFactor,
    maxDrawdownPct: dd.maxDrawdownPct,
    sharpeRatio,
    realizedRR,
  };
}

function withDelta(
  current: Decimal | null,
  previous: Decimal | null,
  formatter: (d: Decimal) => number,
  negate = false,
): MetricWithDelta {
  if (current === null) {
    return { value: null, delta: null, dataSufficient: false };
  }
  const cVal = formatter(negate ? current.neg() : current);
  const dVal =
    previous !== null ? formatter((negate ? current.neg() : current).minus(negate ? previous.neg() : previous)) : null;
  return {
    value: cVal,
    delta: dVal,
    dataSufficient: true,
  };
}

export function buildAnalysisResult(params: {
  windowSize: number;
  rrTarget: DecimalInput;
  riskTrend: RiskTrendPoint[];
  allClosedTradesAsc: ClosedTradeMetricInput[];
}): AnalysisResult {
  const { windowSize, allClosedTradesAsc, riskTrend } = params;
  const target = D(params.rrTarget);

  const total = allClosedTradesAsc.length;
  const currentStart = Math.max(0, total - windowSize);
  const currentWindow = allClosedTradesAsc.slice(currentStart);
  const previousStart = Math.max(0, currentStart - windowSize);
  const previousWindow = allClosedTradesAsc.slice(previousStart, currentStart);

  const current = computeWindowMetrics(currentWindow);
  const previous = computeWindowMetrics(previousWindow);

  const realizedRRNum = current.realizedRR !== null ? roundRatio(current.realizedRR) : null;
  const targetNum = roundRatio(target);

  return {
    windowSize,
    riskTrend,
    winRate: withDelta(current.winRatePct, previous.winRatePct, roundPct),
    profitFactor: withDelta(current.profitFactor, previous.profitFactor, roundRatio),
    // Drawdown is displayed as negative percentage in Mark 2 Risk Analysis (e.g. -5.7%)
    maxDrawdown: withDelta(current.maxDrawdownPct, previous.maxDrawdownPct, roundPct, true),
    sharpeRatio: withDelta(current.sharpeRatio, previous.sharpeRatio, roundRatio),
    riskReward: {
      realized: realizedRRNum,
      target: targetNum,
      targetMet: current.realizedRR !== null ? current.realizedRR.gte(target) : null,
      dataSufficient: current.realizedRR !== null,
    },
  };
}
