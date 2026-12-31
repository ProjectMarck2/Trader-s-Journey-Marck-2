import { D, Decimal, DecimalInput, roundPct } from '../common/decimal';

export type RiskStatus = 'Safe' | 'Caution' | 'Danger';

export interface StatusUtilizationBreakdown {
  dailyLossUtilizationPct: number;
  drawdownUtilizationPct: number;
  largestTradeUtilizationPct: number;
  worstUtilizationPct: number;
}

export interface RiskStatusResult {
  status: RiskStatus;
  message: string;
  utilization: StatusUtilizationBreakdown;
}

const MESSAGES: Record<RiskStatus, string> = {
  Safe: 'Your risk is under control',
  Caution: 'Approaching one or more configured risk limits',
  Danger: 'One or more configured risk limits have been reached or exceeded',
};

/**
 * Overall status = worst of three utilizations (Requirements D4, A8):
 *   1. daily loss ÷ Max Daily Loss
 *   2. current drawdown ÷ Max Drawdown Limit
 *   3. largest open-trade risk % ÷ Max Risk Limit
 * Thresholds: Safe < 75%, Caution 75% to < 100%, Danger >= 100%.
 */
export function evaluateRiskStatus(params: {
  dailyLossPct: DecimalInput;
  maxDailyLossPct: DecimalInput;
  currentDrawdownPct: DecimalInput;
  maxDrawdownLimitPct: DecimalInput;
  largestOpenTradeRiskPct: DecimalInput;
  maxRiskLimitPct: DecimalInput;
}): RiskStatusResult {
  const pctOf = (value: DecimalInput, limit: DecimalInput): Decimal => {
    const lim = D(limit);
    if (lim.lte(0)) return D(0);
    return D(value).div(lim).mul(100);
  };

  const dailyU = pctOf(params.dailyLossPct, params.maxDailyLossPct);
  const drawdownU = pctOf(params.currentDrawdownPct, params.maxDrawdownLimitPct);
  const tradeU = pctOf(params.largestOpenTradeRiskPct, params.maxRiskLimitPct);
  const worst = Decimal.max(dailyU, drawdownU, tradeU);

  let status: RiskStatus = 'Safe';
  if (worst.gte(100)) status = 'Danger';
  else if (worst.gte(75)) status = 'Caution';

  return {
    status,
    message: MESSAGES[status],
    utilization: {
      dailyLossUtilizationPct: roundPct(dailyU),
      drawdownUtilizationPct: roundPct(drawdownU),
      largestTradeUtilizationPct: roundPct(tradeU),
      worstUtilizationPct: roundPct(worst),
    },
  };
}
