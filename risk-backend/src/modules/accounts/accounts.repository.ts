import type { PoolClient } from 'pg';
import { CursorPayload } from '../../common/pagination';

export interface AccountRow {
  id: string;
  user_id: string;
  name: string;
  currency: string;
  initial_balance: string;
  is_default: boolean;
  archived_at: Date | null;
  created_at: Date;
  updated_at: Date;
  equity?: string;
  net_cash_flows?: string;
  realized_pnl?: string;
}

export interface TransactionRow {
  id: string;
  account_id: string;
  user_id: string;
  type: 'deposit' | 'withdrawal' | 'adjustment';
  amount: string;
  occurred_at: Date;
  note: string | null;
  created_at: Date;
}

export class AccountsRepository {
  async listByUser(client: PoolClient, userId: string): Promise<AccountRow[]> {
    const res = await client.query<AccountRow>(
      `SELECT a.*, e.equity, e.net_cash_flows, e.realized_pnl
         FROM accounts a
         JOIN account_equity e ON e.account_id = a.id
        WHERE a.user_id = $1 AND a.archived_at IS NULL
        ORDER BY a.is_default DESC, a.created_at ASC`,
      [userId],
    );
    return res.rows;
  }

  async findById(client: PoolClient, userId: string, accountId: string): Promise<AccountRow | null> {
    const res = await client.query<AccountRow>(
      `SELECT a.*, e.equity, e.net_cash_flows, e.realized_pnl
         FROM accounts a
         JOIN account_equity e ON e.account_id = a.id
        WHERE a.user_id = $1 AND a.id = $2`,
      [userId, accountId],
    );
    return res.rows[0] ?? null;
  }

  async create(
    client: PoolClient,
    userId: string,
    input: { name: string; currency: string; initialBalance: string; isDefault: boolean },
  ): Promise<AccountRow> {
    if (input.isDefault) {
      await client.query(
        'UPDATE accounts SET is_default = false WHERE user_id = $1 AND is_default = true AND archived_at IS NULL',
        [userId],
      );
    }
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO accounts (user_id, name, currency, initial_balance, is_default)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id`,
      [userId, input.name, input.currency, input.initialBalance, input.isDefault],
    );
    const full = await this.findById(client, userId, inserted.rows[0].id);
    if (!full) throw new Error('Account missing after insert');
    return full;
  }

  async update(
    client: PoolClient,
    userId: string,
    accountId: string,
    patch: { name?: string; isDefault?: boolean; archived?: boolean },
  ): Promise<AccountRow | null> {
    if (patch.isDefault === true) {
      await client.query(
        'UPDATE accounts SET is_default = false WHERE user_id = $1 AND is_default = true AND archived_at IS NULL AND id <> $2',
        [userId, accountId],
      );
    }
    const res = await client.query(
      `UPDATE accounts
          SET name        = COALESCE($3, name),
              is_default  = COALESCE($4, is_default),
              archived_at = CASE WHEN $5::boolean IS TRUE THEN COALESCE(archived_at, now())
                                 WHEN $5::boolean IS FALSE THEN NULL
                                 ELSE archived_at END
        WHERE user_id = $1 AND id = $2
        RETURNING id`,
      [userId, accountId, patch.name ?? null, patch.isDefault ?? null, patch.archived ?? null],
    );
    if ((res.rowCount ?? 0) === 0) return null;
    return this.findById(client, userId, accountId);
  }

  async listTransactions(
    client: PoolClient,
    userId: string,
    accountId: string,
    limit: number,
    cursor?: CursorPayload,
  ): Promise<TransactionRow[]> {
    const params: unknown[] = [userId, accountId, limit + 1];
    let cursorClause = '';
    if (cursor) {
      params.push(cursor.ts, cursor.id);
      cursorClause = 'AND (occurred_at, id) < ($4::timestamptz, $5::uuid)';
    }
    const res = await client.query<TransactionRow>(
      `SELECT id, account_id, user_id, type, amount, occurred_at, note, created_at
         FROM account_transactions
        WHERE user_id = $1 AND account_id = $2 ${cursorClause}
        ORDER BY occurred_at DESC, id DESC
        LIMIT $3`,
      params,
    );
    return res.rows;
  }

  async insertTransaction(
    client: PoolClient,
    userId: string,
    accountId: string,
    input: { type: 'deposit' | 'withdrawal' | 'adjustment'; amount: string; occurredAt?: string; note?: string },
  ): Promise<TransactionRow> {
    const res = await client.query<TransactionRow>(
      `INSERT INTO account_transactions (account_id, user_id, type, amount, occurred_at, note)
       VALUES ($1, $2, $3, $4, COALESCE($5::timestamptz, now()), $6)
       RETURNING id, account_id, user_id, type, amount, occurred_at, note, created_at`,
      [accountId, userId, input.type, input.amount, input.occurredAt ?? null, input.note ?? null],
    );
    return res.rows[0];
  }
}
