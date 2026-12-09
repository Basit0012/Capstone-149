import { pino, type Logger } from 'pino';

/**
 * Structured JSON logger. Secrets and personal data are redacted by path;
 * never log request bodies of auth, inspection or certificate endpoints.
 */
export function createLogger(level: string): Logger {
  return pino({
    level,
    base: { service: 'metriverify-api' },
    redact: {
      paths: [
        'req.headers.authorization',
        'req.headers.cookie',
        'headers.authorization',
        '*.password',
        '*.access_token',
        '*.refresh_token',
        '*.signature',
        '*.serviceRoleKey',
        '*.hmacKeys',
      ],
      censor: '[redacted]',
    },
  });
}

export type { Logger };
