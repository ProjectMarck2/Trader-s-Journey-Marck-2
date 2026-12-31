import type { FastifyPluginAsync } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { NotFoundError } from '../../common/errors';
import { parseWithSchema } from '../../common/validation';
import { withUserContext } from '../../db/pool';
import type { createAuthHook } from '../../plugins/auth';

const registerDeviceBody = z
  .object({
    token: z.string().trim().min(20).max(4096),
    platform: z.enum(['android', 'ios']).default('android'),
  })
  .strict();

export interface DevicesRoutesOptions {
  pool: Pool;
  authenticate: ReturnType<typeof createAuthHook>;
}

export const devicesRoutes: FastifyPluginAsync<DevicesRoutesOptions> = async (app, opts) => {
  app.addHook('preHandler', opts.authenticate);

  app.put('/', async (request) => {
    const body = parseWithSchema(registerDeviceBody, request.body);
    const id = await withUserContext(opts.pool, request.userId, async (c) => {
      const res = await c.query<{ id: string }>('SELECT register_device_token($1, $2) AS id', [
        body.token,
        body.platform,
      ]);
      return res.rows[0].id;
    });
    return { id, platform: body.platform, registered: true };
  });

  app.delete('/:token', async (request, reply) => {
    const token = (request.params as { token: string }).token;
    const deleted = await withUserContext(opts.pool, request.userId, async (c) => {
      const res = await c.query('DELETE FROM device_tokens WHERE user_id = $1 AND token = $2', [
        request.userId,
        token,
      ]);
      return res.rowCount ?? 0;
    });
    if (deleted === 0) throw new NotFoundError('Device token not found');
    return reply.status(204).send();
  });
};
