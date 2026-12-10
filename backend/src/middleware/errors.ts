import type { ErrorRequestHandler, RequestHandler } from 'express';
import { AppError } from '../lib/errors.js';
import type { Logger } from '../lib/logger.js';

export const notFoundHandler: RequestHandler = (req) => {
  throw new AppError('NOT_FOUND', `No route for ${req.method} ${req.baseUrl}${req.path}`);
};

/** Converts every error into { error: { code, message, details?, requestId } }. */
export function errorHandler(logger: Logger): ErrorRequestHandler {
  return (err, req, res, _next) => {
    let appError: AppError;
    if (err instanceof AppError) {
      appError = err;
    } else if (err?.type === 'entity.too.large') {
      appError = new AppError('PAYLOAD_TOO_LARGE', 'Request body is too large');
    } else if (err?.type === 'entity.parse.failed') {
      appError = new AppError('VALIDATION_FAILED', 'Request body is not valid JSON');
    } else {
      appError = new AppError('INTERNAL', 'Something went wrong. Please try again.');
    }

    if (appError.status >= 500) {
      logger.error(
        {
          requestId: req.requestId,
          err: err instanceof Error ? { name: err.name, message: err.message, stack: err.stack } : err,
          dbError: err instanceof Error ? (err as Error & { cause?: unknown }).cause : undefined,
        },
        'request failed'
      );
    }

    if (res.headersSent) return;
    res.status(appError.status).json({
      error: {
        code: appError.code,
        message: appError.message,
        ...(appError.details !== undefined ? { details: appError.details } : {}),
        requestId: req.requestId,
      },
    });
  };
}
