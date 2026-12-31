import Decimal from 'decimal.js';

// High precision for intermediate financial calculations (no IEEE-754 drift).
Decimal.set({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

export type DecimalInput = Decimal | string | number;

export function D(value: DecimalInput): Decimal {
  return value instanceof Decimal ? value : new Decimal(value);
}

/** Round down to a positive lot step (never exceeds intended risk). */
export function floorToStep(value: DecimalInput, step: DecimalInput): Decimal {
  const v = D(value);
  const s = D(step);
  if (s.lte(0)) throw new Error('step must be positive');
  return v.div(s).floor().mul(s);
}

/** Display rounding: money to 2 decimal places. */
export function roundMoney(value: DecimalInput): number {
  return D(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber();
}

/** Display rounding: percentages to 2 decimal places. */
export function roundPct(value: DecimalInput): number {
  return D(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber();
}

/** Display rounding: ratios (profit factor, Sharpe, R/R) to 2 decimal places. */
export function roundRatio(value: DecimalInput): number {
  return D(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber();
}

/** Storage string rounding for NUMERIC columns. */
export function toDbDecimal(value: DecimalInput, scale: number): string {
  return D(value).toDecimalPlaces(scale, Decimal.ROUND_HALF_UP).toFixed(scale);
}

/** Exact check whether `value` is a positive integer multiple of `step`. */
export function isMultipleOfStep(value: DecimalInput, step: DecimalInput): boolean {
  const v = D(value);
  const s = D(step);
  if (s.lte(0)) return false;
  return v.mod(s).isZero();
}

export { Decimal };
