import { D, Decimal, DecimalInput, roundMoney, roundPct } from '../common/decimal';

export interface OpenTradeRiskInput {
  id: string;
  instrumentId: string;
  symbol: string;
  instrumentName: string;
  riskAmount: DecimalInput;
}

export interface InstrumentRiskSummary {
  instrumentId: string;
  symbol: string;
  name: string;
  riskAmount: number;
  riskPct: number;
  tradeCount: number;
}

export interface AccountRiskOverview {
  totalEquity: Decimal;
  openRiskAmount: Decimal;
  openRiskPct: Decimal;
  availablePct: Decimal;
  largestTradeRiskPct: Decimal;
  openTradeCount: number;
  byInstrument: InstrumentRiskSummary[];
}

/**
 * Account Risk % = Σ(open trade risk amounts) ÷ equity × 100 (Requirements D3, A8).
 * Available % = max(0, 100 - Open Risk %).
 */
export function calculateAccountRisk(equityInput: DecimalInput, openTrades: OpenTradeRiskInput[]): AccountRiskOverview {
  const totalEquity = D(equityInput);
  let openRiskAmount = D(0);
  let largestTradeRiskPct = D(0);

  const grouped = new Map<
    string,
    { instrumentId: string; symbol: string; name: string; riskAmount: Decimal; tradeCount: number }
  >();

  for (const t of openTrades) {
    const risk = D(t.riskAmount);
    openRiskAmount = openRiskAmount.plus(risk);
    if (totalEquity.gt(0)) {
      const pct = risk.div(totalEquity).mul(100);
      if (pct.gt(largestTradeRiskPct)) largestTradeRiskPct = pct;
    }
    const existing = grouped.get(t.instrumentId);
    if (existing) {
      existing.riskAmount = existing.riskAmount.plus(risk);
      existing.tradeCount += 1;
    } else {
      grouped.set(t.instrumentId, {
        instrumentId: t.instrumentId,
        symbol: t.symbol,
        name: t.instrumentName,
        riskAmount: risk,
        tradeCount: 1,
      });
    }
  }

  const openRiskPct = totalEquity.gt(0) ? openRiskAmount.div(totalEquity).mul(100) : D(0);
  const availablePct = Decimal.max(D(0), D(100).minus(openRiskPct));

  const byInstrument: InstrumentRiskSummary[] = Array.from(grouped.values())
    .sort((a, b) => b.riskAmount.cmp(a.riskAmount))
    .map((g) => ({
      instrumentId: g.instrumentId,
      symbol: g.symbol,
      name: g.name,
      riskAmount: roundMoney(g.riskAmount),
      riskPct: totalEquity.gt(0) ? roundPct(g.riskAmount.div(totalEquity).mul(100)) : 0,
      tradeCount: g.tradeCount,
    }));

  return {
    totalEquity,
    openRiskAmount,
    openRiskPct,
    availablePct,
    largestTradeRiskPct,
    openTradeCount: openTrades.length,
    byInstrument,
  };
}
