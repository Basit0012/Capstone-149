import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

/**
 * Environment configuration. Validated once at startup; the process exits
 * with a readable message if anything required is missing or unsafe.
 * There are deliberately NO fallback secrets.
 */

const hmacKeysSchema = z
  .string()
  .transform((raw, ctx) => {
    try {
      return JSON.parse(raw) as unknown;
    } catch {
      ctx.addIssue({ code: 'custom', message: 'must be a JSON object like {"k1":"<secret>"}' });
      return z.NEVER;
    }
  })
  .pipe(
    z.record(
      z.string().regex(/^[A-Za-z0-9_-]{1,32}$/, 'key id must be 1-32 chars [A-Za-z0-9_-]'),
      z.string().min(32, 'each HMAC secret must be at least 32 characters')
    )
  )
  .refine((keys) => Object.keys(keys).length > 0, 'at least one HMAC key is required');

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    SUPABASE_URL: z.url(),
    SUPABASE_SERVICE_ROLE_KEY: z.string().min(20),
    SUPABASE_ANON_KEY: z.string().min(20),
    CLIENT_ORIGINS: z
      .string()
      .default('http://localhost:5173')
      .transform((v) => v.split(',').map((s) => s.trim()).filter(Boolean))
      .pipe(z.array(z.url()).min(1)),
    PUBLIC_VERIFY_BASE_URL: z.url().default('http://localhost:5173'),
    HMAC_ACTIVE_KEY_ID: z.string().min(1),
    HMAC_KEYS_JSON: hmacKeysSchema,
    TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
    CERTIFICATE_VALIDITY_MONTHS: z.coerce.number().int().min(1).max(60).default(12),
    JOBS_ENABLED: z.enum(['true', 'false']).optional(),
    JOB_DAILY_TIME_IST: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'use HH:MM (24-hour, India Standard Time)')
      .default('06:00'),
    CHATBOT_LLM: z.enum(['off', 'anthropic']).default('off'),
    ANTHROPIC_API_KEY: z.string().min(20).optional(),
    CHATBOT_LLM_MODEL: z.string().regex(/^[a-z0-9.-]{3,64}$/, 'not a model id').default('claude-opus-5-5'),
  })
  .refine((e) => e.CHATBOT_LLM !== 'anthropic' || !!e.ANTHROPIC_API_KEY, {
    message: 'ANTHROPIC_API_KEY is required when CHATBOT_LLM=anthropic',
    path: ['ANTHROPIC_API_KEY'],
  })
  .refine((e) => e.HMAC_ACTIVE_KEY_ID in e.HMAC_KEYS_JSON, {
    message: 'HMAC_ACTIVE_KEY_ID must be one of the ids in HMAC_KEYS_JSON',
    path: ['HMAC_ACTIVE_KEY_ID'],
  });

export type AppConfig = {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  logLevel: string;
  supabaseUrl: string;
  supabaseServiceRoleKey: string;
  /** Public (anon/publishable) key, used with the caller's token for RLS-scoped reads. */
  supabaseAnonKey: string;
  clientOrigins: string[];
  publicVerifyBaseUrl: string;
  hmacActiveKeyId: string;
  hmacKeys: Record<string, string>;
  trustProxy: number;
  /** Certificate validity; expiry = issue date + N months - 1 day. */
  certificateValidityMonths: number;
  /** Run scheduled jobs inside this API process (default: on, except in tests). */
  jobsEnabled: boolean;
  /** Daily job time, HH:MM in India Standard Time. */
  jobDailyTimeIst: string;
  /** Optional LLM wording for chatbot answers (FAQ snippets only, never user data). */
  chatbotLlm: { provider: 'anthropic'; apiKey: string; model: string } | null;
};

/**
 * HMAC_SECRET is a shorthand for hosts that can generate one random value but
 * not a JSON document (for example Render's generateValue): it becomes the
 * secret for HMAC_ACTIVE_KEY_ID. HMAC_KEYS_JSON wins when both are set, and is
 * still the way to keep old key ids for rotation.
 */
function withHmacShorthand(source: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const secret = source.HMAC_SECRET;
  const keyId = source.HMAC_ACTIVE_KEY_ID;
  if (source.HMAC_KEYS_JSON || !secret || !keyId) return source;
  return { ...source, HMAC_KEYS_JSON: JSON.stringify({ [keyId]: secret }) };
}

export function parseConfig(source: NodeJS.ProcessEnv): AppConfig {
  const result = envSchema.safeParse(withHmacShorthand(source));
  if (!result.success) {
    const lines = result.error.issues.map((i) => `  - ${i.path.join('.') || 'env'}: ${i.message}`);
    throw new Error(`Invalid server configuration:\n${lines.join('\n')}\nSee backend/.env.example.`);
  }
  const e = result.data;
  return {
    nodeEnv: e.NODE_ENV,
    port: e.PORT,
    logLevel: e.LOG_LEVEL,
    supabaseUrl: e.SUPABASE_URL,
    supabaseServiceRoleKey: e.SUPABASE_SERVICE_ROLE_KEY,
    supabaseAnonKey: e.SUPABASE_ANON_KEY,
    clientOrigins: e.CLIENT_ORIGINS,
    publicVerifyBaseUrl: e.PUBLIC_VERIFY_BASE_URL.replace(/\/+$/, ''),
    hmacActiveKeyId: e.HMAC_ACTIVE_KEY_ID,
    hmacKeys: e.HMAC_KEYS_JSON,
    trustProxy: e.TRUST_PROXY,
    certificateValidityMonths: e.CERTIFICATE_VALIDITY_MONTHS,
    jobsEnabled: e.JOBS_ENABLED ? e.JOBS_ENABLED === 'true' : e.NODE_ENV !== 'test',
    jobDailyTimeIst: e.JOB_DAILY_TIME_IST,
    chatbotLlm:
      e.CHATBOT_LLM === 'anthropic' && e.ANTHROPIC_API_KEY
        ? { provider: 'anthropic', apiKey: e.ANTHROPIC_API_KEY, model: e.CHATBOT_LLM_MODEL }
        : null,
  };
}

/** Loads backend/.env (if present) into process.env without overriding real env vars. */
export function loadDotEnv(dir = process.cwd()): void {
  const file = path.join(dir, '.env');
  if (fs.existsSync(file)) {
    process.loadEnvFile(file);
  }
}
