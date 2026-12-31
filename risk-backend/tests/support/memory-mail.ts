import { MailMessage, MailTransport } from '../../src/modules/mail/mail-transport';

/** Test double that records messages instead of sending them. */
export class MemoryMailTransport implements MailTransport {
  readonly sent: MailMessage[] = [];
  /** Make every send fail; a function lets the error echo the message like a chatty provider could. */
  failWith?: Error | ((message: MailMessage) => Error);
  async send(message: MailMessage): Promise<void> {
    if (this.failWith) throw typeof this.failWith === 'function' ? this.failWith(message) : this.failWith;
    this.sent.push(message);
  }
  get last(): MailMessage {
    return this.sent[this.sent.length - 1];
  }
}

/** Pulls the reset token out of an email body (it lives in the URL fragment). */
export function tokenFrom(message: MailMessage): string {
  const m = /#token=([A-Za-z0-9_-]{43})/.exec(message.text);
  if (!m) throw new Error('no reset token found in email');
  return m[1];
}

/** Polls until the condition holds (background email delivery is asynchronous). */
export async function eventually(check: () => boolean, timeoutMs = 3000): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) throw new Error('condition not met in time');
    await new Promise((r) => setTimeout(r, 10));
  }
}
