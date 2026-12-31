import { getLocalDateKey, getStartOfLocalDay } from '../../src/common/time';
import { Hs256JwtService } from '../../src/modules/auth/jwt';

describe('Hs256JwtService', () => {
  const jwt = new Hs256JwtService({
    secret: 'test-secret-must-be-at-least-32-characters-long',
    issuer: 'traders-journey-risk',
    audience: 'traders-journey-app',
    accessTokenTtlSeconds: 900,
  });

  test('signs and verifies valid token', async () => {
    const token = jwt.signAccessToken('11111111-1111-4111-8111-111111111111');
    const claims = await jwt.verifyAccessToken(token);
    expect(claims.sub).toBe('11111111-1111-4111-8111-111111111111');
    expect(claims.iss).toBe('traders-journey-risk');
  });

  test('rejects tampered token signature', async () => {
    const token = jwt.signAccessToken('11111111-1111-4111-8111-111111111111');
    const tampered = token.slice(0, -1) + (token.endsWith('a') ? 'b' : 'a');
    await expect(jwt.verifyAccessToken(tampered)).rejects.toThrow();
  });

  test('rejects expired token', async () => {
    const past = Math.floor(Date.now() / 1000) - 1000;
    const token = jwt.signAccessToken('11111111-1111-4111-8111-111111111111', past);
    await expect(jwt.verifyAccessToken(token)).rejects.toThrow();
  });
});

describe('timezone day boundaries', () => {
  test('computes local date key in Asia/Kolkata (+05:30)', () => {
    const utc = new Date('2026-12-30T20:00:00.000Z'); // 2026-12-31 01:30 IST
    expect(getLocalDateKey(utc, 'Asia/Kolkata')).toBe('2026-12-31');
    const start = getStartOfLocalDay(utc, 'Asia/Kolkata');
    expect(start.toISOString()).toBe('2026-12-30T18:30:00.000Z');
  });
});
