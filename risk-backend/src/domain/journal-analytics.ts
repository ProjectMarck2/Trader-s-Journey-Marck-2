import { D, Decimal, roundMoney, roundPct, roundRatio } from '../common/decimal';
import { classifyAssetClass, normalizePairSymbol, PairAssetClass } from './pair-classifier';

export interface ClosedTradeRecord {
  id: string;
  symbol: string;
  realizedPnl: string;
  closedAt: Date;
}

export type AnalyticsPeriod = 'daily' | 'weekly' | 'monthly' | 'yearly';

export function buildCalendarMonth(trades: ClosedTradeRecord[], year: number, month: number) {
  const prefix = `${year}-${String(month).padStart(2, '0')}-`;
  const byDay = new Map<string, { pnl: Decimal; count: number }>();

  let monthPnl = D(0);
  let wins = 0;
  let total = 0;

  for (const t of trades) {
    const dayKey = t.closedAt.toISOString().slice(0, 10);
    if (!dayKey.startsWith(prefix)) continue;
    const pnl = D(t.realizedPnl);
    total += 1;
    if (pnl.gt(0)) wins += 1;
    monthPnl = monthPnl.plus(pnl);

    const cur = byDay.get(dayKey) ?? { pnl: D(0), count: 0 };
    cur.pnl = cur.pnl.plus(pnl);
    cur.count += 1;
    byDay.set(dayKey, cur);
  }

  const days = Array.from(byDay.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, v]) => ({
      date,
      net_pnl: roundMoney(v.pnl),
      trade_count: v.count,
      status: v.pnl.gt(0) ? 'win' : v.pnl.lt(0) ? 'loss' : 'breakeven',
    }));

  let bestDay: { date: string; net_pnl: number } | null = null;
  let worstDay: { date: string; net_pnl: number } | null = null;
  for (const d of days) {
    if (!bestDay || d.net_pnl > bestDay.net_pnl) bestDay = { date: d.date, net_pnl: d.net_pnl };
    if (!worstDay || d.net_pnl < worstDay.net_pnl) worstDay = { date: d.date, net_pnl: d.net_pnl };
  }

  return {
    year,
    month,
    monthly_net_pnl: roundMoney(monthPnl),
    total_trades: total,
    win_rate: total > 0 ? roundPct(D(wins).div(total).mul(100)) : 0,
    best_day: bestDay,
    worst_day: worstDay,
    days,
  };
}

function periodStartFor(period: AnalyticsPeriod, now: Date): Date {
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  const d = now.getUTCDate();
  if (period === 'daily') return new Date(Date.UTC(y, m, d));
  if (period === 'weekly') return new Date(Date.UTC(y, m, d - 6));
  if (period === 'monthly') return new Date(Date.UTC(y, m, 1));
  return new Date(Date.UTC(y, 0, 1));
}

export function buildPerformanceAnalytics(
  allClosedAsc: ClosedTradeRecord[],
  period: AnalyticsPeriod,
  now = new Date(),
) {
  const start = periodStartFor(period, now);
  const filtered = allClosedAsc.filter((t) => t.closedAt.getTime() >= start.getTime());

  const sumSince = (p: AnalyticsPeriod) => {
    const s = periodStartFor(p, now);
    return roundMoney(
      allClosedAsc
        .filter((t) => t.closedAt.getTime() >= s.getTime())
        .reduce((acc, t) => acc.plus(t.realizedPnl), D(0)),
    );
  };

  let netPnl = D(0);
  let grossWin = D(0);
  let grossLoss = D(0);
  let winCount = 0;
  let lossCount = 0;

  const dayMap = new Map<string, Decimal>();
  const pairMap = new Map<string, { assetClass: PairAssetClass; pnl: Decimal; count: number }>();
  const equityCurve: Array<{ date: string; cumulative_pnl: number }> = [];
  let running = D(0);

  for (const t of filtered) {
    const pnl = D(t.realizedPnl);
    netPnl = netPnl.plus(pnl);
    running = running.plus(pnl);
    const dayKey = t.closedAt.toISOString().slice(0, 10);
    dayMap.set(dayKey, (dayMap.get(dayKey) ?? D(0)).plus(pnl));

    if (pnl.gt(0)) {
      winCount += 1;
      grossWin = grossWin.plus(pnl);
    } else if (pnl.lt(0)) {
      lossCount += 1;
      grossLoss = grossLoss.plus(pnl.abs());
    }

    const pair = normalizePairSymbol(t.symbol);
    const cur = pairMap.get(pair) ?? { assetClass: classifyAssetClass(pair), pnl: D(0), count: 0 };
    cur.pnl = cur.pnl.plus(pnl);
    cur.count += 1;
    pairMap.set(pair, cur);

    equityCurve.push({ date: dayKey, cumulative_pnl: roundMoney(running) });
  }

  let bestDay: { date: string; net_pnl: number } | null = null;
  let worstDay: { date: string; net_pnl: number } | null = null;
  for (const [date, p] of dayMap.entries()) {
    const n = roundMoney(p);
    if (!bestDay || n > bestDay.net_pnl) bestDay = { date, net_pnl: n };
    if (!worstDay || n < worstDay.net_pnl) worstDay = { date, net_pnl: n };
  }

  const profitByPair = Array.from(pairMap.entries())
    .sort((a, b) => b[1].pnl.cmp(a[1].pnl))
    .map(([pair, v]) => ({
      pair,
      asset_class: v.assetClass,
      net_pnl: roundMoney(v.pnl),
      trade_count: v.count,
    }));

  return {
    period,
    net_pnl: roundMoney(netPnl),
    total_trades: filtered.length,
    trading_days: dayMap.size,
    win_rate: filtered.length > 0 ? roundPct(D(winCount).div(filtered.length).mul(100)) : 0,
    profit_factor: grossLoss.gt(0) ? roundRatio(grossWin.div(grossLoss)) : null,
    avg_win: winCount > 0 ? roundMoney(grossWin.div(winCount)) : 0,
    avg_loss: lossCount > 0 ? roundMoney(grossLoss.div(lossCount).neg()) : 0,
    best_day: bestDay,
    worst_day: worstDay,
    equity_curve: equityCurve,
    win_loss_breakdown: {
      win_count: winCount,
      loss_count: lossCount,
      gross_win: roundMoney(grossWin),
      gross_loss: roundMoney(grossLoss),
      best_pair: profitByPair.length > 0 ? profitByPair[0].pair : null,
    },
    profit_by_pair: profitByPair,
    period_snapshots: {
      daily: sumSince('daily'),
      weekly: sumSince('weekly'),
      monthly: sumSince('monthly'),
      yearly: sumSince('yearly'),
    },
  };
}
