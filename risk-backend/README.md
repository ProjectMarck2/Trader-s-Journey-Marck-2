# Trader's Journey – Risk Management Backend

Status: **Phase 4 Backend Development Implemented** (Fastify 5, Zod 4, OpenAPI 3.1 + Swagger UI at `/api/docs`; Phases 1–3 preserved intact).
Documentation is in `docs/`:
- `01-requirements.md` — Finalized requirements & decisions
- `02-architecture.md` — Architecture & security model
- `03-database-schema.md` — Database schema & 9 reversible migrations
- `04-password-reset.md` — Password reset specification
- `05-api.md` — Full API reference & Mark 2 Android screen-to-field mapping

## Setup (Node.js 20 LTS + PostgreSQL 16)
```bash
cp .env.example .env            # fill in secrets (JWT_SECRET >= 32 chars, DB passwords)
docker compose up -d db         # start PostgreSQL 16
npm install
export $(grep -v '^#' .env | xargs)
npm run migrate:up              # apply all 9 migrations
npm run db:provision            # provision login password for restricted role risk_app
npm run build && npm start      # production build (requires MAIL_TRANSPORT=smtp)
```

Or run both PostgreSQL and the API container:
```bash
docker compose up --build
```

## Tests
Requires PostgreSQL 16 reachable via `TEST_ADMIN_DATABASE_URL` (test DBs `risk_test` and `risk_test_migrations` are dropped and recreated on every run).
```bash
npm run typecheck
npm test                 # all db + unit + integration suites
npm run test:db
npm run test:unit
npm run test:integration
```

## Test Inventory
| Suite | Type |
|---|---|
| `tests/db/constraints-core.test.ts` | DB constraints |
| `tests/db/constraints-trades.test.ts` | Trade formulas, immutability, alerts |
| `tests/db/migrations.test.ts` | Up/down/up & role flags |
| `tests/db/rls-isolation.test.ts` | Row-Level Security isolation |
| `tests/integration/password-reset.routes.test.ts` | Password reset routes |
| `tests/integration/password-reset.service.test.ts` | Password reset service |
| `tests/integration/risk-api.integration.test.ts` | Full Phase 4 API + cross-user isolation |
| `tests/integration/swagger.routes.test.ts` | Swagger UI (`/api/docs`) & OpenAPI 3.1 spec |
| `tests/unit/config.test.ts` | Env config validation |
| `tests/unit/mail.test.ts` | Mail transports & templates |
| `tests/unit/tokens-and-password.test.ts` | Token & argon2id policy |
| `tests/unit/domain-math.test.ts` | All 7 domain math modules & §7 worked fixtures |
| `tests/unit/jwt-and-time.test.ts` | HS256 JWT & IANA timezone day boundaries |
