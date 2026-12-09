-- MetriVerify workflow rules.
--
-- Two layers:
--   1. Triggers that guard invariants for EVERY writer (including the service
--      role and the SQL editor): allowed status transitions, certificate
--      eligibility, immutable signed fields, status history.
--   2. mv_* RPC functions that perform each multi-step operation in a single
--      transaction, check the actor's role, and write audit events. They are
--      executable only by service_role, i.e. only by the Express API.
--
-- The Express API remains the authoritative entry point; these functions are
-- defense in depth and give the API atomic multi-step operations.

-- ---------------------------------------------------------------------------
-- Context helpers
-- ---------------------------------------------------------------------------
create or replace function public.mv_set_context(p_actor_id uuid, p_reason text default null)
returns void
language sql
set search_path = ''
as $$
  select set_config('mv.actor_id', coalesce(p_actor_id::text, ''), true),
         set_config('mv.reason', coalesce(p_reason, ''), true);
$$;

create or replace function public.mv_context_actor()
returns uuid
language sql
stable
set search_path = ''
as $$
  select nullif(current_setting('mv.actor_id', true), '')::uuid;
$$;

create or replace function public.mv_raise(p_code text, p_message text)
returns void
language plpgsql
set search_path = ''
as $$
begin
  -- MV001 forbidden, MV002 invalid state, MV003 validation, MV004 not found
  raise exception '%', p_message using errcode = p_code;
end;
$$;

-- Loads the acting profile and checks it is active and holds one of p_roles.
create or replace function public.mv_require_actor(p_actor_id uuid, p_roles public.user_role[])
returns public.profiles
language plpgsql
set search_path = ''
as $$
declare
  v_actor public.profiles;
begin
  select * into v_actor from public.profiles where id = p_actor_id;
  if not found or v_actor.account_status <> 'active' or not (v_actor.role = any (p_roles)) then
    perform public.mv_raise('MV001', 'Actor is not permitted to perform this action');
  end if;
  perform public.mv_set_context(p_actor_id);
  return v_actor;
end;
$$;

create or replace function public.mv_audit(
  p_actor_id uuid,
  p_action text,
  p_entity_type text,
  p_entity_id uuid,
  p_before jsonb default null,
  p_after jsonb default null,
  p_metadata jsonb default '{}'::jsonb
)
returns void
language sql
set search_path = ''
as $$
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, before_state, after_state, metadata)
  values (p_actor_id, p_action, p_entity_type, p_entity_id, p_before, p_after, coalesce(p_metadata, '{}'::jsonb));
$$;

-- ---------------------------------------------------------------------------
-- Application state machine (enforced for every writer)
-- ---------------------------------------------------------------------------
create or replace function public.mv_applications_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_ok boolean;
begin
  if tg_op = 'INSERT' then
    if new.status <> 'SUBMITTED' or new.attempt_no <> 1 or new.assigned_officer_id is not null then
      perform public.mv_raise('MV002', 'New applications must start as SUBMITTED, attempt 1, unassigned');
    end if;
    return new;
  end if;

  -- Identity columns never change.
  if new.instrument_id <> old.instrument_id
     or new.applicant_id <> old.applicant_id
     or new.application_number <> old.application_number
     or new.jurisdiction_id <> old.jurisdiction_id then
    perform public.mv_raise('MV002', 'Application identity fields are immutable');
  end if;

  if new.attempt_no <> old.attempt_no
     and not (old.status = 'REJECTED' and new.status = 'SUBMITTED' and new.attempt_no = old.attempt_no + 1) then
    perform public.mv_raise('MV002', 'attempt_no may only increase by one on resubmission');
  end if;

  if new.status = old.status then
    -- Re-assignment is the only change allowed while staying in a status,
    -- and only before an inspection record exists for this attempt.
    if new.assigned_officer_id is distinct from old.assigned_officer_id then
      if old.status <> 'ASSIGNED' or exists (
        select 1 from public.inspections i
        where i.application_id = old.id and i.attempt_no = old.attempt_no
      ) then
        perform public.mv_raise('MV002', 'Officer can only be changed before inspection starts');
      end if;
    end if;
    return new;
  end if;

  v_ok := (old.status::text || '>' || new.status::text) = any (array[
    'SUBMITTED>ASSIGNED',
    'ASSIGNED>INSPECTED',
    'INSPECTED>APPROVED',
    'INSPECTED>REJECTED',
    'REJECTED>SUBMITTED',
    'APPROVED>CERTIFICATE_ISSUED'
  ]);
  if not v_ok then
    perform public.mv_raise('MV002', format('Transition %s -> %s is not allowed', old.status, new.status));
  end if;

  if new.status = 'INSPECTED' and not exists (
    select 1 from public.inspections i
    where i.application_id = new.id and i.attempt_no = new.attempt_no
      and i.status = 'SUBMITTED' and i.officer_id = new.assigned_officer_id
  ) then
    perform public.mv_raise('MV002', 'A submitted inspection by the assigned officer is required');
  end if;

  if new.status = 'APPROVED' then
    if not exists (
      select 1 from public.inspections i
      where i.application_id = new.id and i.attempt_no = new.attempt_no
        and i.status = 'SUBMITTED' and i.result = 'PASS'
    ) then
      perform public.mv_raise('MV002', 'Approval requires a PASS inspection for the current attempt');
    end if;
    if exists (
      select 1 from public.lab_assignments la
      left join public.lab_reports lr on lr.lab_assignment_id = la.id
      where la.application_id = new.id and la.attempt_no = new.attempt_no
        and (lr.id is null or lr.result <> 'PASS')
    ) then
      perform public.mv_raise('MV002', 'Approval requires PASS reports from every assigned laboratory');
    end if;
  end if;

  if new.status = 'CERTIFICATE_ISSUED' and not exists (
    select 1 from public.certificates c where c.application_id = new.id
  ) then
    perform public.mv_raise('MV002', 'CERTIFICATE_ISSUED requires a certificate record');
  end if;

  if new.status = 'SUBMITTED' and new.assigned_officer_id is not null then
    perform public.mv_raise('MV002', 'A resubmitted application must be unassigned');
  end if;

  return new;
end;
$$;

create trigger applications_guard
  before insert or update on public.applications
  for each row execute function public.mv_applications_guard();

create or replace function public.mv_applications_history()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    insert into public.application_status_history (application_id, attempt_no, from_status, to_status, actor_id, reason)
    values (
      new.id,
      new.attempt_no,
      case when tg_op = 'INSERT' then null else old.status end,
      new.status,
      public.mv_context_actor(),
      nullif(current_setting('mv.reason', true), '')
    );
  end if;
  return null;
end;
$$;

create trigger applications_history
  after insert or update on public.applications
  for each row execute function public.mv_applications_history();

-- ---------------------------------------------------------------------------
-- Inspection guard: submitted inspections are frozen
-- ---------------------------------------------------------------------------
create or replace function public.mv_inspections_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.status = 'SUBMITTED' then
      perform public.mv_raise('MV002', 'Submitted inspections cannot be deleted');
    end if;
    return old;
  end if;
  if old.status = 'SUBMITTED' then
    perform public.mv_raise('MV002', 'Submitted inspections are read-only');
  end if;
  if new.application_id <> old.application_id or new.attempt_no <> old.attempt_no
     or new.officer_id <> old.officer_id then
    perform public.mv_raise('MV002', 'Inspection identity fields are immutable');
  end if;
  return new;
end;
$$;

create trigger inspections_guard
  before update or delete on public.inspections
  for each row execute function public.mv_inspections_guard();

-- ---------------------------------------------------------------------------
-- Certificate guards: eligibility on insert, signed fields immutable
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
    if new.status <> 'VALID' then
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
     or new.inspection_id <> old.inspection_id then
    perform public.mv_raise('MV002', 'Signed certificate fields are immutable');
  end if;

  if new.status <> old.status and not (
    (old.status::text || '>' || new.status::text) = any (array[
      'VALID>EXPIRING_SOON',
      'VALID>EXPIRED',
      'EXPIRING_SOON>EXPIRED',
      'VALID>REVOKED',
      'EXPIRING_SOON>REVOKED',
      'EXPIRED>REVOKED'
    ])
  ) then
    perform public.mv_raise('MV002', format('Certificate transition %s -> %s is not allowed', old.status, new.status));
  end if;
  return new;
end;
$$;

create trigger certificates_guard
  before insert or update on public.certificates
  for each row execute function public.mv_certificates_guard();

create or replace function public.mv_certificates_no_delete()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Certificates cannot be deleted; revoke instead' using errcode = 'MV002';
end;
$$;

create trigger certificates_no_delete
  before delete on public.certificates
  for each row execute function public.mv_certificates_no_delete();

-- ---------------------------------------------------------------------------
-- RPC: merchant creates an application
-- ---------------------------------------------------------------------------
create or replace function public.mv_create_application(
  p_actor_id uuid,
  p_instrument_id uuid,
  p_verification_type public.verification_type,
  p_notes text default ''
)
returns public.applications
language plpgsql
set search_path = ''
as $$
declare
  v_instrument public.instruments;
  v_app public.applications;
begin
  perform public.mv_require_actor(p_actor_id, array['merchant']::public.user_role[]);

  select * into v_instrument from public.instruments
  where id = p_instrument_id and owner_id = p_actor_id
  for update;
  if not found then
    perform public.mv_raise('MV004', 'Instrument not found');
  end if;
  if v_instrument.status = 'revoked' then
    perform public.mv_raise('MV002', 'Revoked instruments cannot be submitted');
  end if;

  insert into public.applications (instrument_id, applicant_id, jurisdiction_id, verification_type, applicant_notes)
  values (v_instrument.id, p_actor_id, v_instrument.jurisdiction_id, p_verification_type, coalesce(p_notes, ''))
  returning * into v_app;

  update public.instruments set status = 'pending_verification' where id = v_instrument.id;

  perform public.mv_audit(p_actor_id, 'application.submitted', 'application', v_app.id, null, to_jsonb(v_app));
  return v_app;
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC: admin assigns (or re-assigns) an officer in the same jurisdiction
-- ---------------------------------------------------------------------------
create or replace function public.mv_assign_officer(
  p_actor_id uuid,
  p_application_id uuid,
  p_officer_id uuid
)
returns public.applications
language plpgsql
set search_path = ''
as $$
declare
  v_app public.applications;
  v_before public.applications;
  v_officer public.profiles;
begin
  perform public.mv_require_actor(p_actor_id, array['admin']::public.user_role[]);

  select * into v_app from public.applications where id = p_application_id for update;
  if not found then
    perform public.mv_raise('MV004', 'Application not found');
  end if;
  if v_app.status not in ('SUBMITTED', 'ASSIGNED') then
    perform public.mv_raise('MV002', format('Cannot assign an application in %s status', v_app.status));
  end if;

  select * into v_officer from public.profiles where id = p_officer_id;
  if not found or v_officer.role <> 'officer' or v_officer.account_status <> 'active' then
    perform public.mv_raise('MV003', 'Assignee must be an active inspection officer');
  end if;
  if v_officer.jurisdiction_id is distinct from v_app.jurisdiction_id then
    perform public.mv_raise('MV003', 'Officer jurisdiction does not match the application');
  end if;

  v_before := v_app;
  update public.applications
     set status = 'ASSIGNED', assigned_officer_id = v_officer.id, assigned_at = now()
   where id = v_app.id
  returning * into v_app;

  perform public.mv_audit(
    p_actor_id,
    case when v_before.status = 'ASSIGNED' then 'application.reassigned' else 'application.assigned' end,
    'application', v_app.id,
    jsonb_build_object('status', v_before.status, 'assigned_officer_id', v_before.assigned_officer_id),
    jsonb_build_object('status', v_app.status, 'assigned_officer_id', v_app.assigned_officer_id)
  );
  return v_app;
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC: admin assigns an accredited laboratory to the current attempt
-- ---------------------------------------------------------------------------
create or replace function public.mv_assign_lab(
  p_actor_id uuid,
  p_application_id uuid,
  p_lab_user_id uuid
)
returns public.lab_assignments
language plpgsql
set search_path = ''
as $$
declare
  v_app public.applications;
  v_lab public.profiles;
  v_row public.lab_assignments;
begin
  perform public.mv_require_actor(p_actor_id, array['admin']::public.user_role[]);

  select * into v_app from public.applications where id = p_application_id for update;
  if not found then
    perform public.mv_raise('MV004', 'Application not found');
  end if;
  if v_app.status <> 'ASSIGNED' then
    perform public.mv_raise('MV002', 'Laboratories can only be assigned while the case is ASSIGNED');
  end if;

  select * into v_lab from public.profiles where id = p_lab_user_id;
  if not found or v_lab.role <> 'lab' or v_lab.account_status <> 'active' then
    perform public.mv_raise('MV003', 'Assignee must be an active laboratory user');
  end if;

  insert into public.lab_assignments (application_id, attempt_no, lab_user_id, assigned_by)
  values (v_app.id, v_app.attempt_no, v_lab.id, p_actor_id)
  returning * into v_row;

  perform public.mv_audit(p_actor_id, 'lab.assigned', 'application', v_app.id, null,
    jsonb_build_object('lab_assignment_id', v_row.id, 'lab_user_id', v_lab.id, 'attempt_no', v_app.attempt_no));
  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC: officer saves an inspection draft (creates or updates)
-- ---------------------------------------------------------------------------
create or replace function public.mv_save_inspection_draft(
  p_actor_id uuid,
  p_application_id uuid,
  p_inspection_date date default null,
  p_checklist jsonb default '{}'::jsonb,
  p_observations jsonb default '{}'::jsonb,
  p_remarks text default '',
  p_result public.inspection_result default null
)
returns public.inspections
language plpgsql
set search_path = ''
as $$
declare
  v_app public.applications;
  v_row public.inspections;
begin
  perform public.mv_require_actor(p_actor_id, array['officer']::public.user_role[]);

  select * into v_app from public.applications where id = p_application_id for update;
  if not found or v_app.assigned_officer_id is distinct from p_actor_id then
    perform public.mv_raise('MV004', 'Application not found in your assigned cases');
  end if;
  if v_app.status <> 'ASSIGNED' then
    perform public.mv_raise('MV002', format('Cannot record an inspection in %s status', v_app.status));
  end if;
  if p_inspection_date is not null and p_inspection_date > (now() at time zone 'Asia/Kolkata')::date then
    perform public.mv_raise('MV003', 'Inspection date cannot be in the future');
  end if;

  insert into public.inspections (application_id, attempt_no, officer_id, inspection_date, checklist, observations, remarks, result)
  values (v_app.id, v_app.attempt_no, p_actor_id, p_inspection_date,
          coalesce(p_checklist, '{}'::jsonb), coalesce(p_observations, '{}'::jsonb), coalesce(p_remarks, ''), p_result)
  on conflict (application_id, attempt_no) do update
     set inspection_date = excluded.inspection_date,
         checklist = excluded.checklist,
         observations = excluded.observations,
         remarks = excluded.remarks,
         result = excluded.result
  returning * into v_row;

  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC: officer attaches an uploaded photo (file already in Storage)
-- ---------------------------------------------------------------------------
create or replace function public.mv_add_inspection_photo(
  p_actor_id uuid,
  p_inspection_id uuid,
  p_storage_path text,
  p_content_type text,
  p_size_bytes integer,
  p_caption text default '',
  p_captured_at timestamptz default null
)
returns public.inspection_photos
language plpgsql
set search_path = ''
as $$
declare
  v_ins public.inspections;
  v_row public.inspection_photos;
begin
  perform public.mv_require_actor(p_actor_id, array['officer']::public.user_role[]);

  select * into v_ins from public.inspections where id = p_inspection_id for update;
  if not found or v_ins.officer_id <> p_actor_id then
    perform public.mv_raise('MV004', 'Inspection not found');
  end if;
  if v_ins.status <> 'DRAFT' then
    perform public.mv_raise('MV002', 'Photos can only be added to a draft inspection');
  end if;
  if (select count(*) from public.inspection_photos where inspection_id = v_ins.id) >= 10 then
    perform public.mv_raise('MV003', 'A maximum of 10 photos is allowed per inspection');
  end if;
  -- Storage paths are namespaced by inspection to prevent cross-case reuse.
  if p_storage_path not like v_ins.application_id::text || '/' || v_ins.id::text || '/%' then
    perform public.mv_raise('MV003', 'Photo path does not belong to this inspection');
  end if;

  insert into public.inspection_photos (inspection_id, storage_path, caption, content_type, size_bytes, captured_at, uploaded_by)
  values (v_ins.id, p_storage_path, coalesce(p_caption, ''), p_content_type, p_size_bytes, p_captured_at, p_actor_id)
  returning * into v_row;
  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC: officer submits the inspection; application moves to INSPECTED
-- ---------------------------------------------------------------------------
create or replace function public.mv_submit_inspection(
  p_actor_id uuid,
  p_application_id uuid
)
returns public.inspections
language plpgsql
set search_path = ''
as $$
declare
  v_app public.applications;
  v_ins public.inspections;
begin
  perform public.mv_require_actor(p_actor_id, array['officer']::public.user_role[]);

  select * into v_app from public.applications where id = p_application_id for update;
  if not found or v_app.assigned_officer_id is distinct from p_actor_id then
    perform public.mv_raise('MV004', 'Application not found in your assigned cases');
  end if;
  if v_app.status <> 'ASSIGNED' then
    perform public.mv_raise('MV002', format('Cannot submit an inspection in %s status', v_app.status));
  end if;

  select * into v_ins from public.inspections
  where application_id = v_app.id and attempt_no = v_app.attempt_no
  for update;
  if not found then
    perform public.mv_raise('MV002', 'Save the inspection before submitting');
  end if;
  if v_ins.result is null or v_ins.inspection_date is null then
    perform public.mv_raise('MV003', 'Inspection date and result are required');
  end if;
  if v_ins.result = 'FAIL' and length(trim(v_ins.remarks)) = 0 then
    perform public.mv_raise('MV003', 'Remarks are required when the inspection result is FAIL');
  end if;
  if not exists (select 1 from public.inspection_photos where inspection_id = v_ins.id) then
    perform public.mv_raise('MV003', 'At least one inspection photograph is required');
  end if;

  update public.inspections set status = 'SUBMITTED', submitted_at = now()
  where id = v_ins.id returning * into v_ins;

  update public.applications set status = 'INSPECTED' where id = v_app.id;

  perform public.mv_audit(p_actor_id, 'inspection.submitted', 'inspection', v_ins.id, null,
    jsonb_build_object('application_id', v_app.id, 'attempt_no', v_app.attempt_no, 'result', v_ins.result));
  return v_ins;
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC: laboratory submits findings for its assignment
-- ---------------------------------------------------------------------------
create or replace function public.mv_submit_lab_report(
  p_actor_id uuid,
  p_lab_assignment_id uuid,
  p_findings text,
  p_result public.inspection_result,
  p_measurements jsonb default '{}'::jsonb,
  p_report_path text default null
)
returns public.lab_reports
language plpgsql
set search_path = ''
as $$
declare
  v_la public.lab_assignments;
  v_app public.applications;
  v_row public.lab_reports;
begin
  perform public.mv_require_actor(p_actor_id, array['lab']::public.user_role[]);

  select * into v_la from public.lab_assignments where id = p_lab_assignment_id for update;
  if not found or v_la.lab_user_id <> p_actor_id then
    perform public.mv_raise('MV004', 'Lab assignment not found');
  end if;
  if v_la.status <> 'ASSIGNED' then
    perform public.mv_raise('MV002', 'Findings were already submitted for this assignment');
  end if;
  select * into v_app from public.applications where id = v_la.application_id;
  if v_app.attempt_no <> v_la.attempt_no or v_app.status not in ('ASSIGNED', 'INSPECTED') then
    perform public.mv_raise('MV002', 'This lab assignment is no longer open');
  end if;

  insert into public.lab_reports (lab_assignment_id, findings, measurements, result, report_path, submitted_by)
  values (v_la.id, p_findings, coalesce(p_measurements, '{}'::jsonb), p_result, p_report_path, p_actor_id)
  returning * into v_row;

  update public.lab_assignments set status = 'REPORTED' where id = v_la.id;

  perform public.mv_audit(p_actor_id, 'lab.report_submitted', 'application', v_la.application_id, null,
    jsonb_build_object('lab_report_id', v_row.id, 'result', v_row.result));
  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC: authorised approver approves or rejects an inspected application
-- ---------------------------------------------------------------------------
create or replace function public.mv_decide_application(
  p_actor_id uuid,
  p_application_id uuid,
  p_decision public.application_status,
  p_reason text default null
)
returns public.applications
language plpgsql
set search_path = ''
as $$
declare
  v_actor public.profiles;
  v_app public.applications;
begin
  v_actor := public.mv_require_actor(p_actor_id, array['admin', 'officer']::public.user_role[]);
  if not v_actor.can_approve then
    perform public.mv_raise('MV001', 'You do not hold approval authority');
  end if;
  if p_decision not in ('APPROVED', 'REJECTED') then
    perform public.mv_raise('MV003', 'Decision must be APPROVED or REJECTED');
  end if;
  if p_decision = 'REJECTED' and (p_reason is null or length(trim(p_reason)) = 0) then
    perform public.mv_raise('MV003', 'A reason is required to reject an application');
  end if;

  select * into v_app from public.applications where id = p_application_id for update;
  if not found then
    perform public.mv_raise('MV004', 'Application not found');
  end if;
  if v_app.status <> 'INSPECTED' then
    perform public.mv_raise('MV002', format('Cannot decide an application in %s status', v_app.status));
  end if;
  -- Separation of duties: the inspecting officer cannot approve their own case.
  if v_app.assigned_officer_id = p_actor_id then
    perform public.mv_raise('MV001', 'The inspecting officer cannot decide their own case');
  end if;

  perform public.mv_set_context(p_actor_id, p_reason);
  update public.applications
     set status = p_decision, decision_reason = nullif(trim(coalesce(p_reason, '')), ''),
         decided_by = p_actor_id, decided_at = now()
   where id = v_app.id
  returning * into v_app;

  if p_decision = 'REJECTED' then
    update public.instruments set status = 'rejected' where id = v_app.instrument_id;
  end if;

  perform public.mv_audit(p_actor_id,
    case when p_decision = 'APPROVED' then 'application.approved' else 'application.rejected' end,
    'application', v_app.id,
    jsonb_build_object('status', 'INSPECTED'),
    jsonb_build_object('status', v_app.status, 'reason', v_app.decision_reason));
  return v_app;
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC: merchant resubmits a rejected application (new attempt)
-- ---------------------------------------------------------------------------
create or replace function public.mv_resubmit_application(
  p_actor_id uuid,
  p_application_id uuid,
  p_notes text default ''
)
returns public.applications
language plpgsql
set search_path = ''
as $$
declare
  v_app public.applications;
begin
  perform public.mv_require_actor(p_actor_id, array['merchant']::public.user_role[]);

  select * into v_app from public.applications
  where id = p_application_id and applicant_id = p_actor_id
  for update;
  if not found then
    perform public.mv_raise('MV004', 'Application not found');
  end if;
  if v_app.status <> 'REJECTED' then
    perform public.mv_raise('MV002', 'Only rejected applications can be resubmitted');
  end if;

  perform public.mv_set_context(p_actor_id, nullif(p_notes, ''));
  update public.applications
     set status = 'SUBMITTED',
         attempt_no = attempt_no + 1,
         assigned_officer_id = null,
         assigned_at = null,
         decision_reason = null,
         decided_by = null,
         decided_at = null,
         applicant_notes = coalesce(nullif(p_notes, ''), applicant_notes),
         submitted_at = now()
   where id = v_app.id
  returning * into v_app;

  update public.instruments set status = 'pending_verification' where id = v_app.instrument_id;

  perform public.mv_audit(p_actor_id, 'application.resubmitted', 'application', v_app.id,
    jsonb_build_object('status', 'REJECTED', 'attempt_no', v_app.attempt_no - 1),
    jsonb_build_object('status', v_app.status, 'attempt_no', v_app.attempt_no));
  return v_app;
end;
$$;

-- ---------------------------------------------------------------------------
-- Certificates: number reservation + atomic issuance
-- The API reserves a number, computes the HMAC with its server-only key over
-- (certificate_number | serial | expiry_date), then calls mv_issue_certificate.
-- ---------------------------------------------------------------------------
create or replace function public.mv_reserve_certificate_number()
returns text
language sql
volatile
set search_path = ''
as $$
  select 'MV-' || to_char(now() at time zone 'Asia/Kolkata', 'YYYY') || '-'
         || lpad(nextval('public.certificate_number_seq')::text, 6, '0');
$$;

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
begin
  v_actor := public.mv_require_actor(p_actor_id, array['admin', 'officer']::public.user_role[]);
  if not v_actor.can_approve then
    perform public.mv_raise('MV001', 'You do not hold certificate issuing authority');
  end if;

  select * into v_app from public.applications where id = p_application_id for update;
  if not found then
    perform public.mv_raise('MV004', 'Application not found');
  end if;
  if v_app.status <> 'APPROVED' then
    perform public.mv_raise('MV002', 'Certificates can only be issued for APPROVED applications');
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
      'location', v_instr.location
    )
  )
  returning * into v_cert;

  update public.applications set status = 'CERTIFICATE_ISSUED' where id = v_app.id;
  update public.instruments set status = 'verified' where id = v_instr.id;

  perform public.mv_audit(p_actor_id, 'certificate.issued', 'certificate', v_cert.id, null,
    jsonb_build_object('certificate_number', v_cert.certificate_number, 'application_id', v_app.id,
                       'expiry_date', v_cert.expiry_date, 'key_id', v_cert.key_id));
  return v_cert;
end;
$$;

create or replace function public.mv_set_certificate_pdf_path(
  p_actor_id uuid,
  p_certificate_id uuid,
  p_pdf_path text
)
returns void
language plpgsql
set search_path = ''
as $$
begin
  perform public.mv_require_actor(p_actor_id, array['admin', 'officer']::public.user_role[]);
  update public.certificates set pdf_path = p_pdf_path where id = p_certificate_id;
  if not found then
    perform public.mv_raise('MV004', 'Certificate not found');
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC: admin revokes a certificate
-- ---------------------------------------------------------------------------
create or replace function public.mv_revoke_certificate(
  p_actor_id uuid,
  p_certificate_id uuid,
  p_reason text
)
returns public.certificates
language plpgsql
set search_path = ''
as $$
declare
  v_cert public.certificates;
  v_before public.certificate_status;
begin
  perform public.mv_require_actor(p_actor_id, array['admin']::public.user_role[]);
  if p_reason is null or length(trim(p_reason)) = 0 then
    perform public.mv_raise('MV003', 'A reason is required to revoke a certificate');
  end if;

  select * into v_cert from public.certificates where id = p_certificate_id for update;
  if not found then
    perform public.mv_raise('MV004', 'Certificate not found');
  end if;
  if v_cert.status = 'REVOKED' then
    perform public.mv_raise('MV002', 'Certificate is already revoked');
  end if;

  v_before := v_cert.status;
  update public.certificates
     set status = 'REVOKED', revoked_at = now(), revoked_by = p_actor_id, revoked_reason = trim(p_reason)
   where id = v_cert.id
  returning * into v_cert;

  update public.instruments set status = 'revoked' where id = v_cert.instrument_id;

  perform public.mv_audit(p_actor_id, 'certificate.revoked', 'certificate', v_cert.id,
    jsonb_build_object('status', v_before),
    jsonb_build_object('status', v_cert.status, 'reason', v_cert.revoked_reason));
  return v_cert;
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC: admin changes a user's role / approval authority / status
-- ---------------------------------------------------------------------------
create or replace function public.mv_update_user_access(
  p_actor_id uuid,
  p_user_id uuid,
  p_role public.user_role,
  p_can_approve boolean,
  p_jurisdiction_id uuid,
  p_account_status public.account_status
)
returns public.profiles
language plpgsql
set search_path = ''
as $$
declare
  v_before public.profiles;
  v_after public.profiles;
begin
  perform public.mv_require_actor(p_actor_id, array['admin']::public.user_role[]);
  if p_user_id = p_actor_id then
    perform public.mv_raise('MV001', 'Administrators cannot change their own access');
  end if;

  select * into v_before from public.profiles where id = p_user_id for update;
  if not found then
    perform public.mv_raise('MV004', 'User not found');
  end if;

  update public.profiles
     set role = p_role, can_approve = p_can_approve,
         jurisdiction_id = p_jurisdiction_id, account_status = p_account_status
   where id = p_user_id
  returning * into v_after;

  perform public.mv_audit(p_actor_id, 'user.access_changed', 'profile', p_user_id,
    jsonb_build_object('role', v_before.role, 'can_approve', v_before.can_approve,
                       'jurisdiction_id', v_before.jurisdiction_id, 'account_status', v_before.account_status),
    jsonb_build_object('role', v_after.role, 'can_approve', v_after.can_approve,
                       'jurisdiction_id', v_after.jurisdiction_id, 'account_status', v_after.account_status));
  return v_after;
end;
$$;

-- ---------------------------------------------------------------------------
-- Daily expiry sweep (idempotent; safe to run any number of times per day)
--   days_left = expiry_date - today
--   EXPIRING_SOON when 0 <= days_left <= 30, EXPIRED when days_left < 0
--   DAY_30 reminder for 15 < days_left <= 30
--   DAY_15 reminder for 0 < days_left <= 15
--   DAY_0  reminder for -7 <= days_left <= 0 (grace window for missed runs)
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
    where c.status <> 'REVOKED'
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

-- ---------------------------------------------------------------------------
-- Privileges: workflow RPCs are callable ONLY by the backend (service_role).
-- PostgREST exposes public functions to anon/authenticated by default, so we
-- revoke explicitly.
-- ---------------------------------------------------------------------------
do $$
declare
  fn text;
begin
  for fn in
    select p.oid::regprocedure::text
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'mv\_%'
  loop
    execute format('revoke all on function %s from public, anon, authenticated', fn);
    execute format('grant execute on function %s to service_role', fn);
  end loop;
end;
$$;
