import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import Fastify, { FastifyInstance } from 'fastify';
import type { Writable } from 'stream';
import type { Pool } from 'pg';
import { RateLimitedError } from './common/errors';
import { buildLoggerOptions } from './common/logger';
import type { AppConfig } from './config/env';
import type { MailTransport } from './modules/mail/mail-transport';
import { authRoutes, meRoutes } from './modules/auth/auth.routes';
import { AuthService } from './modules/auth/auth.service';
import { Hs256JwtService } from './modules/auth/jwt';
import { passwordResetRoutes } from './modules/auth/password-reset.routes';
import { PasswordResetService } from './modules/auth/password-reset.service';
import { accountsRoutes } from './modules/accounts/accounts.routes';
import { instrumentsRoutes } from './modules/instruments/instruments.routes';
import { devicesRoutes } from './modules/devices/devices.routes';
import { tradesRoutes } from './modules/trades/trades.routes';
import { AlertEvaluator } from './modules/alerts/alert-evaluator';
import { AlertNotifier } from './modules/alerts/alert-notifier';
import { AlertScheduler } from './modules/alerts/alert-scheduler';
import { alertsRoutes } from './modules/alerts/alerts.routes';
import { FcmHttpPushGateway, NoopPushGateway, PushGateway } from './modules/alerts/push-gateway';
import { settingsRoutes } from './modules/settings/settings.routes';
import { tradeRiskRoutes } from './modules/trade-risk/trade-risk.routes';
import { guidelinesRoutes } from './modules/guidelines/guidelines.routes';
import { analysisRoutes } from './modules/analysis/analysis.routes';
import { dashboardRoutes } from './modules/dashboard/dashboard.routes';
import { rulesSettingsRoutes } from './modules/rules-settings/rules-settings.routes';
import { accountMoneyRiskRoutes } from './modules/account-money-risk/account-money-risk.routes';
import { portfolioMoneyRiskRoutes } from './modules/portfolio-money-risk/portfolio-money-risk.routes';
import { savedPairsRoutes } from './modules/saved-pairs/saved-pairs.routes';
import { journalOcrRoutes } from './modules/journal-ocr/journal-ocr.routes';
import { journalAnalyticsRoutes } from './modules/journal-analytics/journal-analytics.routes';
import { journalIoRoutes } from './modules/journal-io/journal-io.routes';
import { appPreferencesRoutes } from './modules/app-preferences/app-preferences.routes';
import { createAuthHook } from './plugins/auth';
import { registerCors } from './plugins/cors';
import { registerErrorHandling } from './plugins/error-handler';
import { swaggerPlugin } from './plugins/swagger';

export interface AppDeps {
  config: AppConfig;
  pool: Pool;
  mail: MailTransport;
  pushGateway?: PushGateway;
  /** Tests can capture log output here. */
  logStream?: Writable;
}

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const { config, pool, mail } = deps;

  const app = Fastify({
    logger: { ...buildLoggerOptions(config), ...(deps.logStream ? { stream: deps.logStream } : {}) },
    trustProxy: config.TRUST_PROXY,
    bodyLimit: 16 * 1024,
  });

  registerErrorHandling(app);
  registerCors(app, config.CORS_ORIGINS);
  await app.register(helmet);
  await app.register(rateLimit, {
    global: false,
    errorResponseBuilder: (_request, context) => new RateLimitedError(Math.ceil(context.ttl / 1000)),
  });

  // OpenAPI 3.1 JSON & Swagger UI
  await app.register(swaggerPlugin);

  // Health & readiness probes
  app.get('/health', async () => ({ status: 'ok' }));
  app.get('/ready', async (_request, reply) => {
    try {
      await pool.query('SELECT 1');
      return { status: 'ready' };
    } catch {
      return reply.status(503).send({ status: 'not_ready' });
    }
  });

  const jwtService = new Hs256JwtService({
    secret: config.JWT_SECRET,
    issuer: config.JWT_ISSUER,
    audience: config.JWT_AUDIENCE,
    accessTokenTtlSeconds: config.ACCESS_TOKEN_TTL_SECONDS,
  });
  const authenticate = createAuthHook(jwtService);

  const authService = new AuthService(pool, jwtService, config.ACCESS_TOKEN_TTL_SECONDS, {
    refreshTokenTtlDays: config.REFRESH_TOKEN_TTL_DAYS,
    maxFailedAttempts: config.LOGIN_MAX_FAILED_ATTEMPTS,
    lockoutMinutes: config.LOGIN_LOCKOUT_MINUTES,
  });

  const passwordReset = new PasswordResetService({
    pool,
    mail,
    logger: app.log,
    settings: {
      ttlMinutes: config.PASSWORD_RESET_TTL_MINUTES,
      maxPerHour: config.PASSWORD_RESET_MAX_PER_HOUR,
      resetUrlBase: config.PASSWORD_RESET_URL_BASE,
    },
  });

  const pushGateway: PushGateway =
    deps.pushGateway ??
    (config.FCM_ENABLED
      ? new FcmHttpPushGateway({
          projectId: config.FCM_PROJECT_ID as string,
          clientEmail: config.FCM_CLIENT_EMAIL as string,
          privateKey: config.FCM_PRIVATE_KEY as string,
        })
      : new NoopPushGateway());

  const alertEvaluator = new AlertEvaluator();
  const alertNotifier = new AlertNotifier(pool, pushGateway, app.log);
  const alertScheduler = new AlertScheduler(
    pool,
    alertEvaluator,
    alertNotifier,
    app.log,
    config.ALERT_SWEEP_INTERVAL_SECONDS,
  );

  // Stop scheduler cleanly whenever Fastify closes.
  app.addHook('onClose', async () => {
    alertScheduler.stop();
  });

  // Register API routes (/api/v1)
  await app.register(authRoutes, {
    prefix: '/api/v1/auth',
    service: authService,
    rateLimitPerMinute: config.AUTH_RATE_LIMIT_PER_MINUTE,
  });
  await app.register(passwordResetRoutes, {
    prefix: '/api/v1/auth/password',
    service: passwordReset,
    rateLimitPerMinute: config.AUTH_RATE_LIMIT_PER_MINUTE,
  });
  await app.register(meRoutes, { prefix: '/api/v1/me', service: authService, authenticate });
  await app.register(devicesRoutes, { prefix: '/api/v1/devices', pool, authenticate });
  await app.register(instrumentsRoutes, { prefix: '/api/v1/instruments', pool, authenticate });

  await app.register(accountsRoutes, {
    prefix: '/api/v1/accounts',
    pool,
    authenticate,
    alertEvaluator,
    alertNotifier,
  });
  await app.register(tradesRoutes, {
    prefix: '/api/v1/accounts',
    pool,
    authenticate,
    alertEvaluator,
    alertNotifier,
  });
  await app.register(dashboardRoutes, { prefix: '/api/v1/accounts', pool, authenticate });
  await app.register(analysisRoutes, { prefix: '/api/v1/accounts', pool, authenticate });
  await app.register(settingsRoutes, {
    prefix: '/api/v1/accounts',
    pool,
    authenticate,
    alertEvaluator,
    alertNotifier,
  });
  await app.register(tradeRiskRoutes, { prefix: '/api/v1/accounts', pool, authenticate });
  await app.register(alertsRoutes, { prefix: '/api/v1/accounts', pool, authenticate });
  await app.register(guidelinesRoutes, { prefix: '/api/v1/accounts', pool, authenticate });
  // Phase 5: Centralized Rules & Settings, Account Money Risk, Portfolio Money Risk
  await app.register(rulesSettingsRoutes, { prefix: '/api/v1/rules-settings', pool, authenticate });
  await app.register(accountMoneyRiskRoutes, { prefix: '/api/v1/account-money-risk', pool, authenticate });
  await app.register(portfolioMoneyRiskRoutes, { prefix: '/api/v1/portfolio-money-risk', pool, authenticate });
  // Phase 6: Saved Pairs, Screenshots/OCR, Journal Analytics, Export/Import, App Preferences
  await app.register(savedPairsRoutes, { prefix: '/api/v1/instruments', pool, authenticate });
  await app.register(journalOcrRoutes, { prefix: '/api/v1', pool, authenticate });
  await app.register(journalAnalyticsRoutes, { prefix: '/api/v1/journal', pool, authenticate });
  await app.register(journalIoRoutes, { prefix: '/api/v1/journal', pool, authenticate });
  await app.register(appPreferencesRoutes, { prefix: '/api/v1/settings/preferences', pool, authenticate });

  if (config.NODE_ENV !== 'test') {
    alertScheduler.start();
  }

  return app;
}
