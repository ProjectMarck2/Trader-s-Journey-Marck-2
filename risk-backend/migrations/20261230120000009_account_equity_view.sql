-- Up Migration
-- Equity = initial balance + net cash flows + realized P&L of closed trades.
-- security_invoker makes the view run with the caller's privileges, so RLS on
-- the underlying tables still isolates users.
CREATE VIEW account_equity WITH (security_invoker = true) AS
SELECT a.id            AS account_id,
       a.user_id       AS user_id,
       a.currency      AS currency,
       a.initial_balance,
       COALESCE(tx.net_cash_flows, 0) AS net_cash_flows,
       COALESCE(tr.realized_pnl, 0)   AS realized_pnl,
       a.initial_balance + COALESCE(tx.net_cash_flows, 0) + COALESCE(tr.realized_pnl, 0) AS equity
FROM accounts a
LEFT JOIN (SELECT account_id, SUM(amount) AS net_cash_flows
             FROM account_transactions GROUP BY account_id) tx ON tx.account_id = a.id
LEFT JOIN (SELECT account_id, SUM(realized_pnl) AS realized_pnl
             FROM trades WHERE status = 'closed' GROUP BY account_id) tr ON tr.account_id = a.id;

GRANT SELECT ON account_equity TO risk_app;

-- Down Migration
DROP VIEW account_equity;
