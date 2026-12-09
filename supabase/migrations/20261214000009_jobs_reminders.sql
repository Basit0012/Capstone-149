-- Phase 8: scheduled jobs, reminder read state, abandoned upload cleanup.
--
-- 1. mv_run_daily_expiry: the expiry sweep behind a transaction-scoped
--    advisory lock, so overlapping runs (several API instances, pg_cron and a
--    manual run) never race. The sweep itself is already idempotent.
-- 2. mv_mark_reminders_read: merchants mark their own reminders as read.
-- 3. upload_intents: every signed upload URL handed to an officer is recorded,
--    so photos that were uploaded but never attached can be found and deleted.
-- 4. mv_job_status: last run of each job, for the admin jobs screen.

-- ---------------------------------------------------------------------------
-- Daily expiry run (serialised)
-- ---------------------------------------------------------------------------
create or replace function public.mv_run_daily_expiry(
  p_today date default (now() at time zone 'Asia/Kolkata')::date
)
returns jsonb
language plpgsql
set search_path = ''
as $$
begin
  if not pg_try_advisory_xact_lock(hashtext('metriverify.expiry_sweep')) then
    return jsonb_build_object('run_date', p_today, 'skipped', true, 'reason', 'another run is in progress');
  end if;
  return public.mv_run_expiry_sweep(p_today) || jsonb_build_object('skipped', false);
end;
$$;

-- ---------------------------------------------------------------------------
-- Reminders: mark as read (own reminders only)
-- ---------------------------------------------------------------------------
create or replace function public.mv_mark_reminders_read(
  p_actor_id uuid,
  p_reminder_ids uuid[] default null  -- null = all of the actor's unread reminders
)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_count integer;
begin
  perform public.mv_require_actor(p_actor_id, array['merchant']::public.user_role[]);
  if p_reminder_ids is not null and cardinality(p_reminder_ids) > 100 then
    perform public.mv_raise('MV003', 'At most 100 reminders can be updated at once');
  end if;
  update public.reminder_logs
     set read_at = now()
   where owner_id = p_actor_id
     and read_at is null
     and (p_reminder_ids is null or id = any (p_reminder_ids));
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Reminders are written only by the sweep; afterwards only read_at may change (once).
create or replace function public.mv_reminder_logs_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    perform public.mv_raise('MV002', 'Reminders cannot be deleted');
  end if;
  if (to_jsonb(new) - 'read_at' - 'delivery_status') <> (to_jsonb(old) - 'read_at' - 'delivery_status')
     or (old.read_at is not null and new.read_at is distinct from old.read_at) then
    perform public.mv_raise('MV002', 'Reminders cannot be changed');
  end if;
  return new;
end;
$$;
-- Certificates are never deleted, so the cascade on reminder_logs never fires.
create trigger reminder_logs_guard before update or delete on public.reminder_logs
  for each row execute function public.mv_reminder_logs_guard();

-- ---------------------------------------------------------------------------
-- Upload intents (service role only)
-- ---------------------------------------------------------------------------
create table if not exists public.upload_intents (
  storage_path text primary key check (length(storage_path) <= 300),
  inspection_id uuid not null references public.inspections (id),
  officer_id uuid not null references public.profiles (id),
  created_at timestamptz not null default now()
);
create index if not exists upload_intents_created_idx on public.upload_intents (created_at);

alter table public.upload_intents enable row level security;
revoke all on table public.upload_intents from anon, authenticated;
-- No policies: browser roles cannot see it at all.

create or replace function public.mv_record_upload_intent(
  p_actor_id uuid,
  p_inspection_id uuid,
  p_storage_path text
)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_ins public.inspections;
begin
  perform public.mv_require_actor(p_actor_id, array['officer']::public.user_role[]);
  select * into v_ins from public.inspections where id = p_inspection_id;
  if not found or v_ins.officer_id <> p_actor_id then
    perform public.mv_raise('MV004', 'Inspection not found');
  end if;
  if v_ins.status <> 'DRAFT' then
    perform public.mv_raise('MV002', 'Photos can only be added to a draft inspection');
  end if;
  if p_storage_path not like v_ins.application_id::text || '/' || v_ins.id::text || '/%' then
    perform public.mv_raise('MV003', 'Photo path does not belong to this inspection');
  end if;
  insert into public.upload_intents (storage_path, inspection_id, officer_id)
  values (p_storage_path, v_ins.id, p_actor_id)
  on conflict (storage_path) do nothing;
end;
$$;

/** Upload URLs older than the cutoff whose file was never attached as evidence. */
create or replace function public.mv_stale_upload_intents(p_older_than_hours integer default 24, p_limit integer default 500)
returns table (storage_path text)
language sql
stable
set search_path = ''
as $$
  select u.storage_path
  from public.upload_intents u
  where u.created_at < now() - make_interval(hours => greatest(p_older_than_hours, 1))
    and not exists (select 1 from public.inspection_photos p where p.storage_path = u.storage_path)
  order by u.created_at
  limit least(greatest(p_limit, 1), 1000);
$$;

/** Forgets intents after the job deleted their files (or confirmed they were attached). */
create or replace function public.mv_finish_upload_cleanup(p_paths text[], p_removed integer)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_count integer;
begin
  delete from public.upload_intents u
   where u.storage_path = any (coalesce(p_paths, '{}'))
     and not exists (select 1 from public.inspection_photos p where p.storage_path = u.storage_path);
  get diagnostics v_count = row_count;
  -- Attached photos no longer need their intent either.
  delete from public.upload_intents u
   where u.created_at < now() - interval '24 hours'
     and exists (select 1 from public.inspection_photos p where p.storage_path = u.storage_path);
  perform public.mv_audit(null, 'job.upload_cleanup', 'job', null, null, null,
    jsonb_build_object('run_at', now(), 'files_removed', p_removed, 'intents_cleared', v_count));
  return v_count;
end;
$$;

-- ---------------------------------------------------------------------------
-- Job status for the admin screen
-- ---------------------------------------------------------------------------
create or replace function public.mv_job_status()
returns table (action text, last_run_at timestamptz, last_result jsonb, runs_last_7_days integer)
language sql
stable
set search_path = ''
as $$
  select j.action,
         (select l.created_at from public.audit_logs l where l.action = j.action order by l.id desc limit 1),
         (select l.metadata from public.audit_logs l where l.action = j.action order by l.id desc limit 1),
         (select count(*)::integer from public.audit_logs l
           where l.action = j.action and l.created_at > now() - interval '7 days')
  from (values ('job.expiry_sweep'), ('job.upload_cleanup')) as j (action);
$$;

create index if not exists audit_logs_action_idx on public.audit_logs (action, id desc);

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------
revoke all on function public.mv_run_daily_expiry(date) from public, anon, authenticated;
revoke all on function public.mv_mark_reminders_read(uuid, uuid[]) from public, anon, authenticated;
revoke all on function public.mv_reminder_logs_guard() from public, anon, authenticated;
revoke all on function public.mv_record_upload_intent(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.mv_stale_upload_intents(integer, integer) from public, anon, authenticated;
revoke all on function public.mv_finish_upload_cleanup(text[], integer) from public, anon, authenticated;
revoke all on function public.mv_job_status() from public, anon, authenticated;
grant execute on function public.mv_run_daily_expiry(date) to service_role;
grant execute on function public.mv_mark_reminders_read(uuid, uuid[]) to service_role;
grant execute on function public.mv_record_upload_intent(uuid, uuid, text) to service_role;
grant execute on function public.mv_stale_upload_intents(integer, integer) to service_role;
grant execute on function public.mv_finish_upload_cleanup(text[], integer) to service_role;
grant execute on function public.mv_job_status() to service_role;
grant select, insert, delete on table public.upload_intents to service_role;
