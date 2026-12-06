-- 0090 acceptance on a disposable replay database (never live).
--
-- Proves the four promises the migration makes:
--   1. a week's writing can be saved without inventing an old-course task row;
--   2. a draft is one row per learner/week/source, and only its owner (or
--      staff) can read it;
--   3. Delete my data clears drafts and still reports every recording path;
--   4. the retention job expires abandoned drafts and reports how many.
--
-- Every write happens inside this script's transaction and is rolled back at
-- the end, so it is safe to run against the replayed CI database.

begin;

do $$
declare
  v_learner uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_teacher uuid := gen_random_uuid();
  v_count int;
  v_result jsonb;
  v_definition text;
  v_updated timestamptz;
begin
  insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data, aud, role)
  values
    (v_learner, 'work-a-' || left(v_learner::text, 8) || '@example.test', '{}', '{}', 'authenticated', 'authenticated'),
    (v_other, 'work-b-' || left(v_other::text, 8) || '@example.test', '{}', '{}', 'authenticated', 'authenticated'),
    (v_teacher, 'work-c-' || left(v_teacher::text, 8) || '@example.test', '{}', '{}', 'authenticated', 'authenticated');
  update public.profiles set role = 'learner' where id in (v_learner, v_other);
  update public.profiles set role = 'teacher' where id = v_teacher;

  -- 1. A syllabus week's writing is stored without a writing_tasks row.
  insert into public.writing_submissions (user_id, week_number, source, body, word_count, status, feedback)
  values (v_learner, 4, 'week', 'A saved Week 4 answer.', 4, 'evaluated', '{"summary":"ok"}'::jsonb);
  select count(*) into v_count from public.writing_submissions
    where user_id = v_learner and week_number = 4 and source = 'week' and task_id is null;
  if v_count <> 1 then raise exception 'Weekly writing must save without a task id (found %)', v_count; end if;

  -- The old course path still works: a task id with no week.
  begin
    insert into public.writing_submissions (user_id, body, word_count, status)
    values (v_learner, 'No target at all', 4, 'evaluated');
    raise exception 'A submission with neither a task nor a week must be rejected';
  exception when check_violation then
    null; -- expected: writing_submissions_target_check
  end;

  -- A week outside 1..32 is rejected.
  begin
    insert into public.writing_submissions (user_id, week_number, source, body, word_count, status)
    values (v_learner, 33, 'week', 'x', 1, 'evaluated');
    raise exception 'Week 33 must be rejected';
  exception when check_violation then
    null;
  end;

  -- Labs speaking saves without a speaking_tasks row.
  insert into public.speaking_attempts (user_id, week_number, source, transcript, status)
  values (v_learner, 4, 'labs', 'A Labs take.', 'evaluated');
  select count(*) into v_count from public.speaking_attempts
    where user_id = v_learner and week_number = 4 and task_id is null;
  if v_count <> 1 then raise exception 'Labs speaking must save without a task id (found %)', v_count; end if;

  -- 2. One draft per learner/week/source, and only the owner can read it.
  insert into public.writing_drafts (user_id, week_number, source, text)
  values (v_learner, 4, 'week', 'Draft one.');
  begin
    insert into public.writing_drafts (user_id, week_number, source, text)
    values (v_learner, 4, 'week', 'Draft two.');
    raise exception 'A second draft for the same learner/week/source must be rejected';
  exception when unique_violation then
    null;
  end;

  -- Free practice (no week) is unique per learner/source as well.
  insert into public.writing_drafts (user_id, week_number, source, text)
  values (v_learner, null, '', 'Free draft one.');
  begin
    insert into public.writing_drafts (user_id, week_number, source, text)
    values (v_learner, null, '', 'Free draft two.');
    raise exception 'A second free draft must be rejected';
  exception when unique_violation then
    null;
  end;

  -- The touch trigger keeps updated_at current.
  -- now() is fixed for the whole transaction, so compare against a clearly
  -- older timestamp instead of the row's own (identical) now().
  update public.writing_drafts set updated_at = now() - interval '2 days'
    where user_id = v_learner and week_number = 4;
  update public.writing_drafts set text = 'Draft one, edited.'
    where user_id = v_learner and week_number = 4;
  select updated_at into v_updated from public.writing_drafts where user_id = v_learner and week_number = 4;
  if v_updated < now() - interval '1 day' then
    raise exception 'writing_drafts_touch did not move updated_at';
  end if;


  -- RLS: the learner sees only their own draft; staff may read it. RLS only
  -- applies to a non-owner role, so the reads run as `authenticated` with the
  -- matching JWT subject, exactly as they do through PostgREST.
  perform set_config('test.draft_learner', v_learner::text, true);
  perform set_config('test.draft_other', v_other::text, true);
  perform set_config('test.draft_teacher', v_teacher::text, true);
end $$;

-- RLS only applies to a non-owner role, so these reads run as `authenticated`
-- with the matching JWT subject, exactly as they do through PostgREST.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('test.draft_learner'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
declare n integer;
begin
  select count(*) into n from public.writing_drafts;
  if n <> 2 then raise exception 'The learner must see exactly their own two drafts, saw %', n; end if;
end $$;
reset role;

select set_config('request.jwt.claims', json_build_object('sub', current_setting('test.draft_other'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
declare n integer;
begin
  select count(*) into n from public.writing_drafts;
  if n <> 0 then raise exception 'Another learner must not read these drafts, saw %', n; end if;
end $$;
reset role;

select set_config('request.jwt.claims', json_build_object('sub', current_setting('test.draft_teacher'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
declare n integer;
begin
  select count(*) into n from public.writing_drafts where user_id = current_setting('test.draft_learner')::uuid;
  if n <> 2 then raise exception 'A teacher must be able to read a learner draft, saw %', n; end if;
end $$;
reset role;

-- Back to the owner connection for the rest of the script.
do $$
declare
  v_learner uuid := current_setting('test.draft_learner')::uuid;
  v_other uuid := current_setting('test.draft_other')::uuid;
  v_result jsonb;
  v_definition text;
begin
  -- An anonymous role has no policy at all on the table.
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'writing_drafts'
             and roles @> array['anon']::name[]) then
    raise exception 'Anon must have no policy on writing_drafts';
  end if;

  -- 3. Delete my data clears drafts and reports the recording paths.
  insert into public.week_speaking_attempts (id, user_id, week_number, notes, first_recording_path, first_transcript)
  values (gen_random_uuid(), v_learner, 4, '[]'::jsonb, v_learner::text || '/week-speaking/4/take-1.webm', 'hello');
  perform set_config('request.jwt.claim.sub', v_learner::text, true);
  select public.delete_my_learning_data() into v_result;
  if (v_result->>'deleted')::boolean is not true then raise exception 'Deletion did not report success'; end if;
  if exists (select 1 from public.writing_drafts where user_id = v_learner) then
    raise exception 'Delete my data must clear writing_drafts';
  end if;
  if exists (select 1 from public.writing_submissions where user_id = v_learner) then
    raise exception 'Delete my data must clear weekly writing';
  end if;
  if jsonb_array_length(v_result->'audio_paths') < 1 then
    raise exception 'Delete my data must report the recording paths it found: %', v_result;
  end if;

  -- 4. The retention job expires only stale drafts, and counts them.
  insert into public.writing_drafts (user_id, week_number, source, text) values (v_learner, 4, 'week', 'stale');
  insert into public.writing_drafts (user_id, week_number, source, text) values (v_other, 4, 'week', 'fresh');
  -- Age the row directly: writing_drafts_touch stamps updated_at on any UPDATE,
  -- which is correct for a real edit and useless for simulating an abandoned one.
  alter table public.writing_drafts disable trigger writing_drafts_touch;
  update public.writing_drafts set updated_at = now() - interval '13 months' where user_id = v_learner;
  alter table public.writing_drafts enable trigger writing_drafts_touch;
  v_result := public.cleanup_expired_retention_data();
  if (v_result->>'drafts_deleted')::int < 1 then
    raise exception 'The retention job must report expired drafts: %', v_result;
  end if;
  if exists (select 1 from public.writing_drafts where user_id = v_learner) then
    raise exception 'A 13-month-old draft must be expired';
  end if;
  if not exists (select 1 from public.writing_drafts where user_id = v_other) then
    raise exception 'A fresh draft must be kept';
  end if;

  -- 5. Coverage guard and the 0080 table-rewrite trap.
  if not (public.verify_delete_my_learning_data_coverage()->>'covered')::boolean then
    raise exception 'Deletion coverage: %', public.verify_delete_my_learning_data_coverage();
  end if;
  select pg_get_functiondef('public.delete_my_learning_data()'::regprocedure) into v_definition;
  if position('week_speaking_takes' in v_definition) = 0 or position('week_sentence_practice' in v_definition) = 0 then
    raise exception 'Deletion body lost its 0080/0059 branches while being patched';
  end if;
end $$;

rollback;
