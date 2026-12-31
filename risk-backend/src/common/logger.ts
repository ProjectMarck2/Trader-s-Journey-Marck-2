import type { LoggerOptions } from 'pino';

/**
 * Fields that must never appear in logs. Request bodies are not logged at all;
 * redaction is a second line of defence for anything logged by mistake.
 */
export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'headers.authorization',
  'password',
  'newPassword',
  'token',
  'refreshToken',
  'password_hash',
  'token_hash',
  '*.password',
  '*.newPassword',
  '*.token',
  '*.refreshToken',
  '*.password_hash',
  '*.token_hash',
];

export interface LogSettings {
  LOG_LEVEL: string;
}

export function buildLoggerOptions(settings: LogSettings): LoggerOptions {
  return {
    level: settings.LOG_LEVEL,
    redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
    serializers: {
      // The query string is dropped so tokens in URLs can never be logged.
      req(req: { method: string; url: string; id?: string; ip?: string }) {
        return { method: req.method, url: req.url.split('?')[0], id: req.id, remoteAddress: req.ip };
      },
    },
  };
}
