export interface OpenApiDocument {
  openapi: '3.1.0';
  info: {
    title: string;
    version: string;
    description: string;
  };
  servers: Array<{ url: string; description: string }>;
  tags: Array<{ name: string; description: string }>;
  components: {
    securitySchemes: Record<string, unknown>;
    schemas: Record<string, unknown>;
  };
  paths: Record<string, Record<string, unknown>>;
}

const errorResponse = (description: string) => ({
  description,
  content: {
    'application/json': {
      schema: { $ref: '#/components/schemas/ErrorEnvelope' },
    },
  },
});

const okJson = (schema: Record<string, unknown>, description = 'OK') => ({
  description,
  content: { 'application/json': { schema } },
});

const bearerAuth = [{ bearerAuth: [] }];

export function buildOpenApiDocument(): OpenApiDocument {
  return {
    openapi: '3.1.0',
    info: {
      title: "Trader's Journey – Risk Management API",
      version: '0.1.0',
      description:
        'Standalone Fastify 5 + PostgreSQL 16 backend serving the six Risk Management screens (Dashboard, Analysis, Settings, Trade Risk Details, Alerts, Guidelines) plus supporting auth, account ledger, instrument, device, and trade lifecycle endpoints. Validated with Zod 4.',
    },
    servers: [{ url: '/', description: 'Current server' }],
    tags: [
      { name: 'Ops', description: 'Liveness and readiness probes' },
      { name: 'Auth', description: 'Registration, sign-in, rotating refresh tokens, logout, password reset' },
      { name: 'Profile', description: 'Current user profile and IANA timezone' },
      { name: 'Devices', description: 'FCM device token registration' },
      { name: 'Accounts', description: 'Trading accounts and append-only cash ledger' },
      { name: 'Instruments', description: 'System (12 seeded) and custom instruments' },
      { name: 'Trades', description: 'Supporting trade lifecycle (open, amend SL/TP, close)' },
      { name: 'Risk Dashboard', description: 'Module 1 – Risk Dashboard' },
      { name: 'Risk Analysis', description: 'Module 2 – Risk Analysis' },
      { name: 'Risk Settings', description: 'Module 3 – Risk Settings' },
      { name: 'Trade Risk Details', description: 'Module 4 – Trade Risk Details & Position Size Calculator' },
      { name: 'Risk Alerts', description: 'Module 5 – Risk Alerts' },
      { name: 'Risk Guidelines', description: 'Module 6 – Risk Guidelines & Pre-Trade Validation' },
      { name: 'Rules & Settings', description: 'Phase 5 – Centralized Rules & Settings' },
      { name: 'Account Money Risk', description: 'Phase 5 – Personal Account Cashflow & Money Risk' },
      { name: 'Portfolio Money Risk', description: 'Phase 5 – Portfolio Buckets, Exposure & Drift' },
      { name: 'Saved Pairs', description: 'Phase 6 – Custom saved trading pairs' },
      { name: 'Journal OCR', description: 'Phase 6 – Trade screenshots & OCR parsing' },
      { name: 'Journal Analytics', description: 'Phase 6 – Calendar & performance analytics' },
      { name: 'Journal Backup', description: 'Phase 6 – CSV/JSON export, import & restore' },
      { name: 'App Preferences', description: 'Phase 6 – UI theme, currency, timezone & app lock' },
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description: '15-minute HS256 access token returned by /api/v1/auth/login or /refresh.',
        },
      },
      schemas: {
        ErrorEnvelope: {
          type: 'object',
          required: ['error'],
          properties: {
            error: {
              type: 'object',
              required: ['code', 'message', 'requestId'],
              properties: {
                code: {
                  type: 'string',
                  enum: [
                    'VALIDATION_ERROR',
                    'INVALID_RESET_TOKEN',
                    'UNAUTHORIZED',
                    'NOT_FOUND',
                    'CONFLICT',
                    'PAYLOAD_TOO_LARGE',
                    'UNSUPPORTED_MEDIA_TYPE',
                    'RISK_LIMIT_EXCEEDED',
                    'RATE_LIMITED',
                    'INTERNAL_ERROR',
                  ],
                },
                message: { type: 'string' },
                details: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      field: { type: 'string' },
                      message: { type: 'string' },
                    },
                  },
                },
                requestId: { type: 'string' },
              },
            },
          },
        },
        RiskOverview: {
          type: 'object',
          required: ['accountRiskPct', 'openRiskPct', 'availablePct', 'totalEquity', 'currency'],
          properties: {
            accountRiskPct: { type: 'number', example: 3.09 },
            openRiskPct: { type: 'number', example: 3.09 },
            availablePct: { type: 'number', example: 96.91 },
            totalEquity: { type: 'number', example: 1245.5 },
            currency: { type: 'string', example: 'USD' },
          },
        },
        TradeCalculationInput: {
          type: 'object',
          required: ['side', 'entryPrice', 'stopLoss'],
          properties: {
            instrumentId: { type: 'string', format: 'uuid' },
            symbol: { type: 'string', example: 'EURUSD' },
            side: { type: 'string', enum: ['buy', 'sell'] },
            sizingMode: { type: 'string', enum: ['auto', 'manual'] },
            entryPrice: { type: ['number', 'string'], example: '1.0850' },
            stopLoss: { type: ['number', 'string'], example: '1.0820' },
            takeProfit: { type: ['number', 'string', 'null'], example: '1.0910' },
            lots: { type: ['number', 'string'], example: '0.04' },
            riskPct: { type: ['number', 'string'], example: '1.0' },
            quoteToAccountRate: { type: ['number', 'string'], example: '0.0066667' },
          },
        },
        CashflowEntryInput: {
          type: 'object',
          required: ['entry_type', 'category', 'amount', 'entry_date'],
          properties: {
            entry_type: { type: 'string', enum: ['income', 'expense', 'backup_transfer'] },
            category: { type: 'string', enum: ['housing', 'food', 'utilities', 'transport', 'income', 'other'] },
            amount: { type: ['number', 'string'], example: '2500.00' },
            note: { type: ['string', 'null'], maxLength: 500 },
            receipt_ref: { type: ['string', 'null'], maxLength: 255 },
            entry_date: { type: 'string', format: 'date', example: '2027-01-02' },
          },
        },
        PortfolioBucketsInput: {
          type: 'object',
          required: ['buckets'],
          properties: {
            buckets: {
              type: 'array',
              minItems: 1,
              maxItems: 5,
              items: {
                type: 'object',
                required: ['bucket_key', 'label', 'amount', 'target_pct'],
                properties: {
                  bucket_key: { type: 'string', enum: ['growth_index', 'fixed_income', 'liquid_savings', 'backup_vault', 'operating_cash'] },
                  label: { type: 'string', example: 'Growth Index' },
                  amount: { type: ['number', 'string'], example: '350000' },
                  target_pct: { type: ['number', 'string'], example: '35' },
                },
              },
            },
          },
        },
      },
    },
    paths: {
      '/health': {
        get: {
          tags: ['Ops'],
          summary: 'Liveness check',
          responses: { '200': okJson({ type: 'object', properties: { status: { type: 'string', example: 'ok' } } }) },
        },
      },
      '/ready': {
        get: {
          tags: ['Ops'],
          summary: 'Database readiness check',
          responses: {
            '200': okJson({ type: 'object', properties: { status: { type: 'string', example: 'ready' } } }),
            '503': okJson({ type: 'object', properties: { status: { type: 'string', example: 'not_ready' } } }, 'Not Ready'),
          },
        },
      },
      '/api/v1/auth/register': {
        post: {
          tags: ['Auth'],
          summary: 'Register a new user',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['email', 'password'],
                  properties: {
                    email: { type: 'string', format: 'email' },
                    password: { type: 'string', minLength: 10, maxLength: 128 },
                    displayName: { type: 'string', maxLength: 100 },
                    timezone: { type: 'string', example: 'Asia/Kolkata' },
                  },
                },
              },
            },
          },
          responses: {
            '201': okJson({ type: 'object' }, 'Created'),
            '400': errorResponse('Validation error'),
            '409': errorResponse('Email already registered'),
            '429': errorResponse('Rate limited'),
          },
        },
      },
      '/api/v1/auth/login': {
        post: {
          tags: ['Auth'],
          summary: 'Sign in with email and password',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['email', 'password'],
                  properties: {
                    email: { type: 'string', format: 'email' },
                    password: { type: 'string' },
                  },
                },
              },
            },
          },
          responses: {
            '200': okJson({ type: 'object' }),
            '401': errorResponse('Invalid credentials or account locked'),
            '429': errorResponse('Rate limited'),
          },
        },
      },
      '/api/v1/auth/refresh': {
        post: {
          tags: ['Auth'],
          summary: 'Rotate refresh token (reuse revokes the entire token family)',
          responses: { '200': okJson({ type: 'object' }), '401': errorResponse('Invalid, expired, or revoked token') },
        },
      },
      '/api/v1/auth/logout': {
        post: {
          tags: ['Auth'],
          summary: 'Revoke refresh token family',
          responses: { '204': { description: 'Signed out' } },
        },
      },
      '/api/v1/auth/password/forgot': {
        post: {
          tags: ['Auth'],
          summary: 'Request password reset email (uniform 202 response)',
          responses: { '202': okJson({ type: 'object' }, 'Accepted'), '429': errorResponse('Rate limited') },
        },
      },
      '/api/v1/auth/password/reset': {
        post: {
          tags: ['Auth'],
          summary: 'Reset password using single-use token',
          responses: {
            '200': okJson({ type: 'object' }),
            '400': errorResponse('Invalid token or password policy failure'),
            '429': errorResponse('Rate limited'),
          },
        },
      },
      '/api/v1/me': {
        get: {
          tags: ['Profile'],
          security: bearerAuth,
          summary: 'Get authenticated user profile',
          responses: { '200': okJson({ type: 'object' }), '401': errorResponse('Unauthorized') },
        },
        patch: {
          tags: ['Profile'],
          security: bearerAuth,
          summary: 'Update displayName or IANA timezone',
          responses: { '200': okJson({ type: 'object' }), '400': errorResponse('Validation error'), '401': errorResponse('Unauthorized') },
        },
      },
      '/api/v1/devices': {
        put: {
          tags: ['Devices'],
          security: bearerAuth,
          summary: 'Register or reassign an FCM device token',
          responses: { '200': okJson({ type: 'object' }), '401': errorResponse('Unauthorized') },
        },
      },
      '/api/v1/devices/{token}': {
        delete: {
          tags: ['Devices'],
          security: bearerAuth,
          summary: 'Remove an FCM device token',
          parameters: [{ name: 'token', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '204': { description: 'Deleted' }, '404': errorResponse('Not found') },
        },
      },
      '/api/v1/accounts': {
        get: {
          tags: ['Accounts'],
          security: bearerAuth,
          summary: 'List active trading accounts with live equity',
          responses: { '200': okJson({ type: 'object' }), '401': errorResponse('Unauthorized') },
        },
        post: {
          tags: ['Accounts'],
          security: bearerAuth,
          summary: 'Create trading account (auto-creates default risk settings)',
          responses: { '201': okJson({ type: 'object' }, 'Created'), '400': errorResponse('Validation error'), '409': errorResponse('Conflict') },
        },
      },
      '/api/v1/accounts/{id}': {
        get: {
          tags: ['Accounts'],
          security: bearerAuth,
          summary: 'Get trading account detail',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
          responses: { '200': okJson({ type: 'object' }), '404': errorResponse('Not found') },
        },
        patch: {
          tags: ['Accounts'],
          security: bearerAuth,
          summary: 'Update account name, default flag, or archived status',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
          responses: { '200': okJson({ type: 'object' }), '404': errorResponse('Not found') },
        },
      },
      '/api/v1/accounts/{id}/transactions': {
        get: {
          tags: ['Accounts'],
          security: bearerAuth,
          summary: 'List cursor-paginated cash ledger transactions',
          parameters: [
            { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
            { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
            { name: 'cursor', in: 'query', schema: { type: 'string' } },
          ],
          responses: { '200': okJson({ type: 'object' }), '404': errorResponse('Not found') },
        },
        post: {
          tags: ['Accounts'],
          security: bearerAuth,
          summary: 'Record deposit, withdrawal, or adjustment and re-evaluate alerts',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
          responses: { '201': okJson({ type: 'object' }, 'Created'), '400': errorResponse('Validation error'), '404': errorResponse('Not found') },
        },
      },
      '/api/v1/instruments': {
        get: {
          tags: ['Instruments'],
          security: bearerAuth,
          summary: 'List system and custom instruments',
          responses: { '200': okJson({ type: 'object' }) },
        },
        post: {
          tags: ['Instruments'],
          security: bearerAuth,
          summary: 'Create a custom instrument',
          responses: { '201': okJson({ type: 'object' }, 'Created'), '409': errorResponse('Symbol conflict') },
        },
      },
      '/api/v1/accounts/{id}/trades': {
        post: {
          tags: ['Trades'],
          security: bearerAuth,
          summary: 'Open a trade (auto or manual sizing, hard Max Risk Limit cap)',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
          requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/TradeCalculationInput' } } } },
          responses: {
            '201': okJson({ type: 'object' }, 'Created'),
            '400': errorResponse('Validation error'),
            '404': errorResponse('Not found'),
            '422': errorResponse('Risk limit exceeded'),
          },
        },
        get: {
          tags: ['Trades'],
          security: bearerAuth,
          summary: 'List cursor-paginated trades',
          parameters: [
            { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
            { name: 'status', in: 'query', schema: { type: 'string', enum: ['open', 'closed'] } },
            { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
            { name: 'cursor', in: 'query', schema: { type: 'string' } },
          ],
          responses: { '200': okJson({ type: 'object' }), '404': errorResponse('Not found') },
        },
      },
      '/api/v1/accounts/{id}/trades/{tradeId}': {
        get: {
          tags: ['Trades'],
          security: bearerAuth,
          summary: 'Get trade detail',
          parameters: [
            { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
            { name: 'tradeId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
          ],
          responses: { '200': okJson({ type: 'object' }), '404': errorResponse('Not found') },
        },
        patch: {
          tags: ['Trades'],
          security: bearerAuth,
          summary: 'Amend stop-loss, take-profit, or notes on an open trade',
          parameters: [
            { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
            { name: 'tradeId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
          ],
          responses: {
            '200': okJson({ type: 'object' }),
            '404': errorResponse('Not found'),
            '409': errorResponse('Trade already closed'),
            '422': errorResponse('Risk limit exceeded'),
          },
        },
      },
      '/api/v1/accounts/{id}/trades/{tradeId}/close': {
        post: {
          tags: ['Trades'],
          security: bearerAuth,
          summary: 'Close an open trade with exit price and realized P&L',
          parameters: [
            { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
            { name: 'tradeId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
          ],
          responses: { '200': okJson({ type: 'object' }), '404': errorResponse('Not found'), '409': errorResponse('Trade already closed') },
        },
      },
      '/api/v1/accounts/{id}/risk/dashboard': {
        get: {
          tags: ['Risk Dashboard'],
          security: bearerAuth,
          summary: 'Module 1 – Risk Dashboard payload',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
          responses: { '200': okJson({ type: 'object' }), '404': errorResponse('Not found') },
        },
      },
      '/api/v1/accounts/{id}/risk/analysis': {
        get: {
          tags: ['Risk Analysis'],
          security: bearerAuth,
          summary: 'Module 2 – Risk Analysis metrics and 30-trade trend',
          parameters: [
            { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
            { name: 'window', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 200, default: 30 } },
          ],
          responses: { '200': okJson({ type: 'object' }), '404': errorResponse('Not found') },
        },
      },
      '/api/v1/accounts/{id}/risk/settings': {
        get: {
          tags: ['Risk Settings'],
          security: bearerAuth,
          summary: 'Module 3 – Get configured risk limits and sizing mode',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
          responses: { '200': okJson({ type: 'object' }), '404': errorResponse('Not found') },
        },
        patch: {
          tags: ['Risk Settings'],
          security: bearerAuth,
          summary: 'Module 3 – Update risk limits (10/10/20/50/100) and re-evaluate alerts',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
          responses: { '200': okJson({ type: 'object' }), '400': errorResponse('Validation error'), '404': errorResponse('Not found') },
        },
      },
      '/api/v1/accounts/{id}/risk/trades': {
        get: {
          tags: ['Trade Risk Details'],
          security: bearerAuth,
          summary: 'Module 4 – Risk overview, instrument breakdown, and open trades',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
          responses: { '200': okJson({ type: 'object' }), '404': errorResponse('Not found') },
        },
      },
      '/api/v1/accounts/{id}/risk/trades/{tradeId}': {
        get: {
          tags: ['Trade Risk Details'],
          security: bearerAuth,
          summary: 'Module 4 – Single open trade risk detail',
          parameters: [
            { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
            { name: 'tradeId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
          ],
          responses: { '200': okJson({ type: 'object' }), '404': errorResponse('Not found') },
        },
      },
      '/api/v1/accounts/{id}/risk/position-size': {
        post: {
          tags: ['Trade Risk Details'],
          security: bearerAuth,
          summary: 'Module 4 – Non-persisted position size calculator',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
          requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/TradeCalculationInput' } } } },
          responses: { '200': okJson({ type: 'object' }), '400': errorResponse('Validation error'), '422': errorResponse('Risk limit exceeded') },
        },
      },
      '/api/v1/accounts/{id}/risk/alerts': {
        get: {
          tags: ['Risk Alerts'],
          security: bearerAuth,
          summary: 'Module 5 – Filterable, cursor-paginated alerts and unreadCount',
          parameters: [
            { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
            { name: 'status', in: 'query', schema: { type: 'string', enum: ['new', 'read', 'dismissed', 'resolved'] } },
            { name: 'type', in: 'query', schema: { type: 'string', enum: ['DAILY_LOSS', 'MAX_DRAWDOWN', 'TRADE_RISK', 'RR_BELOW_TARGET'] } },
            { name: 'severity', in: 'query', schema: { type: 'string', enum: ['warning', 'critical'] } },
            { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
            { name: 'cursor', in: 'query', schema: { type: 'string' } },
          ],
          responses: { '200': okJson({ type: 'object' }), '404': errorResponse('Not found') },
        },
      },
      '/api/v1/accounts/{id}/risk/alerts/unread-count': {
        get: {
          tags: ['Risk Alerts'],
          security: bearerAuth,
          summary: 'Module 5 – Count of unread (new) alerts',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
          responses: { '200': okJson({ type: 'object', properties: { unreadCount: { type: 'integer' } } }) },
        },
      },
      '/api/v1/accounts/{id}/risk/alerts/{alertId}/read': {
        post: {
          tags: ['Risk Alerts'],
          security: bearerAuth,
          summary: 'Module 5 – Mark alert as read',
          parameters: [
            { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
            { name: 'alertId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
          ],
          responses: { '200': okJson({ type: 'object' }), '404': errorResponse('Not found or resolved') },
        },
      },
      '/api/v1/accounts/{id}/risk/alerts/{alertId}/dismiss': {
        post: {
          tags: ['Risk Alerts'],
          security: bearerAuth,
          summary: 'Module 5 – Dismiss alert',
          parameters: [
            { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
            { name: 'alertId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
          ],
          responses: { '200': okJson({ type: 'object' }), '404': errorResponse('Not found or resolved') },
        },
      },
      '/api/v1/accounts/{id}/risk/alerts/read-all': {
        post: {
          tags: ['Risk Alerts'],
          security: bearerAuth,
          summary: 'Module 5 – Mark all unread alerts as read',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
          responses: { '200': okJson({ type: 'object', properties: { markedRead: { type: 'integer' } } }) },
        },
      },
      '/api/v1/accounts/{id}/risk/guidelines': {
        get: {
          tags: ['Risk Guidelines'],
          security: bearerAuth,
          summary: 'Module 6 – Four fixed guidelines with live account settings',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
          responses: { '200': okJson({ type: 'object' }), '404': errorResponse('Not found') },
        },
      },
      '/api/v1/accounts/{id}/risk/validate-trade': {
        post: {
          tags: ['Risk Guidelines'],
          security: bearerAuth,
          summary: 'Module 6 – Pre-trade validation verdict (ok / warning / blocked)',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
          requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/TradeCalculationInput' } } } },
          responses: { '200': okJson({ type: 'object' }), '400': errorResponse('Validation error'), '404': errorResponse('Not found') },
        },
      },
      '/api/v1/rules-settings': {
        get: {
          tags: ['Rules & Settings'],
          security: bearerAuth,
          summary: 'Get centralized rules & settings with live rule status and KPIs',
          responses: { '200': okJson({ type: 'object' }), '401': errorResponse('Unauthorized') },
        },
        patch: {
          tags: ['Rules & Settings'],
          security: bearerAuth,
          summary: 'Update centralized rules & settings (partial Zod strict patch)',
          responses: { '200': okJson({ type: 'object' }), '400': errorResponse('Validation error'), '401': errorResponse('Unauthorized') },
        },
      },
      '/api/v1/rules-settings/reset': {
        post: {
          tags: ['Rules & Settings'],
          security: bearerAuth,
          summary: 'Reset centralized rules & settings to defaults',
          responses: { '200': okJson({ type: 'object' }), '401': errorResponse('Unauthorized') },
        },
      },
      '/api/v1/account-money-risk/dashboard': {
        get: {
          tags: ['Account Money Risk'],
          security: bearerAuth,
          summary: 'Account money risk dashboard (balance, backup fund, risk index, checks)',
          responses: { '200': okJson({ type: 'object' }), '401': errorResponse('Unauthorized') },
        },
      },
      '/api/v1/account-money-risk/analysis': {
        get: {
          tags: ['Account Money Risk'],
          security: bearerAuth,
          summary: 'Account money risk analysis (spending trends, cashflow, emergency gap, scores)',
          parameters: [{ name: 'months', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 24, default: 6 } }],
          responses: { '200': okJson({ type: 'object' }), '401': errorResponse('Unauthorized') },
        },
      },
      '/api/v1/account-money-risk/entries': {
        get: {
          tags: ['Account Money Risk'],
          security: bearerAuth,
          summary: 'List cashflow entries',
          parameters: [
            { name: 'entry_type', in: 'query', schema: { type: 'string', enum: ['income', 'expense', 'backup_transfer'] } },
            { name: 'category', in: 'query', schema: { type: 'string', enum: ['housing', 'food', 'utilities', 'transport', 'income', 'other'] } },
            { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 200, default: 50 } },
          ],
          responses: { '200': okJson({ type: 'object' }), '401': errorResponse('Unauthorized') },
        },
        post: {
          tags: ['Account Money Risk'],
          security: bearerAuth,
          summary: 'Create cashflow entry (returns receipt_warning when receipt_required_above exceeded)',
          requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/CashflowEntryInput' } } } },
          responses: { '201': okJson({ type: 'object' }, 'Created'), '400': errorResponse('Validation error'), '401': errorResponse('Unauthorized') },
        },
      },
      '/api/v1/account-money-risk/entries/{id}': {
        delete: {
          tags: ['Account Money Risk'],
          security: bearerAuth,
          summary: 'Delete a cashflow entry',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
          responses: { '204': { description: 'Deleted' }, '404': errorResponse('Not found') },
        },
      },
      '/api/v1/portfolio-money-risk/dashboard': {
        get: {
          tags: ['Portfolio Money Risk'],
          security: bearerAuth,
          summary: 'Portfolio money risk dashboard (total fund, risk index, buckets, health checks)',
          responses: { '200': okJson({ type: 'object' }), '401': errorResponse('Unauthorized') },
        },
      },
      '/api/v1/portfolio-money-risk/analysis': {
        get: {
          tags: ['Portfolio Money Risk'],
          security: bearerAuth,
          summary: 'Portfolio money risk analysis (allocation, exposure meter, expense distribution, drift table)',
          responses: { '200': okJson({ type: 'object' }), '401': errorResponse('Unauthorized') },
        },
      },
      '/api/v1/portfolio-money-risk/buckets': {
        put: {
          tags: ['Portfolio Money Risk'],
          security: bearerAuth,
          summary: 'Atomically upsert portfolio buckets',
          requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/PortfolioBucketsInput' } } } },
          responses: { '200': okJson({ type: 'object' }), '400': errorResponse('Validation error'), '401': errorResponse('Unauthorized') },
        },
      },
      '/api/v1/instruments/saved': {
        get: { tags: ['Saved Pairs'], security: bearerAuth, summary: 'List user saved pairs (seeds default Forex pairs on first access)', responses: { '200': okJson({ type: 'object' }) } },
        post: { tags: ['Saved Pairs'], security: bearerAuth, summary: 'Normalize, classify & save a pair idempotently', responses: { '201': okJson({ type: 'object' }, 'Created') } },
      },
      '/api/v1/instruments/saved/{id}': {
        delete: { tags: ['Saved Pairs'], security: bearerAuth, summary: 'Delete saved pair', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '204': { description: 'Deleted' } } },
      },
      '/api/v1/trades/{tradeId}/screenshot': {
        post: { tags: ['Journal OCR'], security: bearerAuth, summary: 'Attach image screenshot to trade (max 5 MiB)', parameters: [{ name: 'tradeId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '201': okJson({ type: 'object' }, 'Created') } },
        get: { tags: ['Journal OCR'], security: bearerAuth, summary: 'Get attached trade screenshot', parameters: [{ name: 'tradeId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '200': okJson({ type: 'object' }) } },
        delete: { tags: ['Journal OCR'], security: bearerAuth, summary: 'Remove attached trade screenshot', parameters: [{ name: 'tradeId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '204': { description: 'Deleted' } } },
      },
      '/api/v1/journal/ocr-parse': {
        post: { tags: ['Journal OCR'], security: bearerAuth, summary: 'Parse TradingView axis boxes or MT4/MT5 ticket text into trade fields', responses: { '200': okJson({ type: 'object' }) } },
      },
      '/api/v1/journal/calendar': {
        get: { tags: ['Journal Analytics'], security: bearerAuth, summary: 'Monthly daily-aggregated P&L calendar', parameters: [{ name: 'year', in: 'query', required: true, schema: { type: 'integer' } }, { name: 'month', in: 'query', required: true, schema: { type: 'integer', minimum: 1, maximum: 12 } }], responses: { '200': okJson({ type: 'object' }) } },
      },
      '/api/v1/journal/performance': {
        get: { tags: ['Journal Analytics'], security: bearerAuth, summary: 'Period performance analytics (daily/weekly/monthly/yearly)', parameters: [{ name: 'period', in: 'query', schema: { type: 'string', enum: ['daily', 'weekly', 'monthly', 'yearly'], default: 'monthly' } }], responses: { '200': okJson({ type: 'object' }) } },
      },
      '/api/v1/journal/export': {
        get: { tags: ['Journal Backup'], security: bearerAuth, summary: 'Export trades (CSV or JSON full backup)', parameters: [{ name: 'format', in: 'query', schema: { type: 'string', enum: ['csv', 'json'], default: 'json' } }], responses: { '200': okJson({ type: 'object' }) } },
      },
      '/api/v1/journal/import': {
        post: { tags: ['Journal Backup'], security: bearerAuth, summary: 'Atomically import CSV trades', responses: { '201': okJson({ type: 'object' }, 'Created') } },
      },
      '/api/v1/journal/restore': {
        post: { tags: ['Journal Backup'], security: bearerAuth, summary: 'Restore JSON backup for authenticated user', responses: { '200': okJson({ type: 'object' }) } },
      },
      '/api/v1/settings/preferences': {
        get: { tags: ['App Preferences'], security: bearerAuth, summary: 'Get UI app preferences', responses: { '200': okJson({ type: 'object' }) } },
        patch: { tags: ['App Preferences'], security: bearerAuth, summary: 'Update accent_theme, display_currency, timezone, or app_lock_enabled', responses: { '200': okJson({ type: 'object' }) } },
      },
    },
  };
}
