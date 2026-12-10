/**
 * Application error with a stable machine-readable code. Every error response
 * has the shape: { error: { code, message, details?, requestId } }.
 */
export type ErrorCode =
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'VALIDATION_FAILED'
  | 'CONFLICT'
  | 'INVALID_STATE'
  | 'RATE_LIMITED'
  | 'PAYLOAD_TOO_LARGE'
  | 'UPSTREAM_UNAVAILABLE'
  | 'INTERNAL';

const STATUS: Record<ErrorCode, number> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  VALIDATION_FAILED: 400,
  CONFLICT: 409,
  INVALID_STATE: 409,
  RATE_LIMITED: 429,
  PAYLOAD_TOO_LARGE: 413,
  UPSTREAM_UNAVAILABLE: 503,
  INTERNAL: 500,
};

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly details: unknown;

  constructor(code: ErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.status = STATUS[code];
    this.details = details;
  }
}

export const unauthenticated = (msg = 'Authentication required') => new AppError('UNAUTHENTICATED', msg);
export const forbidden = (msg = 'You do not have permission to perform this action') => new AppError('FORBIDDEN', msg);
export const notFound = (msg = 'Resource not found') => new AppError('NOT_FOUND', msg);

/** Shape of an error returned by supabase-js / PostgREST. */
export type PostgrestLikeError = { code?: string; message?: string; details?: string | null; hint?: string | null };

/**
 * Maps database errors (including the MVxxx codes raised by the workflow
 * functions in supabase/migrations) onto API errors. Messages from MVxxx
 * codes are written for end users; other database messages are not exposed.
 */
export function fromDatabaseError(err: PostgrestLikeError): AppError {
  const message = err.message ?? 'Database error';
  switch (err.code) {
    case 'MV001':
      return new AppError('FORBIDDEN', message);
    case 'MV002':
      return new AppError('INVALID_STATE', message);
    case 'MV003':
      return new AppError('VALIDATION_FAILED', message);
    case 'MV004':
      return new AppError('NOT_FOUND', message);
    case 'MV005':
      return new AppError('CONFLICT', message);
    case '23505':
      return new AppError('CONFLICT', 'A record with these details already exists');
    case '23503':
      return new AppError('VALIDATION_FAILED', 'A referenced record does not exist');
    case '23514':
    case '23502':
    case '22P02':
    case '22007':
      return new AppError('VALIDATION_FAILED', 'The submitted data is invalid');
    case '42501':
      return new AppError('FORBIDDEN', 'Operation not permitted');
    default: {
      // The original database error is kept for the server log only; the
      // client still gets a generic message.
      const e = new AppError('INTERNAL', 'Unexpected database error', undefined);
      (e as Error & { cause?: unknown }).cause = { code: err.code, message: err.message, details: err.details, hint: err.hint };
      return e;
    }
  }
}
