\set ON_ERROR_STOP on
-- 0106 (authenticated revoke, placement-policy narrowing, course-audio listing
-- policy): the proof for the owner-approved scope. Run AFTER 0106 on a disposable
-- replay. Every statement runs in one transaction and rolls back, so no rows or
-- objects are left behind.

begin;

-- 0106 proof: the learner-facing outcomes, end to end. Every statement runs in
-- one transaction and rolls back.
create or replace function pg_temp.as_user(stmt text, uid uuid) returns text
language plpgsql as $$
declare result text;
begin
  perform set_config('request.jwt.claim.sub', uid::text, true);
  set local role authenticated;
  begin
    execute stmt;
    result := null;
  exception when others then
    result := sqlstate || ': ' || sqlerrm;
  end;
  reset role;
  return result;
end $$;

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
  u1 uuid := gen_random_uuid();
  u2 uuid := gen_random_uuid();
  err text;
  s text;
  v_course uuid;
  v_module uuid;
  v_lesson uuid;
  v_cnt int;
  v_xp int;
  v_stmt text;
begin
  -- Seed two learners; the signup trigger creates their profiles.
  insert into auth.users (id, aud, role, email) values
    (u1, 'authenticated', 'authenticated', '0106-u1@example.test'),
    (u2, 'authenticated', 'authenticated', '0106-u2@example.test');

  -- A. The ten revoked DEFINER functions are denied (42501) to a signed-in
  --    learner. Revokes also hold for anon and PUBLIC (asserted in the
  --    migration's post-check; repeated here for the learner path).
  foreach s in array array[
    'select public.enforce_output_before_progress()',
    'select public.handle_new_user()',
    'select public.import_curriculum_preference()',
    'select public.record_activity(gen_random_uuid(), current_date)',
    'select public.reward_checkpoint()',
    'select public.reward_lesson_completion()',
    'select public.reward_speaking_attempt()',
    'select public.reward_writing_submission()',
    'select public.get_ai_eval_cache(''probe'')',
    'select public.set_ai_eval_cache(''probe'', ''writing'', ''test'', ''{}''::jsonb)'
  ] loop
    err := pg_temp.as_user(s, u1);
    if err is null or left(err, 5) <> '42501' then
      raise exception '0106: learner call "%" should be denied (42501), got %', s, coalesce(err, 'success');
    end if;
  end loop;

  -- B. The signup and completion triggers still fire with EXECUTE revoked:
  --    the trigger check happens at CREATE TRIGGER time, not at fire time.
  if not exists (select 1 from public.profiles where id = u1) then
    raise exception '0106: on_auth_user_created did not create a profile after the handle_new_user revoke';
  end if;

  insert into public.courses (slug, title, description, total_hours)
    values ('0106-test-course', '0106 test course', 'test only', 1)
    returning id into v_course;
  insert into public.modules (course_id, module_number, title, summary, lesson_start, lesson_end, vocabulary_topic)
    values (v_course, 903, '0106 test module', 'test only', 903, 904, 'test')
    returning id into v_module;
  insert into public.lessons (course_id, module_id, lesson_number, module_lesson_number, title, objective, can_do, primary_skill, output_required)
    values (v_course, v_module, 903, 1, '0106 lesson', 'test', 'test', 'grammar', false)
    returning id into v_lesson;
  insert into public.lesson_progress (user_id, lesson_id, status)
    values (u1, v_lesson, 'completed');
  select count(*) into v_xp
    from public.xp_events
    where user_id = u1 and source = 'lesson' and ref_id = v_lesson;
  if v_xp < 1 then
    raise exception '0106: lesson_progress_reward (reward_lesson_completion) did not fire after the revoke';
  end if;

  -- C. The app's real paths still work as the signed-in learner: the RPCs the
  --    app calls with the user's JWT are all still executable and callable.
  perform set_config('request.jwt.claim.sub', u1::text, true);
  set local role authenticated;
  perform (public.get_ai_usage_status() ->> 'tier');
  perform public.refresh_current_week();
  perform public.evaluate_badges();
  perform public.reserve_issue_report();
  perform public.mark_teacher_feedback_seen();
  reset role;

  -- The privilege check the app's RPC client depends on, for the keep-list.
  if not (
    has_function_privilege('authenticated', 'public.apply_fsrs_review(text,uuid,review_grade,timestamp with time zone,integer,numeric,numeric,smallint,smallint,integer,integer)', 'EXECUTE')
    and has_function_privilege('authenticated', 'public.apply_review_grade(text,uuid,review_grade,timestamp with time zone,integer,numeric,numeric,smallint,smallint,integer,integer,timestamp with time zone,boolean,integer)', 'EXECUTE')
    and has_function_privilege('authenticated', 'public.consume_ai_usage(text,integer)', 'EXECUTE')
    and has_function_privilege('authenticated', 'public.log_ai_request(text,text,smallint,integer,boolean,integer,integer,integer,integer,numeric,text)', 'EXECUTE')
    and has_function_privilege('authenticated', 'public.reveal_error_card_hint(uuid)', 'EXECUTE')
    and has_function_privilege('authenticated', 'public.review_vocab_card(uuid,review_grade)', 'EXECUTE')
    and has_function_privilege('authenticated', 'public.teacher_add_feedback(text,uuid,text,jsonb)', 'EXECUTE')
    and has_function_privilege('authenticated', 'public.teacher_get_roster()', 'EXECUTE')
    and has_function_privilege('authenticated', 'public.teacher_set_pilot(uuid,boolean)', 'EXECUTE')
    and has_function_privilege('authenticated', 'public.teacher_submit_review(text,uuid,text,text,text,text)', 'EXECUTE')
    and has_function_privilege('authenticated', 'public.teacher_get_data_deletion_generations()', 'EXECUTE')
  ) then
    raise exception '0106: the app lost EXECUTE on a function it calls';
  end if;

  -- C2. consume_ai_usage: p_units <= 0 is rejected (22023), and the normal
  --     app path still counts usage. (Live already enforces p_units < 1; this
  --     pins that behaviour. The body is deliberately not rewritten by 0106.)
  err := pg_temp.as_user('select public.consume_ai_usage(''/api/writing/correct'', 0)', u1);
  if err is null or left(err, 5) <> '22023' then
    raise exception '0106: consume_ai_usage with 0 units should fail (22023), got %', coalesce(err, 'success');
  end if;
  err := pg_temp.as_user('select public.consume_ai_usage(''/api/writing/correct'', -3)', u1);
  if err is null or left(err, 5) <> '22023' then
    raise exception '0106: consume_ai_usage with negative units should fail (22023), got %', coalesce(err, 'success');
  end if;
  perform set_config('request.jwt.claim.sub', u1::text, true);
  set local role authenticated;
  select (public.consume_ai_usage('/api/writing/correct', 1)->>'allowed') into err;
  reset role;
  if err is distinct from 'true' then
    raise exception '0106: the normal consume_ai_usage path did not allow 1 unit';
  end if;
  select count(*) into v_cnt
    from public.ai_usage_events
    where user_id = u1 and endpoint = '/api/writing/correct' and units = 1;
  if v_cnt <> 1 then
    raise exception '0106: the normal consume_ai_usage path did not count the unit';
  end if;

  -- D. is_staff(): anon is denied, a signed-in learner gets a boolean (false).
  err := pg_temp.as_anon('select public.is_staff()');
  if err is null or left(err, 5) <> '42501' then
    raise exception '0106: anon call "is_staff()" should be denied (42501), got %', coalesce(err, 'success');
  end if;
  perform set_config('request.jwt.claim.sub', u1::text, true);
  set local role authenticated;
  if public.is_staff() then
    raise exception '0106: learner is_staff() returned true';
  end if;
  reset role;

  -- E. Placement questions: a signed-out visitor still reads the safe view
  --    (with rows), cannot read the base table, and no anon-role policy
  --    references is_staff() any more.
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
  select count(*) into v_cnt
    from pg_policies
    where roles::text like '%anon%'
      and (qual ilike '%is_staff%' or with_check ilike '%is_staff%');
  if v_cnt <> 0 then
    raise exception '0106: anon-role policies still reference is_staff()';
  end if;
  select count(*) into v_cnt
    from pg_policies
    where schemaname = 'public' and tablename = 'placement_questions'
      and policyname = 'public read placement questions'
      and roles::text = '{authenticated}'
      and cmd = 'SELECT'
      and replace(qual, ' ', '') = 'is_staff()';
  if v_cnt <> 1 then
    raise exception '0106: the placement-questions policy is not the narrowed authenticated is_staff() policy';
  end if;

  -- F. course-audio: the listing policy is gone and anon cannot see a single
  --    object in the bucket, even with a row present. Public-URL playback does
  --    not depend on any policy and is not exercised here.
  insert into storage.objects (bucket_id, name) values ('course-audio', '0106-probe/silence.wav');
  set local role anon;
  select count(*) into v_cnt from storage.objects where bucket_id = 'course-audio';
  reset role;
  if v_cnt <> 0 then
    raise exception '0106: anon can still see course-audio objects';
  end if;
  select count(*) into v_cnt
    from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname = 'public read course audio';
  if v_cnt <> 0 then
    raise exception '0106: the public read course audio storage policy still exists';
  end if;

  -- G. The eight replay-present non-definer functions carry the pinned
  --     search_path. (The live-only two-argument get_due_cards overload is
  --     checked only where it exists.)
  select count(*) into v_cnt
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.oid::regprocedure::text in (
       'touch_updated_at()', 'level_for_xp(integer)', 'get_learner_dashboard()',
       'strip_answer_fields(jsonb)', 'import_course(jsonb)', 'import_assessments(jsonb)',
       'get_due_cards(integer)',
       'get_ai_observability_summary(integer)')
     and coalesce(p.proconfig, '{}'::text[]) = array['search_path=pg_catalog, public, pg_temp'];
  if v_cnt <> 8 then
    raise exception '0106: only % of the eight replay-present non-definer functions are pinned to the search_path', v_cnt;
  end if;
  select count(*) into v_cnt
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'get_due_cards' and p.pronargs = 2
     and coalesce(p.proconfig, '{}'::text[]) is distinct from array['search_path=pg_catalog, public, pg_temp'];
  if v_cnt <> 0 then
    raise exception '0106: the present two-argument get_due_cards overload is not pinned';
  end if;

  raise notice '0106 authenticated revoke: all as expected';
end $$;

rollback;
