-- Phase 9: FAQ chatbot feedback.
--
-- The chatbot itself is stateless: no conversation transcripts are stored.
-- Feedback records which FAQ answer was rated and how, plus an optional
-- comment, so admins can see which answers need work.
--
-- 1. chatbot_feedback.faq_id: the FAQ entry the rating is about (nullable).
-- 2. mv_record_chatbot_feedback: anyone may rate; signed-in users are linked.
-- 3. mv_chatbot_feedback_summary: admin-only counts per FAQ entry and category.
-- 4. mv_chatbot_feedback_recent: admin-only recent comments.

alter table public.chatbot_feedback
  add column if not exists faq_id text
    check (faq_id is null or faq_id ~ '^[a-z0-9-]{1,64}$');

create index if not exists chatbot_feedback_created_idx on public.chatbot_feedback (created_at desc);

-- Feedback is append-only.
create or replace function public.mv_chatbot_feedback_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform public.mv_raise('MV002', 'Chatbot feedback cannot be changed or deleted');
  return null;
end;
$$;

drop trigger if exists chatbot_feedback_immutable on public.chatbot_feedback;
create trigger chatbot_feedback_immutable before update or delete on public.chatbot_feedback
  for each row execute function public.mv_chatbot_feedback_guard();

create or replace function public.mv_record_chatbot_feedback(
  p_actor_id uuid,          -- null for anonymous visitors
  p_category text,
  p_feedback text default '',
  p_faq_id text default null
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid;
  v_text text := btrim(coalesce(p_feedback, ''));
begin
  if p_actor_id is not null then
    perform public.mv_require_actor(p_actor_id, array['merchant', 'officer', 'lab', 'admin']::public.user_role[]);
  end if;
  if p_category is null or p_category not in ('helpful', 'not_helpful', 'wrong', 'other') then
    perform public.mv_raise('MV003', 'Unknown feedback category');
  end if;
  if length(v_text) > 1000 then
    perform public.mv_raise('MV003', 'Feedback must be at most 1000 characters');
  end if;
  if p_faq_id is not null and p_faq_id !~ '^[a-z0-9-]{1,64}$' then
    perform public.mv_raise('MV003', 'Unknown FAQ entry');
  end if;

  insert into public.chatbot_feedback (user_id, category, feedback, faq_id)
  values (p_actor_id, p_category, v_text, p_faq_id)
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.mv_chatbot_feedback_summary(p_actor_id uuid, p_days integer default 30)
returns table (faq_id text, helpful integer, not_helpful integer, wrong integer, other integer, total integer)
language plpgsql
set search_path = ''
as $$
begin
  perform public.mv_require_actor(p_actor_id, array['admin']::public.user_role[]);
  if p_days is null or p_days < 1 or p_days > 365 then
    perform public.mv_raise('MV003', 'Days must be between 1 and 365');
  end if;
  return query
    select f.faq_id,
           count(*) filter (where f.category = 'helpful')::integer,
           count(*) filter (where f.category = 'not_helpful')::integer,
           count(*) filter (where f.category = 'wrong')::integer,
           count(*) filter (where f.category = 'other')::integer,
           count(*)::integer
      from public.chatbot_feedback f
     where f.created_at > now() - make_interval(days => p_days)
     group by f.faq_id
     order by 6 desc, 1 nulls last;
end;
$$;

create or replace function public.mv_chatbot_feedback_recent(p_actor_id uuid, p_limit integer default 50)
returns table (id uuid, faq_id text, category text, feedback text, created_at timestamptz)
language plpgsql
set search_path = ''
as $$
begin
  perform public.mv_require_actor(p_actor_id, array['admin']::public.user_role[]);
  return query
    select f.id, f.faq_id, f.category, f.feedback, f.created_at
      from public.chatbot_feedback f
     where f.feedback <> ''
     order by f.created_at desc, f.id
     limit least(greatest(coalesce(p_limit, 50), 1), 200);
end;
$$;

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------
revoke all on function public.mv_chatbot_feedback_guard() from public, anon, authenticated;
revoke all on function public.mv_record_chatbot_feedback(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.mv_chatbot_feedback_summary(uuid, integer) from public, anon, authenticated;
revoke all on function public.mv_chatbot_feedback_recent(uuid, integer) from public, anon, authenticated;
grant execute on function public.mv_record_chatbot_feedback(uuid, text, text, text) to service_role;
grant execute on function public.mv_chatbot_feedback_summary(uuid, integer) to service_role;
grant execute on function public.mv_chatbot_feedback_recent(uuid, integer) to service_role;
