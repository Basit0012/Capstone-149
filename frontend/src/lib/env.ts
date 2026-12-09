/** Browser configuration. Only public values belong here (see .env.example). */
function required(name: string, value: string | undefined): string {
  if (!value) throw new Error(`${name} is not set. Copy frontend/.env.example to frontend/.env and fill it in.`);
  return value;
}

export const env = {
  supabaseUrl: required('VITE_SUPABASE_URL', import.meta.env.VITE_SUPABASE_URL),
  supabaseAnonKey: required('VITE_SUPABASE_ANON_KEY', import.meta.env.VITE_SUPABASE_ANON_KEY),
  apiUrl: (import.meta.env.VITE_API_URL ?? '/api/v1').replace(/\/+$/, ''),
};
