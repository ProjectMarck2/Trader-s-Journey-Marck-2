import {
  computeAccountRiskIndex,
  computeBucketDrift,
  computeEmergencyGap,
  computeIncomeStabilityScore,
  computePortfolioRiskIndex,
  evaluateLiveRuleStatuses,
} from '../../src/domain/money-risk';

describe('Phase 5 money-risk domain math (decimal.js)', () => {
  test('computeEmergencyGap computes exact covered months, required amount, and gap', () => {
    const res = computeEmergencyGap('50000', 6, '175000');
    expect(res.requiredAmount).toBe(300000);
    expect(res.currentAmount).toBe(175000);
    expect(res.gapAmount).toBe(125000);
    expect(res.coveredMonths).toBe(3.5);
  });

  test('computeEmergencyGap clamps gap to zero when fully funded', () => {
    const res = computeEmergencyGap('40000', 6, '300000');
    expect(res.gapAmount).toBe(0);
    expect(res.coveredMonths).toBe(7.5);
  });

  test('computeBucketDrift calculates current %, drift %, and risk tier', () => {
    const { totalFund, maxAbsDriftPct, rows } = computeBucketDrift(
      [
        { bucketKey: 'growth_index', label: 'Growth Index', amount: '450000', targetPct: '35' },
        { bucketKey: 'fixed_income', label: 'Fixed Income', amount: '200000', targetPct: '20' },
        { bucketKey: 'backup_vault', label: 'Backup Vault', amount: '350000', targetPct: '45' },
      ],
      '5',
    );
    expect(totalFund.toNumber()).toBe(1000000);
    expect(maxAbsDriftPct.toNumber()).toBe(10);
    const growth = rows.find((r) => r.bucketKey === 'growth_index')!;
    expect(growth.currentPct).toBe(45);
    expect(growth.driftPct).toBe(10);
    expect(growth.riskTier).toBe('High');
  });

  test('computeAccountRiskIndex and computePortfolioRiskIndex stay within 0..100', () => {
    const acct = computeAccountRiskIndex({
      weeklySpent: '10000',
      weeklyLimit: '22000',
      monthlySpent: '45000',
      monthlyLimit: '90000',
      availableBalance: '200000',
      minBalanceFloor: '100000',
      coveredMonths: '6',
      backupTargetMonths: 6,
    });
    expect(acct.riskIndex).toBeGreaterThanOrEqual(0);
    expect(acct.riskIndex).toBeLessThanOrEqual(100);
    expect(acct.riskZone).toBe('LOW_RISK');

    const port = computePortfolioRiskIndex({
      investedPct: '75',
      maxInvestmentPct: '60',
      maxAbsDriftPct: '9',
      rebalanceDriftPct: '5',
      backupMonths: '2',
      backupTargetMonths: 6,
    });
    expect(port.riskIndex).toBeGreaterThanOrEqual(70);
    expect(port.riskLabel).toBe('High Risk');
  });

  test('computeIncomeStabilityScore handles constant, varied, and empty incomes', () => {
    expect(computeIncomeStabilityScore([])).toBe(0);
    expect(computeIncomeStabilityScore(['50000', '50000', '50000'])).toBe(100);
    expect(computeIncomeStabilityScore(['100000', '20000'])).toBeLessThan(50);
  });

  test('evaluateLiveRuleStatuses returns PASS / CAUTION / BREACH accurately', () => {
    const res = evaluateLiveRuleStatuses({
      availableBalance: '90000',
      minBalanceFloor: '100000', // BREACH
      weeklySpent: '18000',
      weeklyLimit: '22000', // 81.8% >= 80% CAUTION
      monthlySpent: '40000',
      monthlyLimit: '90000', // PASS
      warningTriggerPct: '80',
      investedPct: '65',
      maxInvestmentPct: '60', // BREACH
      backupMonths: '6',
      backupTargetMonths: 6, // PASS
      maxAbsDriftPct: '3',
      rebalanceDriftPct: '5', // PASS
      toggles: {
        lowMinBalance: true,
        weeklyExpenseCap: true,
        monthlyExpenseCap: true,
        investmentExposure: true,
        backupShortfall: false,
        portfolioDrift: true,
      },
    });
    expect(res.activeRulesCount).toBe(5);
    expect(res.triggeredAlertsCount).toBe(3);
    expect(res.alertMode).toBe('ACTIVE');
    expect(res.liveRuleStatus.find((r) => r.key === 'low_min_balance')?.status).toBe('BREACH');
    expect(res.liveRuleStatus.find((r) => r.key === 'weekly_expense_cap')?.status).toBe('CAUTION');
    expect(res.liveRuleStatus.find((r) => r.key === 'monthly_expense_cap')?.status).toBe('PASS');
  });
});
