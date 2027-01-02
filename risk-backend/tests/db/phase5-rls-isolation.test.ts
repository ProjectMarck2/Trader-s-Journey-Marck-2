import { asUser, createUser, dbError, withTx } from './helpers';

describe('Phase 5 RLS isolation', () => {
  test('User B cannot read or modify User A rule settings, cashflow entries, or portfolio buckets', async () => {
    await withTx(async (c) => {
      const userA = await createUser(c);
      const userB = await createUser(c);

      await c.query(
        `INSERT INTO user_rule_settings (user_id, display_currency, weekly_expense_limit) VALUES ($1, 'USD', 15000)`,
        [userA],
      );
      const entryRes = await c.query(
        `INSERT INTO money_cashflow_entries (user_id, entry_type, category, amount, entry_date)
         VALUES ($1, 'expense', 'food', 1200, '2027-01-02') RETURNING id`,
        [userA],
      );
      const entryId = entryRes.rows[0].id;
      await c.query(
        `INSERT INTO portfolio_buckets (user_id, bucket_key, label, amount, target_pct)
         VALUES ($1, 'growth_index', 'Growth Index', 50000, 35)`,
        [userA],
      );

      await asUser(c, userB, async () => {
        const rs = await c.query('SELECT * FROM user_rule_settings');
        const cf = await c.query('SELECT * FROM money_cashflow_entries');
        const pb = await c.query('SELECT * FROM portfolio_buckets');
        expect(rs.rowCount).toBe(0);
        expect(cf.rowCount).toBe(0);
        expect(pb.rowCount).toBe(0);

        const del = await c.query('DELETE FROM money_cashflow_entries WHERE id = $1', [entryId]);
        expect(del.rowCount).toBe(0);

        const spoof = await dbError(
          c,
          `INSERT INTO money_cashflow_entries (user_id, entry_type, category, amount, entry_date)
           VALUES ($1, 'income', 'income', 100, '2027-01-02')`,
          [userA],
        );
        expect(spoof.code).toBe('42501');

        const spoofBucket = await dbError(
          c,
          `INSERT INTO portfolio_buckets (user_id, bucket_key, label, amount, target_pct)
           VALUES ($1, 'backup_vault', 'Backup Vault', 100, 20)`,
          [userA],
        );
        expect(spoofBucket.code).toBe('42501');
      });

      await asUser(c, userA, async () => {
        const rs = await c.query('SELECT display_currency FROM user_rule_settings');
        const cf = await c.query('SELECT id FROM money_cashflow_entries');
        const pb = await c.query('SELECT bucket_key FROM portfolio_buckets');
        expect(rs.rowCount).toBe(1);
        expect(cf.rowCount).toBe(1);
        expect(pb.rowCount).toBe(1);
      });
    });
  });
});
