import type { FastifyPluginAsync } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { toDbDecimal } from '../../common/decimal';
import { decimalStringOrNumber, parseWithSchema } from '../../common/validation';
import { withUserContext } from '../../db/pool';
import type { createAuthHook } from '../../plugins/auth';
import {
  DEFAULT_RULE_SETTINGS,
  loadMoneySnapshot,
  mapRuleSettings,
} from '../money-common/money-data';

const patchRuleSettingsSchema = z
  .object({
    display_currency: z.enum(['INR', 'USD', 'EUR']).optional(),
    risk_sensitivity_profile: z.enum(['conservative', 'balanced', 'strict']).optional(),
    auto_expense_tagging: z.boolean().optional(),
    daily_log_reminder_enabled: z.boolean().optional(),
    daily_log_reminder_time: z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/).optional(),
    receipt_required_above: decimalStringOrNumber.optional(),
    total_account_balance: decimalStringOrNumber.optional(),
    min_balance_floor: decimalStringOrNumber.optional(),
    weekly_expense_limit: decimalStringOrNumber.optional(),
    monthly_expense_limit: decimalStringOrNumber.optional(),
    single_expense_alert: decimalStringOrNumber.optional(),
    warning_trigger_pct: decimalStringOrNumber.optional(),
    max_investment_pct: decimalStringOrNumber.optional(),
    backup_target_months: z.number().int().min(1).max(24).optional(),
    rebalance_drift_pct: decimalStringOrNumber.optional(),
    freeze_non_essential_on_low_backup: z.boolean().optional(),
    alert_low_min_balance: z.boolean().optional(),
    alert_weekly_expense_cap: z.boolean().optional(),
    alert_monthly_expense_cap: z.boolean().optional(),
    alert_investment_exposure: z.boolean().optional(),
    alert_backup_shortfall: z.boolean().optional(),
    alert_portfolio_drift: z.boolean().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'At least one field must be provided' });

export interface RulesSettingsRoutesOptions {
  pool: Pool;
  authenticate: ReturnType<typeof createAuthHook>;
}

const NUMERIC_SCALE_2_FIELDS = new Set([
  'receipt_required_above',
  'total_account_balance',
  'min_balance_floor',
  'weekly_expense_limit',
  'monthly_expense_limit',
  'single_expense_alert',
  'warning_trigger_pct',
  'max_investment_pct',
  'rebalance_drift_pct',
]);

export const rulesSettingsRoutes: FastifyPluginAsync<RulesSettingsRoutesOptions> = async (app, opts) => {
  app.addHook('preHandler', opts.authenticate);

  const buildResponse = (snap: Awaited<ReturnType<typeof loadMoneySnapshot>>) => ({
    settings: mapRuleSettings(snap.settings),
    kpis: {
      active_rules_count: snap.liveRules.activeRulesCount,
      triggered_alerts_count: snap.liveRules.triggeredAlertsCount,
      required_backup_amount: snap.emergency.requiredAmount,
      alert_mode: snap.liveRules.alertMode,
    },
    live_rule_status: snap.liveRules.liveRuleStatus,
  });

  app.get('/', async (request) => {
    const snap = await withUserContext(opts.pool, request.userId, (c) => loadMoneySnapshot(c, request.userId));
    return buildResponse(snap);
  });

  app.patch('/', async (request) => {
    const body = parseWithSchema(patchRuleSettingsSchema, request.body);

    const snap = await withUserContext(opts.pool, request.userId, async (c) => {
      await loadMoneySnapshot(c, request.userId); // ensures row exists lazily

      const setClauses: string[] = [];
      const values: unknown[] = [request.userId];
      for (const [key, raw] of Object.entries(body)) {
        if (raw === undefined) continue;
        values.push(NUMERIC_SCALE_2_FIELDS.has(key) ? toDbDecimal(raw as string, 2) : raw);
        setClauses.push(`${key} = $${values.length}`);
      }
      await c.query(
        `UPDATE user_rule_settings SET ${setClauses.join(', ')} WHERE user_id = $1`,
        values,
      );
      return loadMoneySnapshot(c, request.userId);
    });

    return buildResponse(snap);
  });

  app.post('/reset', async (request) => {
    const snap = await withUserContext(opts.pool, request.userId, async (c) => {
      await c.query(
        `INSERT INTO user_rule_settings (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING`,
        [request.userId],
      );
      const d = DEFAULT_RULE_SETTINGS;
      await c.query(
        `UPDATE user_rule_settings
            SET display_currency = $2,
                risk_sensitivity_profile = $3,
                auto_expense_tagging = $4,
                daily_log_reminder_enabled = $5,
                daily_log_reminder_time = $6,
                receipt_required_above = $7,
                total_account_balance = $8,
                min_balance_floor = $9,
                weekly_expense_limit = $10,
                monthly_expense_limit = $11,
                single_expense_alert = $12,
                warning_trigger_pct = $13,
                max_investment_pct = $14,
                backup_target_months = $15,
                rebalance_drift_pct = $16,
                freeze_non_essential_on_low_backup = $17,
                alert_low_min_balance = $18,
                alert_weekly_expense_cap = $19,
                alert_monthly_expense_cap = $20,
                alert_investment_exposure = $21,
                alert_backup_shortfall = $22,
                alert_portfolio_drift = $23
          WHERE user_id = $1`,
        [
          request.userId,
          d.display_currency,
          d.risk_sensitivity_profile,
          d.auto_expense_tagging,
          d.daily_log_reminder_enabled,
          d.daily_log_reminder_time,
          d.receipt_required_above,
          d.total_account_balance,
          d.min_balance_floor,
          d.weekly_expense_limit,
          d.monthly_expense_limit,
          d.single_expense_alert,
          d.warning_trigger_pct,
          d.max_investment_pct,
          d.backup_target_months,
          d.rebalance_drift_pct,
          d.freeze_non_essential_on_low_backup,
          d.alert_low_min_balance,
          d.alert_weekly_expense_cap,
          d.alert_monthly_expense_cap,
          d.alert_investment_exposure,
          d.alert_backup_shortfall,
          d.alert_portfolio_drift,
        ],
      );
      return loadMoneySnapshot(c, request.userId);
    });

    return buildResponse(snap);
  });
};
