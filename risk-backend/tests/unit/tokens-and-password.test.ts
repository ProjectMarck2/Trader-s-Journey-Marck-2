import { generateToken, hashToken, isWellFormedToken } from '../../src/common/tokens';
import {
  checkPasswordPolicy, hashPassword, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, verifyPassword,
} from '../../src/modules/auth/password';

describe('reset tokens', () => {
  it('are 256-bit, URL-safe and unique', () => {
    const tokens = new Set(Array.from({ length: 500 }, generateToken));
    expect(tokens.size).toBe(500);
    for (const t of tokens) {
      expect(t).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(isWellFormedToken(t)).toBe(true);
    }
  });

  it('are hashed with SHA-256 (known vector) and the hash is not the token', () => {
    expect(hashToken('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    const t = generateToken();
    expect(hashToken(t)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(t)).not.toContain(t);
    expect(hashToken(t)).toBe(hashToken(t));
  });

  it('rejects malformed tokens before any lookup', () => {
    for (const bad of ['', 'short', 'a'.repeat(42), 'a'.repeat(44), `${'a'.repeat(42)}!`, 'a b'.padEnd(43, 'c'), null, undefined, 42]) {
      expect(isWellFormedToken(bad)).toBe(false);
    }
  });
});

describe('password policy', () => {
  it('accepts a reasonable password at the length boundaries', () => {
    expect(checkPasswordPolicy('Abcdefghi1')).toEqual([]);
    expect(checkPasswordPolicy('a1'.repeat(PASSWORD_MAX_LENGTH / 2))).toEqual([]);
  });

  it('enforces minimum and maximum length', () => {
    expect(checkPasswordPolicy('x'.repeat(PASSWORD_MIN_LENGTH - 1) + '1')).toEqual([]); // exactly min
    expect(checkPasswordPolicy('Ab1')[0]).toMatch(/at least 10/);
    expect(checkPasswordPolicy('ab1'.repeat(50))[0]).toMatch(/at most 128/);
  });

  it('rejects a single repeated character', () => {
    expect(checkPasswordPolicy('aaaaaaaaaaaa')).toEqual(['must not be a single repeated character']);
  });

  it('rejects passwords containing the account email or its local part', () => {
    expect(checkPasswordPolicy('xx-trader.sam@test.dev-xx', 'trader.sam@test.dev')[0]).toMatch(/email/);
    expect(checkPasswordPolicy('MyTrader.Sam#2026', 'trader.sam@test.dev')[0]).toMatch(/email/);
    expect(checkPasswordPolicy('totally-unrelated-1', 'trader.sam@test.dev')).toEqual([]);
    // short local parts are ignored to avoid false positives
    expect(checkPasswordPolicy('abcdefghij1', 'ab@test.dev')).toEqual([]);
  });
});

describe('password hashing', () => {
  it('uses argon2id with a unique salt and verifies correctly', async () => {
    const h1 = await hashPassword('Correct-Horse-Battery-9');
    const h2 = await hashPassword('Correct-Horse-Battery-9');
    expect(h1).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(h1).not.toBe(h2);
    expect(await verifyPassword(h1, 'Correct-Horse-Battery-9')).toBe(true);
    expect(await verifyPassword(h1, 'correct-horse-battery-9')).toBe(false);
    expect(await verifyPassword('not-a-valid-hash', 'x')).toBe(false);
  });
});
