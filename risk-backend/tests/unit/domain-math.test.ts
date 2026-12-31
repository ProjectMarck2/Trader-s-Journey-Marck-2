import { calculateAccountRisk } from '../../src/domain/account-risk';
import { buildAnalysisResult, computeWindowMetrics } from '../../src/domain/analysis-metrics';
import { calculateDailyLoss } from '../../src/domain/daily-loss';
import { calculateDrawdown } from '../../src/domain/drawdown';
import { buildRiskGuidelines, evaluatePreTradeGuidelines } from '../../src/domain/guideline-checks';
import {
  calculateExposureNotional,
  calculatePlannedRR,
  calculatePositionSize,
  calculateRiskAmount,
  calculateStopDistancePips,
  resolveExchangeRate,
} from '../../src/domain/position-sizing';
import { evaluateRiskStatus } from '../../src/domain/risk-status';

const EURUSD = {
  quoteCurrency: 'USD',
  contractSize: '100000',
  pipSize: '0.0001',
  lotStep: '0.01',
  minLot: '0.01',
  maxLot: '100',
};

const USDJPY = {
  quoteCurrency: 'JPY',
  contractSize: '100000',
  pipSize: '0.01',
  lotStep: '0.01',
  minLot: '0.01',
  maxLot: '100',
};

describe('position-sizing domain', () => {
  test('worked example: EURUSD buy on USD account (auto sizing rounds down to 0.04 lots, $12.00 risk)', () => {
    const res = calculatePositionSize({
      equity: '1245.50',
      accountCurrency: 'USD',
      instrument: EURUSD,
      side: 'buy',
      sizingMode: 'auto',
      entryPrice: '1.0850',
      stopLoss: '1.0820',
      takeProfit: '1.0910',
      riskPerTradePct: '1.0',
      maxRiskLimitPct: '2.0',
    });

    expect(res.lots.toFixed(2)).toBe('0.04');
    expect(res.riskAmount.toFixed(2)).toBe('12.00');
    expect(res.riskPct.toFixed(4)).toBe('0.9635');
    expect(res.stopDistancePips.toNumber()).toBe(30);
    expect(res.plannedRR?.toNumber()).toBe(2);
    expect(res.rate.toNumber()).toBe(1);
    expect(res.rateSource).toBe('same_currency');
    expect(res.warnings).toEqual([]);
  });

  test('worked example: USDJPY cross-currency buy with client-supplied rate 0.0066667', () => {
    const risk = calculateRiskAmount({
      entryPrice: '150.00',
      stopLoss: '149.50',
      contractSize: '100000',
      lots: '0.10',
      quoteToAccountRate: '0.0066667',
    });
    expect(risk.toFixed(4)).toBe('33.3335');
    expect(calculateStopDistancePips('150.00', '149.50', '0.01').toNumber()).toBe(50);
    expect(calculateExposureNotional('0.10', '100000', '150.00').toNumber()).toBe(1500000);
    expect(calculatePlannedRR('150.00', '149.50', '151.00')?.toNumber()).toBe(2);
  });

  test('rejects missing or non-positive cross-currency rate', () => {
    expect(() => resolveExchangeRate('JPY', 'USD', undefined)).toThrow();
    expect(() => resolveExchangeRate('JPY', 'USD', '0')).toThrow();
    expect(() => resolveExchangeRate('JPY', 'USD', '-0.5')).toThrow();
  });

  test('rejects non-1 rate when quote currency matches account currency', () => {
    expect(() => resolveExchangeRate('USD', 'USD', '1.05')).toThrow();
    expect(resolveExchangeRate('USD', 'USD', undefined).rate.toNumber()).toBe(1);
  });

  test('manual sizing above Risk Per Trade but within cap returns warning', () => {
    const res = calculatePositionSize({
      equity: '1245.50',
      accountCurrency: 'USD',
      instrument: EURUSD,
      side: 'buy',
      sizingMode: 'manual',
      manualLots: '0.06',
      entryPrice: '1.0850',
      stopLoss: '1.0820',
      riskPerTradePct: '1.0',
      maxRiskLimitPct: '2.0',
    });
    expect(res.riskAmount.toFixed(2)).toBe('18.00');
    expect(res.warnings.length).toBe(1);
  });

  test('manual sizing above Max Risk Limit hard cap throws RiskLimitExceededError', () => {
    expect(() =>
      calculatePositionSize({
        equity: '1245.50',
        accountCurrency: 'USD',
        instrument: EURUSD,
        side: 'buy',
        sizingMode: 'manual',
        manualLots: '0.10',
        entryPrice: '1.0850',
        stopLoss: '1.0820',
        riskPerTradePct: '1.0',
        maxRiskLimitPct: '2.0',
      }),
    ).toThrow(/Max Risk Limit/);
  });

  test('sell trade validates stop above entry and TP below entry', () => {
    const res = calculatePositionSize({
      equity: '10000',
      accountCurrency: 'USD',
      instrument: USDJPY,
      side: 'sell',
      sizingMode: 'manual',
      manualLots: '0.10',
      entryPrice: '150.00',
      stopLoss: '150.50',
      takeProfit: '149.00',
      quoteToAccountRate: '0.0066667',
      riskPerTradePct: '1.0',
      maxRiskLimitPct: '2.0',
    });
    expect(res.rateSource).toBe('client_supplied');
    expect(res.plannedRR?.toNumber()).toBe(2);
  });
});

describe('account-risk, daily-loss, drawdown, and risk-status', () => {
  test('groups open trades by instrument and computes exact open/available %', () => {
    const overview = calculateAccountRisk('1245.50', [
      { id: '1', instrumentId: 'a', symbol: 'EURUSD', instrumentName: 'Euro / USD', riskAmount: '12.45' },
      { id: '2', instrumentId: 'b', symbol: 'GBPUSD', instrumentName: 'GBP / USD', riskAmount: '14.20' },
      { id: '3', instrumentId: 'c', symbol: 'XAUUSD', instrumentName: 'Gold / USD', riskAmount: '11.80' },
    ]);
    expect(overview.openRiskAmount.toFixed(2)).toBe('38.45');
    expect(overview.openRiskPct.toDecimalPlaces(2).toNumber()).toBe(3.09);
    expect(overview.availablePct.toDecimalPlaces(2).toNumber()).toBe(96.91);
    expect(overview.byInstrument.map((i) => i.symbol)).toEqual(['GBPUSD', 'EURUSD', 'XAUUSD']);
  });

  test('daily loss clamps positive realized P&L to zero', () => {
    expect(calculateDailyLoss('50', '1000').dailyLossPct.toNumber()).toBe(0);
    expect(calculateDailyLoss('-25', '1000').dailyLossPct.toNumber()).toBe(2.5);
  });

  test('drawdown adjusts peak for withdrawals so withdrawals are not losses', () => {
    const dd = calculateDrawdown('1000', [
      { occurredAt: new Date('2026-01-01T00:00:00Z'), kind: 'pnl', amount: '200' },
      { occurredAt: new Date('2026-01-02T00:00:00Z'), kind: 'cash', amount: '-500' },
    ]);
    expect(dd.currentEquity.toNumber()).toBe(700);
    expect(dd.peakEquity.toNumber()).toBe(700);
    expect(dd.currentDrawdownPct.toNumber()).toBe(0);
    expect(dd.maxDrawdownPct.toNumber()).toBe(0);
  });

  test('risk status uses Safe < 75%, Caution 75..100%, Danger >= 100%', () => {
    expect(
      evaluateRiskStatus({
        dailyLossPct: '1.0',
        maxDailyLossPct: '3.0',
        currentDrawdownPct: '2.0',
        maxDrawdownLimitPct: '10.0',
        largestOpenTradeRiskPct: '1.0',
        maxRiskLimitPct: '2.0',
      }).status,
    ).toBe('Safe');

    expect(
      evaluateRiskStatus({
        dailyLossPct: '2.25',
        maxDailyLossPct: '3.0',
        currentDrawdownPct: '0',
        maxDrawdownLimitPct: '10.0',
        largestOpenTradeRiskPct: '1.0',
        maxRiskLimitPct: '2.0',
      }).status,
    ).toBe('Caution');

    expect(
      evaluateRiskStatus({
        dailyLossPct: '3.0',
        maxDailyLossPct: '3.0',
        currentDrawdownPct: '0',
        maxDrawdownLimitPct: '10.0',
        largestOpenTradeRiskPct: '1.0',
        maxRiskLimitPct: '2.0',
      }).status,
    ).toBe('Danger');
  });
});

describe('analysis-metrics and guidelines', () => {
  test('returns null profitFactor when no losses and null sharpe when < 2 trades', () => {
    const m = computeWindowMetrics([
      { id: '1', closedAt: new Date(), realizedPnl: '100', equityBeforeTrade: '1000' },
    ]);
    expect(m.winRatePct?.toNumber()).toBe(100);
    expect(m.profitFactor).toBeNull();
    expect(m.sharpeRatio).toBeNull();
    expect(m.realizedRR).toBeNull();
  });

  test('computes profitFactor, winRate, realizedRR, and Sharpe for mixed trades', () => {
    const res = buildAnalysisResult({
      windowSize: 30,
      rrTarget: '2.0',
      riskTrend: [],
      allClosedTradesAsc: [
        { id: '1', closedAt: new Date('2026-01-01'), realizedPnl: '200', equityBeforeTrade: '1000' },
        { id: '2', closedAt: new Date('2026-01-02'), realizedPnl: '-100', equityBeforeTrade: '1200' },
        { id: '3', closedAt: new Date('2026-01-03'), realizedPnl: '0', equityBeforeTrade: '1100' },
      ],
    });
    expect(res.winRate.value).toBe(33.33);
    expect(res.profitFactor.value).toBe(2);
    expect(res.riskReward.realized).toBe(2);
    expect(res.riskReward.targetMet).toBe(true);
    expect(res.sharpeRatio.dataSufficient).toBe(true);
  });

  test('guideline checks return blocked only on hard cap exceeded', () => {
    const settings = {
      riskPerTradePct: '1.0',
      maxRiskLimitPct: '2.0',
      maxDailyLossPct: '3.0',
      maxDrawdownLimitPct: '10.0',
      rrTarget: '2.0',
    };
    expect(buildRiskGuidelines(settings)).toHaveLength(4);
    expect(
      evaluatePreTradeGuidelines({
        settings,
        plannedRiskPct: '2.5',
        dailyLossPct: '0',
        currentDrawdownPct: '0',
        plannedRR: '2.5',
      }).verdict,
    ).toBe('blocked');
    expect(
      evaluatePreTradeGuidelines({
        settings,
        plannedRiskPct: '1.5',
        dailyLossPct: '0',
        currentDrawdownPct: '0',
        plannedRR: '1.5',
      }).verdict,
    ).toBe('warning');
    expect(
      evaluatePreTradeGuidelines({
        settings,
        plannedRiskPct: '1.0',
        dailyLossPct: '0',
        currentDrawdownPct: '0',
        plannedRR: null,
      }).verdict,
    ).toBe('ok');
  });
});
