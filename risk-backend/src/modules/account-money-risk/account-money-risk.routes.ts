import type { FastifyPluginAsync } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { D, roundMoney, roundPct, toDbDecimal } from '../../common/decimal';
import { NotFoundError, ValidationError } from '../../common/errors';
import { decimalStringOrNumber, parseUuidParam, parseWithSchema } from '../../common/validation';
import { withUserContext } from '../../db/pool';
import { computeAccountRiskScores, computeIncomeStabilityScore } from '../../domain/money-risk';
import type { createAuthHook } from '../../plugins/auth';
import {
  CashflowEntryRow,
  ensureRuleSettings,
  formatDateOnly,
  loadMoneySnapshot,
} from '../money-common/money-data';

const analysisQuerySchema = z
  .object({
    months: z.coerce.number().int().min(1).max(24).default(6),
  })
  .strict();

const listEntriesQuerySchema = z
  .object({
    entry_type: z.enum(['income', 'expense', 'backup_transfer']).optional(),
    category: z.enum(['housing', 'food', 'utilities', 'transport', 'income', 'other']).optional(),
    limit: z.coerce.number().int().min(1).max(200).default(50),
  })
  .strict();

const createEntrySchema = z
  .object({
    entry_type: z.enum(['income', 'expense', 'backup_transfer']),
    category: z.enum(['housing', 'food', 'utilities', 'transport', 'income', 'other']),
    amount: decimalStringOrNumber,
    note: z.string().trim().max(500).nullable().optional(),
    receipt_ref: z.string().trim().max(255).nullable().optional(),
    entry_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  })
  .strict();

function mapEntry(e: CashflowEntryRow) {
  return {
    id: e.id,
    entry_type: e.entry_type,
    category: e.category,
    amount: roundMoney(e.amount),
    note: e.note,
    receipt_ref: e.receipt_ref,
    entry_date: formatDateOnly(e.entry_date),
    created_at: e.created_at.toISOString(),
  };
}

function lastNMonthKeys(count: number, now = new Date()): string[] {
  const keys: string[] = [];
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  for (let i = count - 1; i >= 0; i--) {
    const dt = new Date(Date.UTC(y, m - i, 1));
    keys.push(dt.toISOString().slice(0, 7));
  }
  return keys;
}

export interface AccountMoneyRiskRoutesOptions {
  pool: Pool;
  authenticate: ReturnType<typeof createAuthHook>;
}

export const accountMoneyRiskRoutes: FastifyPluginAsync<AccountMoneyRiskRoutesOptions> = async (app, opts) => {
  app.addHook('preHandler', opts.authenticate);

  app.get('/dashboard', async (request) => {
    const snap = await withUserContext(opts.pool, request.userId, (c) => loadMoneySnapshot(c, request.userId));
    const weeklyLim = D(snap.settings.weekly_expense_limit);
    const monthlyLim = D(snap.settings.monthly_expense_limit);
    const weeklyRiskPct = weeklyLim.gt(0) ? roundPct(snap.weeklySpent.div(weeklyLim).mul(100)) : 0;
    const monthlyRiskPct = monthlyLim.gt(0) ? roundPct(snap.monthlyExpenses.div(monthlyLim).mul(100)) : 0;

    const pass = snap.liveRules.liveRuleStatus.filter((r) => r.status === 'PASS').length;
    const warn = snap.liveRules.liveRuleStatus.filter((r) => r.status === 'CAUTION').length;
    const breach = snap.liveRules.liveRuleStatus.filter((r) => r.status === 'BREACH').length;

    return {
      currency: snap.settings.display_currency,
      total_balance: roundMoney(snap.totalBalance),
      available_balance: roundMoney(snap.availableBalance),
      backup_fund: roundMoney(snap.backupFund),
      backup_months: snap.emergency.coveredMonths,
      above_floor_delta: roundMoney(snap.availableBalance.minus(D(snap.settings.min_balance_floor))),
      monthly_income: roundMoney(snap.monthlyIncome),
      monthly_expenses: roundMoney(snap.monthlyExpenses),
      weekly_spent: roundMoney(snap.weeklySpent),
      net_surplus: roundMoney(snap.netSurplus),
      weekly_risk_pct: weeklyRiskPct,
      monthly_risk_pct: monthlyRiskPct,
      risk_index: snap.accountRisk.riskIndex,
      risk_zone: snap.accountRisk.riskZone,
      checks_summary: { pass, warn, breach },
    };
  });

  app.get('/analysis', async (request) => {
    const { months } = parseWithSchema(analysisQuerySchema, request.query);
    const snap = await withUserContext(opts.pool, request.userId, (c) => loadMoneySnapshot(c, request.userId));
    const monthKeys = lastNMonthKeys(months);
    const incomeByMonth = new Map<string, ReturnType<typeof D>>();
    const expenseByMonth = new Map<string, ReturnType<typeof D>>();

    for (const k of monthKeys) {
      incomeByMonth.set(k, D(0));
      expenseByMonth.set(k, D(0));
    }
    for (const e of snap.entries) {
      const k = formatDateOnly(e.entry_date).slice(0, 7);
      if (!incomeByMonth.has(k)) continue;
      if (e.entry_type === 'income') {
        incomeByMonth.set(k, (incomeByMonth.get(k) ?? D(0)).plus(e.amount));
      } else if (e.entry_type === 'expense') {
        expenseByMonth.set(k, (expenseByMonth.get(k) ?? D(0)).plus(e.amount));
      }
    }

    const monthlyLimit = roundMoney(snap.settings.monthly_expense_limit);
    const spendingTrends = monthKeys.map((m) => ({
      month: m,
      expenses: roundMoney(expenseByMonth.get(m) ?? D(0)),
      limit: monthlyLimit,
    }));
    const incomeCashflowSeries = monthKeys.map((m) => {
      const inc = incomeByMonth.get(m) ?? D(0);
      const exp = expenseByMonth.get(m) ?? D(0);
      return {
        month: m,
        income: roundMoney(inc),
        net_surplus: roundMoney(inc.minus(exp)),
      };
    });

    const stabilityScore = computeIncomeStabilityScore(monthKeys.map((m) => incomeByMonth.get(m) ?? D(0)));
    const monthlyLimD = D(snap.settings.monthly_expense_limit);
    const monthlyRiskPct = monthlyLimD.gt(0) ? snap.monthlyExpenses.div(monthlyLimD).mul(100) : D(0);

    const scores = computeAccountRiskScores({
      availableBalance: snap.availableBalance,
      minBalanceFloor: snap.settings.min_balance_floor,
      monthlyRiskPct,
      coveredMonths: snap.emergency.coveredMonths,
      backupTargetMonths: snap.settings.backup_target_months,
    });

    return {
      currency: snap.settings.display_currency,
      months,
      kpis: {
        weekly_expenses: roundMoney(snap.weeklySpent),
        monthly_expenses: roundMoney(snap.monthlyExpenses),
        income_stability_score: stabilityScore,
        emergency_cover_months: snap.emergency.coveredMonths,
      },
      spending_trends: spendingTrends,
      income_cashflow_series: incomeCashflowSeries,
      emergency_fund_coverage: {
        covered_months: snap.emergency.coveredMonths,
        target_months: snap.emergency.targetMonths,
        current_amount: snap.emergency.currentAmount,
        gap_amount: snap.emergency.gapAmount,
      },
      account_risk_scores: {
        liquidity_buffer: scores.liquidityBuffer,
        spending_discipline: scores.spendingDiscipline,
        backup_safety: scores.backupSafety,
      },
    };
  });

  app.get('/entries', async (request) => {
    const q = parseWithSchema(listEntriesQuerySchema, request.query);
    const rows = await withUserContext(opts.pool, request.userId, async (c) => {
      const params: unknown[] = [request.userId];
      const clauses = ['user_id = $1'];
      if (q.entry_type) {
        params.push(q.entry_type);
        clauses.push(`entry_type = $${params.length}`);
      }
      if (q.category) {
        params.push(q.category);
        clauses.push(`category = $${params.length}`);
      }
      params.push(q.limit);
      const res = await c.query<CashflowEntryRow>(
        `SELECT id, user_id, entry_type, category, amount, note, receipt_ref, entry_date, created_at
           FROM money_cashflow_entries
          WHERE ${clauses.join(' AND ')}
          ORDER BY entry_date DESC, created_at DESC
          LIMIT $${params.length}`,
        params,
      );
      return res.rows;
    });
    return { items: rows.map(mapEntry) };
  });

  app.post('/entries', async (request, reply) => {
    const body = parseWithSchema(createEntrySchema, request.body);
    const amt = D(body.amount);
    if (amt.lte(0)) {
      throw new ValidationError([{ field: 'amount', message: 'Amount must be greater than zero' }]);
    }

    const { entry, receiptWarning } = await withUserContext(opts.pool, request.userId, async (c) => {
      const settings = await ensureRuleSettings(c, request.userId);
      const res = await c.query<CashflowEntryRow>(
        `INSERT INTO money_cashflow_entries (user_id, entry_type, category, amount, note, receipt_ref, entry_date)
         VALUES ($1, $2, $3, $4, $5, $6, $7::date)
         RETURNING id, user_id, entry_type, category, amount, note, receipt_ref, entry_date, created_at`,
        [
          request.userId,
          body.entry_type,
          body.category,
          toDbDecimal(amt, 2),
          body.note ?? null,
          body.receipt_ref ?? null,
          body.entry_date,
        ],
      );
      const needsReceipt =
        body.entry_type === 'expense' &&
        !body.receipt_ref &&
        D(settings.receipt_required_above).gt(0) &&
        amt.gt(D(settings.receipt_required_above));

      return {
        entry: res.rows[0],
        receiptWarning: needsReceipt
          ? `Receipt recommended for expenses above ${roundMoney(settings.receipt_required_above)} ${settings.display_currency}`
          : null,
      };
    });

    return reply.status(201).send({
      ...mapEntry(entry),
      receipt_warning: receiptWarning,
    });
  });

  app.delete('/entries/:id', async (request, reply) => {
    const id = parseUuidParam((request.params as { id: string }).id);
    const deleted = await withUserContext(opts.pool, request.userId, async (c) => {
      const res = await c.query('DELETE FROM money_cashflow_entries WHERE user_id = $1 AND id = $2', [
        request.userId,
        id,
      ]);
      return res.rowCount ?? 0;
    });
    if (deleted === 0) throw new NotFoundError('Cashflow entry not found');
    return reply.status(204).send();
  });
};
