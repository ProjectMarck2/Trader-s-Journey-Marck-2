import { D, DecimalInput, roundPct, roundRatio } from '../common/decimal';

export type GuidelineVerdict = 'ok' | 'warning' | 'blocked';

export interface RiskSettingsSnapshot {
  riskPerTradePct: DecimalInput;
  maxRiskLimitPct: DecimalInput;
  maxDailyLossPct: DecimalInput;
  maxDrawdownLimitPct: DecimalInput;
  rrTarget: DecimalInput;
}

export interface RiskGuidelineItem {
  number: string;
  key: 'risk_per_trade' | 'daily_loss' | 'drawdown' | 'risk_reward';
  title: string;
  description: string;
  badges: string[];
}

export interface PreTradeCheckItem {
  number: string;
  key: 'risk_per_trade' | 'daily_loss' | 'drawdown' | 'risk_reward';
  verdict: GuidelineVerdict;
  message: string;
  value: number | null;
  limit: number;
}

/**
 * The four fixed rules from the Mark 2 Risk Guidelines design with live account settings.
 */
export function buildRiskGuidelines(settings: RiskSettingsSnapshot): RiskGuidelineItem[] {
  const rpt = roundPct(settings.riskPerTradePct).toFixed(1);
  const mrl = roundPct(settings.maxRiskLimitPct).toFixed(1);
  const mdl = roundPct(settings.maxDailyLossPct).toFixed(1);
  const mdd = roundPct(settings.maxDrawdownLimitPct).toFixed(1);
  const rr = roundRatio(settings.rrTarget).toFixed(1);

  return [
    {
      number: '01',
      key: 'risk_per_trade',
      title: 'Check your risk per trade',
      description: 'Review the planned trade against your configured Risk Per Trade and Max Risk Limit.',
      badges: [`${rpt}% per trade`, `${mrl}% max`],
    },
    {
      number: '02',
      key: 'daily_loss',
      title: 'Monitor daily losses',
      description: 'Compare your daily loss with the configured Max Daily Loss before taking on more exposure.',
      badges: [`${mdl}% daily limit`],
    },
    {
      number: '03',
      key: 'drawdown',
      title: 'Track drawdown',
      description: 'Compare your account drawdown with the Max Drawdown Limit.',
      badges: [`${mdd}% drawdown limit`],
    },
    {
      number: '04',
      key: 'risk_reward',
      title: 'Review risk and reward',
      description: 'Compare the planned risk/reward ratio with the target before placing a trade.',
      badges: [`Target: 1 : ${rr}`],
    },
  ];
}

/**
 * Pre-trade validation verdict (Requirements R-GD-2, R-GD-3, A9):
 * - 'blocked' ONLY if hard Max Risk Limit cap is exceeded
 * - 'warning' if any other check fails (risk > Risk Per Trade, daily loss >= 75%, drawdown >= 75%, R/R < target)
 * - 'ok' otherwise.
 * Trades without take-profit are not evaluated for rule 04.
 */
export function evaluatePreTradeGuidelines(params: {
  settings: RiskSettingsSnapshot;
  plannedRiskPct: DecimalInput;
  dailyLossPct: DecimalInput;
  currentDrawdownPct: DecimalInput;
  plannedRR: DecimalInput | null;
}): { verdict: GuidelineVerdict; checks: PreTradeCheckItem[] } {
  const rpt = D(params.settings.riskPerTradePct);
  const mrl = D(params.settings.maxRiskLimitPct);
  const mdl = D(params.settings.maxDailyLossPct);
  const mdd = D(params.settings.maxDrawdownLimitPct);
  const rrTarget = D(params.settings.rrTarget);

  const plannedRisk = D(params.plannedRiskPct);
  const dailyLoss = D(params.dailyLossPct);
  const drawdown = D(params.currentDrawdownPct);

  const checks: PreTradeCheckItem[] = [];

  // 01: per-trade risk
  if (plannedRisk.gt(mrl)) {
    checks.push({
      number: '01',
      key: 'risk_per_trade',
      verdict: 'blocked',
      message: `Planned risk (${roundPct(plannedRisk)}%) exceeds Max Risk Limit (${roundPct(mrl)}%)`,
      value: roundPct(plannedRisk),
      limit: roundPct(mrl),
    });
  } else if (plannedRisk.gt(rpt)) {
    checks.push({
      number: '01',
      key: 'risk_per_trade',
      verdict: 'warning',
      message: `Planned risk (${roundPct(plannedRisk)}%) exceeds target Risk Per Trade (${roundPct(rpt)}%)`,
      value: roundPct(plannedRisk),
      limit: roundPct(rpt),
    });
  } else {
    checks.push({
      number: '01',
      key: 'risk_per_trade',
      verdict: 'ok',
      message: `Planned risk (${roundPct(plannedRisk)}%) is within target (${roundPct(rpt)}%)`,
      value: roundPct(plannedRisk),
      limit: roundPct(rpt),
    });
  }

  // 02: daily loss
  const dailyUtil = mdl.gt(0) ? dailyLoss.div(mdl).mul(100) : D(0);
  if (dailyUtil.gte(100)) {
    checks.push({
      number: '02',
      key: 'daily_loss',
      verdict: 'warning',
      message: `Daily loss (${roundPct(dailyLoss)}%) has reached Max Daily Loss (${roundPct(mdl)}%)`,
      value: roundPct(dailyLoss),
      limit: roundPct(mdl),
    });
  } else if (dailyUtil.gte(75)) {
    checks.push({
      number: '02',
      key: 'daily_loss',
      verdict: 'warning',
      message: `Daily loss (${roundPct(dailyLoss)}%) is at ${roundPct(dailyUtil)}% of Max Daily Loss (${roundPct(mdl)}%)`,
      value: roundPct(dailyLoss),
      limit: roundPct(mdl),
    });
  } else {
    checks.push({
      number: '02',
      key: 'daily_loss',
      verdict: 'ok',
      message: `Daily loss (${roundPct(dailyLoss)}%) is well below Max Daily Loss (${roundPct(mdl)}%)`,
      value: roundPct(dailyLoss),
      limit: roundPct(mdl),
    });
  }

  // 03: drawdown
  const ddUtil = mdd.gt(0) ? drawdown.div(mdd).mul(100) : D(0);
  if (ddUtil.gte(100)) {
    checks.push({
      number: '03',
      key: 'drawdown',
      verdict: 'warning',
      message: `Current drawdown (${roundPct(drawdown)}%) has reached Max Drawdown Limit (${roundPct(mdd)}%)`,
      value: roundPct(drawdown),
      limit: roundPct(mdd),
    });
  } else if (ddUtil.gte(75)) {
    checks.push({
      number: '03',
      key: 'drawdown',
      verdict: 'warning',
      message: `Current drawdown (${roundPct(drawdown)}%) is at ${roundPct(ddUtil)}% of Max Drawdown Limit (${roundPct(mdd)}%)`,
      value: roundPct(drawdown),
      limit: roundPct(mdd),
    });
  } else {
    checks.push({
      number: '03',
      key: 'drawdown',
      verdict: 'ok',
      message: `Current drawdown (${roundPct(drawdown)}%) is within Max Drawdown Limit (${roundPct(mdd)}%)`,
      value: roundPct(drawdown),
      limit: roundPct(mdd),
    });
  }

  // 04: planned R/R (only evaluated when take-profit is provided)
  if (params.plannedRR === null) {
    checks.push({
      number: '04',
      key: 'risk_reward',
      verdict: 'ok',
      message: 'No take-profit specified; risk/reward check skipped',
      value: null,
      limit: roundRatio(rrTarget),
    });
  } else {
    const rr = D(params.plannedRR);
    if (rr.lt(rrTarget)) {
      checks.push({
        number: '04',
        key: 'risk_reward',
        verdict: 'warning',
        message: `Planned R/R (1:${roundRatio(rr)}) is below target (1:${roundRatio(rrTarget)})`,
        value: roundRatio(rr),
        limit: roundRatio(rrTarget),
      });
    } else {
      checks.push({
        number: '04',
        key: 'risk_reward',
        verdict: 'ok',
        message: `Planned R/R (1:${roundRatio(rr)}) meets target (1:${roundRatio(rrTarget)})`,
        value: roundRatio(rr),
        limit: roundRatio(rrTarget),
      });
    }
  }

  let verdict: GuidelineVerdict = 'ok';
  if (checks.some((c) => c.verdict === 'blocked')) verdict = 'blocked';
  else if (checks.some((c) => c.verdict === 'warning')) verdict = 'warning';

  return { verdict, checks };
}
