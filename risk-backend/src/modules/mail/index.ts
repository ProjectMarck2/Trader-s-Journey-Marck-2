import type { AppConfig } from '../../config/env';
import { ConsoleMailTransport } from './console-transport';
import { MailTransport } from './mail-transport';
import { SmtpMailTransport } from './smtp-transport';

export * from './mail-transport';
export { SmtpMailTransport } from './smtp-transport';
export { ConsoleMailTransport } from './console-transport';

/** Selects the provider purely from configuration. */
export function createMailTransport(config: AppConfig): MailTransport {
  if (config.MAIL_TRANSPORT === 'smtp') {
    // loadConfig guarantees host and from are present for smtp.
    return SmtpMailTransport.fromSettings({
      host: config.SMTP_HOST as string,
      port: config.SMTP_PORT,
      tls: config.SMTP_TLS,
      user: config.SMTP_USER,
      pass: config.SMTP_PASS,
      from: config.MAIL_FROM as string,
    });
  }
  return new ConsoleMailTransport(config.NODE_ENV);
}
