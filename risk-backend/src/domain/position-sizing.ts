import { D, Decimal, DecimalInput, floorToStep, isMultipleOfStep } from '../common/decimal';
import { RiskLimitExceededError, ValidationError } from '../common/errors';

export type TradeSide = 'buy' | 'sell';
export type SizingMode = 'auto' | 'manual';
export type RateSource = 'same_currency' | 'client_supplied';

export interface InstrumentSpec {
  quoteCurrency: string;
  contractSize: DecimalInput;
  pipSize: DecimalInput;
  lotStep: DecimalInput;
  minLot: DecimalInput;
  maxLot: DecimalInput;
}

export interface ExchangeRateResolution {
  rate: Decimal;
  rateSource: RateSource;
}

/**
 * Resolves the quote-to-account FX snapshot rule (Requirements D12, A3):
 * - same currency => rate is strictly 1, source = 'same_currency'
 * - cross currency => client must supply positive rate, source = 'client_supplied'
 */
export function resolveExchangeRate(
  quoteCurrency: string,
  accountCurrency: string,
  quoteToAccountRate?: DecimalInput | null,
): ExchangeRateResolution {
  const quote = quoteCurrency.toUpperCase();
  const account = accountCurrency.toUpperCase();
  if (quote === account) {
    if (quoteToAccountRate !== undefined && quoteToAccountRate !== null && !D(quoteToAccountRate).eq(1)) {
      throw new ValidationError([
        { field: 'quoteToAccountRate', message: 'Rate must be 1 when quote currency matches account currency' },
      ]);
    }
    return { rate: D(1), rateSource: 'same_currency' };
  }
  if (quoteToAccountRate === undefined || quoteToAccountRate === null) {
    throw new ValidationError([
      {
        field: 'quoteToAccountRate',
        message: `Exchange rate from ${quote} to ${account} is required for cross-currency trades`,
      },
    ]);
  }
  const rate = D(quoteToAccountRate);
  if (rate.lte(0)) {
    throw new ValidationError([{ field: 'quoteToAccountRate', message: 'Exchange rate must be greater than zero' }]);
  }
  return { rate, rateSource: 'client_supplied' };
}

/** Validates stop-loss and optional take-profit sit on the correct sides of entry. */
export function validatePriceSides(
  side: TradeSide,
  entryPrice: DecimalInput,
  stopLoss: DecimalInput,
  takeProfit?: DecimalInput | null,
): void {
  const entry = D(entryPrice);
  const stop = D(stopLoss);
  if (entry.lte(0)) throw new ValidationError([{ field: 'entryPrice', message: 'Entry price must be positive' }]);
  if (stop.lte(0)) throw new ValidationError([{ field: 'stopLoss', message: 'Stop loss must be positive' }]);

  if (side === 'buy') {
    if (stop.gte(entry)) {
      throw new ValidationError([{ field: 'stopLoss', message: 'For buy trades, stop loss must be below entry price' }]);
    }
    if (takeProfit !== undefined && takeProfit !== null && D(takeProfit).lte(entry)) {
      throw new ValidationError([{ field: 'takeProfit', message: 'For buy trades, take profit must be above entry price' }]);
    }
  } else {
    if (stop.lte(entry)) {
      throw new ValidationError([{ field: 'stopLoss', message: 'For sell trades, stop loss must be above entry price' }]);
    }
    if (takeProfit !== undefined && takeProfit !== null && D(takeProfit).gte(entry)) {
      throw new ValidationError([{ field: 'takeProfit', message: 'For sell trades, take profit must be below entry price' }]);
    }
  }
}

/** Risk amount in account currency: |entry - stop| * contractSize * lots * quoteToAccountRate. */
export function calculateRiskAmount(params: {
  entryPrice: DecimalInput;
  stopLoss: DecimalInput;
  contractSize: DecimalInput;
  lots: DecimalInput;
  quoteToAccountRate: DecimalInput;
}): Decimal {
  const distance = D(params.entryPrice).minus(D(params.stopLoss)).abs();
  return distance.mul(D(params.contractSize)).mul(D(params.lots)).mul(D(params.quoteToAccountRate));
}

/** Display-only stop distance in pips: |entry - stop| / pipSize. */
export function calculateStopDistancePips(
  entryPrice: DecimalInput,
  stopLoss: DecimalInput,
  pipSize: DecimalInput,
): Decimal {
  return D(entryPrice).minus(D(stopLoss)).abs().div(D(pipSize));
}

/** Notional exposure in quote currency: lots * contractSize * entryPrice. */
export function calculateExposureNotional(
  lots: DecimalInput,
  contractSize: DecimalInput,
  entryPrice: DecimalInput,
): Decimal {
  return D(lots).mul(D(contractSize)).mul(D(entryPrice));
}

/** Planned R/R: |takeProfit - entry| / |entry - stop|, or null when no take-profit. */
export function calculatePlannedRR(
  entryPrice: DecimalInput,
  stopLoss: DecimalInput,
  takeProfit?: DecimalInput | null,
): Decimal | null {
  if (takeProfit === undefined || takeProfit === null) return null;
  const riskDist = D(entryPrice).minus(D(stopLoss)).abs();
  if (riskDist.isZero()) return null;
  const rewardDist = D(takeProfit).minus(D(entryPrice)).abs();
  return rewardDist.div(riskDist);
}

export interface PositionSizeInput {
  equity: DecimalInput;
  accountCurrency: string;
  instrument: InstrumentSpec;
  side: TradeSide;
  sizingMode: SizingMode;
  entryPrice: DecimalInput;
  stopLoss: DecimalInput;
  takeProfit?: DecimalInput | null;
  riskPerTradePct: DecimalInput;
  maxRiskLimitPct: DecimalInput;
  overrideRiskPct?: DecimalInput | null;
  manualLots?: DecimalInput | null;
  quoteToAccountRate?: DecimalInput | null;
}

export interface PositionSizeResult {
  lots: Decimal;
  riskAmount: Decimal;
  riskPct: Decimal;
  stopDistancePips: Decimal;
  exposureNotional: Decimal;
  plannedRR: Decimal | null;
  rate: Decimal;
  rateSource: RateSource;
  warnings: string[];
}

/**
 * Computes auto (rounded down to lot step) or manual position size and enforces
 * the hard Max Risk Limit cap (Requirements A2, A4, A5, D5, D6).
 */
export function calculatePositionSize(input: PositionSizeInput): PositionSizeResult {
  const equity = D(input.equity);
  if (equity.lte(0)) {
    throw new RiskLimitExceededError('Account equity must be positive before sizing a trade');
  }

  validatePriceSides(input.side, input.entryPrice, input.stopLoss, input.takeProfit);
  const { rate, rateSource } = resolveExchangeRate(
    input.instrument.quoteCurrency,
    input.accountCurrency,
    input.quoteToAccountRate,
  );

  const contractSize = D(input.instrument.contractSize);
  const lotStep = D(input.instrument.lotStep);
  const minLot = D(input.instrument.minLot);
  const maxLot = D(input.instrument.maxLot);
  const riskPerTradePct = D(input.riskPerTradePct);
  const maxRiskLimitPct = D(input.maxRiskLimitPct);
  const priceDistance = D(input.entryPrice).minus(D(input.stopLoss)).abs();
  const riskPerLot = priceDistance.mul(contractSize).mul(rate);

  if (riskPerLot.lte(0)) {
    throw new ValidationError([{ field: 'stopLoss', message: 'Stop distance must be positive' }]);
  }

  let lots: Decimal;
  const warnings: string[] = [];

  if (input.sizingMode === 'auto') {
    const targetPct =
      input.overrideRiskPct !== undefined && input.overrideRiskPct !== null
        ? D(input.overrideRiskPct)
        : riskPerTradePct;
    if (targetPct.lte(0)) {
      throw new ValidationError([{ field: 'riskPct', message: 'Target risk percentage must be positive' }]);
    }
    if (targetPct.gt(maxRiskLimitPct)) {
      throw new RiskLimitExceededError(
        `Target risk ${targetPct.toFixed(2)}% exceeds Max Risk Limit ${maxRiskLimitPct.toFixed(2)}%`,
        [{ field: 'riskPct', message: `Must not exceed ${maxRiskLimitPct.toFixed(2)}%` }],
      );
    }
    const targetRiskAmount = equity.mul(targetPct).div(100);
    const rawLots = targetRiskAmount.div(riskPerLot);
    lots = floorToStep(rawLots, lotStep);

    if (lots.lt(minLot)) {
      throw new ValidationError(
        [
          {
            field: 'lots',
            message: `Calculated lot size (${lots.toString()}) is below minimum lot (${minLot.toString()})`,
          },
        ],
        'Stop distance is too wide for minimum lot size within target risk',
      );
    }
    if (lots.gt(maxLot)) {
      lots = maxLot;
      warnings.push(`Calculated lots capped at instrument maximum (${maxLot.toString()})`);
    }
  } else {
    if (input.manualLots === undefined || input.manualLots === null) {
      throw new ValidationError([{ field: 'lots', message: 'lots is required when sizingMode is manual' }]);
    }
    lots = D(input.manualLots);
    if (lots.lt(minLot) || lots.gt(maxLot)) {
      throw new ValidationError([
        { field: 'lots', message: `lots must be between ${minLot.toString()} and ${maxLot.toString()}` },
      ]);
    }
    if (!isMultipleOfStep(lots, lotStep)) {
      throw new ValidationError([{ field: 'lots', message: `lots must be a multiple of ${lotStep.toString()}` }]);
    }
  }

  const riskAmount = calculateRiskAmount({
    entryPrice: input.entryPrice,
    stopLoss: input.stopLoss,
    contractSize,
    lots,
    quoteToAccountRate: rate,
  });
  const riskPct = riskAmount.div(equity).mul(100);

  if (riskPct.gt(maxRiskLimitPct)) {
    throw new RiskLimitExceededError(
      `Trade risk ${riskPct.toFixed(2)}% exceeds Max Risk Limit ${maxRiskLimitPct.toFixed(2)}%`,
      [{ field: 'riskPct', message: `Hard cap is ${maxRiskLimitPct.toFixed(2)}%` }],
    );
  }
  if (riskPct.gt(riskPerTradePct)) {
    warnings.push(
      `Trade risk ${riskPct.toFixed(2)}% is above configured Risk Per Trade (${riskPerTradePct.toFixed(2)}%)`,
    );
  }

  return {
    lots,
    riskAmount,
    riskPct,
    stopDistancePips: calculateStopDistancePips(input.entryPrice, input.stopLoss, input.instrument.pipSize),
    exposureNotional: calculateExposureNotional(lots, contractSize, input.entryPrice),
    plannedRR: calculatePlannedRR(input.entryPrice, input.stopLoss, input.takeProfit),
    rate,
    rateSource,
    warnings,
  };
}
