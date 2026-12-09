import { createClient } from '@supabase/supabase-js';
import { env } from './env';

/**
 * Browser Supabase client, used ONLY for Auth (sign-in, sign-up, password
 * reset) and for uploading inspection photos to signed URLs the API hands out.
 * All data access goes through the API, which applies RLS and audit rules.
 */
export const supabase = createClient(env.supabaseUrl, env.supabaseAnonKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});
