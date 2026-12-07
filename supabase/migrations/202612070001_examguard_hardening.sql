-- Forward migration for existing ExamGuard installations. Additive and non-destructive.
alter table public.profiles add column if not exists active boolean not null default true;
alter table public.exams add column if not exists status text not null default 'draft';
do $$ begin
  if not exists (select 1 from pg_constraint where conname='exams_status_check') then
    alter table public.exams add constraint exams_status_check check (status in ('draft','published','closed','archived'));
  end if;
end $$;
alter table public.attempts add column if not exists graded_by uuid references public.profiles(id);
alter table public.attempts add column if not exists graded_at timestamptz;
alter table public.attempts add column if not exists grading_feedback text;
alter table public.attempts add column if not exists timed_out boolean not null default false;

create table if not exists public.exam_assignments (
  exam_id uuid not null references public.exams(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  assigned_at timestamptz not null default now(),
  primary key (exam_id, student_id)
);
create index if not exists exam_assignments_student_idx on public.exam_assignments(student_id, exam_id);
create table if not exists public.answer_grades (
  answer_id uuid primary key references public.answers(id) on delete cascade,
  awarded_points numeric(8,2) not null check (awarded_points >= 0),
  feedback text not null default '',
  graded_by uuid not null references public.profiles(id),
  graded_at timestamptz not null default now()
);
-- Keep blank rows so unanswered short answers can still be explicitly graded as zero.
insert into public.answers(attempt_id,question_id,response_text)
select a.id,q.id,'' from public.attempts a join public.questions q on q.exam_id=a.exam_id
on conflict(attempt_id,question_id) do nothing;

alter table public.exam_assignments enable row level security;
alter table public.answer_grades enable row level security;
drop policy if exists "students read open exams and admins all" on public.exams;
create policy "students read open exams and admins all" on public.exams for select using (
  public.is_admin() or (auth.uid() is not null and status='published' and exists(select 1 from public.exam_assignments ea where ea.exam_id=id and ea.student_id=auth.uid()))
);
drop policy if exists "admins manage questions" on public.questions;
create policy "admins read questions" on public.questions for select using (public.is_admin());
create policy "admins insert draft questions" on public.questions for insert with check (
  public.is_admin() and exists(select 1 from public.exams e where e.id=questions.exam_id and e.status='draft')
  and not exists(select 1 from public.attempts a where a.exam_id=questions.exam_id)
);
create policy "admins update draft questions" on public.questions for update using (
  public.is_admin() and exists(select 1 from public.exams e where e.id=questions.exam_id and e.status='draft')
  and not exists(select 1 from public.attempts a where a.exam_id=questions.exam_id)
) with check (
  public.is_admin() and exists(select 1 from public.exams e where e.id=questions.exam_id and e.status='draft')
  and not exists(select 1 from public.attempts a where a.exam_id=questions.exam_id)
);
create policy "admins delete draft questions" on public.questions for delete using (
  public.is_admin() and exists(select 1 from public.exams e where e.id=questions.exam_id and e.status='draft')
  and not exists(select 1 from public.attempts a where a.exam_id=questions.exam_id)
);
create policy "admin manage assignments" on public.exam_assignments for all using (public.is_admin()) with check (public.is_admin());
create policy "student read own assignment" on public.exam_assignments for select using (student_id=auth.uid() or public.is_admin());
create policy "admin manage grades" on public.answer_grades for all using (public.is_admin()) with check (public.is_admin());
create policy "student read released grades" on public.answer_grades for select using (
  exists(select 1 from public.answers an join public.attempts at on at.id=an.attempt_id join public.exams ex on ex.id=at.exam_id where an.id=answer_id and at.student_id=auth.uid() and ex.results_released)
);

-- Restrict direct attempt reads so unreleased objective/manual marks cannot be fetched over REST.
revoke select on public.attempts from authenticated;
revoke select (score, manual_score, graded_by, graded_at, grading_feedback) on public.attempts from authenticated;
grant select (id, exam_id, student_id, status, started_at, deadline_at, submitted_at, timed_out, violation_count, flagged_for_review, created_at) on public.attempts to authenticated;

drop function if exists public.start_exam_attempt(uuid);
create function public.start_exam_attempt(p_exam_id uuid)
returns table(attempt_id uuid,started_at timestamptz,deadline_at timestamptz,status public.attempt_status,violation_count integer) language plpgsql security definer set search_path = public
as $$
declare v_user uuid := auth.uid(); v_exam public.exams; v_attempt public.attempts;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  if not exists(select 1 from public.profiles where id=v_user and role='student' and active) then raise exception 'Active student account required'; end if;
  select * into v_exam from public.exams where id=p_exam_id;
  if not found or v_exam.status <> 'published' then raise exception 'Exam is not available'; end if;
  if not exists(select 1 from public.exam_assignments where exam_id=p_exam_id and student_id=v_user) then raise exception 'Exam is not assigned to this student'; end if;
  if (select count(*) from public.questions where exam_id=p_exam_id) <> 20 then raise exception 'Exam is not configured correctly'; end if;
  if v_exam.opens_at is not null and now()<v_exam.opens_at then raise exception 'Exam has not opened'; end if;
  if v_exam.closes_at is not null and now()>v_exam.closes_at then raise exception 'Exam is closed'; end if;
  insert into public.attempts(exam_id,student_id,deadline_at)
  values(p_exam_id,v_user,least(now()+make_interval(mins=>v_exam.duration_minutes),coalesce(v_exam.closes_at,'infinity'::timestamptz)))
  on conflict(exam_id,student_id) do nothing;
  select * into v_attempt from public.attempts where exam_id=p_exam_id and student_id=v_user;
  if v_attempt.status='in_progress' and now()<v_attempt.deadline_at then
    insert into public.answers(attempt_id,question_id,response_text)
    select v_attempt.id,q.id,'' from public.questions q where q.exam_id=p_exam_id on conflict(attempt_id,question_id) do nothing;
  end if;
  return query select v_attempt.id,v_attempt.started_at,v_attempt.deadline_at,v_attempt.status,v_attempt.violation_count;
end; $$;

create or replace function public.save_attempt_answer(p_attempt_id uuid,p_question_id uuid,p_response text)
returns boolean language plpgsql security definer set search_path = public
as $$
declare v_attempt public.attempts;
begin
  select * into v_attempt from public.attempts where id=p_attempt_id and student_id=auth.uid() for update;
  if not found or v_attempt.status<>'in_progress' then raise exception 'Attempt is no longer active'; end if;
  if now()>=v_attempt.deadline_at then perform public.submit_exam_attempt(p_attempt_id); return false; end if;
  if length(p_response)>3000 then raise exception 'Answer is too long'; end if;
  if not exists(select 1 from public.questions where id=p_question_id and exam_id=v_attempt.exam_id) then raise exception 'Question does not belong to attempt'; end if;
  insert into public.answers(attempt_id,question_id,response_text,updated_at) values(p_attempt_id,p_question_id,p_response,now())
  on conflict(attempt_id,question_id) do update set response_text=excluded.response_text,updated_at=now();
  return true;
end; $$;

create or replace function public.record_attempt_violation(p_attempt_id uuid,p_event text)
returns table(event_count integer,flagged boolean) language plpgsql security definer set search_path = public
as $$
declare v_attempt public.attempts;
begin
  if p_event not in ('tab_hidden','window_blur','fullscreen_exit','copy_attempt','paste_attempt','context_menu') then raise exception 'Invalid event'; end if;
  select * into v_attempt from public.attempts where id=p_attempt_id and student_id=auth.uid() for update;
  if not found or v_attempt.status<>'in_progress' or now()>=v_attempt.deadline_at then raise exception 'Attempt is no longer active'; end if;
  if exists(select 1 from public.violations where attempt_id=p_attempt_id and event_type=p_event and occurred_at>now()-interval '2 seconds') then
    return query select v_attempt.violation_count,v_attempt.flagged_for_review; return;
  end if;
  insert into public.violations(attempt_id,event_type) values(p_attempt_id,p_event);
  select a.violation_count,a.flagged_for_review into event_count,flagged from public.attempts a where a.id=p_attempt_id;
  return next;
end; $$;

create or replace function public.publish_exam(p_exam_id uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare v_count integer;
begin
  if not public.is_admin() then raise exception 'Administrator required'; end if;
  select count(*) into v_count from public.questions where exam_id=p_exam_id;
  if v_count<>20 then raise exception 'An exam must contain exactly 20 questions before publishing'; end if;
  update public.exams set status='published' where id=p_exam_id and status<>'archived';
  if not found then raise exception 'Exam not found or archived'; end if;
end; $$;

create or replace function public.move_exam_question(p_question_id uuid,p_direction text)
returns void language plpgsql security definer set search_path = public
as $$
declare v_exam uuid; v_position integer; v_swap_id uuid; v_swap_position integer;
begin
  if not public.is_admin() then raise exception 'Administrator required'; end if;
  if p_direction not in ('up','down') then raise exception 'Invalid direction'; end if;
  select exam_id,position into v_exam,v_position from public.questions where id=p_question_id;
  if not found then raise exception 'Question not found'; end if;
  perform 1 from public.exams where id=v_exam and status='draft' for update;
  if not found then raise exception 'Questions can only be reordered while the exam is a draft'; end if;
  if exists(select 1 from public.attempts where exam_id=v_exam) then raise exception 'Questions cannot be reordered after an attempt'; end if;
  if p_direction='up' then
    select id,position into v_swap_id,v_swap_position from public.questions where exam_id=v_exam and position<v_position order by position desc limit 1;
  else
    select id,position into v_swap_id,v_swap_position from public.questions where exam_id=v_exam and position>v_position order by position asc limit 1;
  end if;
  if v_swap_id is null then return; end if;
  update public.questions set position=-2147483648 where id=p_question_id;
  update public.questions set position=v_position where id=v_swap_id;
  update public.questions set position=v_swap_position where id=p_question_id;
end; $$;

grant execute on function public.start_exam_attempt(uuid) to authenticated;
grant execute on function public.save_attempt_answer(uuid,uuid,text) to authenticated;
grant execute on function public.record_attempt_violation(uuid,text) to authenticated;
grant execute on function public.publish_exam(uuid) to authenticated;
grant execute on function public.move_exam_question(uuid,text) to authenticated;

create or replace function public.expire_exam_attempts()
returns integer language plpgsql security definer set search_path = public
as $$
declare v_count integer;
begin
  update public.attempts a set status='submitted',submitted_at=now(),timed_out=true,
    score=coalesce((select sum(q.points) from public.questions q join public.answers an on an.question_id=q.id and an.attempt_id=a.id
      where q.exam_id=a.exam_id and q.question_type<>'short_answer' and an.response_text=q.answer_key),0),
    manual_score=case when not exists(select 1 from public.questions where exam_id=a.exam_id and question_type='short_answer') then 0 else manual_score end
  where a.status='in_progress' and a.deadline_at<=now();
  get diagnostics v_count=row_count;
  return v_count;
end; $$;
update public.attempts a set manual_score=0 where a.status='submitted' and a.manual_score is null and not exists(select 1 from public.questions q where q.exam_id=a.exam_id and q.question_type='short_answer');
revoke all on function public.expire_exam_attempts() from public,anon,authenticated;
grant execute on function public.expire_exam_attempts() to service_role;

do $$
begin
  execute 'create extension if not exists pg_cron';
  if not exists(select 1 from cron.job where jobname='examguard-expire-attempts') then
    perform cron.schedule('examguard-expire-attempts','* * * * *','select public.expire_exam_attempts()');
  end if;
exception when others then
  raise notice 'pg_cron unavailable; configure a trusted scheduler to call public.expire_exam_attempts() every minute.';
end $$;

create or replace function public.set_exam_assignments(p_exam_id uuid,p_student_ids uuid[])
returns void language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_admin() then raise exception 'Administrator required'; end if;
  if not exists(select 1 from public.exams where id=p_exam_id) then raise exception 'Exam not found'; end if;
  if exists(select 1 from unnest(coalesce(p_student_ids,'{}'::uuid[])) as u(student_id) left join public.profiles p on p.id=u.student_id where p.id is null or p.role<>'student' or not p.active) then
    raise exception 'Assignments must reference active student accounts';
  end if;
  delete from public.exam_assignments where exam_id=p_exam_id;
  insert into public.exam_assignments(exam_id,student_id) select p_exam_id,u.student_id from unnest(coalesce(p_student_ids,'{}'::uuid[])) as u(student_id) on conflict do nothing;
end; $$;
grant execute on function public.set_exam_assignments(uuid,uuid[]) to authenticated;

-- Critical writes go through validated RPCs; direct REST writes bypass cross-table checks/debouncing.
revoke insert,update on public.answers from authenticated;
grant select on public.answers to authenticated;
revoke insert on public.violations from authenticated;

create or replace function public.submit_exam_attempt(p_attempt_id uuid)
returns boolean language plpgsql security definer set search_path = public
as $$
declare v_attempt public.attempts; v_score numeric(8,2);
begin
  select * into v_attempt from public.attempts where id=p_attempt_id and student_id=auth.uid() for update;
  if not found then raise exception 'Attempt not found'; end if;
  if v_attempt.status='submitted' then return true; end if;
  select coalesce(sum(q.points) filter(where an.response_text=q.answer_key and q.question_type<>'short_answer'),0) into v_score
  from public.questions q left join public.answers an on an.question_id=q.id and an.attempt_id=p_attempt_id where q.exam_id=v_attempt.exam_id;
  update public.attempts set status='submitted',submitted_at=now(),timed_out=(now()>=v_attempt.deadline_at),score=v_score,
    manual_score=case when not exists(select 1 from public.questions where exam_id=v_attempt.exam_id and question_type='short_answer') then 0 else manual_score end
  where id=p_attempt_id;
  return true;
end; $$;
grant execute on function public.submit_exam_attempt(uuid) to authenticated;

-- New PostgreSQL functions are executable by PUBLIC unless revoked explicitly.
revoke all on function public.start_exam_attempt(uuid) from public,anon;
revoke all on function public.submit_exam_attempt(uuid) from public,anon;
revoke all on function public.save_attempt_answer(uuid,uuid,text) from public,anon;
revoke all on function public.record_attempt_violation(uuid,text) from public,anon;
revoke all on function public.publish_exam(uuid) from public,anon;
revoke all on function public.move_exam_question(uuid,text) from public,anon;
revoke all on function public.set_exam_assignments(uuid,uuid[]) from public,anon;
grant execute on function public.start_exam_attempt(uuid) to authenticated;
grant execute on function public.submit_exam_attempt(uuid) to authenticated;
grant execute on function public.save_attempt_answer(uuid,uuid,text) to authenticated;
grant execute on function public.record_attempt_violation(uuid,text) to authenticated;
grant execute on function public.publish_exam(uuid) to authenticated;
grant execute on function public.move_exam_question(uuid,text) to authenticated;
grant execute on function public.set_exam_assignments(uuid,uuid[]) to authenticated;
