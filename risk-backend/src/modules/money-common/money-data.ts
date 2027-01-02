import type { PoolClient } from 'pg';
import { D, Decimal, roundMoney } from '../../common/decimal';
import {
  BucketInput,
  BucketKey,
  computeAccountRiskIndex,
  computeBucketDrift,
  computeEmergencyGap,
  computePortfolioRiskIndex,
  evaluateLiveRuleStatuses,
} from '../../domain/money-risk';

export interface UserRuleSettingsRow {
  id: string;
  user_id: string;
  display_currency: 'INR' | 'USD' | 'EUR';
  risk_sensitivity_profile: 'conservative' | 'balanced' | 'strict';
  auto_expense_tagging: boolean;
  daily_log_reminder_enabled: boolean;
  daily_log_reminder_time: string;
  receipt_required_above: string;
  total_account_balance: string;
  min_balance_floor: string;
  weekly_expense_limit: string;
  monthly_expense_limit: string;
  single_expense_alert: string;
  warning_trigger_pct: string;
  max_investment_pct: string;
  backup_target_months: number;
  rebalance_drift_pct: string;
  freeze_non_essential_on_low_backup: boolean;
  alert_low_min_balance: boolean;
  alert_weekly_expense_cap: boolean;
  alert_monthly_expense_cap: boolean;
  alert_investment_exposure: boolean;
  alert_backup_shortfall: boolean;
  alert_portfolio_drift: boolean;
  created_at: Date;
  updated_at: Date;
}

export interface CashflowEntryRow {
  id: string;
  user_id: string;
  entry_type: 'income' | 'expense' | 'backup_transfer';
  category: 'housing' | 'food' | 'utilities' | 'transport' | 'income' | 'other';
  amount: string;
  note: string | null;
  receipt_ref: string | null;
  entry_date: Date | string;
  created_at: Date;
}

export interface PortfolioBucketRow {
  id: string;
  user_id: string;
  bucket_key: BucketKey;
  label: string;
  amount: string;
  target_pct: string;
  updated_at: Date;
}

export const DEFAULT_RULE_SETTINGS = {
  display_currency: 'INR' as const,
  risk_sensitivity_profile: 'strict' as const,
  auto_expense_tagging: true,
  daily_log_reminder_enabled: true,
  daily_log_reminder_time: '21:00',
  receipt_required_above: '5000.00',
  total_account_balance: '0.00',
  min_balance_floor: '0.00',
  weekly_expense_limit: '22000.00',
  monthly_expense_limit: '90000.00',
  single_expense_alert: '15000.00',
  warning_trigger_pct: '80.00',
  max_investment_pct: '60.00',
  backup_target_months: 6,
  rebalance_drift_pct: '5.00',
  freeze_non_essential_on_low_backup: true,
  alert_low_min_balance: true,
  alert_weekly_expense_cap: true,
  alert_monthly_expense_cap: true,
  alert_investment_exposure: true,
  alert_backup_shortfall: true,
  alert_portfolio_drift: true,
};

export const DEFAULT_PORTFOLIO_BUCKETS: Array<{ bucketKey: BucketKey; label: string; targetPct: string }> = [
  { bucketKey: 'growth_index', label: 'Growth Index', targetPct: '35.00' },
  { bucketKey: 'fixed_income', label: 'Fixed Income', targetPct: '20.00' },
  { bucketKey: 'liquid_savings', label: 'Liquid Savings', targetPct: '15.00' },
  { bucketKey: 'backup_vault', label: 'Backup Vault', targetPct: '20.00' },
  { bucketKey: 'operating_cash', label: 'Operating Cash', targetPct: '10.00' },
];

export function formatDateOnly(value: Date | string): string {
  if (typeof value === 'string') return value.slice(0, 10);
  return value.toISOString().slice(0, 10);
}

export async function ensureRuleSettings(client: PoolClient, userId: string): Promise<UserRuleSettingsRow> {
  await client.query(
    `INSERT INTO user_rule_settings (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING`,
    [userId],
  );
  const res = await client.query<UserRuleSettingsRow>(
    `SELECT * FROM user_rule_settings WHERE user_id = $1`,
    [userId],
  );
  return res.rows[0];
}

export async function loadPortfolioBuckets(client: PoolClient, userId: string): Promise<BucketInput[]> {
  const res = await client.query<PortfolioBucketRow>(
    `SELECT id, user_id, bucket_key, label, amount, target_pct, updated_at
       FROM portfolio_buckets
      WHERE user_id = $1
      ORDER BY bucket_key ASC`,
    [userId],
  );
  if (res.rows.length === 0) {
    return DEFAULT_PORTFOLIO_BUCKETS.map((b) => ({
      bucketKey: b.bucketKey,
      label: b.label,
      amount: '0.00',
      targetPct: b.targetPct,
    }));
  }
  const byKey = new Map(res.rows.map((r) => [r.bucket_key, r]));
  return DEFAULT_PORTFOLIO_BUCKETS.map((def) => {
    const existing = byKey.get(def.bucketKey);
    return {
      bucketKey: def.bucketKey,
      label: existing?.label ?? def.label,
      amount: existing?.amount ?? '0.00',
      targetPct: existing?.target_pct ?? def.targetPct,
    };
  });
}

export function mapRuleSettings(r: UserRuleSettingsRow) {
  return {
    display_currency: r.display_currency,
    risk_sensitivity_profile: r.risk_sensitivity_profile,
    auto_expense_tagging: r.auto_expense_tagging,
    daily_log_reminder_enabled: r.daily_log_reminder_enabled,
    daily_log_reminder_time: r.daily_log_reminder_time,
    receipt_required_above: roundMoney(r.receipt_required_above),
    total_account_balance: roundMoney(r.total_account_balance),
    min_balance_floor: roundMoney(r.min_balance_floor),
    weekly_expense_limit: roundMoney(r.weekly_expense_limit),
    monthly_expense_limit: roundMoney(r.monthly_expense_limit),
    single_expense_alert: roundMoney(r.single_expense_alert),
    warning_trigger_pct: roundMoney(r.warning_trigger_pct),
    max_investment_pct: roundMoney(r.max_investment_pct),
    backup_target_months: r.backup_target_months,
    rebalance_drift_pct: roundMoney(r.rebalance_drift_pct),
    freeze_non_essential_on_low_backup: r.freeze_non_essential_on_low_backup,
    alert_low_min_balance: r.alert_low_min_balance,
    alert_weekly_expense_cap: r.alert_weekly_expense_cap,
    alert_monthly_expense_cap: r.alert_monthly_expense_cap,
    alert_investment_exposure: r.alert_investment_exposure,
    alert_backup_shortfall: r.alert_backup_shortfall,
    alert_portfolio_drift: r.alert_portfolio_drift,
    updated_at: r.updated_at.toISOString(),
  };
}

export async function loadMoneySnapshot(client: PoolClient, userId: string, now = new Date()) {
  const settings = await ensureRuleSettings(client, userId);
  const entriesRes = await client.query<CashflowEntryRow>(
    `SELECT id, user_id, entry_type, category, amount, note, receipt_ref, entry_date, created_at
       FROM money_cashflow_entries
      WHERE user_id = $1
      ORDER BY entry_date DESC, created_at DESC`,
    [userId],
  );
  const buckets = await loadPortfolioBuckets(client, userId);

  const monthKey = now.toISOString().slice(0, 7); // YYYY-MM
  const sevenDaysAgo = new Date(now.getTime() - 6 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  let monthlyIncome = D(0);
  let monthlyExpenses = D(0);
  let weeklySpent = D(0);
  let backupTransfers = D(0);
  let totalIncomeAll = D(0);
  let totalExpensesAll = D(0);

  for (const e of entriesRes.rows) {
    const amt = D(e.amount);
    const dStr = formatDateOnly(e.entry_date);
    if (e.entry_type === 'income') {
      totalIncomeAll = totalIncomeAll.plus(amt);
      if (dStr.startsWith(monthKey)) monthlyIncome = monthlyIncome.plus(amt);
    } else if (e.entry_type === 'expense') {
      totalExpensesAll = totalExpensesAll.plus(amt);
      if (dStr.startsWith(monthKey)) monthlyExpenses = monthlyExpenses.plus(amt);
      if (dStr >= sevenDaysAgo) weeklySpent = weeklySpent.plus(amt);
    } else if (e.entry_type === 'backup_transfer') {
      backupTransfers = backupTransfers.plus(amt);
    }
  }

  const backupVaultBucket = buckets.find((b) => b.bucketKey === 'backup_vault');
  const backupFund = backupTransfers.plus(backupVaultBucket ? D(backupVaultBucket.amount) : D(0));
  const totalBalance = Decimal.max(
    D(0),
    D(settings.total_account_balance).plus(totalIncomeAll).minus(totalExpensesAll),
  );
  const availableBalance = Decimal.max(D(0), totalBalance.minus(backupTransfers));

  const monthlyRef = monthlyExpenses.gt(0) ? monthlyExpenses : D(settings.monthly_expense_limit);
  const emergency = computeEmergencyGap(monthlyRef, settings.backup_target_months, backupFund);

  const drift = computeBucketDrift(buckets, settings.rebalance_drift_pct);
  const investedAmount = buckets
    .filter((b) => b.bucketKey === 'growth_index' || b.bucketKey === 'fixed_income')
    .reduce((acc, b) => acc.plus(D(b.amount)), D(0));
  const investedPct = drift.totalFund.gt(0) ? investedAmount.div(drift.totalFund).mul(100) : D(0);
  const backupPct = drift.totalFund.gt(0)
    ? D(backupVaultBucket ? backupVaultBucket.amount : 0).div(drift.totalFund).mul(100)
    : D(0);

  const accountRisk = computeAccountRiskIndex({
    weeklySpent,
    weeklyLimit: settings.weekly_expense_limit,
    monthlySpent: monthlyExpenses,
    monthlyLimit: settings.monthly_expense_limit,
    availableBalance,
    minBalanceFloor: settings.min_balance_floor,
    coveredMonths: emergency.coveredMonths,
    backupTargetMonths: settings.backup_target_months,
  });

  const portfolioRisk = computePortfolioRiskIndex({
    investedPct,
    maxInvestmentPct: settings.max_investment_pct,
    maxAbsDriftPct: drift.maxAbsDriftPct,
    rebalanceDriftPct: settings.rebalance_drift_pct,
    backupMonths: emergency.coveredMonths,
    backupTargetMonths: settings.backup_target_months,
  });

  const liveRules = evaluateLiveRuleStatuses({
    availableBalance,
    minBalanceFloor: settings.min_balance_floor,
    weeklySpent,
    weeklyLimit: settings.weekly_expense_limit,
    monthlySpent: monthlyExpenses,
    monthlyLimit: settings.monthly_expense_limit,
    warningTriggerPct: settings.warning_trigger_pct,
    investedPct,
    maxInvestmentPct: settings.max_investment_pct,
    backupMonths: emergency.coveredMonths,
    backupTargetMonths: settings.backup_target_months,
    maxAbsDriftPct: drift.maxAbsDriftPct,
    rebalanceDriftPct: settings.rebalance_drift_pct,
    toggles: {
      lowMinBalance: settings.alert_low_min_balance,
      weeklyExpenseCap: settings.alert_weekly_expense_cap,
      monthlyExpenseCap: settings.alert_monthly_expense_cap,
      investmentExposure: settings.alert_investment_exposure,
      backupShortfall: settings.alert_backup_shortfall,
      portfolioDrift: settings.alert_portfolio_drift,
    },
  });

  return {
    settings,
    entries: entriesRes.rows,
    buckets,
    totalBalance,
    availableBalance,
    backupFund,
    monthlyIncome,
    monthlyExpenses,
    weeklySpent,
    netSurplus: monthlyIncome.minus(monthlyExpenses),
    emergency,
    drift,
    investedPct,
    backupPct,
    accountRisk,
    portfolioRisk,
    liveRules,
  };
}
