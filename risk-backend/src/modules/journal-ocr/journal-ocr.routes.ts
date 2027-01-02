import type { FastifyPluginAsync } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { NotFoundError, ValidationError } from '../../common/errors';
import { parseUuidParam, parseWithSchema } from '../../common/validation';
import { withUserContext } from '../../db/pool';
import { parseTradeScreenshotInput } from '../../domain/ocr-parser';
import type { createAuthHook } from '../../plugins/auth';

const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MiB

const attachScreenshotBody = z
  .object({
    mime_type: z.enum(['image/png', 'image/jpeg', 'image/webp']),
    image_base64: z.string().min(16).max(7_000_000),
    ocr_raw_text: z.string().max(20_000).nullable().optional(),
    ocr_parsed_json: z.record(z.string(), z.unknown()).nullable().optional(),
  })
  .strict();

const axisBoxSchema = z
  .object({
    color: z.enum(['grey', 'green', 'red']),
    price: z.union([z.number().finite(), z.string().min(1)]),
    y: z.number().finite().optional(),
  })
  .strict();

const ocrParseBody = z
  .object({
    mime_type: z.enum(['image/png', 'image/jpeg', 'image/webp']).optional(),
    image_base64: z.string().min(16).max(7_000_000).optional(),
    raw_text: z.string().max(20_000).optional(),
    axis_boxes: z.array(axisBoxSchema).max(10).optional(),
    outcome_hint: z.enum(['profit', 'loss', 'tp', 'sl']).optional(),
  })
  .strict()
  .refine((v) => Boolean(v.raw_text || (v.axis_boxes && v.axis_boxes.length > 0) || v.image_base64), {
    message: 'Provide raw_text, axis_boxes, or image_base64',
  });

export interface JournalOcrRoutesOptions {
  pool: Pool;
  authenticate: ReturnType<typeof createAuthHook>;
}

export const journalOcrRoutes: FastifyPluginAsync<JournalOcrRoutesOptions> = async (app, opts) => {
  app.addHook('preHandler', opts.authenticate);

  app.post(
    '/trades/:tradeId/screenshot',
    { bodyLimit: 8 * 1024 * 1024 },
    async (request, reply) => {
      const tradeId = parseUuidParam((request.params as { tradeId: string }).tradeId, 'tradeId');
      const body = parseWithSchema(attachScreenshotBody, request.body);

      const stripped = body.image_base64.replace(/^data:image\/[a-z]+;base64,/, '');
      const sizeBytes = Buffer.from(stripped, 'base64').byteLength;
      if (sizeBytes <= 0 || sizeBytes > MAX_IMAGE_BYTES) {
        throw new ValidationError([{ field: 'image_base64', message: 'Image must be between 1 byte and 5 MiB' }]);
      }

      const row = await withUserContext(opts.pool, request.userId, async (c) => {
        const own = await c.query('SELECT 1 FROM trades WHERE user_id = $1 AND id = $2', [request.userId, tradeId]);
        if ((own.rowCount ?? 0) === 0) throw new NotFoundError('Trade not found');

        const res = await c.query(
          `INSERT INTO trade_screenshots
             (user_id, trade_id, mime_type, file_size_bytes, image_base64, ocr_raw_text, ocr_parsed_json)
           VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
           ON CONFLICT (trade_id)
           DO UPDATE SET mime_type = EXCLUDED.mime_type,
                         file_size_bytes = EXCLUDED.file_size_bytes,
                         image_base64 = EXCLUDED.image_base64,
                         ocr_raw_text = EXCLUDED.ocr_raw_text,
                         ocr_parsed_json = EXCLUDED.ocr_parsed_json
           RETURNING id, trade_id, mime_type, file_size_bytes, ocr_raw_text, ocr_parsed_json, created_at`,
          [
            request.userId,
            tradeId,
            body.mime_type,
            sizeBytes,
            stripped,
            body.ocr_raw_text ?? null,
            body.ocr_parsed_json ? JSON.stringify(body.ocr_parsed_json) : null,
          ],
        );
        return res.rows[0];
      });

      return reply.status(201).send({
        id: row.id,
        trade_id: row.trade_id,
        mime_type: row.mime_type,
        file_size_bytes: row.file_size_bytes,
        ocr_raw_text: row.ocr_raw_text,
        ocr_parsed_json: row.ocr_parsed_json,
        created_at: row.created_at.toISOString(),
      });
    },
  );

  app.get('/trades/:tradeId/screenshot', async (request) => {
    const tradeId = parseUuidParam((request.params as { tradeId: string }).tradeId, 'tradeId');
    const row = await withUserContext(opts.pool, request.userId, async (c) => {
      const res = await c.query(
        `SELECT id, trade_id, mime_type, file_size_bytes, image_base64, ocr_raw_text, ocr_parsed_json, created_at
           FROM trade_screenshots
          WHERE user_id = $1 AND trade_id = $2`,
        [request.userId, tradeId],
      );
      return res.rows[0] ?? null;
    });
    if (!row) throw new NotFoundError('Screenshot not found');
    return {
      id: row.id,
      trade_id: row.trade_id,
      mime_type: row.mime_type,
      file_size_bytes: row.file_size_bytes,
      image_base64: row.image_base64,
      ocr_raw_text: row.ocr_raw_text,
      ocr_parsed_json: row.ocr_parsed_json,
      created_at: row.created_at.toISOString(),
    };
  });

  app.delete('/trades/:tradeId/screenshot', async (request, reply) => {
    const tradeId = parseUuidParam((request.params as { tradeId: string }).tradeId, 'tradeId');
    const deleted = await withUserContext(opts.pool, request.userId, async (c) => {
      const res = await c.query('DELETE FROM trade_screenshots WHERE user_id = $1 AND trade_id = $2', [
        request.userId,
        tradeId,
      ]);
      return res.rowCount ?? 0;
    });
    if (deleted === 0) throw new NotFoundError('Screenshot not found');
    return reply.status(204).send();
  });

  app.post(
    '/journal/ocr-parse',
    { bodyLimit: 8 * 1024 * 1024 },
    async (request) => {
      const body = parseWithSchema(ocrParseBody, request.body);
      return parseTradeScreenshotInput({
        rawText: body.raw_text,
        axisBoxes: body.axis_boxes,
        outcomeHint: body.outcome_hint,
      });
    },
  );
};
