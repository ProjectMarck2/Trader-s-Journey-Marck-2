import { Pool, PoolClient } from 'pg';

export function createPool(connectionString: string): Pool {
  return new Pool({ connectionString, max: 10, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 5_000 });
}

async function inTransaction<T>(
  pool: Pool,
  settings: Array<[string, string]>,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // is_local = true: the setting disappears at COMMIT/ROLLBACK and never leaks to the next pool user.
    for (const [key, value] of settings) await client.query('SELECT set_config($1, $2, true)', [key, value]);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

/** Pre-authentication context: register, login, refresh and password reset only. */
export function withAuthContext<T>(pool: Pool, fn: (client: PoolClient) => Promise<T>): Promise<T> {
  return inTransaction(pool, [['app.auth_mode', 'on']], fn);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Authenticated context: Row-Level Security limits every query to this user's rows. */
export function withUserContext<T>(pool: Pool, userId: string, fn: (client: PoolClient) => Promise<T>): Promise<T> {
  if (!UUID.test(userId)) throw new Error('withUserContext requires a UUID');
  return inTransaction(pool, [['app.user_id', userId]], fn);
}
