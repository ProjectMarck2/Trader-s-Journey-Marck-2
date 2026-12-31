# Trader's Journey – Risk Management API (Phase 4)

Base URL: `/api/v1` · JSON only · Bearer access JWT (`Authorization: Bearer <accessToken>`) on all routes except `/health`, `/ready`, `/auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout`, `/auth/password/forgot`, `/auth/password/reset`.

Error envelope: `{ "error": { "code", "message", "details?", "requestId" } }`
Codes: `VALIDATION_ERROR` (400), `INVALID_RESET_TOKEN` (400), `UNAUTHORIZED` (401), `NOT_FOUND` (404), `CONFLICT` (409), `PAYLOAD_TOO_LARGE` (413), `UNSUPPORTED_MEDIA_TYPE` (415), `RISK_LIMIT_EXCEEDED` (422), `RATE_LIMITED` (429), `INTERNAL_ERROR` (500).

## Endpoints

| Area | Method & Path | Purpose |
|---|---|---|
| Docs | `GET /api/docs` | Interactive Swagger UI |
| Docs | `GET /api/docs/openapi.json` | OpenAPI 3.1 JSON specification |
| Ops | `GET /health` | Liveness check |
| Ops | `GET /ready` | Database readiness check |
| Auth | `POST /api/v1/auth/register` | Create user, issue access + refresh tokens |
| Auth | `POST /api/v1/auth/login` | Sign in (IP rate-limit + 5-fail lockout) |
| Auth | `POST /api/v1/auth/refresh` | Rotate refresh token (reuse revokes family) |
| Auth | `POST /api/v1/auth/logout` | Revoke refresh token family |
| Auth | `POST /api/v1/auth/password/forgot` | Request reset email (uniform `202`) |
| Auth | `POST /api/v1/auth/password/reset` | Complete reset & revoke all sessions |
| Profile | `GET /api/v1/me` | Current user profile & timezone |
| Profile | `PATCH /api/v1/me` | Update displayName / IANA timezone |
| Devices | `PUT /api/v1/devices` | Register/reassign FCM token |
| Devices | `DELETE /api/v1/devices/:token` | Remove FCM token |
| Accounts | `GET /api/v1/accounts` | List active accounts with live equity |
| Accounts | `POST /api/v1/accounts` | Create trading account (auto-creates default risk settings) |
| Accounts | `GET /api/v1/accounts/:id` | Account detail with live equity |
| Accounts | `PATCH /api/v1/accounts/:id` | Update name / default / archived |
| Ledger | `GET /api/v1/accounts/:id/transactions` | Cursor-paginated cash ledger |
| Ledger | `POST /api/v1/accounts/:id/transactions` | Deposit (>0), withdrawal (<0), adjustment (≠0) + alert eval |
| Instruments | `GET /api/v1/instruments` | System (12 seeded) + user custom instruments |
| Instruments | `POST /api/v1/instruments` | Create custom instrument |
| Trades | `POST /api/v1/accounts/:id/trades` | Open trade (auto/manual sizing, hard cap, FX snapshot) + alert eval |
| Trades | `GET /api/v1/accounts/:id/trades` | Cursor-paginated trades (`?status=open\|closed`) |
| Trades | `GET /api/v1/accounts/:id/trades/:tradeId` | Trade detail |
| Trades | `PATCH /api/v1/accounts/:id/trades/:tradeId` | Amend SL/TP/notes on open trade (recomputes `risk_amount`) + alert eval |
| Trades | `POST /api/v1/accounts/:id/trades/:tradeId/close` | Close trade with exit price & realized P&L + alert eval |
| **1 Dashboard** | `GET /api/v1/accounts/:id/risk/dashboard` | Full Mark 2 Risk Dashboard payload |
| **2 Analysis** | `GET /api/v1/accounts/:id/risk/analysis?window=30` | Risk trend + metrics with delta vs previous window |
| **3 Settings** | `GET /api/v1/accounts/:id/risk/settings` | Configured limits & sizing mode |
| **3 Settings** | `PATCH /api/v1/accounts/:id/risk/settings` | Update limits (`10/10/20/50/100`), triggers alert eval |
| **4 Trade Risk** | `GET /api/v1/accounts/:id/risk/trades` | Risk Overview + grouped instruments + open trade risk details |
| **4 Trade Risk** | `GET /api/v1/accounts/:id/risk/trades/:tradeId` | Single open trade risk detail |
| **4 Trade Risk** | `POST /api/v1/accounts/:id/risk/position-size` | Position size calculator (no DB write) |
| **5 Alerts** | `GET /api/v1/accounts/:id/risk/alerts` | Filterable, cursor-paginated alerts + `unreadCount` |
| **5 Alerts** | `GET /api/v1/accounts/:id/risk/alerts/unread-count` | Badge count (`status = 'new'`) |
| **5 Alerts** | `POST /api/v1/accounts/:id/risk/alerts/:alertId/read` | Mark alert as read |
| **5 Alerts** | `POST /api/v1/accounts/:id/risk/alerts/:alertId/dismiss` | Dismiss alert |
| **5 Alerts** | `POST /api/v1/accounts/:id/risk/alerts/read-all` | Mark all unread alerts as read |
| **6 Guidelines** | `GET /api/v1/accounts/:id/risk/guidelines` | Four fixed rules with live setting badges |
| **6 Guidelines** | `POST /api/v1/accounts/:id/risk/validate-trade` | Pre-trade validation (`ok` / `warning` / `blocked`) |

## Mark 2 Android Screen-to-Field Mapping

| Screen | Endpoint | Key UI Field Mapping |
|---|---|---|
| Risk Dashboard | `GET /risk/dashboard` | `overallStatus.status`, `overallStatus.message`, `riskPerTradePct`, `maxRiskLimitPct`, `currentRiskPerTradePct`, `accountRiskPct`, `riskOverview.{openRiskPct,availablePct,totalEquity}`, `riskTrend[]`, `manageRisk.{unreadAlertCount,openTradeCount}` |
| Risk Analysis | `GET /risk/analysis?window=30` | `riskTrend[]`, `winRate.{value,delta}`, `profitFactor.{value,delta}`, `maxDrawdown.{value,delta}`, `sharpeRatio.{value,delta}`, `riskReward.{realized,target,targetMet}` |
| Risk Settings | `GET/PATCH /risk/settings` | `riskPerTradePct`, `maxRiskLimitPct`, `maxDailyLossPct`, `maxDrawdownLimitPct`, `positionSizeLabel`, `rulesActive`, `statusMessage` |
| Trade Risk Details | `GET /risk/trades` | `riskOverview`, `instrumentCount`, `instruments[].{symbol,riskPct,riskAmount,tradeCount}`, `trades[]` |
| Risk Alerts | `GET /risk/alerts` | `unreadCount`, `allSettingsOk`, `items[].{type,severity,status,title,message,limitValue}` |
| Risk Guidelines | `GET /risk/guidelines` | `guidelines[].{number,title,description,badges[]}` |
