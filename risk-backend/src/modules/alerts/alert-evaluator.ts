import type { PoolClient } from 'pg';
import { D, roundPct, roundRatio, toDbDecimal } from '../../common/decimal';
import { loadAccountRiskSnapshot } from '../risk-common/risk-metrics.loader';

export type AlertType = 'DAILY_LOSS' | 'MAX_DRAWDOWN' | 'TRADE_RISK' | 'RR_BELOW_TARGET';
export type AlertSeverity = 'warning' | 'critical';

export interface AlertEvent {
  alertId: string;
  event: 'created' | 'escalated';
  type: AlertType;
  severity: AlertSeverity;
  title: string;
  message: string;
}

interface CandidateAlert {
  type: AlertType;
  severity: AlertSeverity;
  scopeKey: string;
  tradeId: string | null;
  title: string;
  message: string;
  metricValue: string;
  limitValue: string;
  utilizationPct: string;
  payload: Record<string, unknown>;
}

const SEVERITY_RANK: Record<AlertSeverity, number> = { warning: 1, critical: 2 };

export class AlertEvaluator {
  /**
   * Evaluates all four alert rules inside the caller's transaction (Requirements R-AL-1, R-FLOW-1).
   * - Creates new alerts, updates active ones in place, escalates severity if worse.
   * - Auto-resolves active alerts whose conditions have cleared.
   */
  async evaluateAccount(client: PoolClient, userId: string, accountId: string, now = new Date()): Promise<AlertEvent[]> {
    const snap = await loadAccountRiskSnapshot(client, userId, accountId, now);
    const candidates: CandidateAlert[] = [];

    const mdl = D(snap.settings.maxDailyLossPct);
    const dailyUtil = mdl.gt(0) ? snap.dailyLoss.dailyLossPct.div(mdl).mul(100) : D(0);
    if (dailyUtil.gte(75)) {
      const severity: AlertSeverity = dailyUtil.gte(100) ? 'critical' : 'warning';
      candidates.push({
        type: 'DAILY_LOSS',
        severity,
        scopeKey: `day:${snap.localDateKey}`,
        tradeId: null,
        title: 'Daily Loss Limit',
        message: `Daily loss is ${roundPct(snap.dailyLoss.dailyLossPct)}% against your ${roundPct(mdl)}% limit.`,
        metricValue: toDbDecimal(snap.dailyLoss.dailyLossPct, 8),
        limitValue: toDbDecimal(mdl, 8),
        utilizationPct: toDbDecimal(dailyUtil, 4),
        payload: { date: snap.localDateKey, timezone: snap.timezone },
      });
    }

    const mdd = D(snap.settings.maxDrawdownLimitPct);
    const ddUtil = mdd.gt(0) ? snap.drawdown.currentDrawdownPct.div(mdd).mul(100) : D(0);
    if (ddUtil.gte(75)) {
      const severity: AlertSeverity = ddUtil.gte(100) ? 'critical' : 'warning';
      candidates.push({
        type: 'MAX_DRAWDOWN',
        severity,
        scopeKey: 'account',
        tradeId: null,
        title: 'Max Drawdown Limit',
        message: `Account drawdown is ${roundPct(snap.drawdown.currentDrawdownPct)}% against your ${roundPct(mdd)}% limit.`,
        metricValue: toDbDecimal(snap.drawdown.currentDrawdownPct, 8),
        limitValue: toDbDecimal(mdd, 8),
        utilizationPct: toDbDecimal(ddUtil, 4),
        payload: {},
      });
    }

    const rpt = D(snap.settings.riskPerTradePct);
    const mrl = D(snap.settings.maxRiskLimitPct);
    const rrTarget = D(snap.settings.rrTarget);
    const equity = snap.overview.totalEquity;

    for (const t of snap.openTrades) {
      if (equity.gt(0)) {
        const tradeRiskPct = D(t.riskAmount).div(equity).mul(100);
        if (tradeRiskPct.gt(rpt)) {
          const isCritical = tradeRiskPct.gt(mrl);
          const limit = isCritical ? mrl : rpt;
          candidates.push({
            type: 'TRADE_RISK',
            severity: isCritical ? 'critical' : 'warning',
            scopeKey: `trade:${t.id}`,
            tradeId: t.id,
            title: isCritical ? 'Max Risk Limit Exceeded' : 'Risk Per Trade Exceeded',
            message: `${t.symbol} trade risk (${roundPct(tradeRiskPct)}%) exceeds ${roundPct(limit)}%.`,
            metricValue: toDbDecimal(tradeRiskPct, 8),
            limitValue: toDbDecimal(limit, 8),
            utilizationPct: toDbDecimal(tradeRiskPct.div(limit).mul(100), 4),
            payload: { symbol: t.symbol, tradeId: t.id },
          });
        }
      }

      if (t.plannedRR !== null && t.plannedRR.lt(rrTarget)) {
        candidates.push({
          type: 'RR_BELOW_TARGET',
          severity: 'warning',
          scopeKey: `trade:${t.id}`,
          tradeId: t.id,
          title: 'Risk/Reward Below Target',
          message: `${t.symbol} planned R/R (1:${roundRatio(t.plannedRR)}) is below target (1:${roundRatio(rrTarget)}).`,
          metricValue: toDbDecimal(t.plannedRR, 8),
          limitValue: toDbDecimal(rrTarget, 8),
          utilizationPct: toDbDecimal(t.plannedRR.div(rrTarget).mul(100), 4),
          payload: { symbol: t.symbol, tradeId: t.id },
        });
      }
    }

    const activeRes = await client.query<{
      id: string;
      type: AlertType;
      scope_key: string;
      severity: AlertSeverity;
      status: string;
      occurrence_count: number;
    }>(
      `SELECT id, type, scope_key, severity, status, occurrence_count
         FROM risk_alerts
        WHERE user_id = $1 AND account_id = $2 AND status <> 'resolved'`,
      [userId, accountId],
    );

    const activeByKey = new Map(activeRes.rows.map((r) => [`${r.type}|${r.scope_key}`, r]));
    const matchedKeys = new Set<string>();
    const events: AlertEvent[] = [];

    for (const c of candidates) {
      const key = `${c.type}|${c.scopeKey}`;
      matchedKeys.add(key);
      const existing = activeByKey.get(key);

      if (!existing) {
        const ins = await client.query<{ id: string }>(
          `INSERT INTO risk_alerts
             (account_id, user_id, type, severity, status, scope_key, trade_id, title, message,
              metric_value, limit_value, utilization_pct, payload)
           VALUES ($1, $2, $3, $4, 'new', $5, $6, $7, $8, $9, $10, $11, $12::jsonb)
           RETURNING id`,
          [
            accountId,
            userId,
            c.type,
            c.severity,
            c.scopeKey,
            c.tradeId,
            c.title,
            c.message,
            c.metricValue,
            c.limitValue,
            c.utilizationPct,
            JSON.stringify(c.payload),
          ],
        );
        events.push({
          alertId: ins.rows[0].id,
          event: 'created',
          type: c.type,
          severity: c.severity,
          title: c.title,
          message: c.message,
        });
      } else {
        const escalated = SEVERITY_RANK[c.severity] > SEVERITY_RANK[existing.severity];
        const nextStatus = escalated && existing.status === 'dismissed' ? 'new' : existing.status;
        await client.query(
          `UPDATE risk_alerts
              SET severity = $2,
                  status = $3,
                  title = $4,
                  message = $5,
                  metric_value = $6,
                  limit_value = $7,
                  utilization_pct = $8,
                  payload = $9::jsonb,
                  occurrence_count = occurrence_count + 1,
                  last_triggered_at = now()
            WHERE id = $1 AND user_id = $10`,
          [
            existing.id,
            c.severity,
            nextStatus,
            c.title,
            c.message,
            c.metricValue,
            c.limitValue,
            c.utilizationPct,
            JSON.stringify(c.payload),
            userId,
          ],
        );
        if (escalated) {
          events.push({
            alertId: existing.id,
            event: 'escalated',
            type: c.type,
            severity: c.severity,
            title: c.title,
            message: c.message,
          });
        }
      }
    }

    // Auto-resolve any active alert whose condition has cleared.
    for (const row of activeRes.rows) {
      const key = `${row.type}|${row.scope_key}`;
      if (!matchedKeys.has(key)) {
        await client.query(
          `UPDATE risk_alerts
              SET status = 'resolved', resolved_at = now()
            WHERE id = $1 AND user_id = $2`,
          [row.id, userId],
        );
      }
    }

    return events;
  }
}
