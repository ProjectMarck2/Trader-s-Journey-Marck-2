import type { FastifyPluginAsync } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { D, roundMoney, roundPct, toDbDecimal } from '../../common/decimal';
import { ValidationError } from '../../common/errors';
import { decimalStringOrNumber, parseWithSchema } from '../../common/validation';
import { withUserContext } from '../../db/pool';
import { portfolioHealthFromRule } from '../../domain/money-risk';
import type { createAuthHook } from '../../plugins/auth';
import { loadMoneySnapshot } from '../money-common/money-data';

const bucketItemSchema = z
  .object({
    bucket_key: z.enum(['growth_index', 'fixed_income', 'liquid_savings', 'backup_vault', 'operating_cash']),
    label: z.string().trim().min(1).max(80),
    amount: decimalStringOrNumber,
    target_pct: decimalStringOrNumber,
  })
  .strict();

const putBucketsSchema = z
  .object({
    buckets: z.array(bucketItemSchema).min(1).max(5),
  })
  .strict();

export interface PortfolioMoneyRiskRoutesOptions {
  pool: Pool;
  authenticate: ReturnType<typeof createAuthHook>;
}

export const portfolioMoneyRiskRoutes: FastifyPluginAsync<PortfolioMoneyRiskRoutesOptions> = async (app, opts) => {
  app.addHook('preHandler', opts.authenticate);

  app.get('/dashboard', async (request) => {
    const snap = await withUserContext(opts.pool, request.userId, (c) => loadMoneySnapshot(c, request.userId));
    const findRule = (key: string) => snap.liveRules.liveRuleStatus.find((r) => r.key === key)?.status ?? 'PASS';

    return {
      currency: snap.settings.display_currency,
      total_portfolio_fund: roundMoney(snap.drift.totalFund),
      invested_pct: roundPct(snap.investedPct),
      backup_pct: roundPct(snap.backupPct),
      risk_index: snap.portfolioRisk.riskIndex,
      risk_label: snap.portfolioRisk.riskLabel,
      buckets: snap.drift.rows.map((r) => ({
        bucket_key: r.bucketKey,
        label: r.label,
        amount: r.amount,
        current_pct: r.currentPct,
        target_pct: r.targetPct,
        drift_pct: r.driftPct,
        risk_tier: r.riskTier,
      })),
      health_checks: {
        investment_exposure: portfolioHealthFromRule(findRule('investment_exposure')),
        max_rebalance_drift: portfolioHealthFromRule(findRule('portfolio_drift')),
        backup_reserve: portfolioHealthFromRule(findRule('backup_shortfall')),
      },
    };
  });

  app.get('/analysis', async (request) => {
    const snap = await withUserContext(opts.pool, request.userId, (c) => loadMoneySnapshot(c, request.userId));
    const expRule = snap.liveRules.liveRuleStatus.find((r) => r.key === 'investment_exposure')?.status ?? 'PASS';

    // Expense distribution grouped by category from money_cashflow_entries
    const catTotals = new Map<string, ReturnType<typeof D>>();
    let totalExpenses = D(0);
    for (const e of snap.entries) {
      if (e.entry_type !== 'expense') continue;
      const amt = D(e.amount);
      totalExpenses = totalExpenses.plus(amt);
      catTotals.set(e.category, (catTotals.get(e.category) ?? D(0)).plus(amt));
    }
    const expenseDistribution = Array.from(catTotals.entries())
      .sort((a, b) => b[1].cmp(a[1]))
      .map(([category, amount]) => ({
        category,
        amount: roundMoney(amount),
        share_pct: totalExpenses.gt(0) ? roundPct(amount.div(totalExpenses).mul(100)) : 0,
      }));

    return {
      currency: snap.settings.display_currency,
      allocation_breakdown: snap.drift.rows.map((r) => ({
        bucket_key: r.bucketKey,
        label: r.label,
        amount: r.amount,
        pct: r.currentPct,
      })),
      investment_exposure_meter: {
        deployed_pct: roundPct(snap.investedPct),
        rule_cap_pct: roundPct(snap.settings.max_investment_pct),
        status: portfolioHealthFromRule(expRule),
      },
      expense_distribution: expenseDistribution,
      drift_table: snap.drift.rows.map((r) => ({
        bucket_key: r.bucketKey,
        asset_class: r.label,
        current_pct: r.currentPct,
        target_pct: r.targetPct,
        drift_pct: r.driftPct,
        risk_tier: r.riskTier,
      })),
    };
  });

  app.put('/buckets', async (request) => {
    const body = parseWithSchema(putBucketsSchema, request.body);

    const seen = new Set<string>();
    let targetSum = D(0);
    for (const b of body.buckets) {
      if (seen.has(b.bucket_key)) {
        throw new ValidationError([{ field: 'buckets', message: `Duplicate bucket_key: ${b.bucket_key}` }]);
      }
      seen.add(b.bucket_key);
      if (D(b.amount).lt(0)) {
        throw new ValidationError([{ field: `buckets.${b.bucket_key}.amount`, message: 'Amount must be >= 0' }]);
      }
      const tp = D(b.target_pct);
      if (tp.lt(0) || tp.gt(100)) {
        throw new ValidationError([{ field: `buckets.${b.bucket_key}.target_pct`, message: 'target_pct must be 0..100' }]);
      }
      targetSum = targetSum.plus(tp);
    }
    if (targetSum.gt(100)) {
      throw new ValidationError([{ field: 'buckets', message: 'Sum of target_pct must not exceed 100' }]);
    }

    const snap = await withUserContext(opts.pool, request.userId, async (c) => {
      for (const b of body.buckets) {
        await c.query(
          `INSERT INTO portfolio_buckets (user_id, bucket_key, label, amount, target_pct)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (user_id, bucket_key)
           DO UPDATE SET label = EXCLUDED.label, amount = EXCLUDED.amount, target_pct = EXCLUDED.target_pct`,
          [request.userId, b.bucket_key, b.label, toDbDecimal(b.amount, 2), toDbDecimal(b.target_pct, 2)],
        );
      }
      return loadMoneySnapshot(c, request.userId);
    });

    return {
      currency: snap.settings.display_currency,
      total_portfolio_fund: roundMoney(snap.drift.totalFund),
      buckets: snap.drift.rows.map((r) => ({
        bucket_key: r.bucketKey,
        label: r.label,
        amount: r.amount,
        current_pct: r.currentPct,
        target_pct: r.targetPct,
        drift_pct: r.driftPct,
        risk_tier: r.riskTier,
      })),
    };
  });
};
