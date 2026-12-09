-- Phase 5: assignment helpers and inspection evidence management.

-- ---------------------------------------------------------------------------
-- Eligible assignees for a case, with current workload.
--   officers: active, same jurisdiction as the application
--   labs:     active laboratory users (labs may serve several districts)
-- open_cases: officer -> applications ASSIGNED to them;
--             lab     -> lab assignments not yet REPORTED
-- ---------------------------------------------------------------------------
create or replace function public.mv_eligible_assignees(
  p_application_id uuid,
  p_role public.user_role
)
returns table (id uuid, full_name text, organization text, jurisdiction_id uuid, open_cases integer)
language plpgsql
stable
set search_path = ''
as $$
declare
  v_jurisdiction uuid;
begin
  if p_role not in ('officer', 'lab') then
    perform public.mv_raise('MV003', 'role must be officer or lab');
  end if;
  select a.jurisdiction_id into v_jurisdiction from public.applications a where a.id = p_application_id;
  if not found then
    perform public.mv_raise('MV004', 'Application not found');
  end if;

  return query
  select p.id, p.full_name, p.organization, p.jurisdiction_id,
         case
           when p_role = 'officer' then (
             select count(*)::int from public.applications a
             where a.assigned_officer_id = p.id and a.status = 'ASSIGNED')
           else (
             select count(*)::int from public.lab_assignments la
             where la.lab_user_id = p.id and la.status = 'ASSIGNED')
         end
  from public.profiles p
  where p.role = p_role
    and p.account_status = 'active'
    and (p_role = 'lab' or p.jurisdiction_id = v_jurisdiction)
  -- positional: OUT parameter names would otherwise be ambiguous in plpgsql
  order by 5 asc, 2 asc;
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC: officer removes a photo from a DRAFT inspection.
-- Returns the storage path so the API can delete the object.
-- ---------------------------------------------------------------------------
create or replace function public.mv_remove_inspection_photo(
  p_actor_id uuid,
  p_photo_id uuid
)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_photo public.inspection_photos;
  v_ins public.inspections;
begin
  perform public.mv_require_actor(p_actor_id, array['officer']::public.user_role[]);

  select * into v_photo from public.inspection_photos where id = p_photo_id for update;
  if not found then
    perform public.mv_raise('MV004', 'Photo not found');
  end if;
  select * into v_ins from public.inspections where id = v_photo.inspection_id for update;
  if v_ins.officer_id <> p_actor_id then
    perform public.mv_raise('MV004', 'Photo not found');
  end if;
  if v_ins.status <> 'DRAFT' then
    perform public.mv_raise('MV002', 'Photos of a submitted inspection cannot be removed');
  end if;

  delete from public.inspection_photos where id = v_photo.id;
  return v_photo.storage_path;
end;
$$;

-- Submitted evidence is permanent for every writer.
create or replace function public.mv_inspection_photos_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.inspections i
    where i.id = old.inspection_id and i.status = 'SUBMITTED'
  ) then
    perform public.mv_raise('MV002', 'Evidence of a submitted inspection is permanent');
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

create trigger inspection_photos_guard
  before update or delete on public.inspection_photos
  for each row execute function public.mv_inspection_photos_guard();

-- Lab reports are permanent once filed.
create or replace function public.mv_lab_reports_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform public.mv_raise('MV002', 'Laboratory reports cannot be changed once submitted');
  return null;
end;
$$;

create trigger lab_reports_guard
  before update or delete on public.lab_reports
  for each row execute function public.mv_lab_reports_guard();

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------
revoke all on function public.mv_eligible_assignees(uuid, public.user_role) from public, anon, authenticated;
revoke all on function public.mv_remove_inspection_photo(uuid, uuid) from public, anon, authenticated;
revoke all on function public.mv_inspection_photos_guard() from public, anon, authenticated;
revoke all on function public.mv_lab_reports_guard() from public, anon, authenticated;
grant execute on function public.mv_eligible_assignees(uuid, public.user_role) to service_role;
grant execute on function public.mv_remove_inspection_photo(uuid, uuid) to service_role;
