import { createSign } from 'crypto';

export interface PushMessage {
  token: string;
  title: string;
  body: string;
  data?: Record<string, string>;
}

export interface PushSendResult {
  status: 'sent' | 'failed' | 'skipped';
  providerMessageId?: string;
  errorCode?: string;
}

export interface PushGateway {
  readonly enabled: boolean;
  send(message: PushMessage): Promise<PushSendResult>;
}

export class NoopPushGateway implements PushGateway {
  readonly enabled = false;
  async send(_message: PushMessage): Promise<PushSendResult> {
    return { status: 'skipped', errorCode: 'FCM_DISABLED' };
  }
}

export interface FcmConfig {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

/**
 * Dependency-free Firebase Cloud Messaging HTTP v1 gateway using Node crypto RS256 JWT + fetch.
 */
export class FcmHttpPushGateway implements PushGateway {
  readonly enabled = true;
  private cachedToken: { token: string; expiresAtMs: number } | null = null;

  constructor(private readonly cfg: FcmConfig) {}

  private async getAccessToken(): Promise<string> {
    if (this.cachedToken && this.cachedToken.expiresAtMs > Date.now() + 60_000) {
      return this.cachedToken.token;
    }
    const now = Math.floor(Date.now() / 1000);
    const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
    const claim = Buffer.from(
      JSON.stringify({
        iss: this.cfg.clientEmail,
        scope: 'https://www.googleapis.com/auth/firebase.messaging',
        aud: 'https://oauth2.googleapis.com/token',
        iat: now,
        exp: now + 3600,
      }),
    ).toString('base64url');

    const sign = createSign('RSA-SHA256');
    sign.update(`${header}.${claim}`);
    sign.end();
    const key = this.cfg.privateKey.replace(/\\n/g, '\n');
    const signature = sign.sign(key).toString('base64url');
    const assertion = `${header}.${claim}.${signature}`;

    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }),
    });
    if (!res.ok) throw new Error(`FCM OAuth token exchange failed: HTTP ${res.status}`);
    const data = (await res.json()) as { access_token: string; expires_in: number };
    this.cachedToken = {
      token: data.access_token,
      expiresAtMs: Date.now() + data.expires_in * 1000,
    };
    return data.access_token;
  }

  async send(message: PushMessage): Promise<PushSendResult> {
    try {
      const accessToken = await this.getAccessToken();
      const url = `https://fcm.googleapis.com/v1/projects/${this.cfg.projectId}/messages:send`;
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${accessToken}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          message: {
            token: message.token,
            notification: { title: message.title, body: message.body },
            data: message.data ?? {},
          },
        }),
      });
      if (!res.ok) {
        return { status: 'failed', errorCode: `HTTP_${res.status}` };
      }
      const data = (await res.json()) as { name?: string };
      return { status: 'sent', providerMessageId: data.name };
    } catch (err) {
      return { status: 'failed', errorCode: (err as { code?: string }).code ?? 'FCM_SEND_ERROR' };
    }
  }
}
