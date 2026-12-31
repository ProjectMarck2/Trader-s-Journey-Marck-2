import { MailMessage, MailTransport } from './mail-transport';

/**
 * DEVELOPMENT ONLY. Prints the full message (including the reset link) to the
 * terminal so the flow can be tried without an email provider.
 * The constructor refuses to run in production so tokens can never reach production logs.
 */
export class ConsoleMailTransport implements MailTransport {
  constructor(nodeEnv: string, private readonly write: (line: string) => void = (l) => console.log(l)) {
    if (nodeEnv === 'production') {
      throw new Error('ConsoleMailTransport must not be used in production');
    }
  }

  async send(message: MailMessage): Promise<void> {
    this.write(`[DEV MAIL] to=${message.to} subject=${message.subject}\n${message.text}`);
  }
}
