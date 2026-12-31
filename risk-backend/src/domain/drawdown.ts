import { D, Decimal, DecimalInput } from '../common/decimal';

export interface EquityEvent {
  occurredAt: Date;
  kind: 'cash' | 'pnl';
  amount: DecimalInput;
}

export interface DrawdownResult {
  currentEquity: Decimal;
  peakEquity: Decimal;
  currentDrawdownPct: Decimal;
  maxDrawdownPct: Decimal;
}

/**
 * Computes current drawdown and max historical drawdown with peak equity adjusted
 * for deposits/withdrawals so withdrawals never look like trading losses (Requirement A7).
 */
export function calculateDrawdown(initialBalanceInput: DecimalInput, events: EquityEvent[]): DrawdownResult {
  let equity = D(initialBalanceInput);
  let peak = equity;
  let maxDrawdownPct = D(0);

  const sorted = [...events].sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());

  for (const ev of sorted) {
    const amt = D(ev.amount);
    if (ev.kind === 'cash') {
      equity = equity.plus(amt);
      // Adjust peak by the exact cash movement so deposits/withdrawals do not distort drawdown.
      peak = peak.plus(amt);
      if (peak.lt(equity)) peak = equity;
    } else {
      equity = equity.plus(amt);
      if (equity.gt(peak)) {
        peak = equity;
      } else if (peak.gt(0)) {
        const dd = peak.minus(equity).div(peak).mul(100);
        if (dd.gt(maxDrawdownPct)) maxDrawdownPct = dd;
      }
    }
  }

  const currentDrawdownPct =
    peak.gt(0) && peak.gt(equity) ? peak.minus(equity).div(peak).mul(100) : D(0);

  return {
    currentEquity: equity,
    peakEquity: peak,
    currentDrawdownPct,
    maxDrawdownPct,
  };
}
