import { MailMessage } from './mail-transport';

const APP_NAME = "Trader's Journey";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * The token goes in the URL fragment (#token=...). Fragments are never sent to
 * web servers or in Referer headers, so the token stays out of access logs.
 * The Android app reads it with Uri.getFragment().
 */
export function buildResetLink(resetUrlBase: string, token: string): string {
  const url = new URL(resetUrlBase);
  url.search = '';
  url.hash = `token=${token}`;
  return url.toString();
}

export function buildPasswordResetEmail(p: {
  to: string;
  resetUrlBase: string;
  token: string;
  ttlMinutes: number;
}): MailMessage {
  const link = buildResetLink(p.resetUrlBase, p.token);
  const subject = `Reset your ${APP_NAME} password`;
  const text = [
    `We received a request to reset your ${APP_NAME} password.`,
    '',
    `Open this link to choose a new password (valid for ${p.ttlMinutes} minutes, one use only):`,
    link,
    '',
    'If you did not request this, you can ignore this email. Your password will not change.',
  ].join('\n');
  const html =
    `<p>We received a request to reset your ${escapeHtml(APP_NAME)} password.</p>` +
    `<p><a href="${escapeHtml(link)}">Choose a new password</a></p>` +
    `<p>This link is valid for ${p.ttlMinutes} minutes and can be used once.</p>` +
    '<p>If you did not request this, you can ignore this email. Your password will not change.</p>';
  return { to: p.to, subject, text, html };
}

export function buildPasswordChangedEmail(p: { to: string }): MailMessage {
  const subject = `Your ${APP_NAME} password was changed`;
  const text = [
    `The password for your ${APP_NAME} account was just changed and you were signed out on all devices.`,
    '',
    'If this was not you, reset your password again immediately and contact support.',
  ].join('\n');
  const html =
    `<p>The password for your ${escapeHtml(APP_NAME)} account was just changed and you were signed out on all devices.</p>` +
    '<p>If this was not you, reset your password again immediately and contact support.</p>';
  return { to: p.to, subject, text, html };
}
