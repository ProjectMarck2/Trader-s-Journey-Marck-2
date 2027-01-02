import { asUser, createAccount, createTrade, createUser, dbError, systemInstrument, withTx } from './helpers';

describe('Phase 6 RLS isolation', () => {
  test('User B cannot read or modify User A saved pairs, screenshots, or app preferences', async () => {
    await withTx(async (c) => {
      const userA = await createUser(c);
      const userB = await createUser(c);
      const acctA = await createAccount(c, userA, { initial: '2000' });
      const eurusd = await systemInstrument(c, 'EURUSD');
      const tradeA = await createTrade(c, { accountId: acctA, userId: userA, instrument: eurusd, equity: '2000' });

      await c.query(
        `INSERT INTO user_saved_pairs (user_id, symbol, asset_class, display_icon_key)
         VALUES ($1, 'BTC/USDT', 'CRYPTO', 'crypto_btc')`,
        [userA],
      );
      await c.query(
        `INSERT INTO trade_screenshots (user_id, trade_id, mime_type, file_size_bytes, image_base64)
         VALUES ($1, $2, 'image/png', 16, 'iVBORw0KGgoAAAANSUhEUg==')`,
        [userA, tradeA],
      );
      await c.query(
        `INSERT INTO user_app_preferences (user_id, accent_theme) VALUES ($1, 'green')`,
        [userA],
      );

      await asUser(c, userB, async () => {
        expect((await c.query('SELECT * FROM user_saved_pairs')).rowCount).toBe(0);
        expect((await c.query('SELECT * FROM trade_screenshots')).rowCount).toBe(0);
        expect((await c.query('SELECT * FROM user_app_preferences')).rowCount).toBe(0);

        const spoofPair = await dbError(
          c,
          `INSERT INTO user_saved_pairs (user_id, symbol, asset_class, display_icon_key)
           VALUES ($1, 'ETH/USDT', 'CRYPTO', 'crypto_eth')`,
          [userA],
        );
        expect(spoofPair.code).toBe('42501');

        const spoofShot = await dbError(
          c,
          `INSERT INTO trade_screenshots (user_id, trade_id, mime_type, file_size_bytes, image_base64)
           VALUES ($1, $2, 'image/png', 16, 'iVBORw0KGgoAAAANSUhEUg==')`,
          [userA, tradeA],
        );
        expect(spoofShot.code).toBe('42501');
      });

      await asUser(c, userA, async () => {
        expect((await c.query('SELECT * FROM user_saved_pairs')).rowCount).toBe(1);
        expect((await c.query('SELECT * FROM trade_screenshots')).rowCount).toBe(1);
        expect((await c.query('SELECT * FROM user_app_preferences')).rowCount).toBe(1);
      });
    });
  });
});
