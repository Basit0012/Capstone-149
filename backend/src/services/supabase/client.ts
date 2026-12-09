import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { AppConfig } from '../../config/env.js';

/**
 * Server-only Supabase client using the service-role (secret) key.
 * It bypasses RLS, so every query made with it must be scoped by the
 * service/route code. This client must never be exposed to the browser.
 */
export function createServiceClient(config: AppConfig): SupabaseClient {
  return createClient(config.supabaseUrl, config.supabaseServiceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { 'x-client-info': 'metriverify-api' } },
  });
}

/**
 * Client that acts AS the caller: public key + the caller's access token.
 * Every query made with it is filtered by the RLS policies in
 * supabase/migrations, so a bug in API filtering cannot widen access.
 */
export type UserClientFactory = (accessToken: string) => SupabaseClient;

export function createUserClientFactory(config: AppConfig): UserClientFactory {
  return (accessToken) =>
    createClient(config.supabaseUrl, config.supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { headers: { Authorization: `Bearer ${accessToken}`, 'x-client-info': 'metriverify-api' } },
    });
}
