-- MetriVerify core schema (Supabase PostgreSQL)
-- Tables, enums, sequences, constraints and indexes.
-- Workflow rules live in 20261209000002, RLS in 20261209000003.

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type public.user_role as enum ('merchant', 'admin', 'officer', 'lab');
create type public.account_status as enum ('active', 'suspended');
create type public.instrument_type as enum (
  'weighing_scale', 'fuel_dispenser', 'weighbridge', 'bench_balance', 'flow_meter', 'other'
);
create type public.instrument_status as enum (
  'registered', 'pending_verification', 'verified', 'expiring_soon', 'expired', 'rejected', 'revoked'
);
create type public.verification_type as enum ('initial', 'periodic', 'reverification', 'repair');
create type public.application_status as enum (
  'SUBMITTED', 'ASSIGNED', 'INSPECTED', 'REJECTED', 'APPROVED', 'CERTIFICATE_ISSUED'
);
create type public.inspection_status as enum ('DRAFT', 'SUBMITTED');
create type public.inspection_result as enum ('PASS', 'FAIL');
create type public.lab_assignment_status as enum ('ASSIGNED', 'REPORTED');
create type public.certificate_status as enum ('VALID', 'EXPIRING_SOON', 'EXPIRED', 'REVOKED');
create type public.reminder_type as enum ('DAY_30', 'DAY_15', 'DAY_0');
create type public.delivery_status as enum ('PENDING', 'SENT', 'FAILED', 'IN_APP');

-- ---------------------------------------------------------------------------
-- Shared trigger: updated_at
-- ---------------------------------------------------------------------------
create or replace function public.mv_set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Reference data
-- ---------------------------------------------------------------------------
create table public.jurisdictions (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z0-9-]{2,32}$'),
  name text not null check (length(trim(name)) > 0),
  state_code text not null check (state_code ~ '^[A-Z]{2}$'),
  district_code text,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Profiles (1:1 with auth.users)
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  full_name text not null default '' check (length(full_name) <= 120),
  phone text check (phone is null or phone ~ '^\+?[0-9 -]{7,20}$'),
  organization text not null default '' check (length(organization) <= 160),
  role public.user_role not null default 'merchant',
  -- Final approval authority is explicit, never implied by role (SRS 7).
  can_approve boolean not null default false,
  account_status public.account_status not null default 'active',
  jurisdiction_id uuid references public.jurisdictions (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_approver_role check (not can_approve or role in ('admin', 'officer')),
  constraint profiles_staff_jurisdiction check (role not in ('officer', 'lab') or jurisdiction_id is not null)
);
create index profiles_role_jurisdiction_idx on public.profiles (role, jurisdiction_id);
create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.mv_set_updated_at();

-- Every new auth user gets a merchant profile. Role is NEVER taken from
-- user-supplied metadata; privileged roles are granted by an admin via the API.
create or replace function public.mv_handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (
    new.id,
    coalesce(new.email, ''),
    left(coalesce(new.raw_user_meta_data ->> 'full_name', ''), 120)
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.mv_handle_new_user();

-- ---------------------------------------------------------------------------
-- Instruments
-- ---------------------------------------------------------------------------
create table public.instruments (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id),
  instrument_type public.instrument_type not null,
  manufacturer text not null check (length(trim(manufacturer)) between 1 and 120),
  model text not null check (length(trim(model)) between 1 and 120),
  serial_number text not null check (length(trim(serial_number)) between 1 and 80),
  capacity text not null check (length(trim(capacity)) between 1 and 60),
  accuracy_class text not null default 'Class III',
  location text not null check (length(trim(location)) between 1 and 240),
  jurisdiction_id uuid not null references public.jurisdictions (id),
  status public.instrument_status not null default 'registered',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- Serial uniqueness policy: unique per manufacturer (case-insensitive), not
-- globally, because manufacturers do not coordinate serial numbers.
create unique index instruments_manufacturer_serial_uq
  on public.instruments (lower(trim(manufacturer)), lower(trim(serial_number)));
create index instruments_owner_idx on public.instruments (owner_id);
create index instruments_jurisdiction_status_idx on public.instruments (jurisdiction_id, status);
create trigger instruments_updated_at before update on public.instruments
  for each row execute function public.mv_set_updated_at();

-- ---------------------------------------------------------------------------
-- Applications
-- ---------------------------------------------------------------------------
create sequence public.application_number_seq;

create or replace function public.mv_next_application_number()
returns text
language sql
volatile
set search_path = ''
as $$
  select 'APP-' || to_char(now() at time zone 'Asia/Kolkata', 'YYYY') || '-'
         || lpad(nextval('public.application_number_seq')::text, 6, '0');
$$;

create table public.applications (
  id uuid primary key default gen_random_uuid(),
  application_number text not null unique default public.mv_next_application_number(),
  instrument_id uuid not null references public.instruments (id),
  applicant_id uuid not null references public.profiles (id),
  jurisdiction_id uuid not null references public.jurisdictions (id),
  verification_type public.verification_type not null default 'initial',
  status public.application_status not null default 'SUBMITTED',
  attempt_no integer not null default 1 check (attempt_no >= 1),
  assigned_officer_id uuid references public.profiles (id),
  assigned_at timestamptz,
  applicant_notes text not null default '' check (length(applicant_notes) <= 2000),
  decision_reason text check (decision_reason is null or length(decision_reason) <= 2000),
  decided_by uuid references public.profiles (id),
  decided_at timestamptz,
  submitted_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint applications_assignment_consistent check (
    status = 'SUBMITTED' or assigned_officer_id is not null
  ),
  constraint applications_rejection_reason check (
    status <> 'REJECTED' or (decision_reason is not null and length(trim(decision_reason)) > 0)
  )
);
-- At most one open application per instrument. REJECTED is not "open": the
-- merchant may resubmit it, which re-enters SUBMITTED and is checked again.
create unique index applications_one_open_per_instrument_uq
  on public.applications (instrument_id)
  where status in ('SUBMITTED', 'ASSIGNED', 'INSPECTED', 'APPROVED');
create index applications_applicant_idx on public.applications (applicant_id, created_at desc);
create index applications_officer_status_idx on public.applications (assigned_officer_id, status);
create index applications_jurisdiction_status_idx on public.applications (jurisdiction_id, status);
create trigger applications_updated_at before update on public.applications
  for each row execute function public.mv_set_updated_at();

create table public.application_status_history (
  id bigint generated always as identity primary key,
  application_id uuid not null references public.applications (id) on delete cascade,
  attempt_no integer not null,
  from_status public.application_status,
  to_status public.application_status not null,
  actor_id uuid references public.profiles (id),
  reason text,
  created_at timestamptz not null default now()
);
create index application_status_history_app_idx
  on public.application_status_history (application_id, created_at);

-- ---------------------------------------------------------------------------
-- Inspections (one per application attempt; history is preserved)
-- ---------------------------------------------------------------------------
create table public.inspections (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications (id),
  attempt_no integer not null check (attempt_no >= 1),
  officer_id uuid not null references public.profiles (id),
  status public.inspection_status not null default 'DRAFT',
  inspection_date date,
  checklist jsonb not null default '{}'::jsonb check (jsonb_typeof(checklist) = 'object'),
  observations jsonb not null default '{}'::jsonb check (jsonb_typeof(observations) = 'object'),
  remarks text not null default '' check (length(remarks) <= 4000),
  result public.inspection_result,
  submitted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint inspections_attempt_uq unique (application_id, attempt_no),
  constraint inspections_submitted_complete check (
    status = 'DRAFT'
    or (result is not null and inspection_date is not null and submitted_at is not null)
  )
);
create index inspections_officer_idx on public.inspections (officer_id, status);
create trigger inspections_updated_at before update on public.inspections
  for each row execute function public.mv_set_updated_at();

create table public.inspection_photos (
  id uuid primary key default gen_random_uuid(),
  inspection_id uuid not null references public.inspections (id) on delete cascade,
  storage_path text not null unique,
  caption text not null default '' check (length(caption) <= 240),
  content_type text not null check (content_type in ('image/jpeg', 'image/png', 'image/webp')),
  size_bytes integer not null check (size_bytes > 0 and size_bytes <= 10485760),
  captured_at timestamptz,
  uploaded_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now()
);
create index inspection_photos_inspection_idx on public.inspection_photos (inspection_id);

-- ---------------------------------------------------------------------------
-- Accredited laboratory workflow (optional per case)
-- ---------------------------------------------------------------------------
create table public.lab_assignments (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications (id),
  attempt_no integer not null check (attempt_no >= 1),
  lab_user_id uuid not null references public.profiles (id),
  assigned_by uuid not null references public.profiles (id),
  status public.lab_assignment_status not null default 'ASSIGNED',
  assigned_at timestamptz not null default now(),
  constraint lab_assignments_uq unique (application_id, attempt_no, lab_user_id)
);
create index lab_assignments_lab_idx on public.lab_assignments (lab_user_id, status);

create table public.lab_reports (
  id uuid primary key default gen_random_uuid(),
  lab_assignment_id uuid not null unique references public.lab_assignments (id),
  findings text not null check (length(trim(findings)) between 1 and 4000),
  measurements jsonb not null default '{}'::jsonb check (jsonb_typeof(measurements) = 'object'),
  result public.inspection_result not null,
  report_path text,
  submitted_by uuid not null references public.profiles (id),
  submitted_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Certificates
-- ---------------------------------------------------------------------------
create sequence public.certificate_number_seq;

create table public.certificates (
  id uuid primary key default gen_random_uuid(),
  certificate_number text not null unique check (certificate_number ~ '^MV-[0-9]{4}-[0-9]{6,}$'),
  application_id uuid not null unique references public.applications (id),
  instrument_id uuid not null references public.instruments (id),
  owner_id uuid not null references public.profiles (id),
  inspection_id uuid not null references public.inspections (id),
  -- Signed fields: certificate_number | signed_serial_number | expiry_date
  signed_serial_number text not null,
  issue_date date not null,
  expiry_date date not null,
  signature text not null check (signature ~ '^[A-Za-z0-9_-]{43}$'),
  key_id text not null check (key_id ~ '^[A-Za-z0-9_-]{1,32}$'),
  status public.certificate_status not null default 'VALID',
  pdf_path text,
  instrument_snapshot jsonb not null default '{}'::jsonb,
  issued_by uuid not null references public.profiles (id),
  revoked_at timestamptz,
  revoked_by uuid references public.profiles (id),
  revoked_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint certificates_dates check (expiry_date > issue_date),
  constraint certificates_revocation_consistent check (
    (status = 'REVOKED') = (revoked_at is not null)
    and (status <> 'REVOKED' or (revoked_reason is not null and length(trim(revoked_reason)) > 0))
  )
);
create index certificates_owner_idx on public.certificates (owner_id);
create index certificates_expiry_status_idx on public.certificates (expiry_date, status);
create index certificates_instrument_idx on public.certificates (instrument_id);
create trigger certificates_updated_at before update on public.certificates
  for each row execute function public.mv_set_updated_at();

-- ---------------------------------------------------------------------------
-- Reminders (idempotent per certificate + type + expiry cycle)
-- ---------------------------------------------------------------------------
create table public.reminder_logs (
  id uuid primary key default gen_random_uuid(),
  certificate_id uuid not null references public.certificates (id) on delete cascade,
  owner_id uuid not null references public.profiles (id),
  reminder_type public.reminder_type not null,
  cycle_expiry_date date not null,
  due_date date not null,
  channel text not null default 'in_app' check (channel in ('in_app', 'email', 'sms')),
  delivery_status public.delivery_status not null default 'IN_APP',
  message text not null,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  constraint reminder_logs_idempotency_uq unique (certificate_id, reminder_type, cycle_expiry_date)
);
create index reminder_logs_owner_idx on public.reminder_logs (owner_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Audit log (append-only)
-- ---------------------------------------------------------------------------
create table public.audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid references public.profiles (id),
  action text not null check (action ~ '^[a-z_.]{3,64}$'),
  entity_type text not null,
  entity_id uuid,
  before_state jsonb,
  after_state jsonb,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index audit_logs_entity_idx on public.audit_logs (entity_type, entity_id, created_at desc);
create index audit_logs_actor_idx on public.audit_logs (actor_id, created_at desc);

create or replace function public.mv_audit_logs_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'audit_logs is append-only' using errcode = '42501';
end;
$$;
create trigger audit_logs_no_update before update or delete on public.audit_logs
  for each row execute function public.mv_audit_logs_immutable();

-- ---------------------------------------------------------------------------
-- Chatbot feedback (optional, no conversation transcripts stored)
-- ---------------------------------------------------------------------------
create table public.chatbot_feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles (id) on delete set null,
  category text not null check (category in ('helpful', 'not_helpful', 'wrong', 'other')),
  feedback text not null default '' check (length(feedback) <= 1000),
  created_at timestamptz not null default now()
);
