-- Phase 6: approval decisions and audit read paths.
--
-- 1. Delegated approver officers may only decide cases in their own
--    jurisdiction (admins with approval authority may decide any case).
-- 2. Anyone who can see a case can see the names of the people on it
--    (applicant, inspecting officer, laboratories) - needed by approvers,
--    who are not themselves counterparts on the case.
-- 3. mv_case_audit: the full audit trail of one case across its
--    application, inspection and certificate records (admin, via the API).

-- ---------------------------------------------------------------------------
-- RPC: approver records the final decision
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
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
begin
  v_actor := public.mv_require_actor(p_actor_id, array['admin', 'officer']::public.user_role[]);
  if not v_actor.can_approve then
    perform public.mv_raise('MV001', 'You do not hold approval authority');
  end if;
  if p_decision not in ('APPROVED', 'REJECTED') then
    perform public.mv_raise('MV003', 'Decision must be APPROVED or REJECTED');
  end if;
  if p_decision = 'REJECTED' and v_reason is null then
    perform public.mv_raise('MV003', 'A reason is required to reject an application');
  end if;
  if v_reason is not null and length(v_reason) > 2000 then
    perform public.mv_raise('MV003', 'Reason must be 2000 characters or fewer');
  end if;

  select * into v_app from public.applications where id = p_application_id for update;
  if not found then
    perform public.mv_raise('MV004', 'Application not found');
  end if;
  if v_actor.role = 'officer' and v_actor.jurisdiction_id is distinct from v_app.jurisdiction_id then
    -- Indistinguishable from "not found" for an approver outside the jurisdiction.
    perform public.mv_raise('MV004', 'Application not found');
  end if;
  if v_app.status <> 'INSPECTED' then
    perform public.mv_raise('MV002', format('Cannot decide an application in %s status', v_app.status));
  end if;
  -- Separation of duties: the inspecting officer cannot decide their own case.
  if v_app.assigned_officer_id = p_actor_id then
    perform public.mv_raise('MV001', 'The inspecting officer cannot decide their own case');
  end if;

  perform public.mv_set_context(p_actor_id, v_reason);
  update public.applications
     set status = p_decision, decision_reason = v_reason,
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
    jsonb_build_object('status', v_app.status, 'reason', v_app.decision_reason,
                       'attempt_no', v_app.attempt_no));
  return v_app;
end;
$$;

-- ---------------------------------------------------------------------------
-- Profile visibility: self, admin, or anyone on a case the viewer can see.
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
               or a.decided_by = p_profile_id
               or exists (select 1 from public.lab_assignments la
                          where la.application_id = a.id and la.lab_user_id = p_profile_id))
          and public.mv_can_view_application(a.id)
      );
$$;

-- ---------------------------------------------------------------------------
-- Case audit trail (service role only; the API restricts it to admins)
-- ---------------------------------------------------------------------------
create or replace function public.mv_case_audit(p_application_id uuid)
returns table (
  id bigint,
  actor_id uuid,
  actor_name text,
  actor_role public.user_role,
  action text,
  entity_type text,
  entity_id uuid,
  before_state jsonb,
  after_state jsonb,
  metadata jsonb,
  created_at timestamptz
)
language sql
stable
set search_path = ''
as $$
  select l.id, l.actor_id, p.full_name, p.role, l.action, l.entity_type, l.entity_id,
         l.before_state, l.after_state, l.metadata, l.created_at
  from public.audit_logs l
  left join public.profiles p on p.id = l.actor_id
  where (l.entity_type = 'application' and l.entity_id = p_application_id)
     or (l.entity_type = 'inspection' and l.entity_id in
          (select i.id from public.inspections i where i.application_id = p_application_id))
     or (l.entity_type = 'certificate' and l.entity_id in
          (select c.id from public.certificates c where c.application_id = p_application_id))
  order by l.created_at, l.id;
$$;

revoke all on function public.mv_decide_application(uuid, uuid, public.application_status, text) from public, anon, authenticated;
grant execute on function public.mv_decide_application(uuid, uuid, public.application_status, text) to service_role;
revoke all on function public.mv_case_audit(uuid) from public, anon, authenticated;
grant execute on function public.mv_case_audit(uuid) to service_role;
revoke all on function public.mv_can_view_profile(uuid) from public, anon;
grant execute on function public.mv_can_view_profile(uuid) to authenticated, service_role;
