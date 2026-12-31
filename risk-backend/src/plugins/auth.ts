import type { FastifyReply, FastifyRequest } from 'fastify';
import { UnauthorizedError } from '../common/errors';
import type { AuthVerifier } from '../modules/auth/jwt';

declare module 'fastify' {
  interface FastifyRequest {
    userId: string;
  }
}

export function createAuthHook(verifier: AuthVerifier) {
  return async function authenticate(request: FastifyRequest, _reply: FastifyReply): Promise<void> {
    const header = request.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      throw new UnauthorizedError('Missing bearer token');
    }
    const token = header.slice('Bearer '.length).trim();
    if (!token) throw new UnauthorizedError('Missing bearer token');
    const claims = await verifier.verifyAccessToken(token);
    request.userId = claims.sub;
  };
}
