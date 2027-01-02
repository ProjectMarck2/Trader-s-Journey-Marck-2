import { loadConfig } from '../../src/config/env';

const base = {
  APP_DATABASE_URL: 'postgres://risk_app:secret@localhost/risk',
  PASSWORD_RESET_URL_BASE: 'https://app.example.com/reset-password',
};
const prodSmtp = {
  ...base, NODE_ENV: 'production', MAIL_TRANSPORT: 'smtp', SMTP_HOST: 'smtp.example.com', MAIL_FROM: 'no-reply@example.com', JWT_SECRET: 'test-production-jwt-secret-minimum-32-characters-long',
};

describe('configuration', () => {
  it('applies safe defaults', () => {
    const c = loadConfig(base);
    expect(c).toMatchObject({
      NODE_ENV: 'development', MAIL_TRANSPORT: 'console', SMTP_PORT: 587, SMTP_TLS: 'starttls',
      PASSWORD_RESET_TTL_MINUTES: 30, PASSWORD_RESET_MAX_PER_HOUR: 3, AUTH_RATE_LIMIT_PER_MINUTE: 10, TRUST_PROXY: false,
    });
  });

  it('accepts an Android deep link as the reset URL base', () => {
    expect(loadConfig({ ...base, PASSWORD_RESET_URL_BASE: 'tradersjourney://reset-password' }).PASSWORD_RESET_URL_BASE)
      .toBe('tradersjourney://reset-password');
  });

  it('accepts a valid production SMTP configuration', () => {
    expect(loadConfig(prodSmtp).MAIL_TRANSPORT).toBe('smtp');
  });

  it('refuses the console mail transport in production', () => {
    expect(() => loadConfig({ ...prodSmtp, MAIL_TRANSPORT: 'console' })).toThrow(/MAIL_TRANSPORT/);
  });

  it('refuses unencrypted SMTP and plain-http reset links in production', () => {
    expect(() => loadConfig({ ...prodSmtp, SMTP_TLS: 'none' })).toThrow(/SMTP_TLS/);
    expect(() => loadConfig({ ...prodSmtp, PASSWORD_RESET_URL_BASE: 'http://app.example.com/reset' })).toThrow(/PASSWORD_RESET_URL_BASE/);
  });

  it('requires host and sender for smtp and credentials as a pair', () => {
    expect(() => loadConfig({ ...base, MAIL_TRANSPORT: 'smtp' })).toThrow(/SMTP_HOST[\s\S]*MAIL_FROM/);
    expect(() => loadConfig({ ...base, SMTP_USER: 'u' })).toThrow(/SMTP_USER/);
  });

  it('validates numeric ranges', () => {
    expect(() => loadConfig({ ...base, PASSWORD_RESET_TTL_MINUTES: '1' })).toThrow(/PASSWORD_RESET_TTL_MINUTES/);
    expect(() => loadConfig({ ...base, PASSWORD_RESET_TTL_MINUTES: '500' })).toThrow(/PASSWORD_RESET_TTL_MINUTES/);
    expect(() => loadConfig({ ...base, SMTP_PORT: '70000' })).toThrow(/SMTP_PORT/);
  });

  it('never prints configuration values in error messages', () => {
    let message = '';
    try {
      loadConfig({ ...prodSmtp, MAIL_TRANSPORT: 'console', SMTP_PASS: 'super-secret-value', SMTP_USER: 'u' });
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toMatch(/Invalid configuration/);
    expect(message).not.toContain('super-secret-value');
    expect(message).not.toContain('secret@localhost');
  });
});
