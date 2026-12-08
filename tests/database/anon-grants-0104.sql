-- 0104 proof, run only AFTER 0104 is applied (CI, replay and the live-apply
-- rehearsal). Every statement is wrapped in a transaction that is rolled back,
-- so this file leaves no data behind.
begin;

create or replace function pg_temp.as_anon(stmt text) returns text
language plpgsql as $$
declare result text;
begin
  set local role anon;
  begin
    execute stmt;
    result := null;
  exception when others then
    result := sqlstate || ': ' || sqlerrm;
  end;
  reset role;
  return result;
end $$;

do $$
declare
  err text;
  rel text;
  stmt text;
  v_cnt int;
begin
  -- A. Learner tables are not readable or writable by anon (RLS was already
  --    denying these; now the grant is gone too).
  foreach rel in array array['profiles', 'enrollments', 'lesson_progress', 'xp_events',
      'writing_submissions', 'subscriptions', 'stripe_events', 'ai_usage_events',
      'ai_evaluation_cache', 'syllabus_input_items', 'syllabus_week_details',
      'placement_questions', 'teacher_feedback', 'issue_reports'] loop
    err := pg_temp.as_anon(format('select 1 from public.%I limit 1', rel));
    if err is null or left(err, 5) <> '42501' then
      raise exception '0104: anon SELECT on % should be denied (42501), got %', rel, coalesce(err, 'success');
    end if;
  end loop;

  -- B. The seven _safe views accept no anon writes (the trial-proven exposure).
  foreach stmt in array array[
    'update public.placement_questions_safe set id = id',
    'delete from public.placement_questions_safe',
    'update public.syllabus_input_items_safe set id = id',
    'delete from public.syllabus_input_items_safe',
    'delete from public.syllabus_week_details_safe',
    'delete from public.placement_texts_safe',
    'delete from public.syllabus_checkpoint_items_safe',
    'delete from public.syllabus_assessments_safe',
    'delete from public.syllabus_grammar_items_safe'
  ] loop
    err := pg_temp.as_anon(stmt);
    if err is null or left(err, 5) <> '42501' then
      raise exception '0104: anon write "%" should be denied (42501), got %', stmt, coalesce(err, 'success');
    end if;
  end loop;

  -- C. Views no code reads are not readable by anon at all.
  foreach rel in array array['syllabus_assessments_safe', 'syllabus_grammar_items_safe',
      'syllabus_checkpoint_items_safe', 'syllabus_input_items_safe'] loop
    err := pg_temp.as_anon(format('select 1 from public.%I limit 1', rel));
    if err is null or left(err, 5) <> '42501' then
      raise exception '0104: anon SELECT on % should be denied (42501), got %', rel, coalesce(err, 'success');
    end if;
  end loop;

  -- D. Definer functions: anon cannot execute the revoked ones.
  foreach stmt in array array[
    'select public.record_activity(gen_random_uuid(), current_date)',
    'select public.evaluate_badges()',
    'select public.teacher_get_roster()',
    'select public.get_ai_eval_cache(''x'')'
  ] loop
    err := pg_temp.as_anon(stmt);
    if err is null or left(err, 5) <> '42501' then
      raise exception '0104: anon call "%" should be denied (42501), got %', stmt, coalesce(err, 'success');
    end if;
  end loop;

  -- E. is_teacher() is revoked (0015's intent), and is_staff() is revoked too
  --    (0106's owner-approved decision). The one anon-role policy that used to
  --    reference is_staff() — "public read placement questions" — is narrowed
  --    to {authenticated} by 0106, and no anon-role policy calls is_staff().
  err := pg_temp.as_anon('select public.is_teacher()');
  if err is null or left(err, 5) <> '42501' then
    raise exception '0104: anon call "is_teacher()" should be denied (42501), got %', coalesce(err, 'success');
  end if;
  err := pg_temp.as_anon('select public.is_staff()');
  if err is null or left(err, 5) <> '42501' then
    raise exception '0106: anon call "is_staff()" should be denied (42501), got %', coalesce(err, 'success');
  end if;

  -- E2. Placement questions for a signed-out visitor (0106): the safe view
  --     still answers, with rows; the base table stays unreadable.
  err := pg_temp.as_anon('select count(*) from public.placement_questions_safe');
  if err is not null then
    raise exception '0106: anon cannot read placement_questions_safe: %', err;
  end if;
  set local role anon;
  select count(*) into v_cnt from public.placement_questions_safe;
  reset role;
  if v_cnt < 1 then
    raise exception '0106: placement_questions_safe returned no rows to anon';
  end if;
  err := pg_temp.as_anon('select 1 from public.placement_questions limit 1');
  if err is null or left(err, 5) <> '42501' then
    raise exception '0106: anon read the placement_questions base table, got %', coalesce(err, 'success');
  end if;

  raise notice '0104 anon denials: all as expected';
end $$;

-- F. The signup trigger still fires with anon/PUBLIC EXECUTE revoked from
--    handle_new_user(). A trigger's EXECUTE check happens at CREATE TRIGGER time.
do $$
declare
  uid uuid := gen_random_uuid();
  got int;
begin
  insert into auth.users (id, email, aud, role) values (uid, 'anon-0104-probe@example.test', 'authenticated', 'authenticated');
  select count(*) into got from public.profiles where id = uid;
  if got <> 1 then
    raise exception '0104: on_auth_user_created did not create a profile (got %)', got;
  end if;
  raise notice '0104 trigger: signup still creates a profile';
end $$;

-- G. Future tables get no anon privileges (default ACL changed for postgres).
create table public.anon_0104_default_acl_probe (id int);
do $$
begin
  if has_table_privilege('anon', 'public.anon_0104_default_acl_probe', 'select')
     or has_table_privilege('anon', 'public.anon_0104_default_acl_probe', 'insert') then
    raise exception '0104: a new table in public still grants anon privileges';
  end if;
  raise notice '0104 default ACL: new tables grant anon nothing';
end $$;

rollback;
