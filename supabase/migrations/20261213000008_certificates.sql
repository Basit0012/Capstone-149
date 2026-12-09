-- Phase 7: certificate issuance, PDF storage path, supersession and public lookup.
--
-- 1. Issuing authority mirrors decisions: approval authority, officer
--    approvers limited to their jurisdiction, never the inspecting officer.
-- 2. Dates are sanity-checked in the database, not only in the API.
-- 3. Re-verifying an instrument supersedes its previous live certificate, so
--    only one certificate per instrument ever verifies as valid.
-- 4. mv_public_certificate exposes only the fields the public verification
--    page shows. It is service-role only; the API adds signature checks.

alter type public.certificate_status add value if not exists 'SUPERSEDED';

alter table public.certificates
  add column if not exists superseded_by uuid references public.certificates (id);

-- ---------------------------------------------------------------------------
-- Certificate guard: allow VALID/EXPIRING_SOON -> SUPERSEDED
-- ---------------------------------------------------------------------------
create or replace function public.mv_certificates_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_app public.applications;
  v_serial text;
begin
  if tg_op = 'INSERT' then
    select * into v_app from public.applications where id = new.application_id;
    if not found or v_app.status <> 'APPROVED' then
      perform public.mv_raise('MV002', 'Certificates can only be issued for APPROVED applications');
    end if;
    if new.instrument_id <> v_app.instrument_id or new.owner_id <> v_app.applicant_id then
      perform public.mv_raise('MV003', 'Certificate instrument/owner must match the application');
    end if;
    if not exists (
      select 1 from public.inspections i
      where i.id = new.inspection_id and i.application_id = v_app.id
        and i.attempt_no = v_app.attempt_no and i.status = 'SUBMITTED' and i.result = 'PASS'
    ) then
      perform public.mv_raise('MV002', 'Certificate must reference the PASS inspection of the current attempt');
    end if;
    select serial_number into v_serial from public.instruments where id = new.instrument_id;
    if new.signed_serial_number <> v_serial then
      perform public.mv_raise('MV003', 'Signed serial number must match the instrument');
    end if;
    if new.status <> 'VALID' or new.superseded_by is not null then
      perform public.mv_raise('MV002', 'New certificates must be VALID');
    end if;
    return new;
  end if;

  if new.certificate_number <> old.certificate_number
     or new.signed_serial_number <> old.signed_serial_number
     or new.issue_date <> old.issue_date
     or new.expiry_date <> old.expiry_date
     or new.signature <> old.signature
     or new.key_id <> old.key_id
     or new.application_id <> old.application_id
     or new.instrument_id <> old.instrument_id
     or new.owner_id <> old.owner_id
     or new.inspection_id <> old.inspection_id
     or new.issued_by <> old.issued_by
     or new.instrument_snapshot <> old.instrument_snapshot then
    perform public.mv_raise('MV002', 'Signed certificate fields are immutable');
  end if;
  if old.pdf_path is not null and new.pdf_path is distinct from old.pdf_path then
    perform public.mv_raise('MV002', 'The certificate document cannot be replaced');
  end if;
  if old.superseded_by is not null and new.superseded_by is distinct from old.superseded_by then
    perform public.mv_raise('MV002', 'Supersession cannot be changed');
  end if;

  if new.status <> old.status and not (
    (old.status::text || '>' || new.status::text) = any (array[
      'VALID>EXPIRING_SOON',
      'VALID>EXPIRED',
      'EXPIRING_SOON>EXPIRED',
      'VALID>REVOKED',
      'EXPIRING_SOON>REVOKED',
      'EXPIRED>REVOKED',
      'VALID>SUPERSEDED',
      'EXPIRING_SOON>SUPERSEDED'
    ])
  ) then
    perform public.mv_raise('MV002', format('Certificate transition %s -> %s is not allowed', old.status, new.status));
  end if;
  if (new.status::text = 'SUPERSEDED') <> (new.superseded_by is not null) then
    perform public.mv_raise('MV002', 'A superseded certificate must name its replacement');
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC: issue the certificate for an APPROVED application
-- (the API reserves the number and computes the HMAC signature first)
-- ---------------------------------------------------------------------------
create or replace function public.mv_issue_certificate(
  p_actor_id uuid,
  p_application_id uuid,
  p_certificate_number text,
  p_issue_date date,
  p_expiry_date date,
  p_signature text,
  p_key_id text
)
returns public.certificates
language plpgsql
set search_path = ''
as $$
declare
  v_actor public.profiles;
  v_app public.applications;
  v_ins public.inspections;
  v_instr public.instruments;
  v_cert public.certificates;
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_old record;
begin
  v_actor := public.mv_require_actor(p_actor_id, array['admin', 'officer']::public.user_role[]);
  if not v_actor.can_approve then
    perform public.mv_raise('MV001', 'You do not hold certificate issuing authority');
  end if;

  select * into v_app from public.applications where id = p_application_id for update;
  if not found then
    perform public.mv_raise('MV004', 'Application not found');
  end if;
  if v_actor.role = 'officer' and v_actor.jurisdiction_id is distinct from v_app.jurisdiction_id then
    perform public.mv_raise('MV004', 'Application not found');
  end if;
  if v_app.status <> 'APPROVED' then
    perform public.mv_raise('MV002', format('Certificates can only be issued for APPROVED applications (this one is %s)', v_app.status));
  end if;
  if v_app.assigned_officer_id = p_actor_id then
    perform public.mv_raise('MV001', 'The inspecting officer cannot issue the certificate for their own case');
  end if;
  if p_issue_date is null or p_issue_date not between v_today - 1 and v_today + 1 then
    perform public.mv_raise('MV003', 'Issue date must be today');
  end if;
  if p_expiry_date is null or p_expiry_date < p_issue_date + 28 or p_expiry_date > p_issue_date + interval '5 years' then
    perform public.mv_raise('MV003', 'Expiry date must be between 4 weeks and 5 years after the issue date');
  end if;

  select * into v_ins from public.inspections
  where application_id = v_app.id and attempt_no = v_app.attempt_no and status = 'SUBMITTED';
  select * into v_instr from public.instruments where id = v_app.instrument_id for update;

  insert into public.certificates (
    certificate_number, application_id, instrument_id, owner_id, inspection_id,
    signed_serial_number, issue_date, expiry_date, signature, key_id, issued_by, instrument_snapshot
  )
  values (
    p_certificate_number, v_app.id, v_instr.id, v_app.applicant_id, v_ins.id,
    v_instr.serial_number, p_issue_date, p_expiry_date, p_signature, p_key_id, p_actor_id,
    jsonb_build_object(
      'instrument_type', v_instr.instrument_type,
      'manufacturer', v_instr.manufacturer,
      'model', v_instr.model,
      'serial_number', v_instr.serial_number,
      'capacity', v_instr.capacity,
      'accuracy_class', v_instr.accuracy_class,
      'location', v_instr.location,
      'inspection_date', v_ins.inspection_date
    )
  )
  returning * into v_cert;

  -- Any earlier live certificate for this instrument is replaced by this one.
  for v_old in
    update public.certificates
       set status = 'SUPERSEDED', superseded_by = v_cert.id
     where instrument_id = v_instr.id and id <> v_cert.id and status in ('VALID', 'EXPIRING_SOON')
    returning id, certificate_number, status
  loop
    perform public.mv_audit(p_actor_id, 'certificate.superseded', 'certificate', v_old.id, null,
      jsonb_build_object('superseded_by', v_cert.certificate_number));
  end loop;

  update public.applications set status = 'CERTIFICATE_ISSUED' where id = v_app.id;
  update public.instruments set status = 'verified' where id = v_instr.id;

  perform public.mv_audit(p_actor_id, 'certificate.issued', 'certificate', v_cert.id, null,
    jsonb_build_object('certificate_number', v_cert.certificate_number, 'application_id', v_app.id,
                       'expiry_date', v_cert.expiry_date, 'key_id', v_cert.key_id));
  return v_cert;
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC: record where the generated PDF is stored (once; fixed path)
-- ---------------------------------------------------------------------------
create or replace function public.mv_set_certificate_pdf_path(
  p_actor_id uuid,
  p_certificate_id uuid,
  p_pdf_path text
)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_actor public.profiles;
  v_cert public.certificates;
begin
  v_actor := public.mv_require_actor(p_actor_id, array['admin', 'officer', 'merchant']::public.user_role[]);
  select * into v_cert from public.certificates where id = p_certificate_id for update;
  if not found then
    perform public.mv_raise('MV004', 'Certificate not found');
  end if;
  -- The document is generated deterministically from the certificate row, so
  -- anyone entitled to it may trigger the first generation.
  if not (v_actor.role = 'admin'
          or (v_actor.role = 'merchant' and v_cert.owner_id = v_actor.id)
          or (v_actor.role = 'officer' and v_cert.issued_by = v_actor.id)) then
    perform public.mv_raise('MV004', 'Certificate not found');
  end if;
  if p_pdf_path is distinct from v_cert.id::text || '/' || v_cert.certificate_number || '.pdf' then
    perform public.mv_raise('MV003', 'Unexpected certificate document path');
  end if;
  if v_cert.pdf_path is null then
    update public.certificates set pdf_path = p_pdf_path where id = v_cert.id;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Public verification lookup (service role only)
-- ---------------------------------------------------------------------------
create or replace function public.mv_public_certificate(p_certificate_number text)
returns table (
  certificate_number text,
  status public.certificate_status,
  issue_date date,
  expiry_date date,
  signed_serial_number text,
  signature text,
  key_id text,
  instrument_type text,
  manufacturer text,
  model text,
  capacity text,
  accuracy_class text,
  location text,
  business_name text,
  jurisdiction_name text,
  revoked_on date,
  superseded_by_number text
)
language sql
stable
set search_path = ''
as $$
  select c.certificate_number, c.status, c.issue_date, c.expiry_date, c.signed_serial_number,
         c.signature, c.key_id,
         c.instrument_snapshot ->> 'instrument_type',
         c.instrument_snapshot ->> 'manufacturer',
         c.instrument_snapshot ->> 'model',
         c.instrument_snapshot ->> 'capacity',
         c.instrument_snapshot ->> 'accuracy_class',
         c.instrument_snapshot ->> 'location',
         nullif(trim(o.organization), ''),
         j.name,
         (c.revoked_at at time zone 'Asia/Kolkata')::date,
         s.certificate_number
  from public.certificates c
  join public.applications a on a.id = c.application_id
  join public.jurisdictions j on j.id = a.jurisdiction_id
  join public.profiles o on o.id = c.owner_id
  left join public.certificates s on s.id = c.superseded_by
  where c.certificate_number = upper(trim(p_certificate_number));
$$;

-- ---------------------------------------------------------------------------
-- Expiry sweep: superseded certificates no longer expire or send reminders
-- ---------------------------------------------------------------------------
create or replace function public.mv_run_expiry_sweep(
  p_today date default (now() at time zone 'Asia/Kolkata')::date
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_expired integer;
  v_soon integer;
  v_reminders integer;
begin
  perform public.mv_set_context(null, 'expiry sweep');

  with upd as (
    update public.certificates set status = 'EXPIRED'
    where status in ('VALID', 'EXPIRING_SOON') and expiry_date < p_today
    returning instrument_id
  ), instr as (
    update public.instruments i set status = 'expired'
    from upd where i.id = upd.instrument_id and i.status in ('verified', 'expiring_soon')
    returning 1
  )
  select count(*) into v_expired from upd;

  with upd as (
    update public.certificates set status = 'EXPIRING_SOON'
    where status = 'VALID' and expiry_date >= p_today and expiry_date - p_today <= 30
    returning instrument_id
  ), instr as (
    update public.instruments i set status = 'expiring_soon'
    from upd where i.id = upd.instrument_id and i.status = 'verified'
    returning 1
  )
  select count(*) into v_soon from upd;

  with candidates as (
    select c.id, c.owner_id, c.certificate_number, c.expiry_date,
           (c.expiry_date - p_today) as days_left
    from public.certificates c
    where c.status::text in ('VALID', 'EXPIRING_SOON', 'EXPIRED')
      and c.expiry_date - p_today between -7 and 30
  ), typed as (
    select *,
      case
        when days_left > 15 then 'DAY_30'::public.reminder_type
        when days_left > 0 then 'DAY_15'::public.reminder_type
        else 'DAY_0'::public.reminder_type
      end as rtype
    from candidates
  ), ins as (
    insert into public.reminder_logs (certificate_id, owner_id, reminder_type, cycle_expiry_date, due_date, message)
    select id, owner_id, rtype, expiry_date,
      case rtype when 'DAY_30' then expiry_date - 30 when 'DAY_15' then expiry_date - 15 else expiry_date end,
      case
        when rtype = 'DAY_0' and days_left < 0 then
          format('Certificate %s expired on %s. Apply for re-verification.', certificate_number, to_char(expiry_date, 'DD Mon YYYY'))
        when rtype = 'DAY_0' then
          format('Certificate %s expires today (%s). Apply for re-verification.', certificate_number, to_char(expiry_date, 'DD Mon YYYY'))
        else
          format('Certificate %s expires on %s (%s days). Plan re-verification.', certificate_number, to_char(expiry_date, 'DD Mon YYYY'), days_left)
      end
    from typed
    on conflict (certificate_id, reminder_type, cycle_expiry_date) do nothing
    returning 1
  )
  select count(*) into v_reminders from ins;

  perform public.mv_audit(null, 'job.expiry_sweep', 'job', null, null, null,
    jsonb_build_object('run_date', p_today, 'expired', v_expired, 'expiring_soon', v_soon, 'reminders_created', v_reminders));

  return jsonb_build_object(
    'run_date', p_today,
    'marked_expired', v_expired,
    'marked_expiring_soon', v_soon,
    'reminders_created', v_reminders
  );
end;
$$;

revoke all on function public.mv_issue_certificate(uuid, uuid, text, date, date, text, text) from public, anon, authenticated;
grant execute on function public.mv_issue_certificate(uuid, uuid, text, date, date, text, text) to service_role;
revoke all on function public.mv_set_certificate_pdf_path(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.mv_set_certificate_pdf_path(uuid, uuid, text) to service_role;
revoke all on function public.mv_public_certificate(text) from public, anon, authenticated;
grant execute on function public.mv_public_certificate(text) to service_role;
revoke all on function public.mv_run_expiry_sweep(date) from public, anon, authenticated;
grant execute on function public.mv_run_expiry_sweep(date) to service_role;
revoke all on function public.mv_certificates_guard() from public, anon, authenticated;

