import type { FastifyInstance } from 'fastify';

export function registerCors(app: FastifyInstance, allowListRaw: string): void {
  const allowed = allowListRaw
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  if (allowed.length === 0) return;

  const allowedSet = new Set(allowed);
  app.addHook('onRequest', async (request, reply) => {
    const origin = request.headers.origin;
    if (origin && allowedSet.has(origin)) {
      reply.header('access-control-allow-origin', origin);
      reply.header('vary', 'Origin');
      reply.header('access-control-allow-methods', 'GET,POST,PATCH,PUT,DELETE,OPTIONS');
      reply.header('access-control-allow-headers', 'Authorization,Content-Type');
      reply.header('access-control-max-age', '600');
      if (request.method === 'OPTIONS') {
        return reply.status(204).send();
      }
    }
  });
}
