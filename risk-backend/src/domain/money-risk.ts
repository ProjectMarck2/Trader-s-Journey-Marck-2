import { D, Decimal, DecimalInput, roundMoney, roundPct, roundRatio } from '../common/decimal';

export type RuleStatusLevel = 'PASS' | 'CAUTION' | 'BREACH';
export type AccountRiskZone = 'LOW_RISK' | 'CAUTION' | 'HIGH_RISK';
export type DriftRiskTier = 'Safe' | 'Low' | 'Moderate' | 'High';
export type PortfolioHealthStatus = 'SAFE' | 'CAUTION' | 'BREACH';

export type BucketKey =
  | 'growth_index'
  | 'fixed_income'
  | 'liquid_savings'
  | 'backup_vault'
  | 'operating_cash';

export interface BucketInput {
  bucketKey: BucketKey;
  label: string;
  amount: DecimalInput;
  targetPct: DecimalInput;
}

export interface BucketDriftRow {
  bucketKey: BucketKey;
  label: string;
  amount: number;
  currentPct: number;
  targetPct: number;
  driftPct: number;
  absDriftPct: number;
  riskTier: DriftRiskTier;
}

export interface LiveRuleStatusItem {
  key:
    | 'low_min_balance'
    | 'weekly_expense_cap'
    | 'monthly_expense_cap'
    | 'investment_exposure'
    | 'backup_shortfall'
    | 'portfolio_drift';
  label: string;
  enabled: boolean;
  status: RuleStatusLevel;
  currentValue: number;
  thresholdValue: number;
  unit: 'currency' | 'pct' | 'months';
}

export interface EmergencyGapResult {
  coveredMonths: number;
  targetMonths: number;
  requiredAmount: number;
  currentAmount: number;
  gapAmount: number;
}

export function clampScore(value: Decimal): number {
  const clamped = Decimal.max(D(0), Decimal.min(D(100), value));
  return clamped.toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
}

/**
 * Computes emergency fund coverage and shortfall in account display currency.
 */
export function computeEmergencyGap(
  monthlyExpensesInput: DecimalInput,
  backupTargetMonths: number,
  currentBackupFundInput: DecimalInput,
): EmergencyGapResult {
  const monthlyExpenses = Decimal.max(D(0), D(monthlyExpensesInput));
  const currentBackup = Decimal.max(D(0), D(currentBackupFundInput));
  const required = monthlyExpenses.mul(backupTargetMonths);
  const gap = Decimal.max(D(0), required.minus(currentBackup));
  const coveredMonths = monthlyExpenses.gt(0)
    ? currentBackup.div(monthlyExpenses)
    : currentBackup.gt(0)
      ? D(backupTargetMonths)
      : D(0);

  return {
    coveredMonths: roundRatio(coveredMonths),
    targetMonths: backupTargetMonths,
    requiredAmount: roundMoney(required),
    currentAmount: roundMoney(currentBackup),
    gapAmount: roundMoney(gap),
  };
}

/**
 * Computes allocation percentages, drift vs target, and risk tier per bucket.
 */
export function computeBucketDrift(
  buckets: BucketInput[],
  rebalanceDriftPctInput: DecimalInput,
): {
  totalFund: Decimal;
  maxAbsDriftPct: Decimal;
  rows: BucketDriftRow[];
} {
  const totalFund = buckets.reduce((acc, b) => acc.plus(Decimal.max(D(0), D(b.amount))), D(0));
  const driftThreshold = D(rebalanceDriftPctInput);
  let maxAbsDrift = D(0);

  const rows: BucketDriftRow[] = buckets.map((b) => {
    const amt = Decimal.max(D(0), D(b.amount));
    const target = D(b.targetPct);
    const current = totalFund.gt(0) ? amt.div(totalFund).mul(100) : D(0);
    const drift = current.minus(target);
    const absDrift = drift.abs();
    if (absDrift.gt(maxAbsDrift)) maxAbsDrift = absDrift;

    let riskTier: DriftRiskTier = 'Safe';
    if (absDrift.gt(driftThreshold.mul(1.5))) riskTier = 'High';
    else if (absDrift.gt(driftThreshold)) riskTier = 'Moderate';
    else if (absDrift.gte(driftThreshold.mul(0.6))) riskTier = 'Low';

    return {
      bucketKey: b.bucketKey,
      label: b.label,
      amount: roundMoney(amt),
      currentPct: roundPct(current),
      targetPct: roundPct(target),
      driftPct: roundPct(drift),
      absDriftPct: roundPct(absDrift),
      riskTier,
    };
  });

  return { totalFund, maxAbsDriftPct: maxAbsDrift, rows };
}

/**
 * Account Money Risk index (0–100, lower = safer).
 * Weighted across weekly spend ratio (30%), monthly spend ratio (35%),
 * min balance floor pressure (15%), and backup shortfall (20%).
 */
export function computeAccountRiskIndex(params: {
  weeklySpent: DecimalInput;
  weeklyLimit: DecimalInput;
  monthlySpent: DecimalInput;
  monthlyLimit: DecimalInput;
  availableBalance: DecimalInput;
  minBalanceFloor: DecimalInput;
  coveredMonths: DecimalInput;
  backupTargetMonths: number;
}): { riskIndex: number; riskZone: AccountRiskZone } {
  const ratioPct = (val: DecimalInput, lim: DecimalInput): Decimal => {
    const l = D(lim);
    if (l.lte(0)) return D(0);
    return Decimal.min(D(100), Decimal.max(D(0), D(val).div(l).mul(100)));
  };

  const weeklyScore = ratioPct(params.weeklySpent, params.weeklyLimit);
  const monthlyScore = ratioPct(params.monthlySpent, params.monthlyLimit);

  const floor = D(params.minBalanceFloor);
  const avail = D(params.availableBalance);
  const floorScore = floor.lte(0)
    ? D(0)
    : avail.gte(floor.mul(1.25))
      ? D(0)
      : avail.lt(floor)
        ? D(100)
        : floor.mul(1.25).minus(avail).div(floor.mul(0.25)).mul(100);

  const target = D(params.backupTargetMonths);
  const covered = D(params.coveredMonths);
  const backupScore = target.lte(0)
    ? D(0)
    : covered.gte(target)
      ? D(0)
      : target.minus(covered).div(target).mul(100);

  const raw = weeklyScore.mul(0.3).plus(monthlyScore.mul(0.35)).plus(floorScore.mul(0.15)).plus(backupScore.mul(0.2));
  const riskIndex = clampScore(raw);
  const riskZone: AccountRiskZone = riskIndex >= 70 ? 'HIGH_RISK' : riskIndex >= 40 ? 'CAUTION' : 'LOW_RISK';
  return { riskIndex, riskZone };
}

/**
 * Portfolio Money Risk index (0–100, lower = safer).
 * Weighted across investment exposure vs cap (40%), max drift vs threshold (30%),
 * and backup reserve shortfall (30%).
 */
export function computePortfolioRiskIndex(params: {
  investedPct: DecimalInput;
  maxInvestmentPct: DecimalInput;
  maxAbsDriftPct: DecimalInput;
  rebalanceDriftPct: DecimalInput;
  backupMonths: DecimalInput;
  backupTargetMonths: number;
}): { riskIndex: number; riskLabel: 'Low Risk' | 'Moderate Risk' | 'High Risk' } {
  const cap = D(params.maxInvestmentPct);
  const inv = D(params.investedPct);
  const exposureScore = cap.lte(0) ? D(0) : Decimal.min(D(100), Decimal.max(D(0), inv.div(cap).mul(100)));

  const driftLim = D(params.rebalanceDriftPct);
  const drift = D(params.maxAbsDriftPct);
  const driftScore = driftLim.lte(0) ? D(0) : Decimal.min(D(100), Decimal.max(D(0), drift.div(driftLim).mul(100)));

  const target = D(params.backupTargetMonths);
  const covered = D(params.backupMonths);
  const backupScore = target.lte(0)
    ? D(0)
    : covered.gte(target)
      ? D(0)
      : target.minus(covered).div(target).mul(100);

  const raw = exposureScore.mul(0.4).plus(driftScore.mul(0.3)).plus(backupScore.mul(0.3));
  const riskIndex = clampScore(raw);
  const riskLabel = riskIndex >= 70 ? 'High Risk' : riskIndex >= 40 ? 'Moderate Risk' : 'Low Risk';
  return { riskIndex, riskLabel };
}

/**
 * Income stability score (0–100, higher = more stable) using 100 - CV%.
 */
export function computeIncomeStabilityScore(monthlyIncomes: DecimalInput[]): number {
  const values = monthlyIncomes.map((v) => D(v)).filter((v) => v.gte(0));
  if (values.length === 0) return 0;
  const sum = values.reduce((a, b) => a.plus(b), D(0));
  if (sum.isZero()) return 0;
  if (values.length === 1) return 100;
  const mean = sum.div(values.length);
  const variance = values.reduce((acc, v) => acc.plus(v.minus(mean).pow(2)), D(0)).div(values.length);
  const stdev = variance.sqrt();
  const cvPct = stdev.div(mean).mul(100);
  return clampScore(D(100).minus(cvPct));
}

export function computeAccountRiskScores(params: {
  availableBalance: DecimalInput;
  minBalanceFloor: DecimalInput;
  monthlyRiskPct: DecimalInput;
  coveredMonths: DecimalInput;
  backupTargetMonths: number;
}): { liquidityBuffer: number; spendingDiscipline: number; backupSafety: number } {
  const floor = D(params.minBalanceFloor);
  const avail = D(params.availableBalance);
  const liquidityBuffer = floor.lte(0)
    ? avail.gt(0)
      ? 100
      : 50
    : clampScore(avail.div(floor.mul(1.5)).mul(100));

  const spendingDiscipline = clampScore(D(100).minus(Decimal.max(D(0), D(params.monthlyRiskPct))));

  const target = D(params.backupTargetMonths);
  const backupSafety = target.lte(0) ? 100 : clampScore(D(params.coveredMonths).div(target).mul(100));

  return { liquidityBuffer, spendingDiscipline, backupSafety };
}

export function evaluateLiveRuleStatuses(params: {
  availableBalance: DecimalInput;
  minBalanceFloor: DecimalInput;
  weeklySpent: DecimalInput;
  weeklyLimit: DecimalInput;
  monthlySpent: DecimalInput;
  monthlyLimit: DecimalInput;
  warningTriggerPct: DecimalInput;
  investedPct: DecimalInput;
  maxInvestmentPct: DecimalInput;
  backupMonths: DecimalInput;
  backupTargetMonths: number;
  maxAbsDriftPct: DecimalInput;
  rebalanceDriftPct: DecimalInput;
  toggles: {
    lowMinBalance: boolean;
    weeklyExpenseCap: boolean;
    monthlyExpenseCap: boolean;
    investmentExposure: boolean;
    backupShortfall: boolean;
    portfolioDrift: boolean;
  };
}): {
  activeRulesCount: number;
  triggeredAlertsCount: number;
  alertMode: 'ALL_CLEAR' | 'WATCH' | 'ACTIVE';
  liveRuleStatus: LiveRuleStatusItem[];
} {
  const warnFactor = D(params.warningTriggerPct).div(100);

  const upperLimitStatus = (val: DecimalInput, lim: DecimalInput): RuleStatusLevel => {
    const v = D(val);
    const l = D(lim);
    if (l.lte(0)) return 'PASS';
    if (v.gt(l)) return 'BREACH';
    if (v.gte(l.mul(warnFactor))) return 'CAUTION';
    return 'PASS';
  };

  const lowerFloorStatus = (val: DecimalInput, floor: DecimalInput): RuleStatusLevel => {
    const v = D(val);
    const f = D(floor);
    if (f.lte(0)) return 'PASS';
    if (v.lt(f)) return 'BREACH';
    if (v.lt(f.mul(D(1).plus(D(1).minus(warnFactor))))) return 'CAUTION';
    return 'PASS';
  };

  const liveRuleStatus: LiveRuleStatusItem[] = [
    {
      key: 'low_min_balance',
      label: 'Low Minimum Balance',
      enabled: params.toggles.lowMinBalance,
      status: lowerFloorStatus(params.availableBalance, params.minBalanceFloor),
      currentValue: roundMoney(params.availableBalance),
      thresholdValue: roundMoney(params.minBalanceFloor),
      unit: 'currency',
    },
    {
      key: 'weekly_expense_cap',
      label: 'Weekly Expense Cap',
      enabled: params.toggles.weeklyExpenseCap,
      status: upperLimitStatus(params.weeklySpent, params.weeklyLimit),
      currentValue: roundMoney(params.weeklySpent),
      thresholdValue: roundMoney(params.weeklyLimit),
      unit: 'currency',
    },
    {
      key: 'monthly_expense_cap',
      label: 'Monthly Expense Cap',
      enabled: params.toggles.monthlyExpenseCap,
      status: upperLimitStatus(params.monthlySpent, params.monthlyLimit),
      currentValue: roundMoney(params.monthlySpent),
      thresholdValue: roundMoney(params.monthlyLimit),
      unit: 'currency',
    },
    {
      key: 'investment_exposure',
      label: 'Investment Exposure Cap',
      enabled: params.toggles.investmentExposure,
      status: upperLimitStatus(params.investedPct, params.maxInvestmentPct),
      currentValue: roundPct(params.investedPct),
      thresholdValue: roundPct(params.maxInvestmentPct),
      unit: 'pct',
    },
    {
      key: 'backup_shortfall',
      label: 'Backup Reserve Shortfall',
      enabled: params.toggles.backupShortfall,
      status: lowerFloorStatus(params.backupMonths, params.backupTargetMonths),
      currentValue: roundRatio(params.backupMonths),
      thresholdValue: params.backupTargetMonths,
      unit: 'months',
    },
    {
      key: 'portfolio_drift',
      label: 'Portfolio Rebalance Drift',
      enabled: params.toggles.portfolioDrift,
      status: upperLimitStatus(params.maxAbsDriftPct, params.rebalanceDriftPct),
      currentValue: roundPct(params.maxAbsDriftPct),
      thresholdValue: roundPct(params.rebalanceDriftPct),
      unit: 'pct',
    },
  ];

  const activeRules = liveRuleStatus.filter((r) => r.enabled);
  const triggered = activeRules.filter((r) => r.status === 'CAUTION' || r.status === 'BREACH');
  const hasBreach = activeRules.some((r) => r.status === 'BREACH');
  const alertMode = hasBreach ? 'ACTIVE' : triggered.length > 0 ? 'WATCH' : 'ALL_CLEAR';

  return {
    activeRulesCount: activeRules.length,
    triggeredAlertsCount: triggered.length,
    alertMode,
    liveRuleStatus,
  };
}

export function portfolioHealthFromRule(status: RuleStatusLevel): PortfolioHealthStatus {
  if (status === 'BREACH') return 'BREACH';
  if (status === 'CAUTION') return 'CAUTION';
  return 'SAFE';
}
