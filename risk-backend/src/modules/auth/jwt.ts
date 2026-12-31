import { createHmac, timingSafeEqual } from 'crypto';
import { UnauthorizedError } from '../../common/errors';

export interface AccessTokenClaims {
  sub: string;
  iss: string;
  aud: string;
  iat: number;
  exp: number;
}

export interface AuthVerifier {
  verifyAccessToken(token: string): Promise<AccessTokenClaims>;
}

export interface JwtSettings {
  secret: string;
  issuer: string;
  audience: string;
  accessTokenTtlSeconds: number;
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

function base64UrlDecodeJson<T>(segment: string): T {
  const json = Buffer.from(segment, 'base64url').toString('utf8');
  return JSON.parse(json) as T;
}

export class Hs256JwtService implements AuthVerifier {
  constructor(private readonly settings: JwtSettings) {}

  signAccessToken(userId: string, nowSeconds = Math.floor(Date.now() / 1000)): string {
    const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
    const payload = base64UrlEncode(
      JSON.stringify({
        sub: userId,
        iss: this.settings.issuer,
        aud: this.settings.audience,
        iat: nowSeconds,
        exp: nowSeconds + this.settings.accessTokenTtlSeconds,
      } satisfies AccessTokenClaims),
    );
    const signingInput = `${header}.${payload}`;
    const signature = createHmac('sha256', this.settings.secret).update(signingInput).digest('base64url');
    return `${signingInput}.${signature}`;
  }

  async verifyAccessToken(token: string): Promise<AccessTokenClaims> {
    const parts = token.split('.');
    if (parts.length !== 3) throw new UnauthorizedError('Invalid access token');
    const [headerB64, payloadB64, sigB64] = parts;

    let header: { alg?: string; typ?: string };
    try {
      header = base64UrlDecodeJson(headerB64);
    } catch {
      throw new UnauthorizedError('Invalid access token');
    }
    if (header.alg !== 'HS256') throw new UnauthorizedError('Unsupported token algorithm');

    const signingInput = `${headerB64}.${payloadB64}`;
    const expectedSig = createHmac('sha256', this.settings.secret).update(signingInput).digest();
    const providedSig = Buffer.from(sigB64, 'base64url');
    if (expectedSig.length !== providedSig.length || !timingSafeEqual(expectedSig, providedSig)) {
      throw new UnauthorizedError('Invalid access token signature');
    }

    let claims: AccessTokenClaims;
    try {
      claims = base64UrlDecodeJson<AccessTokenClaims>(payloadB64);
    } catch {
      throw new UnauthorizedError('Invalid access token payload');
    }

    const now = Math.floor(Date.now() / 1000);
    if (
      typeof claims.sub !== 'string' ||
      claims.iss !== this.settings.issuer ||
      claims.aud !== this.settings.audience ||
      typeof claims.exp !== 'number' ||
      claims.exp <= now
    ) {
      throw new UnauthorizedError('Access token expired or invalid');
    }

    return claims;
  }
}
