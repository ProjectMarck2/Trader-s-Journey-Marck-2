import argon2 from 'argon2';

export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;

/** Returns human-readable policy violations (empty array = acceptable). */
export function checkPasswordPolicy(password: string, email?: string): string[] {
  const problems: string[] = [];
  if (password.length < PASSWORD_MIN_LENGTH) problems.push(`must be at least ${PASSWORD_MIN_LENGTH} characters`);
  if (password.length > PASSWORD_MAX_LENGTH) problems.push(`must be at most ${PASSWORD_MAX_LENGTH} characters`);
  if (password.length > 0 && new Set(password).size === 1) problems.push('must not be a single repeated character');
  if (email) {
    const lower = password.toLowerCase();
    const address = email.toLowerCase();
    const localPart = address.split('@')[0] ?? '';
    if (lower.includes(address) || (localPart.length >= 4 && lower.includes(localPart))) {
      problems.push('must not contain your email address');
    }
  }
  return problems;
}

// OWASP-recommended argon2id baseline: 19 MiB memory, 2 iterations, 1 lane.
const ARGON2_OPTIONS = { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

export function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, ARGON2_OPTIONS);
}

export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}
