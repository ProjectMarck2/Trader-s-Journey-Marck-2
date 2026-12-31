import type { FastifyError, FastifyInstance } from 'fastify';
import { AppError, RateLimitedError } from '../common/errors';

interface Envelope {
  error: { code: string; message: string; details?: unknown; requestId: string };
}

function envelope(code: string, message: string, requestId: string, details?: unknown): Envelope {
  return { error: { code, message, ...(details ? { details } : {}), requestId } };
}

/** Every error leaves the API in the same JSON envelope. Internal details are never exposed. */
export function registerErrorHandling(app: FastifyInstance): void {
  app.setNotFoundHandler((request, reply) =>
    reply.status(404).send(envelope('NOT_FOUND', 'Route not found', request.id)),
  );

  app.setErrorHandler((error: FastifyError | AppError, request, reply) => {
    if (error instanceof AppError) {
      if (error instanceof RateLimitedError && error.retryAfterSeconds) {
        reply.header('retry-after', String(error.retryAfterSeconds));
      }
      return reply.status(error.statusCode).send(envelope(error.code, error.message, request.id, error.details));
    }

    const status = (error as FastifyError).statusCode;
    if (status && status >= 400 && status < 500) {
      const code = status === 413 ? 'PAYLOAD_TOO_LARGE' : status === 415 ? 'UNSUPPORTED_MEDIA_TYPE' : 'VALIDATION_ERROR';
      return reply.status(status).send(envelope(code, 'The request could not be processed', request.id));
    }

    request.log.error({ err: error }, 'unhandled error');
    return reply.status(500).send(envelope('INTERNAL_ERROR', 'Internal server error', request.id));
  });
}
