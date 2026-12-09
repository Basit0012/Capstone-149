-- MetriVerify Row-Level Security.
--
-- Model: the browser may READ its own scoped records directly (defense in
-- depth and future realtime use). ALL writes go through the Express API using
-- the service role, which calls the mv_* workflow functions. Therefore the
-- anon and authenticated roles get SELECT policies only and no write grants.
--
-- Cross-table visibility checks use SECURITY DEFINER helpers so that policies
-- never reference each other recursively.

-- ---------------------------------------------------------------------------
-- Visibility helpers
-- ---------------------------------------------------------------------------
create or replace function public.mv_auth_role()
returns public.user_role
language sql
stable
security definer
set search_path = ''
as $$
  select role from public.profiles
  where id = auth.uid() and account_status = 'active';
$$;

create or replace function public.mv_can_view_application(p_application_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.applications a
    join public.profiles me on me.id = auth.uid() and me.account_status = 'active'
    where a.id = p_application_id
      and (
        me.role = 'admin'
        or (me.role = 'merchant' and a.applicant_id = me.id)
        or (me.role = 'officer' and a.assigned_officer_id = me.id)
        or (me.role = 'officer' and me.can_approve and a.status in ('INSPECTED', 'APPROVED', 'CERTIFICATE_ISSUED')
            and a.jurisdiction_id = me.jurisdiction_id)
        or (me.role = 'lab' and exists (
              select 1 from public.lab_assignments la
              where la.application_id = a.id and la.lab_user_id = me.id))
      )
  );
$$;

create or replace function public.mv_can_view_instrument(p_instrument_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.instruments i
    join public.profiles me on me.id = auth.uid() and me.account_status = 'active'
    where i.id = p_instrument_id
      and (me.role = 'admin' or (me.role = 'merchant' and i.owner_id = me.id))
  )
  or exists (
    select 1 from public.applications a
    where a.instrument_id = p_instrument_id
      and public.mv_can_view_application(a.id)
  );
$$;

create or replace function public.mv_can_view_certificate(p_certificate_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.certificates c
    join public.applications a on a.id = c.application_id
    join public.profiles me on me.id = auth.uid() and me.account_status = 'active'
    where c.id = p_certificate_id
      and (
        me.role = 'admin'
        or (me.role = 'merchant' and c.owner_id = me.id)
        or (me.role = 'officer' and (a.assigned_officer_id = me.id or c.issued_by = me.id))
      )
  );
$$;

revoke all on function public.mv_auth_role() from public, anon;
revoke all on function public.mv_can_view_application(uuid) from public, anon;
revoke all on function public.mv_can_view_instrument(uuid) from public, anon;
revoke all on function public.mv_can_view_certificate(uuid) from public, anon;
grant execute on function public.mv_auth_role() to authenticated, service_role;
grant execute on function public.mv_can_view_application(uuid) to authenticated, service_role;
grant execute on function public.mv_can_view_instrument(uuid) to authenticated, service_role;
grant execute on function public.mv_can_view_certificate(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Enable RLS everywhere and strip direct write access from browser roles
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'jurisdictions', 'profiles', 'instruments', 'applications', 'application_status_history',
    'inspections', 'inspection_photos', 'lab_assignments', 'lab_reports', 'certificates',
    'reminder_logs', 'audit_logs', 'chatbot_feedback'
  ]
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon', t);
    execute format('revoke insert, update, delete, truncate on table public.%I from authenticated', t);
    execute format('grant select on table public.%I to authenticated', t);
  end loop;
end;
$$;

revoke all on sequence public.application_number_seq from anon, authenticated;
revoke all on sequence public.certificate_number_seq from anon, authenticated;

-- ---------------------------------------------------------------------------
-- SELECT policies (authenticated users only; anon has no table access)
-- ---------------------------------------------------------------------------
create policy jurisdictions_read on public.jurisdictions
  for select to authenticated
  using (is_active or public.mv_auth_role() = 'admin');

create policy profiles_read on public.profiles
  for select to authenticated
  using (id = auth.uid() or public.mv_auth_role() = 'admin');

create policy instruments_read on public.instruments
  for select to authenticated
  using (public.mv_can_view_instrument(id));

create policy applications_read on public.applications
  for select to authenticated
  using (public.mv_can_view_application(id));

create policy application_history_read on public.application_status_history
  for select to authenticated
  using (public.mv_can_view_application(application_id));

-- Merchants see an inspection only once it is submitted; drafts stay with the officer.
create policy inspections_read on public.inspections
  for select to authenticated
  using (
    public.mv_can_view_application(application_id)
    and (status = 'SUBMITTED' or officer_id = auth.uid() or public.mv_auth_role() = 'admin')
  );

create policy inspection_photos_read on public.inspection_photos
  for select to authenticated
  using (exists (select 1 from public.inspections i where i.id = inspection_id));

create policy lab_assignments_read on public.lab_assignments
  for select to authenticated
  using (public.mv_can_view_application(application_id));

create policy lab_reports_read on public.lab_reports
  for select to authenticated
  using (exists (select 1 from public.lab_assignments la where la.id = lab_assignment_id));

create policy certificates_read on public.certificates
  for select to authenticated
  using (public.mv_can_view_certificate(id));

create policy reminder_logs_read on public.reminder_logs
  for select to authenticated
  using (owner_id = auth.uid() or public.mv_auth_role() = 'admin');

create policy audit_logs_read on public.audit_logs
  for select to authenticated
  using (public.mv_auth_role() = 'admin');

-- chatbot_feedback: no SELECT policy -> invisible to browser roles.
