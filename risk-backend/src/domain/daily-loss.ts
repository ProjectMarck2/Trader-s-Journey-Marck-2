import { D, Decimal, DecimalInput } from '../common/decimal';

export interface DailyLossResult {
  realizedPnlToday: Decimal;
  startOfDayEquity: Decimal;
  dailyLossAmount: Decimal;
  dailyLossPct: Decimal;
}

/**
 * Daily loss % = max(0, -realized P&L of trades closed today) ÷ equity at start of user's day × 100.
 * Requirements D7, A6.
 */
export function calculateDailyLoss(
  realizedPnlTodayInput: DecimalInput,
  startOfDayEquityInput: DecimalInput,
): DailyLossResult {
  const realizedPnlToday = D(realizedPnlTodayInput);
  const startOfDayEquity = D(startOfDayEquityInput);
  const dailyLossAmount = Decimal.max(D(0), realizedPnlToday.neg());
  const dailyLossPct = startOfDayEquity.gt(0) ? dailyLossAmount.div(startOfDayEquity).mul(100) : D(0);

  return {
    realizedPnlToday,
    startOfDayEquity,
    dailyLossAmount,
    dailyLossPct,
  };
}
