import type { AuthContext } from './domain.js';

declare global {
  namespace Express {
    interface Request {
      /** Set by the requestId middleware on every request. */
      requestId: string;
      /** Set by the authenticate middleware; absent on public routes. */
      auth?: AuthContext;
      /** The verified bearer token; only used to make RLS-scoped Supabase reads. */
      accessToken?: string;
    }
  }
}

export {};
