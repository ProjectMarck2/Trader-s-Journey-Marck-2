import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { parseWithSchema } from '../../common/validation';
import type { createAuthHook } from '../../plugins/auth';
import { AuthService } from './auth.service';

const registerBody = z
  .object({
    email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
    password: z.string().min(1).max(1024),
    displayName: z.string().trim().min(1).max(100).optional(),
    timezone: z.string().trim().min(1).max(100).optional(),
  })
  .strict();

const loginBody = z
  .object({
    email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
    password: z.string().min(1).max(1024),
  })
  .strict();

const refreshBody = z
  .object({
    refreshToken: z.string().min(1).max(512),
  })
  .strict();

const updateMeBody = z
  .object({
    displayName: z.string().trim().min(1).max(100).nullable().optional(),
    timezone: z.string().trim().min(1).max(100).optional(),
  })
  .strict()
  .refine((v) => v.displayName !== undefined || v.timezone !== undefined, {
    message: 'At least one field must be provided',
  });

export interface AuthRoutesOptions {
  service: AuthService;
  rateLimitPerMinute: number;
}

export const authRoutes: FastifyPluginAsync<AuthRoutesOptions> = async (app, opts) => {
  const rateLimit = { rateLimit: { max: opts.rateLimitPerMinute, timeWindow: '1 minute' } };

  app.post('/register', { config: rateLimit }, async (request, reply) => {
    const body = parseWithSchema(registerBody, request.body);
    const result = await opts.service.register({ ...body, userAgent: request.headers['user-agent'] });
    return reply.status(201).send(result);
  });

  app.post('/login', { config: rateLimit }, async (request, reply) => {
    const body = parseWithSchema(loginBody, request.body);
    const result = await opts.service.login({ ...body, userAgent: request.headers['user-agent'] });
    return reply.status(200).send(result);
  });

  app.post('/refresh', { config: rateLimit }, async (request, reply) => {
    const body = parseWithSchema(refreshBody, request.body);
    const result = await opts.service.refresh(body.refreshToken, request.headers['user-agent']);
    return reply.status(200).send(result);
  });

  app.post('/logout', { config: rateLimit }, async (request, reply) => {
    const body = parseWithSchema(refreshBody, request.body);
    await opts.service.logout(body.refreshToken);
    return reply.status(204).send();
  });
};

export interface MeRoutesOptions {
  service: AuthService;
  authenticate: ReturnType<typeof createAuthHook>;
}

export const meRoutes: FastifyPluginAsync<MeRoutesOptions> = async (app, opts) => {
  app.addHook('preHandler', opts.authenticate);

  app.get('/', async (request) => {
    return opts.service.getMe(request.userId);
  });

  app.patch('/', async (request) => {
    const patch = parseWithSchema(updateMeBody, request.body);
    return opts.service.updateMe(request.userId, patch);
  });
};
