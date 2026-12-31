# Trader's Journey – Risk Management Backend
## Phase 1: Finalized Requirements

Sources of truth: the six screen PDFs (Dashboard, Analysis, Settings, Trade Risk Details, Alerts, Guidelines) and the System Flowchart.
Anything not shown in those documents is marked **[DECISION]** (a rule I had to define so the feature can work) so it can be reviewed and overridden.

---

## 1. Scope

An independent backend that serves the six Risk Management screens. It owns all of its data. It has **no dependency** on the Journal project. Because the Journal is paused, the backend also includes the minimum supporting APIs required to feed it data (trades, account cash movements). Trades carry a `source` field so a future Journal integration can write into the same tables.

## 2. What the documents show, per screen

| Screen | Shown in the design |
|---|---|
| Dashboard | Overall Risk Status ("Safe"); Risk Per Trade 1.0%; Max Risk Limit 2.0% (Current 1.0%); Account Risk 3.2% (Total Exposure); Open Risk 3.2% / Available 96.8% / Total Equity $1,245.50; Risk Trend (last 30 trades); links to Settings (Edit), Trade Risk Details (View All), Alerts (1 new) |
| Risk Analysis | Risk Trend line (account risk per trade, last 30 trades); Win Rate 68.5% (+4.2%); Profit Factor 1.85 (+0.12); Max Drawdown -5.7% (-0.8%); Sharpe 1.75 (+0.21); Risk/Reward 1:2.3 vs Target 1:2.0 |
| Risk Settings | Risk Per Trade 1.0%; Max Risk Limit 2.0%; Max Daily Loss 3.0%; Max Drawdown Limit 10.0%; Position Size "Auto (Calculated)"; "Rules active" badge |
| Trade Risk Details | Risk Overview (as Dashboard); table of instruments: risk % and amount (EURUSD $12.45, GBPUSD $14.20, XAUUSD $11.80); "3 instruments" count |
| Risk Alerts | "1 new" badge; "Daily Loss Limit" alert showing configured 3.0%; "Risk rules are active – all settings are OK" state |
| Risk Guidelines | 4 fixed rules: (01) per-trade risk vs Risk Per Trade / Max Risk; (02) daily loss vs Max Daily Loss; (03) drawdown vs Max Drawdown Limit; (04) risk/reward vs target |
| Flowchart | Settings feed limits to all modules. Trade data feeds Trade Risk Details. Alerts monitor configured limits. Dashboard aggregates, refreshes summaries, and loops: monitor risk → validate limits → update dashboard |

## 3. Inconsistencies found in the designs

1. Instrument amounts sum to $38.45 = 3.09% of $1,245.50, but Account Risk is shown as 3.2%.
2. The rows are labelled "1.0% Risk", but $14.20 is 1.14% and $11.80 is 0.95% of equity.
3. Account Risk (3.2%) is above the 3.0% daily-loss number, yet status is "Safe". Open risk and realized daily loss are different measures.

Resolution: all values are computed from stored data. The sample numbers are treated as illustrative, not as rules.

## 4. Confirmed decisions (from your answers)

| # | Decision |
|---|---|
| D1 | Standalone backend; trades live in this backend's own database (Journal paused). |
| D2 | Node.js, TypeScript, Fastify, PostgreSQL, Zod, JWT, Jest, Docker. |
| D3 | Account Risk % = Σ(risk amount of open trades) ÷ account equity × 100. |
| D4 | Status thresholds: Safe < 75% of limit; Caution 75% to < 100%; Danger ≥ 100%. |
| D5 | Max Risk Limit is a **hard cap** on any single trade's risk %. |
| D6 | Position sizing: automatic (risk-based formula) **and** manual. |
| D7 | Daily loss uses **realized** P&L and the **user's timezone**. |
| D8 | Analysis: per-trade Sharpe, 0% risk-free; change arrows compare last 30 vs previous 30; realized R/R = avg win ÷ avg loss; R/R target is editable. |
| D9 | Four alert types, in-app notifications plus FCM push. |
| D10 | Guidelines are fixed rules with live values from settings, plus a pre-trade validation endpoint. |
| D11 | Multiple accounts supported in the schema; UI initially uses one. |
| D12 | **Exchange rates:** for an instrument whose quote currency differs from the account currency, the app sends `quoteToAccountRate`. The rate is stored with each trade as an immutable historical snapshot; it must be positive; the server never assumes a rate. |
| D13 | **Setting limits (hard maximums):** Risk Per Trade ≤ 10%, Max Risk Limit ≤ 10%, Max Daily Loss ≤ 20%, Max Drawdown Limit ≤ 50%, all > 0. Risk Per Trade must never exceed Max Risk Limit. Defaults stay 1% / 2% / 3% / 10%. |
| D14 | **Authentication:** email + password; argon2id hashing; JWT access tokens; rotating hashed refresh tokens; login rate limiting; secure password reset; no OTP for now. |
| D15 | Development is phased; each phase is completed and tested before the next starts. |

## 5. Additional decisions I had to define

| # | **[DECISION]** | Reason |
|---|---|---|
| A1 | **Equity** = initial balance + net deposits/withdrawals + realized P&L of closed trades. Unrealized P&L is excluded. | No price feed is specified. Equity is stable and auditable. |
| A2 | **Trade risk amount** = \|entry − stop\| × contract size × lots × quote-to-account rate, in account currency. Calculated by the server at open time and stored with all its inputs. The database re-checks this formula on every insert and update. | Price-distance math avoids ambiguous "pip" definitions (gold, JPY pairs). Stored inputs make results reproducible. `pip_size` is kept for display only. |
| A3 | Rate rules (confirmed, D12): when quote currency = account currency the stored rate is exactly 1 with `rate_source = same_currency`; otherwise the client must supply a rate > 0 (`rate_source = client_supplied`). The database rejects any other combination. A trade's rate, contract size, quote currency, equity at open and initial stop/risk are frozen once stored, so historical figures never change. | No FX feed exists; rejecting beats guessing. |
| A4 | Lots from auto sizing are **rounded down** to the instrument's lot step; below minimum lot the request is rejected. | Rounding down never exceeds the intended risk. |
| A5 | Manual sizing: server computes the resulting risk %. Above Max Risk Limit → rejected. Above Risk Per Trade but within the cap → accepted with a warning. | Risk Per Trade is the target; Max Risk Limit is the cap. |
| A6 | **Daily loss %** = max(0, −realized P&L of trades closed today) ÷ equity at start of the user's day × 100. | Fixed denominator makes the value stable within a day. |
| A7 | **Current drawdown %** = (peak equity − current equity) ÷ peak equity × 100, with peak adjusted for deposits/withdrawals. | Withdrawals must not look like losses. |
| A8 | **Overall status** = worst of three utilizations: daily loss ÷ Max Daily Loss; current drawdown ÷ Max Drawdown; largest open-trade risk % ÷ Max Risk Limit. Account Risk itself has no configured limit, so it does not drive status. | Matches the design (3.2% account risk shown as Safe). |
| A9 | Planned R/R = \|take-profit − entry\| ÷ \|entry − stop\|. Trades without take-profit are not evaluated for rule 04. | R/R cannot be computed without a target price. |
| A10 | Win = P&L > 0; loss = P&L < 0; break-even counts in total trades only. | Unambiguous. |
| A11 | Profit Factor = gross profit ÷ gross loss; `null` when there are no losing trades. | Avoids infinity in JSON. |
| A12 | Sharpe (per-trade) = mean(r) ÷ sample stdev(r), r = trade P&L ÷ equity before the trade. `null` if fewer than 2 trades or stdev is 0. | Matches the agreed method. |
| A13 | Risk Trend point *i* = open risk % at the moment trade *i* was opened (including trade *i*), ÷ equity at that moment. | Gives the "Account Risk per trade" line. |
| A14 | Bounds (confirmed, D13): 0 < Risk Per Trade ≤ Max Risk Limit ≤ 10; 0 < Max Daily Loss ≤ 20; 0 < Max Drawdown ≤ 50. R/R target: 0 < target ≤ 100 (not specified by you; sanity bound only). Enforced by the API and by database CHECK constraints. | Tighter limits requested. |
| A15 | Default settings on account creation: 1.0 / 2.0 / 3.0 / 10.0, R/R target 2.0, position sizing mode `auto`. | Taken from the designs. |
| A16 | Auth (confirmed, D14): email + password, JWT access token (15 min), rotating hashed refresh token (30 days). No OTP. No email-address verification in this phase. | Not in the Risk PDFs. |
| A17 | Display rounding: money 2 dp, percentages 2 dp. Calculations use arbitrary-precision decimals. | Prevents float errors. |
| A18 | **Password reset (implemented):** `forgot` always answers 202 with the same body whether or not the email exists, and sends the email in the background so timing does not reveal it. The token is 256-bit random (43 base64url characters), stored only as a SHA-256 hash, valid 30 minutes (configurable 5–120), usable once. A newer request invalidates older unused tokens; at most 3 requests per account per hour (configurable). Success sets the new password, clears login lockout, revokes every refresh token, invalidates all other reset tokens and sends a "password changed" notice. Every unusable token (malformed, unknown, expired, used) returns the same `INVALID_RESET_TOKEN` error. Weak passwords are rejected without consuming the token. The token is carried in the link's URL fragment and never written to logs. | Prevents account enumeration, replay and mailbox flooding. |
| A21 | **Password policy:** 10–128 characters, not a single repeated character, must not contain the account's email address (or its local part when 4+ characters). Hashing: argon2id (19 MiB, 2 iterations, 1 lane). | Length-based policy per current guidance. |
| A19 | **Login protection:** IP rate limit on login, register and password routes (default 10 requests/minute/IP), plus per-account lockout after 5 consecutive failures for 15 minutes (`failed_login_attempts`, `locked_until`). Numbers are configurable. | Defence against credential stuffing. |
| A20 | Email goes through a `MailTransport` interface. The provider is selected only by configuration (`MAIL_TRANSPORT=smtp` works with any SMTP provider; `console` is development-only and the server refuses to start with it in production). No provider has been chosen yet. | Keeps provider integration configurable. |

## 6. Functional requirements

### Supporting (not in the PDFs, required to supply data)
- **S1** Register, login, refresh, logout, forgot/reset password; profile with IANA timezone.
- **S2** Accounts (name, currency, initial balance); cash transactions (deposit, withdrawal, adjustment).
- **S3** Instruments: seeded system list (major FX pairs, XAUUSD, and similar) plus user-defined instruments.
- **S4** Trades: open (auto or manual size), amend stop-loss/take-profit, close with realized P&L.
- **S5** FCM device token registration.

### Module 1 – Risk Dashboard
- **R-DASH-1** Overall status (Safe / Caution / Danger) with message.
- **R-DASH-2** Risk Per Trade, Max Risk Limit, and current per-trade risk from settings.
- **R-DASH-3** Account Risk %, Open Risk %, Available %, Total Equity.
- **R-DASH-4** Risk Trend for the last 30 trades.
- **R-DASH-5** Count of unread alerts and open-trade count for the "Manage Risk" links.
- **R-DASH-6** Every value computed live from stored data; no cached or hardcoded numbers.

### Module 2 – Risk Analysis
- **R-AN-1** Risk Trend (30 trades).
- **R-AN-2** Win Rate, Profit Factor, Max Drawdown, Sharpe, each with change vs previous 30 trades.
- **R-AN-3** Realized R/R, target R/R, and whether the target is met.
- **R-AN-4** Window size parameter (default 30, max 200) for historical analysis.
- **R-AN-5** Insufficient data returns `null` plus a `dataSufficient` flag, never fake numbers.

### Module 3 – Risk Settings
- **R-SET-1** Read and update the five settings plus the R/R target.
- **R-SET-2** Validation per A14; cross-field rule: Risk Per Trade ≤ Max Risk Limit.
- **R-SET-3** "Rules active" status derived from the settings being valid and enabled.
- **R-SET-4** Changing settings triggers an immediate alert re-evaluation.

### Module 4 – Trade Risk Details
- **R-TR-1** Open-trade risk grouped per instrument: risk %, amount, trade count.
- **R-TR-2** Per-trade detail: entry, stop, take-profit, lots, stop distance in pips, risk amount, risk %, exposure (notional = lots × contract size × entry).
- **R-TR-3** Risk Overview block identical to Dashboard values.
- **R-TR-4** Position size calculator endpoint (no persistence).

### Module 5 – Risk Alerts
Four alert types, each evaluated on every trade/settings/cash event and on a periodic sweep:

| Type | Condition | Severity |
|---|---|---|
| `DAILY_LOSS` | daily loss ≥ 75% of Max Daily Loss → warning; ≥ 100% → critical | |
| `MAX_DRAWDOWN` | drawdown ≥ 75% of limit → warning; ≥ 100% → critical | |
| `TRADE_RISK` | an open trade's risk % > Risk Per Trade → warning; > Max Risk Limit → critical | |
| `RR_BELOW_TARGET` | an open trade's planned R/R < target → warning | |

- **R-AL-1** One active alert per (account, type, scope); updates in place instead of duplicating; auto-resolves when the condition clears.
- **R-AL-2** Alert history, statuses `new`, `read`, `dismissed`, `resolved`; filters; unread count.
- **R-AL-3** In-app notification always; FCM push when a device token exists and FCM is configured; delivery status recorded.

### Module 6 – Risk Guidelines
- **R-GD-1** The four fixed guidelines with live values from the account's settings.
- **R-GD-2** Pre-trade validation endpoint: input planned trade, output computed lots/risk plus a verdict per guideline.
- **R-GD-3** Verdict: `blocked` only if the hard cap is exceeded; `warning` if any other check fails; otherwise `ok`.

### Flowchart loop
- **R-FLOW-1** After any change to trades, cash movements, or settings, the system re-evaluates limits, creates/updates/resolves alerts, and the next dashboard read reflects the result.

## 7. Worked example (used later as a test fixture)

Account in USD, equity $1,245.50, Risk Per Trade 1%, EURUSD buy, entry 1.0850, stop 1.0820, contract size 100,000, rate 1 (USD quote on a USD account).
- Price distance = 0.0030 (30 pips). Target risk = 1% × 1,245.50 = $12.455.
- Lots = 12.455 ÷ (0.0030 × 100,000 × 1) = 0.04152 → rounded down to **0.04** lots.
- Stored risk = 0.0030 × 100,000 × 0.04 × 1 = **$12.00** (0.9635% of equity).

Cross-currency example (also a test fixture): USDJPY buy on a USD account, entry 150.00, stop 149.50, 0.10 lots, client-supplied rate JPY→USD = 0.0066667.
- Stored risk = 0.50 × 100,000 × 0.10 × 0.0066667 = **$33.3335**. The rate is stored with the trade and never recalculated.

## 8. Non-functional requirements
- Strict per-user isolation: application-level filtering plus PostgreSQL Row-Level Security.
- Passwords hashed with argon2id; refresh tokens stored only as hashes.
- Rate limiting, input validation on every endpoint, structured logs with secret redaction.
- Secrets only from environment variables.
- Every financial formula covered by unit tests with hand-computed expected values.

## 9. Android UI fidelity

The Android UI must match the six supplied PDF designs exactly. The backend does not change, add or remove any screen, label or layout. Its responses are shaped around the elements shown in the designs (for example the Dashboard's Overall Risk Status, Risk Per Trade, Max Risk Limit, Account Risk, Open Risk, Available, Total Equity and 30-trade trend), and Phase 7 will include a screen-to-field mapping table so the app team can bind every element to a field without altering the design. Anything the designs do not show (such as password reset screens) is outside the six Risk Management screens and is documented separately in `04-password-reset.md`.
