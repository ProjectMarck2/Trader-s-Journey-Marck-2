import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { parseWithSchema } from '../../common/validation';
import { PasswordResetService } from './password-reset.service';

const forgotBody = z
  .object({
    email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  })
  .strict();

const resetBody = z
  .object({
    token: z.string().min(1).max(512),
    newPassword: z.string().min(1).max(1024),
  })
  .strict();

export interface PasswordResetRoutesOptions {
  service: PasswordResetService;
  rateLimitPerMinute: number;
}

export const passwordResetRoutes: FastifyPluginAsync<PasswordResetRoutesOptions> = async (app, opts) => {
  const rateLimit = { rateLimit: { max: opts.rateLimitPerMinute, timeWindow: '1 minute' } };

  app.post('/forgot', { config: rateLimit }, async (request, reply) => {
    const { email } = parseWithSchema(forgotBody, request.body);
    // Do not await `delivery`: response time must not depend on whether the account exists.
    await opts.service.requestReset(email, request.ip);
    return reply.status(202).send({
      message: 'If an account exists for that email, a password reset link has been sent.',
    });
  });

  app.post('/reset', { config: rateLimit }, async (request, reply) => {
    const { token, newPassword } = parseWithSchema(resetBody, request.body);
    await opts.service.resetPassword(token, newPassword);
    return reply.status(200).send({
      message: 'Your password has been changed. Please sign in with your new password.',
    });
  });
};
