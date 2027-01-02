import { buildCalendarMonth, buildPerformanceAnalytics } from '../../src/domain/journal-analytics';
import { parseTradeScreenshotInput } from '../../src/domain/ocr-parser';
import { normalizeAndClassifyPair } from '../../src/domain/pair-classifier';

describe('pair normalization & auto-classification', () => {
  test('normalizes and classifies Forex, Crypto, Metal, Oil, Index', () => {
    expect(normalizeAndClassifyPair('eurusd')).toMatchObject({ symbol: 'EUR/USD', assetClass: 'FOREX' });
    expect(normalizeAndClassifyPair('xauusd')).toMatchObject({ symbol: 'XAU/USD', assetClass: 'METAL' });
    expect(normalizeAndClassifyPair('btcusdt')).toMatchObject({ symbol: 'BTC/USDT', assetClass: 'CRYPTO' });
    expect(normalizeAndClassifyPair('usoil')).toMatchObject({ symbol: 'USOIL', assetClass: 'OIL' });
    expect(normalizeAndClassifyPair('nas100')).toMatchObject({ symbol: 'NAS100', assetClass: 'INDEX' });
  });
});

describe('OCR trade parser', () => {
  test('parses MT4/MT5 ticket text and preserves negative loss P&L', () => {
    const parsed = parseTradeScreenshotInput({
      rawText: `
        EURUSD sell 0.10
        1,0850 -> 1,0880
        S/L
        1,0880
        T/P: 1,0790
        Profit: -30.00
        2027.01.02 09:15 11:45
      `,
    });
    expect(parsed.pair).toBe('EUR/USD');
    expect(parsed.side).toBe('SELL');
    expect(parsed.lots).toBe('0.1');
    expect(parsed.entry).toBe('1.085');
    expect(parsed.exit).toBe('1.088');
    expect(parsed.sl).toBe('1.088');
    expect(parsed.tp).toBe('1.079');
    expect(parsed.pnl).toBe('-30');
    expect(parsed.date).toBe('2027-01-02');
    expect(parsed.open_time).toBe('09:15');
    expect(parsed.close_time).toBe('11:45');
  });

  test('parses TradingView right-axis colored boxes (Green above Red = BUY, SL hit = Exit SL)', () => {
    const parsed = parseTradeScreenshotInput({
      axisBoxes: [
        { color: 'green', price: '1.0910', y: 100 },
        { color: 'grey', price: '1.0850', y: 200 },
        { color: 'red', price: '1.0820', y: 280 },
      ],
      outcomeHint: 'sl',
    });
    expect(parsed.side).toBe('BUY');
    expect(parsed.entry).toBe('1.085');
    expect(parsed.tp).toBe('1.091');
    expect(parsed.sl).toBe('1.082');
    expect(parsed.exit).toBe('1.082');
  });

  test('Red above Green = SELL, profit hit = Exit TP', () => {
    const parsed = parseTradeScreenshotInput({
      axisBoxes: [
        { color: 'red', price: '2660.00', y: 90 },
        { color: 'grey', price: '2650.00', y: 180 },
        { color: 'green', price: '2620.00', y: 310 },
      ],
      outcomeHint: 'profit',
    });
    expect(parsed.side).toBe('SELL');
    expect(parsed.exit).toBe('2620');
  });
});

describe('journal analytics (decimal.js)', () => {
  const trades = [
    { id: '1', symbol: 'EURUSD', realizedPnl: '120.50', closedAt: new Date('2027-01-01T10:00:00Z') },
    { id: '2', symbol: 'EURUSD', realizedPnl: '-40.25', closedAt: new Date('2027-01-01T14:00:00Z') },
    { id: '3', symbol: 'XAUUSD', realizedPnl: '-60.00', closedAt: new Date('2027-01-02T09:00:00Z') },
  ];

  test('buildCalendarMonth aggregates daily net P&L accurately', () => {
    const cal = buildCalendarMonth(trades, 2027, 1);
    expect(cal.monthly_net_pnl).toBe(20.25);
    expect(cal.total_trades).toBe(3);
    expect(cal.best_day).toEqual({ date: '2027-01-01', net_pnl: 80.25 });
    expect(cal.worst_day).toEqual({ date: '2027-01-02', net_pnl: -60 });
  });

  test('buildPerformanceAnalytics computes equity curve, profit factor, and pair breakdown', () => {
    const perf = buildPerformanceAnalytics(trades, 'monthly', new Date('2027-01-10T00:00:00Z'));
    expect(perf.net_pnl).toBe(20.25);
    expect(perf.win_loss_breakdown.win_count).toBe(1);
    expect(perf.win_loss_breakdown.loss_count).toBe(2);
    expect(perf.equity_curve[perf.equity_curve.length - 1].cumulative_pnl).toBe(20.25);
    expect(perf.profit_by_pair[0].pair).toBe('EUR/USD');
  });
});
