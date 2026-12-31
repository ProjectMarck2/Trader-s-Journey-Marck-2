# Trader's Journey – Risk Management Backend
## Phase 2: Independent Backend Architecture

## 1. Stack and why

| Concern | Choice | Reason |
|---|---|---|
| Runtime / language | Node.js 20 LTS, TypeScript (strict) | Type safety across API, services and domain math |
| Web framework | Fastify 5 | Fast, schema-first, first-class plugin model |
| Validation | Zod 4 via `parseWithSchema` (`.strict()`) | Strict runtime validation and TypeScript types without Fastify/Zod plugin drift |
| Database | PostgreSQL 16 | `NUMERIC` exactness for money, RLS, strong constraints |
| DB access | `pg` with hand-written parameterized SQL; migrations with `node-pg-migrate` (plain SQL files) | No ORM magic over financial queries; migrations are auditable SQL |
| Decimal math | `decimal.js` | No floating-point errors in risk formulas |
| Auth | Built-in Node `crypto` HS256 JWT (`Hs256JwtService` behind `AuthVerifier`), opaque rotating refresh tokens, `argon2` | Zero-dependency constant-time JWT verification, mobile-friendly |
| Security plugins | `@fastify/helmet`, `@fastify/rate-limit`, allow-list CORS plugin (`src/plugins/cors.ts`) | Baseline hardening with minimal dependencies |
| Push | FCM HTTP v1 (`FcmHttpPushGateway` behind `PushGateway`) + `NoopPushGateway` | Zero heavy SDK dependency; disabled safely when `FCM_ENABLED=false` |
| Email (password reset) | `nodemailer` behind the `MailTransport` interface; SMTP settings from environment | Provider-agnostic: any SMTP provider works by configuration; none chosen yet |
| Logging | `pino` (built into Fastify) with redaction | Structured logs, no secrets |
| API docs | OpenAPI 3.1 JSON (`/api/docs/openapi.json`) + Swagger UI (`/api/docs`) via `src/plugins/swagger.ts` | Compatible with Fastify 5 and Zod 4 without extra plugin mismatch |
| Tests | Jest + ts-jest; real PostgreSQL for integration tests | Calculations and SQL tested against the real engine |
| Packaging | Multi-stage Dockerfile, `docker-compose` (api + postgres) | One-command local run |

## 2. Layered structure

```
HTTP route (Zod schema)  →  controller  →  service  →  repository (SQL)  →  PostgreSQL
                                              │
                                              └→  domain (pure functions, no I/O)
```

- **Routes/controllers:** parse and validate input, call one service method, shape output. No business rules.
- **Services:** orchestration and transactions (for example "open trade": size → validate cap → insert → re-evaluate alerts, in one transaction).
- **Domain:** pure, I/O-free calculation modules (position sizing, account risk, daily loss, drawdown, analysis metrics, status, guideline checks). All money math lives here and is unit-tested in isolation.
- **Repositories:** the only layer that writes SQL. Every method takes `userId` as a required argument.

## 3. Project structure

```
risk-backend/
├── docs/                       requirements, architecture, API, setup
├── migrations/                 ordered SQL migrations
├── src/
│   ├── config/                 env parsing (Zod), constants
│   ├── plugins/                error-handler, auth, cors, swagger
│   ├── docs/                   OpenAPI 3.1 specification builder (`openapi.ts`)
│   ├── db/                     pool, withAuthContext / withUserContext (RLS request context)
│   ├── common/                 errors, decimal helpers, pagination, time/timezone
│   ├── domain/                 pure calculation modules
│   │   ├── position-sizing.ts
│   │   ├── account-risk.ts
│   │   ├── daily-loss.ts
│   │   ├── drawdown.ts
│   │   ├── analysis-metrics.ts
│   │   ├── risk-status.ts
│   │   └── guideline-checks.ts
│   ├── modules/
│   │   ├── mail/               MailTransport interface, SMTP + console transports, templates
│   │   ├── auth/               password policy/hashing, password reset (login/register follow in Phase 4)
│   │   ├── accounts/           accounts + cash transactions
│   │   ├── instruments/
│   │   ├── trades/             supporting trade lifecycle
│   │   ├── dashboard/          Module 1
│   │   ├── analysis/           Module 2
│   │   ├── settings/           Module 3
│   │   ├── trade-risk/         Module 4
│   │   ├── alerts/             Module 5 (+ evaluator, notifier, scheduler)
│   │   ├── guidelines/         Module 6
│   │   └── devices/            FCM tokens
│   ├── app.ts                  builds the Fastify instance
│   └── server.ts               starts it
├── tests/
│   ├── unit/                   domain math
│   └── integration/            API + DB + isolation tests
├── Dockerfile
├── docker-compose.yml
├── .env.example
└── package.json
```

## 4. Authentication and authorization

- `POST /auth/register` and `/auth/login` return a 15-minute access JWT (`sub` = user id) and a refresh token.
- Refresh tokens: 256-bit random, stored **hashed** (SHA-256) in `refresh_tokens`, rotated on every use. Reuse of a rotated token revokes the whole token family (`family_id`).
- Passwords: argon2id; a minimum length is enforced by Zod.
- Login protection: per-IP rate limit (`@fastify/rate-limit`) plus per-account lockout using `users.failed_login_attempts` / `locked_until` (5 failures → 15 minutes).
- Password reset: `POST /auth/password/forgot` (uniform response) emails a single-use token valid 30 minutes; only its hash is stored in `password_reset_tokens`. `POST /auth/password/reset` sets the new password and revokes all refresh tokens.
- Pre-authentication queries (register, login, refresh, reset) run in an auth context (`app.auth_mode`), which RLS allows on the three auth tables only.
- Every route except register, login, refresh and health requires `Authorization: Bearer <jwt>`.
- Authorization is ownership-based: a user can only reach accounts they own. Accessing another user's resource returns `404`, not `403`, so IDs cannot be probed.
- Future Journal integration: the JWT check sits behind an `AuthVerifier` interface and `users` has a nullable `external_auth_id`, so a shared identity provider can be added without changing modules.

## 5. User-level data isolation (defense in depth)

1. Application layer: repositories require `userId` and filter by it.
2. Database layer: every table has **Row-Level Security** policies. Each request runs its queries in a transaction that sets `app.user_id` with `set_config(..., true)`, and the API connects as the non-superuser role `risk_app` (no BYPASSRLS, no DELETE on financial history, column-level UPDATE grants). Child rows carry `user_id` and use composite foreign keys `(account_id, user_id)`, so a row can never point at another user's account or trade, even if application code is wrong. The API must never connect as the table owner.
3. Integration tests prove user B cannot read, update or alert on user A's data through every endpoint.

## 6. Data model

The final schema is implemented in `migrations/` and documented in `03-database-schema.md` (12 tables, 1 view, 9 migrations). Summary of the changes from the earlier preview:
- Added `password_reset_tokens`, `risk_settings_history` (insert-only audit trail) and login-lockout columns on `users`.
- Trades store an immutable snapshot: contract size, quote currency, exchange rate and its source, equity at open, initial stop and risk.
- `account_equity` view derives equity from the ledger and closed trades; it is never stored.
- Guidelines are fixed rules in code, so they need no table.

## 7. API design

- Base path `/api/v1`, JSON only, bearer auth.
- Account-scoped resources use `/accounts/:accountId/...`. The Android app calls `GET /accounts` once and reuses the first account id while the UI is single-account.
- Uniform error envelope: `{ "error": { "code", "message", "details", "requestId" } }`.
- Error codes: `VALIDATION_ERROR` (400), `UNAUTHORIZED` (401), `NOT_FOUND` (404), `CONFLICT` (409), `RISK_LIMIT_EXCEEDED` (422), `RATE_LIMITED` (429), `INTERNAL_ERROR` (500).
- Numbers in responses are JSON numbers (money 2 dp, percentages 2 dp). Lists use cursor pagination.

| Area | Endpoints |
|---|---|
| Auth / profile | `POST /auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout`, `/auth/password/forgot`, `/auth/password/reset`; `GET, PATCH /me` |
| Devices | `PUT /devices`, `DELETE /devices/:token` |
| Accounts | `GET, POST /accounts`; `GET, PATCH /accounts/:id`; `GET, POST /accounts/:id/transactions` |
| Instruments | `GET, POST /instruments` |
| Trades (supporting) | `POST, GET /accounts/:id/trades`; `GET, PATCH /accounts/:id/trades/:tradeId`; `POST …/trades/:tradeId/close` |
| **1 Dashboard** | `GET /accounts/:id/risk/dashboard` |
| **2 Analysis** | `GET /accounts/:id/risk/analysis?window=30` |
| **3 Settings** | `GET, PATCH /accounts/:id/risk/settings` |
| **4 Trade Risk** | `GET /accounts/:id/risk/trades`; `GET …/risk/trades/:tradeId`; `POST …/risk/position-size` |
| **5 Alerts** | `GET /accounts/:id/risk/alerts`; `GET …/alerts/unread-count`; `POST …/alerts/:alertId/read`, `…/dismiss`; `POST …/alerts/read-all` |
| **6 Guidelines** | `GET /accounts/:id/risk/guidelines`; `POST …/risk/validate-trade` |
| Ops | `GET /health`, `GET /ready` |

Full request/response/validation documentation is generated into Swagger and written up in Phase 7.

## 8. Alert engine (flowchart loop)

1. A trade open/amend/close, cash transaction, or settings change commits inside a transaction.
2. In the same transaction, `AlertEvaluator` recomputes the metrics and upserts, resolves or escalates alerts per the rules in Requirements §6.
3. After commit, `Notifier` sends push messages for newly created or escalated alerts through `PushGateway` (FCM). Failures are recorded in `alert_deliveries` and never fail the user's request.
4. A scheduled sweep (every 5 minutes, guarded by a PostgreSQL advisory lock so multiple instances do not duplicate work) re-evaluates all accounts to handle day rollover in each user's timezone.

## 9. Security checklist

- Secrets only from environment variables; `.env.example` contains no real values; `.env` is git-ignored and docker-ignored.
- Zod validates body, query, params and headers on every route; unknown body fields are rejected.
- Parameterized SQL only. Helmet headers, CORS allow-list, rate limits (stricter on auth routes).
- Logs redact `authorization`, passwords and tokens.
- Container runs as a non-root user.

## 10. Testing strategy (Phase 6)

- **Unit:** each domain module against hand-computed values (including the worked example in Requirements §7) and edge cases (no losses, 1 trade, zero stdev).
- **Integration:** real PostgreSQL via compose: migrations, each endpoint, RLS and cross-user isolation, alert lifecycle, timezone day rollover, hard-cap rejection.
- **Coverage gate** on `domain/` and `services/`.

## 11. Future Journal integration (not built now)

- Trades already have `source` (`manual`, later `journal`) and `external_ref` with a unique index per account.
- An import endpoint or sync worker can write trades through the same `TradeService`, so risk calculations and alerts stay identical.
- Identity can move to a shared provider via the `AuthVerifier` interface.

## 12. Mail transport interface

`MailTransport.send(message)` is the only email API business code sees. `createMailTransport(config)` picks the implementation from `MAIL_TRANSPORT`:
- `smtp`: `SmtpMailTransport` (nodemailer). Works with any SMTP provider. TLS is required by default (`SMTP_TLS=starttls` refuses to fall back to plaintext; `implicit` for port 465); `none` exists for local test servers and is rejected in production.
- `console`: development only. Prints messages, including the reset link, to the terminal. It cannot be constructed when `NODE_ENV=production`, and production configuration validation rejects it, so reset links cannot reach production logs.
A new provider (an HTTP email API, for example) means one new class implementing the interface plus one configuration value; no business code changes.

Logging policy: request bodies are never logged; the request serializer drops query strings; pino redacts `password`, `newPassword`, `token`, `refreshToken`, hashes and authorization headers; email delivery errors are logged by name/code with the token text stripped from the message.
