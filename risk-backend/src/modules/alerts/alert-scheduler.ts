import type { FastifyBaseLogger } from 'fastify';
import type { Pool } from 'pg';
import { withAuthContext, withUserContext } from '../../db/pool';
import { AlertEvaluator } from './alert-evaluator';
import { AlertNotifier } from './alert-notifier';

const SWEEP_LOCK_KEY = 710202604; // Fixed advisory lock ID for periodic alert sweeps

export class AlertScheduler {
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly pool: Pool,
    private readonly evaluator: AlertEvaluator,
    private readonly notifier: AlertNotifier,
    private readonly logger: Pick<FastifyBaseLogger, 'info' | 'warn' | 'error'>,
    private readonly intervalSeconds: number,
  ) {}

  start(): void {
    if (this.intervalSeconds <= 0 || this.timer) return;
    this.timer = setInterval(() => {
      void this.runOnce();
    }, this.intervalSeconds * 1000);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async runOnce(): Promise<void> {
    if (this.running) return;
    this.running = true;
    const lockClient = await this.pool.connect();
    let acquired = false;
    try {
      const lock = await lockClient.query<{ acquired: boolean }>('SELECT pg_try_advisory_lock($1) AS acquired', [
        SWEEP_LOCK_KEY,
      ]);
      acquired = lock.rows[0]?.acquired === true;
      if (!acquired) return;

      const users = await withAuthContext(this.pool, async (c) => {
        const res = await c.query<{ id: string }>('SELECT id FROM users');
        return res.rows;
      });

      for (const u of users) {
        const accounts = await withUserContext(this.pool, u.id, async (c) => {
          const res = await c.query<{ id: string }>(
            'SELECT id FROM accounts WHERE user_id = $1 AND archived_at IS NULL',
            [u.id],
          );
          return res.rows;
        });

        for (const a of accounts) {
          const events = await withUserContext(this.pool, u.id, (c) => this.evaluator.evaluateAccount(c, u.id, a.id));
          await this.notifier.notify(u.id, events);
        }
      }
    } catch (err) {
      this.logger.error({ errName: (err as Error).name }, 'periodic alert sweep failed');
    } finally {
      if (acquired) {
        await lockClient.query('SELECT pg_advisory_unlock($1)', [SWEEP_LOCK_KEY]).catch(() => undefined);
      }
      lockClient.release();
      this.running = false;
    }
  }
}
