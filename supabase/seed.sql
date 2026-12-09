-- MetriVerify reference seed data (safe to re-run).
-- Demo users are NOT created here: they must be created through Supabase Auth
-- (Admin API) so passwords are hashed by Supabase. The server seed script
-- (Phase 3) creates labelled demo accounts and assigns roles via
-- mv_update_user_access.

insert into public.jurisdictions (code, name, state_code, district_code)
values
  ('PB-JAL-C', 'Jalandhar Central', 'PB', 'JAL'),
  ('PB-JAL-N', 'Jalandhar North', 'PB', 'JAL'),
  ('PB-LDH', 'Ludhiana', 'PB', 'LDH'),
  ('PB-ASR', 'Amritsar', 'PB', 'ASR'),
  ('PB-KPT', 'Kapurthala', 'PB', 'KPT')
on conflict (code) do nothing;
