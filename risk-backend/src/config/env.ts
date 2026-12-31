import { z } from 'zod';

const bool = z.enum(['true', 'false']).default('false').transform((v) => v === 'true');

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    TRUST_PROXY: bool,

    /** Runtime connection. Must use the restricted role `risk_app`, never the table owner. */
    APP_DATABASE_URL: z.string().min(1),

    /** Authentication & JWT (HS256 access tokens + rotating opaque refresh tokens). */
    JWT_SECRET: z.string().min(32).default('dev-only-jwt-secret-change-me-minimum-32-chars'),
    JWT_ISSUER: z.string().min(1).default('traders-journey-risk'),
    JWT_AUDIENCE: z.string().min(1).default('traders-journey-app'),
    ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
    LOGIN_MAX_FAILED_ATTEMPTS: z.coerce.number().int().min(3).max(20).default(5),
    LOGIN_LOCKOUT_MINUTES: z.coerce.number().int().min(1).max(120).default(15),

    /** CORS allow-list (comma-separated origins, or empty to disable cross-origin browser access). */
    CORS_ORIGINS: z.string().default(''),

    /** Alert sweep scheduler. */
    ALERT_SWEEP_INTERVAL_SECONDS: z.coerce.number().int().min(0).max(3600).default(300),

    /** FCM push gateway (optional; if disabled, alerts remain in-app only). */
    FCM_ENABLED: bool,
    FCM_PROJECT_ID: z.string().min(1).optional(),
    FCM_CLIENT_EMAIL: z.string().min(3).optional(),
    FCM_PRIVATE_KEY: z.string().min(1).optional(),

    /** Mail: provider is chosen purely by configuration. */
    MAIL_TRANSPORT: z.enum(['smtp', 'console']).default('console'),
    MAIL_FROM: z.string().min(3).optional(),
    SMTP_HOST: z.string().min(1).optional(),
    SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
    SMTP_TLS: z.enum(['implicit', 'starttls', 'none']).default('starttls'),
    SMTP_USER: z.string().min(1).optional(),
    SMTP_PASS: z.string().min(1).optional(),

    /** Where the emailed link points (https page or Android deep link). */
    PASSWORD_RESET_URL_BASE: z.url(),
    PASSWORD_RESET_TTL_MINUTES: z.coerce.number().int().min(5).max(120).default(30),
    PASSWORD_RESET_MAX_PER_HOUR: z.coerce.number().int().min(1).max(20).default(3),

    /** Per-IP limit for login / register / password routes. */
    AUTH_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).max(1000).default(10),
  })
  .superRefine((cfg, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });

    if (cfg.MAIL_TRANSPORT === 'smtp') {
      if (!cfg.SMTP_HOST) issue('SMTP_HOST', 'required when MAIL_TRANSPORT=smtp');
      if (!cfg.MAIL_FROM) issue('MAIL_FROM', 'required when MAIL_TRANSPORT=smtp');
    }
    if (Boolean(cfg.SMTP_USER) !== Boolean(cfg.SMTP_PASS)) {
      issue('SMTP_USER', 'SMTP_USER and SMTP_PASS must be set together');
    }
    if (cfg.FCM_ENABLED) {
      if (!cfg.FCM_PROJECT_ID) issue('FCM_PROJECT_ID', 'required when FCM_ENABLED=true');
      if (!cfg.FCM_CLIENT_EMAIL) issue('FCM_CLIENT_EMAIL', 'required when FCM_ENABLED=true');
      if (!cfg.FCM_PRIVATE_KEY) issue('FCM_PRIVATE_KEY', 'required when FCM_ENABLED=true');
    }
    if (cfg.NODE_ENV === 'production') {
      if (cfg.MAIL_TRANSPORT !== 'smtp') issue('MAIL_TRANSPORT', 'must be smtp in production (console prints reset links)');
      if (cfg.SMTP_TLS === 'none') issue('SMTP_TLS', 'must not be none in production');
      if (new URL(cfg.PASSWORD_RESET_URL_BASE).protocol === 'http:') {
        issue('PASSWORD_RESET_URL_BASE', 'must not use plain http in production');
      }
      if (cfg.JWT_SECRET === 'dev-only-jwt-secret-change-me-minimum-32-chars') {
        issue('JWT_SECRET', 'must be set to a unique random secret in production');
      }
    }
  });

export type AppConfig = z.infer<typeof schema>;

/** Parses and validates configuration. Error text lists variable names only, never values. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  ${i.path.join('.') || '(root)'}: ${i.message}`);
    throw new Error(`Invalid configuration:\n${lines.join('\n')}`);
  }
  return parsed.data;
}
