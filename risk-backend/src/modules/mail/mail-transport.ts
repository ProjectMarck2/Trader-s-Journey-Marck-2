/**
 * Provider-independent mail contract. Business code depends only on this
 * interface; the concrete provider is selected by configuration.
 */
export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface MailTransport {
  /** Resolves when the provider accepted the message; rejects with MailDeliveryError otherwise. */
  send(message: MailMessage): Promise<void>;
}

export class MailDeliveryError extends Error {
  constructor(message: string, readonly code?: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'MailDeliveryError';
  }
}
