import type { FastifyBaseLogger } from 'fastify';
import type { Pool } from 'pg';
import { withUserContext } from '../../db/pool';
import type { AlertEvent } from './alert-evaluator';
import type { PushGateway } from './push-gateway';

export class AlertNotifier {
  constructor(
    private readonly pool: Pool,
    private readonly pushGateway: PushGateway,
    private readonly logger: Pick<FastifyBaseLogger, 'warn' | 'error' | 'info'>,
  ) {}

  /**
   * Sends push notifications for newly created or escalated alerts AFTER transaction commit.
   * Failures are recorded in `alert_deliveries` and never fail the caller's HTTP request.
   */
  async notify(userId: string, events: AlertEvent[]): Promise<void> {
    if (events.length === 0) return;

    try {
      const tokens = await withUserContext(this.pool, userId, async (c) => {
        const res = await c.query<{ id: string; token: string }>(
          'SELECT id, token FROM device_tokens WHERE user_id = $1',
          [userId],
        );
        return res.rows;
      });

      for (const ev of events) {
        if (tokens.length === 0 || !this.pushGateway.enabled) {
          await withUserContext(this.pool, userId, async (c) => {
            await c.query(
              `INSERT INTO alert_deliveries (alert_id, user_id, channel, event, status, error_code, attempted_at)
               VALUES ($1, $2, 'fcm', $3, 'skipped', $4, now())`,
              [ev.alertId, userId, ev.event, !this.pushGateway.enabled ? 'FCM_DISABLED' : 'NO_DEVICE_TOKEN'],
            );
          });
          continue;
        }

        for (const device of tokens) {
          const result = await this.pushGateway.send({
            token: device.token,
            title: ev.title,
            body: ev.message,
            data: { alertId: ev.alertId, type: ev.type, severity: ev.severity },
          });
          await withUserContext(this.pool, userId, async (c) => {
            await c.query(
              `INSERT INTO alert_deliveries
                 (alert_id, user_id, device_token_id, channel, event, status, error_code, provider_message_id, attempted_at)
               VALUES ($1, $2, $3, 'fcm', $4, $5, $6, $7, now())`,
              [
                ev.alertId,
                userId,
                device.id,
                ev.event,
                result.status,
                result.errorCode ?? null,
                result.providerMessageId ?? null,
              ],
            );
          });
        }
      }
    } catch (err) {
      this.logger.error({ userId, errName: (err as Error).name }, 'alert push notification dispatch failed');
    }
  }
}
