# Trader's Journey – Risk Management Backend
## Phase 3: Database Schema

PostgreSQL 16. Nine ordered, reversible SQL migrations in `migrations/` (run with `node-pg-migrate`). All tables are in the `public` schema and are independent of any Journal tables.

## Entity relationships

```
users ─┬─< refresh_tokens
       ├─< password_reset_tokens
       ├─< device_tokens ─< alert_deliveries >─ risk_alerts
       ├─< instruments (custom; user_id NULL = system)
       └─< accounts ─┬─ risk_settings (1:1) ─< risk_settings_history
                     ├─< account_transactions
                     ├─< trades >─ instruments
                     └─< risk_alerts ─ trades (trade-level alerts)
account_equity (view) = accounts + account_transactions + closed trades
```

Every child of `accounts` has `(account_id, user_id)` as a composite foreign key to `accounts (id, user_id)`. A row can therefore never reference another user's account, and `trades`/`risk_alerts` extend the same rule to `risk_alerts.trade_id`.

## Tables

| Table | Purpose | Notable rules |
|---|---|---|
| `users` | identity, IANA timezone, login lockout | email lowercase + unique; timezone validated against the PostgreSQL zone list; `external_auth_id` reserved for future Journal/shared identity |
| `refresh_tokens` | rotating sessions | SHA-256 hash only (64 hex chars, unique); `family_id` for reuse detection; expiry must be after creation |
| `password_reset_tokens` | single-use reset tokens | hash only; `used_at`; expiry after creation |
| `accounts` | trading accounts | currency `^[A-Z]{3}$`; initial balance ≥ 0; unique name per user; at most one active default; currency, balance and owner are immutable |
| `account_transactions` | append-only cash ledger | signed amount: deposit > 0, withdrawal < 0, adjustment ≠ 0; no UPDATE/DELETE for the app role |
| `instruments` | system + custom instruments | contract size, lot step/min/max > 0; `pip_size` is display-only; 12 system instruments seeded |
| `risk_settings` | one row per account | limits capped at 10 / 10 / 20 / 50 %, all > 0; `risk_per_trade ≤ max_risk_limit`; R/R target 0–100; sizing mode `auto`/`manual`; created automatically with the approved defaults 1 / 2 / 3 / 10, R/R 2.0 |
| `risk_settings_history` | audit trail | insert-only, written by trigger, ordered by `clock_timestamp()` |
| `trades` | all risk calculations read from here | see below |
| `risk_alerts` | in-app notifications and history | 4 types; severity warning/critical; status new/read/dismissed/resolved; one live alert per (account, type, scope) |
| `alert_deliveries` | FCM push log per alert event | status pending/sent/failed/skipped |
| `device_tokens` | FCM tokens | a token belongs to one user; `register_device_token()` moves ownership safely |

### `trades` integrity
- Stop on the losing side of entry, take-profit on the winning side (buy and sell).
- `risk_amount = |entry − stop| × contract_size × lots × quote_to_account_rate` is **verified by the database** on every insert and update (tolerance 5e-9); likewise `initial_risk_amount` and `initial_risk_pct`.
- Exchange-rate snapshot: rate > 0; `rate_source = same_currency` exactly when the instrument's quote currency equals the account currency, and then the rate is exactly 1; otherwise `client_supplied`.
- Lots must respect the instrument's minimum, maximum and step; the instrument must be a system instrument or the user's own, active, and match the stored contract-size / quote-currency snapshot.
- Lifecycle: open trades have no exit data; closed trades have close time, exit price and realized P&L, with close ≥ open.
- Immutability: closed trades cannot change at all; open trades can only change stop-loss, take-profit, current risk (recalculated), notes and the close fields. Entry, lots, rate, contract size, equity at open and the initial stop/risk are frozen.
- Provenance: `source` (`manual`/`journal`) and `external_ref` (unique per account and source) allow a future Journal import into the same table.

## Indexes (selection)
`users(email)` unique · `refresh_tokens(token_hash)` unique, `(user_id)`, `(family_id)` · `accounts(user_id)` · `account_transactions(account_id, occurred_at)` · `trades` partial indexes for open trades and for closed trades by close time, `(account_id, opened_at desc)` · `risk_alerts` partial unique index on live alerts, partial index for unread count, `(account_id, created_at desc)` · `alert_deliveries` partial index on pending rows · `device_tokens(token)` unique.

## Security model
- Row-Level Security is enabled on all 12 tables. Tenant tables allow only `user_id = app_current_user_id()`; auth tables additionally allow the pre-authentication context; system instruments are readable by everyone but writable by nobody at runtime.
- The runtime role `risk_app`: NOLOGIN by default (a password is set by `npm run db:provision`, never in SQL), no superuser, no BYPASSRLS, no CREATE, no access to migration bookkeeping, column-level UPDATE grants, no DELETE on accounts, ledger, trades, alerts or settings.
- SECURITY DEFINER is used only for: default settings creation, settings history, trade-insert validation and device-token registration. Each sets a fixed `search_path`.

## Migrations

| # | File | Contents |
|---|---|---|
| 1 | `..001_helpers_and_roles` | `risk_app` role, request-context functions, shared triggers |
| 2 | `..002_users_and_auth` | users, refresh tokens, password reset tokens |
| 3 | `..003_accounts` | accounts, cash ledger |
| 4 | `..004_instruments` | instruments + 12 system instruments |
| 5 | `..005_risk_settings` | settings, history, default/history triggers |
| 6 | `..006_trades` | trades, validation and immutability triggers |
| 7 | `..007_alerts_and_devices` | alerts, deliveries, device tokens |
| 8 | `..008_rls_and_grants` | RLS policies and least-privilege grants |
| 9 | `..009_account_equity_view` | `account_equity` view |

Each migration has a tested `Down` section; rolling all nine back leaves an empty schema, and re-applying restores the identical schema.

## Tests (`tests/db`, 99 tests against a real PostgreSQL 16)

| Suite | Tests | Covers |
|---|---|---|
| `migrations.test.ts` | 11 | up / down / up, tables, RLS on every table, indexes, seed data, role flags, role provisioning and a real login as `risk_app` |
| `constraints-core.test.ts` | 31 | users, tokens, timezone validation, accounts (multi-account, defaults), settings limits (10/10/20/50 boundaries, per-trade ≤ cap), history, ledger, instruments |
| `constraints-trades.test.ts` | 31 | trade integrity, worked-example risk, rate snapshot rules, lot rules, lifecycle, immutability, alerts, deliveries, device tokens, equity view |
| `rls-isolation.test.ts` | 26 | per-table read isolation, write isolation, cross-user foreign keys, least privilege, auth context |

Mutation checks were run once: removing the trades RLS policy, removing the per-trade cap check, and loosening the risk-formula check each made tests fail.
