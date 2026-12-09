import { ipKeyGenerator, rateLimit, type Options } from 'express-rate-limit';
import { AppError } from '../lib/errors.js';

function limiter(windowMs: number, limit: number, message: string, keyByUser = false) {
  const options: Partial<Options> = {
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) => next(new AppError('RATE_LIMITED', message)),
  };
  if (keyByUser) {
    // Authenticated limits are per user so shared office IPs are not penalised.
    options.keyGenerator = (req) => req.auth?.userId ?? ipKeyGenerator(req.ip ?? 'unknown');
  }
  return rateLimit(options);
}

export const rateLimiters = {
  /** Baseline for all API traffic, per IP. */
  api: () => limiter(15 * 60_000, 600, 'Too many requests. Please slow down.'),
  /** Admin user provisioning, per admin user (applied after authenticate). */
  userAdmin: () => limiter(60 * 60_000, 30, 'Too many user changes in a short time. Try again later.', true),
  /** Public certificate verification, per IP: generous for real use, slows enumeration. */
  publicVerify: () => limiter(60_000, 30, 'Too many verification requests. Try again in a minute.'),
  /** Signed upload URLs, per officer (applied after authenticate). */
  uploads: () => limiter(60 * 60_000, 120, 'Too many uploads in a short time. Try again later.', true),
  /** Chatbot questions, per user when signed in, else per IP (bounds any LLM spend). */
  chatbot: () => limiter(60_000, 20, 'Too many questions in a short time. Try again in a minute.', true),
  /** Chatbot ratings, per user when signed in, else per IP. */
  chatbotFeedback: () => limiter(60 * 60_000, 30, 'Too much feedback in a short time. Try again later.', true),
};
