import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { D, roundMoney, toDbDecimal } from '../../common/decimal';
import { ConflictError, NotFoundError, ValidationError } from '../../common/errors';
import { buildPage, decodeCursor, paginationQuerySchema } from '../../common/pagination';
import { decimalStringOrNumber, parseUuidParam, parseWithSchema } from '../../common/validation';
import { withUserContext } from '../../db/pool';
import type { Pool } from 'pg';
import type { createAuthHook } from '../../plugins/auth';
import { AccountRow, AccountsRepository, TransactionRow } from './accounts.repository';
import type { AlertEvaluator } from '../alerts/alert-evaluator';
import type { AlertNotifier } from '../alerts/alert-notifier';

const createAccountBody = z
  .object({
    name: z.string().trim().min(1).max(100),
    currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/),
    initialBalance: decimalStringOrNumber,
    isDefault: z.boolean().optional(),
  })
  .strict();

const updateAccountBody = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    isDefault: z.boolean().optional(),
    archived: z.boolean().optional(),
  })
  .strict()
  .refine((v) => v.name !== undefined || v.isDefault !== undefined || v.archived !== undefined, {
    message: 'At least one field must be provided',
  });

const createTxBody = z
  .object({
    type: z.enum(['deposit', 'withdrawal', 'adjustment']),
    amount: decimalStringOrNumber,
    occurredAt: z.string().datetime().optional(),
    note: z.string().trim().max(500).optional(),
  })
  .strict();

export function mapAccount(row: AccountRow) {
  return {
    id: row.id,
    name: row.name,
    currency: row.currency,
    initialBalance: roundMoney(row.initial_balance),
    netCashFlows: roundMoney(row.net_cash_flows ?? '0'),
    realizedPnl: roundMoney(row.realized_pnl ?? '0'),
    equity: roundMoney(row.equity ?? row.initial_balance),
    isDefault: row.is_default,
    archivedAt: row.archived_at ? row.archived_at.toISOString() : null,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function mapTx(row: TransactionRow) {
  return {
    id: row.id,
    accountId: row.account_id,
    type: row.type,
    amount: roundMoney(row.amount),
    occurredAt: row.occurred_at.toISOString(),
    note: row.note,
    createdAt: row.created_at.toISOString(),
  };
}

export interface AccountsRoutesOptions {
  pool: Pool;
  authenticate: ReturnType<typeof createAuthHook>;
  alertEvaluator: AlertEvaluator;
  alertNotifier: AlertNotifier;
}

export const accountsRoutes: FastifyPluginAsync<AccountsRoutesOptions> = async (app, opts) => {
  const repo = new AccountsRepository();
  app.addHook('preHandler', opts.authenticate);

  app.get('/', async (request) => {
    const rows = await withUserContext(opts.pool, request.userId, (c) => repo.listByUser(c, request.userId));
    return { items: rows.map(mapAccount) };
  });

  app.post('/', async (request, reply) => {
    const body = parseWithSchema(createAccountBody, request.body);
    const bal = D(body.initialBalance);
    if (bal.lt(0)) throw new ValidationError([{ field: 'initialBalance', message: 'Must be zero or positive' }]);

    const row = await withUserContext(opts.pool, request.userId, async (c) => {
      const existing = await repo.listByUser(c, request.userId);
      const isDefault = body.isDefault ?? existing.length === 0;
      try {
        return await repo.create(c, request.userId, {
          name: body.name,
          currency: body.currency,
          initialBalance: toDbDecimal(bal, 8),
          isDefault,
        });
      } catch (err) {
        const pgErr = err as { code?: string };
        if (pgErr.code === '23505') throw new ConflictError('An account with this name already exists');
        throw err;
      }
    });
    return reply.status(201).send(mapAccount(row));
  });

  app.get('/:id', async (request) => {
    const id = parseUuidParam((request.params as { id: string }).id);
    const row = await withUserContext(opts.pool, request.userId, (c) => repo.findById(c, request.userId, id));
    if (!row) throw new NotFoundError('Account not found');
    return mapAccount(row);
  });

  app.patch('/:id', async (request) => {
    const id = parseUuidParam((request.params as { id: string }).id);
    const patch = parseWithSchema(updateAccountBody, request.body);
    const row = await withUserContext(opts.pool, request.userId, async (c) => {
      try {
        return await repo.update(c, request.userId, id, patch);
      } catch (err) {
        const pgErr = err as { code?: string };
        if (pgErr.code === '23505') throw new ConflictError('An account with this name already exists');
        throw err;
      }
    });
    if (!row) throw new NotFoundError('Account not found');
    return mapAccount(row);
  });

  app.get('/:id/transactions', async (request) => {
    const accountId = parseUuidParam((request.params as { id: string }).id);
    const q = parseWithSchema(paginationQuerySchema, request.query);
    const cursor = q.cursor ? decodeCursor(q.cursor) : undefined;

    const rows = await withUserContext(opts.pool, request.userId, async (c) => {
      const acct = await repo.findById(c, request.userId, accountId);
      if (!acct) throw new NotFoundError('Account not found');
      return repo.listTransactions(c, request.userId, accountId, q.limit, cursor);
    });
    const page = buildPage(rows.map(mapTx), q.limit, (t) => ({ ts: t.occurredAt, id: t.id }));
    return page;
  });

  app.post('/:id/transactions', async (request, reply) => {
    const accountId = parseUuidParam((request.params as { id: string }).id);
    const body = parseWithSchema(createTxBody, request.body);
    const amt = D(body.amount);
    if (body.type === 'deposit' && amt.lte(0)) {
      throw new ValidationError([{ field: 'amount', message: 'Deposit amount must be positive' }]);
    }
    if (body.type === 'withdrawal' && amt.gte(0)) {
      throw new ValidationError([{ field: 'amount', message: 'Withdrawal amount must be negative' }]);
    }
    if (body.type === 'adjustment' && amt.isZero()) {
      throw new ValidationError([{ field: 'amount', message: 'Adjustment amount must be non-zero' }]);
    }

    const { tx, alertEvents } = await withUserContext(opts.pool, request.userId, async (c) => {
      const acct = await repo.findById(c, request.userId, accountId);
      if (!acct) throw new NotFoundError('Account not found');
      const created = await repo.insertTransaction(c, request.userId, accountId, {
        type: body.type,
        amount: toDbDecimal(amt, 8),
        occurredAt: body.occurredAt,
        note: body.note,
      });
      const events = await opts.alertEvaluator.evaluateAccount(c, request.userId, accountId);
      return { tx: created, alertEvents: events };
    });

    void opts.alertNotifier.notify(request.userId, alertEvents);
    return reply.status(201).send(mapTx(tx));
  });
};
