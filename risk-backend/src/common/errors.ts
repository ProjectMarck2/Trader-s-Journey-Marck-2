export interface ErrorDetail {
  field?: string;
  message: string;
}

/** Base class for errors that are safe to show to API clients. */
export class AppError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
    readonly details?: ErrorDetail[],
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class ValidationError extends AppError {
  constructor(details: ErrorDetail[], message = 'Request validation failed') {
    super(400, 'VALIDATION_ERROR', message, details);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Authentication required') {
    super(401, 'UNAUTHORIZED', message);
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Resource not found') {
    super(404, 'NOT_FOUND', message);
  }
}

export class ConflictError extends AppError {
  constructor(message = 'Resource conflict', details?: ErrorDetail[]) {
    super(409, 'CONFLICT', message, details);
  }
}

export class RiskLimitExceededError extends AppError {
  constructor(message: string, details?: ErrorDetail[]) {
    super(422, 'RISK_LIMIT_EXCEEDED', message, details);
  }
}

/**
 * One generic error for every reason a reset token can be unusable
 * (malformed, unknown, expired, already used) so callers learn nothing.
 */
export class InvalidResetTokenError extends AppError {
  constructor() {
    super(400, 'INVALID_RESET_TOKEN', 'This password reset link is invalid or has expired.');
  }
}

export class RateLimitedError extends AppError {
  constructor(readonly retryAfterSeconds?: number) {
    super(429, 'RATE_LIMITED', 'Too many requests. Please try again later.');
  }
}
