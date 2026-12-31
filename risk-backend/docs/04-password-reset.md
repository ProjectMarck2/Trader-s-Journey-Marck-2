# Password Reset

Implemented and tested. Scope: the two public endpoints, token handling, mail transport and the guarantees around them. (Login, register and refresh come with the rest of authentication in Phase 4.)

## Flow
1. App calls `POST /api/v1/auth/password/forgot` with the email.
2. If an account exists, the server stores the SHA-256 hash of a fresh 256-bit token (30-minute expiry) and emails a link containing the token. The response is the same either way.
3. The user opens the link. The app reads the token from the link, shows a "new password" form and calls `POST /api/v1/auth/password/reset`.
4. On success the password changes, every session (refresh token) is revoked, and a "password changed" notice is emailed.

## API

### `POST /api/v1/auth/password/forgot`
Authentication: none. Rate limit: `AUTH_RATE_LIMIT_PER_MINUTE` per IP (default 10).
```json
{ "email": "trader@example.com" }
```
`202 Accepted` (always, for known and unknown emails):
```json
{ "message": "If an account exists for that email, a password reset link has been sent." }
```
Errors: `400 VALIDATION_ERROR` (missing or malformed email), `413 PAYLOAD_TOO_LARGE`, `415 UNSUPPORTED_MEDIA_TYPE`, `429 RATE_LIMITED` (with `Retry-After`).

### `POST /api/v1/auth/password/reset`
Authentication: none. Same rate limit.
```json
{ "token": "<43-character token from the link>", "newPassword": "Brand-New-Passw0rd!" }
```
`200 OK`:
```json
{ "message": "Your password has been changed. Please sign in with your new password." }
```
Errors:
- `400 INVALID_RESET_TOKEN`: token malformed, unknown, expired or already used. One identical response for all four.
- `400 VALIDATION_ERROR` with `details: [{ "field": "newPassword", "message": "..." }]`: password policy violated. The token is not consumed, so the user can retry.
- `429 RATE_LIMITED`.

Error envelope used by every endpoint:
```json
{ "error": { "code": "INVALID_RESET_TOKEN", "message": "...", "details": [], "requestId": "req-1" } }
```

## Password policy
10 to 128 characters; not a single repeated character; must not contain the account email (or its local part when 4+ characters). Stored as argon2id (19 MiB memory, 2 iterations, 1 lane).

## Token properties
| Property | Value |
|---|---|
| Entropy | 256 bits from the OS random source |
| Format | 43 base64url characters (URL and email safe) |
| Storage | SHA-256 hash only (`password_reset_tokens.token_hash`) |
| Lifetime | 30 minutes by default (`PASSWORD_RESET_TTL_MINUTES`, 5 to 120), checked with the database clock |
| Use | once; concurrent attempts are serialised with a row lock so exactly one wins |
| Superseding | a new request invalidates older unused tokens; a successful reset invalidates all of the user's tokens |
| Per-account cap | `PASSWORD_RESET_MAX_PER_HOUR` (default 3); extra requests are ignored silently |
| Placement in link | URL fragment (`#token=...`): never sent to a web server or in a Referer header |

## Mail configuration
Provider selection is configuration only (see `.env.example`):
```
MAIL_TRANSPORT=smtp
SMTP_HOST=smtp.your-provider.example
SMTP_PORT=587
SMTP_TLS=starttls
SMTP_USER=...
SMTP_PASS=...
MAIL_FROM="Trader's Journey <no-reply@your-domain.example>"
PASSWORD_RESET_URL_BASE=https://app.your-domain.example/reset-password
```
Any provider that offers SMTP (SES, SendGrid, Mailgun, Postmark, Gmail with an app password, a self-hosted server) works with these settings. The SMTP path is tested against a local SMTP server with authentication; it has not been tried against a specific commercial provider because none has been chosen. In production the server refuses to start with `MAIL_TRANSPORT=console`, `SMTP_TLS=none`, or a plain-http reset URL. For local development, `MAIL_TRANSPORT=console` prints the email, including the link, to the terminal.

## Android integration
- Set `PASSWORD_RESET_URL_BASE` to an Android App Link (`https://...`, verified with `assetlinks.json`) or a custom scheme such as `tradersjourney://reset-password`.
- Read the token with `intent.data?.fragment`, which gives `token=<value>`.
- Send it unchanged to `/auth/password/reset`. Do not log it.
- After a successful reset all sessions are revoked, so send the user to the sign-in screen.
- The reset screens are not part of the six Risk Management designs; they need their own screens that follow the app's existing visual style.

## Security properties verified by tests
No account enumeration (same status and body for known and unknown emails); tokens stored hashed only; expiry and single use enforced; concurrent double use yields one success; weak passwords do not burn the token; all sessions revoked and lockout cleared on success; other users unaffected; mail outage never fails the request or leaks the token; tokens, hashes, passwords, emails and query strings are absent from application logs; the console transport cannot run in production; per-IP and per-account throttling.
