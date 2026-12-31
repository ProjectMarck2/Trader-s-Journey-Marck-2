import { z } from 'zod';
import { ValidationError } from './errors';

export interface CursorPayload {
  ts: string;
  id: string;
}

export interface PaginatedResult<T> {
  items: T[];
  nextCursor: string | null;
}

export const paginationQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(20),
    cursor: z.string().min(1).max(512).optional(),
  })
  .strict();

export function encodeCursor(ts: Date | string, id: string): string {
  const iso = ts instanceof Date ? ts.toISOString() : new Date(ts).toISOString();
  return Buffer.from(JSON.stringify({ ts: iso, id }), 'utf8').toString('base64url');
}

export function decodeCursor(raw: string): CursorPayload {
  try {
    const decoded = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as unknown;
    if (
      typeof decoded === 'object' &&
      decoded !== null &&
      typeof (decoded as CursorPayload).ts === 'string' &&
      typeof (decoded as CursorPayload).id === 'string' &&
      !Number.isNaN(Date.parse((decoded as CursorPayload).ts)) &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test((decoded as CursorPayload).id)
    ) {
      return decoded as CursorPayload;
    }
  } catch {
    // Fall through to ValidationError
  }
  throw new ValidationError([{ field: 'cursor', message: 'Invalid pagination cursor' }]);
}

export function buildPage<T>(
  rows: T[],
  limit: number,
  getKey: (row: T) => { ts: Date | string; id: string },
): PaginatedResult<T> {
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const last = items.length > 0 ? items[items.length - 1] : undefined;
  return {
    items,
    nextCursor: hasMore && last ? encodeCursor(getKey(last).ts, getKey(last).id) : null,
  };
}
