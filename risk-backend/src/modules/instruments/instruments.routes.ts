import type { FastifyPluginAsync } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { D, toDbDecimal } from '../../common/decimal';
import { ConflictError, ValidationError } from '../../common/errors';
import { decimalStringOrNumber, parseWithSchema } from '../../common/validation';
import { withUserContext } from '../../db/pool';
import type { createAuthHook } from '../../plugins/auth';
import { InstrumentRow, InstrumentsRepository } from './instruments.repository';

const createInstrumentBody = z
  .object({
    symbol: z.string().trim().toUpperCase().regex(/^[A-Z0-9._-]{2,20}$/),
    name: z.string().trim().min(1).max(100),
    assetClass: z.enum(['forex', 'metal', 'index', 'crypto', 'commodity', 'stock']),
    baseCurrency: z.string().trim().toUpperCase().regex(/^[A-Z]{3,5}$/),
    quoteCurrency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/),
    pipSize: decimalStringOrNumber,
    contractSize: decimalStringOrNumber,
    lotStep: decimalStringOrNumber.default('0.01'),
    minLot: decimalStringOrNumber.default('0.01'),
    maxLot: decimalStringOrNumber.default('100'),
  })
  .strict();

function mapInstrument(row: InstrumentRow) {
  return {
    id: row.id,
    symbol: row.symbol,
    name: row.name,
    assetClass: row.asset_class,
    baseCurrency: row.base_currency,
    quoteCurrency: row.quote_currency,
    pipSize: Number(row.pip_size),
    contractSize: Number(row.contract_size),
    lotStep: Number(row.lot_step),
    minLot: Number(row.min_lot),
    maxLot: Number(row.max_lot),
    isSystem: row.user_id === null,
    isActive: row.is_active,
  };
}

export interface InstrumentsRoutesOptions {
  pool: Pool;
  authenticate: ReturnType<typeof createAuthHook>;
}

export const instrumentsRoutes: FastifyPluginAsync<InstrumentsRoutesOptions> = async (app, opts) => {
  const repo = new InstrumentsRepository();
  app.addHook('preHandler', opts.authenticate);

  app.get('/', async (request) => {
    const rows = await withUserContext(opts.pool, request.userId, (c) => repo.listAvailable(c, request.userId));
    return { items: rows.map(mapInstrument) };
  });

  app.post('/', async (request, reply) => {
    const b = parseWithSchema(createInstrumentBody, request.body);
    if (D(b.pipSize).lte(0)) throw new ValidationError([{ field: 'pipSize', message: 'Must be positive' }]);
    if (D(b.contractSize).lte(0)) throw new ValidationError([{ field: 'contractSize', message: 'Must be positive' }]);
    if (D(b.lotStep).lte(0)) throw new ValidationError([{ field: 'lotStep', message: 'Must be positive' }]);
    if (D(b.minLot).lte(0)) throw new ValidationError([{ field: 'minLot', message: 'Must be positive' }]);
    if (D(b.maxLot).lt(D(b.minLot))) {
      throw new ValidationError([{ field: 'maxLot', message: 'Must be greater than or equal to minLot' }]);
    }

    const row = await withUserContext(opts.pool, request.userId, async (c) => {
      try {
        return await repo.createCustom(c, request.userId, {
          symbol: b.symbol,
          name: b.name,
          assetClass: b.assetClass,
          baseCurrency: b.baseCurrency,
          quoteCurrency: b.quoteCurrency,
          pipSize: toDbDecimal(b.pipSize, 10),
          contractSize: toDbDecimal(b.contractSize, 8),
          lotStep: toDbDecimal(b.lotStep, 4),
          minLot: toDbDecimal(b.minLot, 4),
          maxLot: toDbDecimal(b.maxLot, 4),
        });
      } catch (err) {
        const pgErr = err as { code?: string };
        if (pgErr.code === '23505') throw new ConflictError(`Instrument ${b.symbol} already exists`);
        throw err;
      }
    });
    return reply.status(201).send(mapInstrument(row));
  });
};
