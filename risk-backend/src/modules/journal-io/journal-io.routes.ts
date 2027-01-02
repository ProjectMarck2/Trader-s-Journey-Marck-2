import type { FastifyPluginAsync } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { D, toDbDecimal } from '../../common/decimal';
import { NotFoundError, ValidationError } from '../../common/errors';
import { parseWithSchema } from '../../common/validation';
import { withUserContext } from '../../db/pool';
import { calculateRiskAmount, resolveExchangeRate, validatePriceSides } from '../../domain/position-sizing';
import { normalizeAndClassifyPair } from '../../domain/pair-classifier';
import type { createAuthHook } from '../../plugins/auth';

const exportQuery = z
  .object({
    format: z.enum(['csv', 'json']).default('json'),
  })
  .strict();

const importBody = z
  .object({
    account_id: z.string().uuid().optional(),
    csv: z.string().min(1).max(2_000_000),
  })
  .strict();

const restoreBody = z
  .object({
    saved_pairs: z
      .array(
        z
          .object({
            symbol: z.string().min(2).max(24),
            asset_class: z.enum(['FOREX', 'CRYPTO', 'METAL', 'OIL', 'INDEX', 'CUSTOM']).optional(),
            is_default: z.boolean().optional(),
          })
          .strict(),
      )
      .optional(),
    preferences: z
      .object({
        accent_theme: z.enum(['red', 'green', 'grey']).optional(),
        display_currency: z.string().regex(/^[A-Z]{3}$/).optional(),
        timezone: z.string().min(1).max(100).optional(),
        app_lock_enabled: z.boolean().optional(),
      })
      .strict()
      .optional(),
    trades: z
      .array(
        z
          .object({
            symbol: z.string().min(2).max(24),
            side: z.enum(['buy', 'sell']),
            entry_price: z.union([z.string(), z.number()]),
            stop_loss: z.union([z.string(), z.number()]),
            take_profit: z.union([z.string(), z.number(), z.null()]).optional(),
            exit_price: z.union([z.string(), z.number()]).optional(),
            lots: z.union([z.string(), z.number()]),
            realized_pnl: z.union([z.string(), z.number()]).optional(),
            quote_to_account_rate: z.union([z.string(), z.number()]).optional(),
            opened_at: z.string().optional(),
            closed_at: z.string().optional(),
            notes: z.string().max(2000).nullable().optional(),
          })
          .strict(),
      )
      .optional(),
    account_id: z.string().uuid().optional(),
  })
  .strict();

function csvEscape(v: unknown): string {
  const s = v === null || v === undefined ? '' : String(v);
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

async function resolveAccount(client: PoolClient, userId: string, accountId?: string) {
  const res = accountId
    ? await client.query<{ id: string; currency: string; equity: string }>(
        `SELECT a.id, a.currency, e.equity FROM accounts a JOIN account_equity e ON e.account_id = a.id
          WHERE a.user_id = $1 AND a.id = $2`,
        [userId, accountId],
      )
    : await client.query<{ id: string; currency: string; equity: string }>(
        `SELECT a.id, a.currency, e.equity FROM accounts a JOIN account_equity e ON e.account_id = a.id
          WHERE a.user_id = $1 AND a.archived_at IS NULL
          ORDER BY a.is_default DESC, a.created_at ASC LIMIT 1`,
        [userId],
      );
  if ((res.rowCount ?? 0) === 0) throw new NotFoundError('No trading account found for user');
  return res.rows[0];
}

async function insertImportedTrade(
  client: PoolClient,
  userId: string,
  acct: { id: string; currency: string; equity: string },
  item: {
    symbol: string;
    side: 'buy' | 'sell';
    entry_price: string | number;
    stop_loss: string | number;
    take_profit?: string | number | null;
    exit_price?: string | number;
    lots: string | number;
    realized_pnl?: string | number;
    quote_to_account_rate?: string | number;
    opened_at?: string;
    closed_at?: string;
    notes?: string | null;
  },
) {
  const pair = normalizeAndClassifyPair(item.symbol);
  const insRes = await client.query<{ id: string; contract_size: string; quote_currency: string }>(
    `SELECT id, contract_size, quote_currency FROM instruments
      WHERE symbol = $1 AND (user_id IS NULL OR user_id = $2)
      ORDER BY (user_id IS NOT NULL) DESC LIMIT 1`,
    [pair.compactSymbol, userId],
  );
  if ((insRes.rowCount ?? 0) === 0) {
    throw new ValidationError([{ field: 'symbol', message: `Instrument not found: ${pair.compactSymbol}` }]);
  }
  const ins = insRes.rows[0];
  const entry = D(item.entry_price);
  const stop = D(item.stop_loss);
  const tp = item.take_profit !== undefined && item.take_profit !== null && item.take_profit !== '' ? D(item.take_profit) : null;
  const lots = D(item.lots);
  validatePriceSides(item.side, entry, stop, tp);
  const { rate, rateSource } = resolveExchangeRate(ins.quote_currency, acct.currency, item.quote_to_account_rate);
  const risk = calculateRiskAmount({ entryPrice: entry, stopLoss: stop, contractSize: ins.contract_size, lots, quoteToAccountRate: rate });
  const eq = D(acct.equity).gt(0) ? D(acct.equity) : D(1000);
  const riskPct = risk.div(eq).mul(100);

  const isClosed = item.realized_pnl !== undefined && item.realized_pnl !== '' && item.exit_price !== undefined && item.exit_price !== '';
  const openedAt = item.opened_at ? new Date(item.opened_at) : new Date();
  const closedAt = isClosed ? (item.closed_at ? new Date(item.closed_at) : openedAt) : null;

  await client.query(
    `INSERT INTO trades
       (account_id, user_id, instrument_id, side, status, sizing_mode,
        entry_price, stop_loss, take_profit, lots,
        contract_size, quote_currency, quote_to_account_rate, rate_source, equity_at_open,
        risk_amount, initial_stop_loss, initial_risk_amount, initial_risk_pct,
        opened_at, closed_at, exit_price, realized_pnl, source, notes)
     VALUES ($1,$2,$3,$4,$5,'manual',$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$7,$15,$16,$17,$18,$19,$20,'manual',$21)`,
    [
      acct.id,
      userId,
      ins.id,
      item.side,
      isClosed ? 'closed' : 'open',
      toDbDecimal(entry, 10),
      toDbDecimal(stop, 10),
      tp ? toDbDecimal(tp, 10) : null,
      toDbDecimal(lots, 4),
      ins.contract_size,
      ins.quote_currency,
      toDbDecimal(rate, 10),
      rateSource,
      toDbDecimal(eq, 8),
      toDbDecimal(risk, 8),
      toDbDecimal(riskPct, 6),
      openedAt,
      closedAt,
      isClosed ? toDbDecimal(item.exit_price as string | number, 10) : null,
      isClosed ? toDbDecimal(item.realized_pnl as string | number, 8) : null,
      item.notes ?? null,
    ],
  );

  // Auto-register saved pair idempotently
  await client.query(
    `INSERT INTO user_saved_pairs (user_id, symbol, asset_class, display_icon_key, is_default)
     VALUES ($1, $2, $3, $4, false)
     ON CONFLICT (user_id, symbol) DO NOTHING`,
    [userId, pair.symbol, pair.assetClass, pair.displayIconKey],
  );
}

export interface JournalIoRoutesOptions {
  pool: Pool;
  authenticate: ReturnType<typeof createAuthHook>;
}

export const journalIoRoutes: FastifyPluginAsync<JournalIoRoutesOptions> = async (app, opts) => {
  app.addHook('preHandler', opts.authenticate);

  app.get('/export', async (request, reply) => {
    const { format } = parseWithSchema(exportQuery, request.query);
    const data = await withUserContext(opts.pool, request.userId, async (c) => {
      const trades = await c.query(
        `SELECT i.symbol, t.side, t.status, t.entry_price, t.stop_loss, t.take_profit, t.exit_price,
                t.lots, t.realized_pnl, t.quote_to_account_rate, t.opened_at, t.closed_at, t.notes
           FROM trades t JOIN instruments i ON i.id = t.instrument_id
          WHERE t.user_id = $1
          ORDER BY t.opened_at ASC`,
        [request.userId],
      );
      const pairs = await c.query(
        `SELECT symbol, asset_class, is_default FROM user_saved_pairs WHERE user_id = $1 ORDER BY created_at ASC`,
        [request.userId],
      );
      const prefs = await c.query(
        `SELECT accent_theme, display_currency, timezone, app_lock_enabled FROM user_app_preferences WHERE user_id = $1`,
        [request.userId],
      );
      return { trades: trades.rows, saved_pairs: pairs.rows, preferences: prefs.rows[0] ?? null };
    });

    if (format === 'csv') {
      const headers = [
        'symbol', 'side', 'status', 'entry_price', 'stop_loss', 'take_profit',
        'exit_price', 'lots', 'realized_pnl', 'quote_to_account_rate', 'opened_at', 'closed_at', 'notes',
      ];
      const lines = [
        headers.join(','),
        ...data.trades.map((t) => headers.map((h) => csvEscape(t[h])).join(',')),
      ];
      return reply
        .header('content-type', 'text/csv; charset=utf-8')
        .header('content-disposition', 'attachment; filename="traders-journey-journal.csv"')
        .send(lines.join('\n'));
    }

    return {
      exported_at: new Date().toISOString(),
      trades: data.trades,
      saved_pairs: data.saved_pairs,
      preferences: data.preferences,
    };
  });

  app.post('/import', { bodyLimit: 3 * 1024 * 1024 }, async (request, reply) => {
    const body = parseWithSchema(importBody, request.body);
    const lines = body.csv
      .replace(/\r/g, '\n')
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 2) {
      throw new ValidationError([{ field: 'csv', message: 'CSV must include header row and at least one trade row' }]);
    }
    const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
    const idx = (name: string) => headers.indexOf(name);
    for (const req of ['symbol', 'side', 'entry_price', 'stop_loss', 'lots']) {
      if (idx(req) === -1) throw new ValidationError([{ field: 'csv', message: `Missing required CSV column: ${req}` }]);
    }

    const imported = await withUserContext(opts.pool, request.userId, async (c) => {
      const acct = await resolveAccount(c, request.userId, body.account_id);
      let count = 0;
      for (let i = 1; i < lines.length; i++) {
        const cols = parseCsvLine(lines[i]);
        const get = (n: string) => {
          const k = idx(n);
          return k >= 0 ? cols[k] : undefined;
        };
        const side = (get('side') ?? '').toLowerCase() as 'buy' | 'sell';
        if (side !== 'buy' && side !== 'sell') {
          throw new ValidationError([{ field: 'csv', message: `Row ${i + 1}: invalid side` }]);
        }
        await insertImportedTrade(c, request.userId, acct, {
          symbol: get('symbol') ?? '',
          side,
          entry_price: get('entry_price') ?? '',
          stop_loss: get('stop_loss') ?? '',
          take_profit: get('take_profit') || null,
          exit_price: get('exit_price') || undefined,
          lots: get('lots') ?? '',
          realized_pnl: get('realized_pnl') || undefined,
          quote_to_account_rate: get('quote_to_account_rate') || undefined,
          opened_at: get('opened_at') || undefined,
          closed_at: get('closed_at') || undefined,
          notes: get('notes') || null,
        });
        count += 1;
      }
      return count;
    });

    return reply.status(201).send({ imported_count: imported });
  });

  app.post('/restore', { bodyLimit: 5 * 1024 * 1024 }, async (request) => {
    const body = parseWithSchema(restoreBody, request.body);

    const summary = await withUserContext(opts.pool, request.userId, async (c) => {
      let restoredPairs = 0;
      let restoredTrades = 0;
      let restoredPrefs = false;

      if (body.saved_pairs) {
        for (const p of body.saved_pairs) {
          const info = normalizeAndClassifyPair(p.symbol);
          await c.query(
            `INSERT INTO user_saved_pairs (user_id, symbol, asset_class, display_icon_key, is_default)
             VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (user_id, symbol) DO UPDATE SET asset_class = EXCLUDED.asset_class`,
            [request.userId, info.symbol, p.asset_class ?? info.assetClass, info.displayIconKey, p.is_default ?? false],
          );
          restoredPairs += 1;
        }
      }

      if (body.preferences) {
        await c.query(
          `INSERT INTO user_app_preferences (user_id, accent_theme, display_currency, timezone, app_lock_enabled)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (user_id) DO UPDATE SET
             accent_theme = COALESCE($2, user_app_preferences.accent_theme),
             display_currency = COALESCE($3, user_app_preferences.display_currency),
             timezone = COALESCE($4, user_app_preferences.timezone),
             app_lock_enabled = COALESCE($5, user_app_preferences.app_lock_enabled)`,
          [
            request.userId,
            body.preferences.accent_theme ?? 'red',
            body.preferences.display_currency ?? 'USD',
            body.preferences.timezone ?? 'UTC',
            body.preferences.app_lock_enabled ?? false,
          ],
        );
        restoredPrefs = true;
      }

      if (body.trades && body.trades.length > 0) {
        const acct = await resolveAccount(c, request.userId, body.account_id);
        for (const t of body.trades) {
          await insertImportedTrade(c, request.userId, acct, t);
          restoredTrades += 1;
        }
      }

      return { restored_pairs: restoredPairs, restored_trades: restoredTrades, restored_preferences: restoredPrefs };
    });

    return summary;
  });
};
