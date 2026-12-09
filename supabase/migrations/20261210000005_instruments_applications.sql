-- Phase 4: instrument registry and application submission.
--   * mv_register_instrument / mv_update_instrument (audited, owner-checked)
--   * instruments guard: owner immutable; identity frozen once certified
--   * friendlier conflict errors (MV005) for duplicates
--   * profiles visible to the other parties of a case (officer <-> merchant)

-- MV005 = conflict (duplicate / already exists)

-- ---------------------------------------------------------------------------
-- Instrument guard (every writer)
-- ---------------------------------------------------------------------------
create or replace function public.mv_instruments_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.owner_id <> old.owner_id then
    perform public.mv_raise('MV002', 'Instrument ownership cannot be changed');
  end if;
  if (new.serial_number <> old.serial_number
      or new.manufacturer <> old.manufacturer
      or new.instrument_type <> old.instrument_type)
     and exists (select 1 from public.certificates c where c.instrument_id = old.id) then
    perform public.mv_raise('MV002', 'Identifying details of a certified instrument cannot be changed');
  end if;
  return new;
end;
$$;

create trigger instruments_guard
  before update on public.instruments
  for each row execute function public.mv_instruments_guard();

-- ---------------------------------------------------------------------------
-- RPC: merchant registers an instrument
-- ---------------------------------------------------------------------------
create or replace function public.mv_register_instrument(
  p_actor_id uuid,
  p_instrument_type public.instrument_type,
  p_manufacturer text,
  p_model text,
  p_serial_number text,
  p_capacity text,
  p_accuracy_class text,
  p_location text,
  p_jurisdiction_id uuid
)
returns public.instruments
language plpgsql
set search_path = ''
as $$
declare
  v_row public.instruments;
begin
  perform public.mv_require_actor(p_actor_id, array['merchant']::public.user_role[]);

  if not exists (select 1 from public.jurisdictions where id = p_jurisdiction_id and is_active) then
    perform public.mv_raise('MV003', 'Select an active jurisdiction');
  end if;

  begin
    insert into public.instruments (
      owner_id, instrument_type, manufacturer, model, serial_number, capacity, accuracy_class, location, jurisdiction_id
    )
    values (
      p_actor_id, p_instrument_type, trim(p_manufacturer), trim(p_model), trim(p_serial_number),
      trim(p_capacity), coalesce(nullif(trim(p_accuracy_class), ''), 'Class III'), trim(p_location), p_jurisdiction_id
    )
    returning * into v_row;
  exception when unique_violation then
    perform public.mv_raise('MV005', 'An instrument with this manufacturer and serial number is already registered');
  end;

  perform public.mv_audit(p_actor_id, 'instrument.registered', 'instrument', v_row.id, null, to_jsonb(v_row));
  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC: merchant edits an instrument (only before certification, and only
-- while no application is open for it). NULL parameters mean "unchanged".
-- ---------------------------------------------------------------------------
create or replace function public.mv_update_instrument(
  p_actor_id uuid,
  p_instrument_id uuid,
  p_instrument_type public.instrument_type default null,
  p_manufacturer text default null,
  p_model text default null,
  p_serial_number text default null,
  p_capacity text default null,
  p_accuracy_class text default null,
  p_location text default null,
  p_jurisdiction_id uuid default null
)
returns public.instruments
language plpgsql
set search_path = ''
as $$
declare
  v_before public.instruments;
  v_after public.instruments;
begin
  perform public.mv_require_actor(p_actor_id, array['merchant']::public.user_role[]);

  select * into v_before from public.instruments
  where id = p_instrument_id and owner_id = p_actor_id
  for update;
  if not found then
    perform public.mv_raise('MV004', 'Instrument not found');
  end if;
  if v_before.status not in ('registered', 'rejected') then
    perform public.mv_raise('MV002', 'This instrument cannot be edited while it is under verification or certified');
  end if;
  if exists (select 1 from public.certificates where instrument_id = v_before.id) then
    perform public.mv_raise('MV002', 'Certified instruments cannot be edited');
  end if;
  if p_jurisdiction_id is not null
     and not exists (select 1 from public.jurisdictions where id = p_jurisdiction_id and is_active) then
    perform public.mv_raise('MV003', 'Select an active jurisdiction');
  end if;

  begin
    update public.instruments set
      instrument_type = coalesce(p_instrument_type, instrument_type),
      manufacturer = coalesce(nullif(trim(p_manufacturer), ''), manufacturer),
      model = coalesce(nullif(trim(p_model), ''), model),
      serial_number = coalesce(nullif(trim(p_serial_number), ''), serial_number),
      capacity = coalesce(nullif(trim(p_capacity), ''), capacity),
      accuracy_class = coalesce(nullif(trim(p_accuracy_class), ''), accuracy_class),
      location = coalesce(nullif(trim(p_location), ''), location),
      jurisdiction_id = coalesce(p_jurisdiction_id, jurisdiction_id)
    where id = v_before.id
    returning * into v_after;
  exception when unique_violation then
    perform public.mv_raise('MV005', 'An instrument with this manufacturer and serial number is already registered');
  end;

  perform public.mv_audit(p_actor_id, 'instrument.updated', 'instrument', v_after.id, to_jsonb(v_before), to_jsonb(v_after));
  return v_after;
end;
$$;

-- ---------------------------------------------------------------------------
-- mv_create_application: same rules as before, plus a clear duplicate error.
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

  begin
    insert into public.applications (instrument_id, applicant_id, jurisdiction_id, verification_type, applicant_notes)
    values (v_instrument.id, p_actor_id, v_instrument.jurisdiction_id, p_verification_type, coalesce(p_notes, ''))
    returning * into v_app;
  exception when unique_violation then
    perform public.mv_raise('MV005', 'An application is already open for this instrument');
  end;

  update public.instruments set status = 'pending_verification' where id = v_instrument.id;

  perform public.mv_audit(p_actor_id, 'application.submitted', 'application', v_app.id, null, to_jsonb(v_app));
  return v_app;
end;
$$;

-- Resubmission can also collide with a newer open application.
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
  begin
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
  exception when unique_violation then
    perform public.mv_raise('MV005', 'Another application is already open for this instrument');
  end;

  update public.instruments set status = 'pending_verification' where id = v_app.instrument_id;

  perform public.mv_audit(p_actor_id, 'application.resubmitted', 'application', v_app.id,
    jsonb_build_object('status', 'REJECTED', 'attempt_no', v_app.attempt_no - 1),
    jsonb_build_object('status', v_app.status, 'attempt_no', v_app.attempt_no));
  return v_app;
end;
$$;

-- ---------------------------------------------------------------------------
-- Profile visibility: self, admin, or the counterpart on a case the viewer
-- can see (officer/lab see the applicant; applicant sees the assigned officer
-- and lab). Nobody else.
-- ---------------------------------------------------------------------------
create or replace function public.mv_can_view_profile(p_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_profile_id = auth.uid()
      or public.mv_auth_role() = 'admin'
      or exists (
        select 1 from public.applications a
        where (a.applicant_id = p_profile_id
               or a.assigned_officer_id = p_profile_id
               or exists (select 1 from public.lab_assignments la
                          where la.application_id = a.id and la.lab_user_id = p_profile_id))
          and (a.applicant_id = auth.uid()
               or a.assigned_officer_id = auth.uid()
               or exists (select 1 from public.lab_assignments la
                          where la.application_id = a.id and la.lab_user_id = auth.uid()))
      );
$$;

drop policy profiles_read on public.profiles;
create policy profiles_read on public.profiles
  for select to authenticated
  using (public.mv_can_view_profile(id));

-- ---------------------------------------------------------------------------
-- Privileges for functions created in this migration
-- ---------------------------------------------------------------------------
revoke all on function public.mv_instruments_guard() from public, anon, authenticated;
revoke all on function public.mv_register_instrument(uuid, public.instrument_type, text, text, text, text, text, text, uuid) from public, anon, authenticated;
revoke all on function public.mv_update_instrument(uuid, uuid, public.instrument_type, text, text, text, text, text, text, uuid) from public, anon, authenticated;
revoke all on function public.mv_create_application(uuid, uuid, public.verification_type, text) from public, anon, authenticated;
revoke all on function public.mv_resubmit_application(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.mv_register_instrument(uuid, public.instrument_type, text, text, text, text, text, text, uuid) to service_role;
grant execute on function public.mv_update_instrument(uuid, uuid, public.instrument_type, text, text, text, text, text, text, uuid) to service_role;
grant execute on function public.mv_create_application(uuid, uuid, public.verification_type, text) to service_role;
grant execute on function public.mv_resubmit_application(uuid, uuid, text) to service_role;

revoke all on function public.mv_can_view_profile(uuid) from public, anon;
grant execute on function public.mv_can_view_profile(uuid) to authenticated, service_role;
