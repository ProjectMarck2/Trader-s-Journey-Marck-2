import nodemailer from 'nodemailer';
import { MailDeliveryError, MailMessage, MailTransport } from './mail-transport';

/** The only nodemailer capability we use, so it can be injected in tests. */
export interface SmtpSender {
  sendMail(options: { from: string; to: string; subject: string; text: string; html: string }): Promise<unknown>;
}

export interface SmtpSettings {
  host: string;
  port: number;
  tls: 'implicit' | 'starttls' | 'none';
  user?: string;
  pass?: string;
  from: string;
}

/** Works with any SMTP provider (SES, SendGrid, Mailgun, Gmail, Postmark, self-hosted). */
export class SmtpMailTransport implements MailTransport {
  constructor(private readonly sender: SmtpSender, private readonly from: string) {}

  static fromSettings(s: SmtpSettings): SmtpMailTransport {
    const sender = nodemailer.createTransport({
      host: s.host,
      port: s.port,
      secure: s.tls === 'implicit',
      requireTLS: s.tls === 'starttls', // fail rather than fall back to plaintext
      ignoreTLS: s.tls === 'none',
      auth: s.user && s.pass ? { user: s.user, pass: s.pass } : undefined,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    });
    return new SmtpMailTransport(sender, s.from);
  }

  async send(message: MailMessage): Promise<void> {
    try {
      await this.sender.sendMail({
        from: this.from,
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: message.html,
      });
    } catch (err) {
      // The original error is kept as `cause` for diagnostics; its message is not copied here.
      throw new MailDeliveryError('SMTP delivery failed', (err as { code?: string }).code, { cause: err });
    }
  }
}
