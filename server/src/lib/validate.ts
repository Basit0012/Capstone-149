import type { Request } from 'express';
import { z } from 'zod';
import { AppError, unauthenticated } from './errors.js';
import type { AuthContext, RequestViewer } from '../types/domain.js';

/**
 * Parses untrusted input with a Zod schema. On failure throws a 400 with
 * field-level details: [{ path: 'fullName', message: '...' }].
 */
export function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new AppError(
      'VALIDATION_FAILED',
      'Some fields are missing or invalid',
      result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }))
    );
  }
  return result.data;
}

/** Returns the verified identity or throws 401 (for use inside handlers). */
export function authOf(req: Request): AuthContext {
  if (!req.auth) throw unauthenticated();
  return req.auth;
}

/** Identity + access token for repository calls that read through RLS. */
export function viewerOf(req: Request): RequestViewer {
  if (!req.auth || !req.accessToken) throw unauthenticated();
  return { ...req.auth, accessToken: req.accessToken };
}

export const uuidParam = z.object({ id: z.uuid('Invalid identifier') });

export const paginationQuery = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

/** Trimmed single-line text with a maximum length. */
export const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Must be at most ${max} characters`)
    .refine((s) => !/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(s), 'Contains invalid characters');
