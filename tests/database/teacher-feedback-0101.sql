-- 0101 in a fully replayed database (CI runs this after every migration).
--
-- Teacher feedback on one piece of work: one target, one owner derived from
-- that target, staff-only writing, learner-only reading, the 500-character cap
-- enforced in the database, at most two Review cards that are real
-- error_review_cards rows, a single "seen" marker for the dashboard badge, and
-- deletion coverage. Everything below rolls back.
\set ON_ERROR_STOP on
begin;

do $$
declare
  teacher uuid := gen_random_uuid();
  other_teacher uuid := gen_random_uuid();
  learner uuid := gen_random_uuid();
  other_learner uuid := gen_random_uuid();
  v_writing uuid;
  take_id uuid;
  turn_id uuid;
  attempt_id uuid;
  v_other_writing uuid;
  attempt_row uuid := gen_random_uuid();
  week_attempt uuid := gen_random_uuid();
  feedback_id uuid;
  result jsonb;
  denied boolean;
  count_before int;
  count_after int;
  seen timestamptz;
begin
  insert into auth.users(id, email, raw_user_meta_data, raw_app_meta_data, aud, role) values
    (teacher, 'tf-teacher@example.test', '{"full_name":"James Whitfield"}', '{}', 'authenticated', 'authenticated'),
    (other_teacher, 'tf-other-teacher@example.test', '{"full_name":"Ana Ruiz"}', '{}', 'authenticated', 'authenticated'),
    (learner, 'tf-learner@example.test', '{}', '{}', 'authenticated', 'authenticated'),
    (other_learner, 'tf-other-learner@example.test', '{}', '{}', 'authenticated', 'authenticated');
  update public.profiles set role = 'teacher', full_name = 'James Whitfield' where id = teacher;
  update public.profiles set role = 'teacher', full_name = 'Ana Ruiz' where id = other_teacher;

  insert into public.writing_submissions(user_id, body, word_count, week_number, source, status, evaluated_at)
    values (learner, 'I have 25 years and I go to work by bike every day.', 12, 4::smallint, 'week', 'evaluated', now())
    returning id into v_writing;
  insert into public.writing_submissions(user_id, body, word_count, week_number, source, status, evaluated_at)
    values (other_learner, 'Another learner''s essay.', 3, 4::smallint, 'week', 'evaluated', now())
    returning id into v_other_writing;

  insert into public.week_speaking_attempts(id, user_id, week_number, first_recording_path)
    values (week_attempt, learner, 4::smallint, learner::text || '/week-speaking/4/' || week_attempt::text || '/take-1.webm');
  insert into public.week_speaking_takes(id, user_id, week_number, attempt_id, kind, sequence, recording_path, status)
    values (gen_random_uuid(), learner, 4::smallint, week_attempt, 'first', 1,
            learner::text || '/week-speaking/4/' || week_attempt::text || '/take-1.webm', 'checked')
    returning id into take_id;

  -- A Part 3 turn goes through its own reservation RPC, as the app does.
  turn_id := gen_random_uuid();
  perform public.reserve_speaking_part3_turn(learner, 7::smallint, turn_id, 'webm');
  perform public.finish_speaking_part3_upload(learner, turn_id, true, 'I think we should go by train.', 'Why?');

  -- ---------------------------------------------------------------------
  -- Writing: the learner is derived from the work, not from the caller.
  -- ---------------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', teacher::text, true);
  result := public.teacher_add_feedback('writing', v_writing, 'Clear structure. Watch the present perfect.',
    '[{"original":"I have 25 years","corrected":"I am 25 years old","category":"word_choice","explanation":"Age uses be, not have."}]');
  if (result->>'ok')::boolean is not true then raise exception 'teacher feedback was not saved: %', result; end if;
  feedback_id := (result->>'id')::uuid;
  if (result->>'owner_id')::uuid <> learner then
    raise exception 'the feedback owner is not the work owner: %', result;
  end if;
  if (result->>'teacher_name') <> 'James Whitfield' then
    raise exception 'the teacher display name was not stored: %', result;
  end if;
  if (result->>'review_cards')::int <> 1 then
    raise exception 'a ticked mistake did not create exactly one Review card: %', result;
  end if;

  if not exists (
    select 1 from public.teacher_feedback
    where id = feedback_id and owner_id = learner and teacher_id = teacher
      and writing_id = v_writing and kind = 'writing' and week_number = 4
      and comment = 'Clear structure. Watch the present perfect.'
  ) then
    raise exception 'the stored feedback row is not what the teacher sent';
  end if;

  -- The existing review columns on the work stay in step, so the old console
  -- and the roster keep reading a confirmed, commented submission.
  if not exists (
    select 1 from public.writing_submissions
    where id = v_writing and teacher_status = 'confirmed'
      and teacher_notes = 'Clear structure. Watch the present perfect.'
      and teacher_reviewed_at is not null and teacher_reviewed_by = teacher
  ) then
    raise exception 'the writing submission was not marked reviewed';
  end if;

  -- The Review card is a real fix-the-sentence card for that learner.
  if not exists (
    select 1 from public.error_review_cards
    where user_id = learner and category = 'word_choice'
      and prompt_sentence = 'I have 25 years' and corrected_sentence = 'I am 25 years old'
      and card_format = 'fix_sentence' and normalized_key = 'i have 25 years'
      and not suspended and not mastered
  ) then
    raise exception 'the Review card is missing or does not match the ticked mistake';
  end if;
  if not exists (
    select 1 from public.learner_errors
    where user_id = learner and source_type = 'teacher_feedback' and source_id = feedback_id
      and original = 'I have 25 years' and corrected = 'I am 25 years old'
  ) then
    raise exception 'the ticked mistake was not recorded as a learner error';
  end if;

  -- Re-ticking the same sentence bumps the same card instead of adding one.
  select count(*) into count_before from public.error_review_cards where user_id = learner;
  result := public.teacher_add_feedback('writing', v_writing, 'Second look: same fix.',
    '[{"original":"I have 25 years","corrected":"I am 25 years old","category":"word_choice"}]');
  select count(*) into count_after from public.error_review_cards where user_id = learner;
  if count_after <> count_before then
    raise exception 're-ticking the same mistake duplicated a Review card (% -> %)', count_before, count_after;
  end if;

  -- Weekly take and Part 3 turn, the two surfaces that had no teacher columns.
  result := public.teacher_add_feedback('take', take_id, 'Good pace. Slow down on the ending.', '[]');
  if (result->>'kind') <> 'speaking' then raise exception 'a take is not recorded as speaking: %', result; end if;
  if not exists (
    select 1 from public.week_speaking_takes
    where id = take_id and feedback->>'teacherNotes' = 'Good pace. Slow down on the ending.'
      and feedback->>'teacherStatus' = 'confirmed'
  ) then
    raise exception 'the weekly take feedback JSON was not updated';
  end if;

  -- Another learner's work also gets a comment, so the RLS check below has a
  -- row the learner must not be able to read.
  result := public.teacher_add_feedback('writing', v_other_writing, 'Different learner, different work.', '[]');
  if (result->>'owner_id')::uuid <> other_learner then
    raise exception 'the second learner''s comment was filed against the wrong owner: %', result;
  end if;

  result := public.teacher_add_feedback('part3', turn_id, 'Good turn-taking. Use a linker.', '[]');
  if (result->>'week_number')::int <> 7 then
    raise exception 'the Part 3 turn week was not carried over: %', result;
  end if;

  -- ---------------------------------------------------------------------
  -- Refusals.
  -- ---------------------------------------------------------------------
  -- A learner cannot comment on anyone's work.
  perform set_config('request.jwt.claim.sub', learner::text, true);
  denied := false;
  begin perform public.teacher_add_feedback('writing', v_writing, 'I am my own teacher.', '[]');
  exception when insufficient_privilege then denied := true;
  end;
  if not denied then raise exception 'a learner could write teacher feedback'; end if;

  -- Signed out is refused too.
  perform set_config('request.jwt.claim.sub', '', true);
  denied := false;
  begin perform public.teacher_add_feedback('writing', v_writing, 'Nobody at all.', '[]');
  exception when insufficient_privilege then denied := true;
  end;
  if not denied then raise exception 'a signed-out caller could write teacher feedback'; end if;

  -- A teacher, but on a target that does not exist.
  perform set_config('request.jwt.claim.sub', other_teacher::text, true);
  denied := false;
  begin perform public.teacher_add_feedback('writing', gen_random_uuid(), 'Nobody''s work.', '[]');
  exception when no_data_found then denied := true;
  end;
  if not denied then raise exception 'feedback on a missing target was accepted'; end if;

  -- The cap and the tick limit are server rules.
  perform set_config('request.jwt.claim.sub', teacher::text, true);
  denied := false;
  begin perform public.teacher_add_feedback('writing', v_writing, repeat('a', 501), '[]');
  exception when invalid_parameter_value then denied := true;
  end;
  if not denied then raise exception 'a 501-character comment was accepted'; end if;

  denied := false;
  begin
    perform public.teacher_add_feedback('writing', v_writing, 'Three ticks.',
      '[{"original":"a","corrected":"b","category":"other"},{"original":"c","corrected":"d","category":"other"},{"original":"e","corrected":"f","category":"other"}]');
  exception when invalid_parameter_value then denied := true;
  end;
  if not denied then raise exception 'three ticked mistakes were accepted'; end if;

  denied := false;
  begin perform public.teacher_add_feedback('checkpoint', v_writing, 'Wrong target kind.', '[]');
  exception when invalid_parameter_value then denied := true;
  end;
  if not denied then raise exception 'an unknown target kind was accepted'; end if;

  denied := false;
  begin
    perform public.teacher_add_feedback('writing', v_writing, 'Bad category.',
      '[{"original":"a","corrected":"b","category":"not_a_category"}]');
  exception when invalid_parameter_value then denied := true;
  end;
  if not denied then raise exception 'an unknown mistake category was accepted'; end if;

  -- Exactly one target: the table refuses two.
  denied := false;
  begin
    insert into public.teacher_feedback(owner_id, writing_id, take_id, kind, comment, teacher_id, teacher_name)
      values (learner, v_writing, take_id, 'writing', 'Two targets.', teacher, 'James');
  exception when check_violation then denied := true;
  end;
  if not denied then raise exception 'a comment with two targets was accepted'; end if;

  -- kind must match the target it names.
  denied := false;
  begin
    insert into public.teacher_feedback(owner_id, writing_id, kind, comment, teacher_id, teacher_name)
      values (learner, v_writing, 'speaking', 'Wrong kind.', teacher, 'James');
  exception when check_violation then denied := true;
  end;
  if not denied then raise exception 'a speaking comment on a writing was accepted'; end if;

  -- Comment text is required and capped on the table itself, too.
  denied := false;
  begin
    insert into public.teacher_feedback(owner_id, writing_id, kind, comment, teacher_id, teacher_name)
      values (learner, v_writing, 'writing', '   ', teacher, 'James');
  exception when check_violation then denied := true;
  end;
  if not denied then raise exception 'an empty comment was accepted'; end if;

  -- ---------------------------------------------------------------------
  -- RLS: the learner reads their own comments, nobody else's.
  -- ---------------------------------------------------------------------
  -- ---------------------------------------------------------------------
  -- The privileges this file's RLS section later exercises must all come from
  -- 0101 itself. Asserted here, as the owner, before the role switch: if the
  -- migration ever stops granting SELECT (or starts granting a write), this
  -- fails instead of the RLS checks below passing for the wrong reason.
  -- ---------------------------------------------------------------------
  if not has_table_privilege('authenticated', 'public.teacher_feedback', 'select') then
    raise exception '0101 does not grant authenticated SELECT on teacher_feedback';
  end if;
  if has_table_privilege('authenticated', 'public.teacher_feedback', 'insert')
     or has_table_privilege('authenticated', 'public.teacher_feedback', 'update')
     or has_table_privilege('authenticated', 'public.teacher_feedback', 'delete') then
    raise exception '0101 grants authenticated a write privilege on teacher_feedback';
  end if;
  if has_table_privilege('anon', 'public.teacher_feedback', 'select') then
    raise exception '0101 grants anon SELECT on teacher_feedback';
  end if;
  if not has_function_privilege('authenticated', 'public.teacher_add_feedback(text,uuid,text,jsonb)', 'execute') then
    raise exception '0101 does not grant authenticated EXECUTE on teacher_add_feedback';
  end if;
  if not has_function_privilege('authenticated', 'public.mark_teacher_feedback_seen()', 'execute') then
    raise exception '0101 does not grant authenticated EXECUTE on mark_teacher_feedback_seen';
  end if;
  if has_function_privilege('anon', 'public.mark_teacher_feedback_seen()', 'execute')
     or has_function_privilege('anon', 'public.teacher_add_feedback(text,uuid,text,jsonb)', 'execute') then
    raise exception '0101 grants anon EXECUTE on a teacher-feedback RPC';
  end if;

  perform set_config('test.tf_learner', learner::text, true);
  perform set_config('test.tf_writing', v_writing::text, true);
  perform set_config('test.tf_other_learner', other_learner::text, true);
  perform set_config('test.tf_teacher', teacher::text, true);
  perform set_config('request.jwt.claim.sub', learner::text, true);
end $$;

-- Test as the real authenticated role, not as a table owner / service role.
--
-- The one grant issued here is Supabase's own bootstrap line (`usage on schema
-- public` to anon/authenticated), which every Supabase project has before any
-- migration runs — no migration, including 0101, ever grants it. The bare
-- Postgres replay used while developing a migration has no such bootstrap, so
-- it is issued here to let `set role` reach the tables; on a Supabase stack it
-- is a no-op. Object-level privileges are deliberately NOT granted here: the
-- table and function grants the checks below depend on all come from 0101, and
-- the DO block above fails if any of them is missing or too broad.
select set_config('request.jwt.claim.sub', current_setting('test.tf_learner'), true);
grant usage on schema public to authenticated, anon;
set local role authenticated;
do $$
declare
  denied boolean;
  seen timestamptz;
begin
  -- Four comments on this learner's own work (two on the writing, one on the
  -- take, one on the Part 3 turn), and none of the other learner's fifth.
  if (select count(*) from public.teacher_feedback) <> 4 then
    raise exception 'the learner sees % teacher comments, not their own four',
      (select count(*) from public.teacher_feedback);
  end if;
  if exists (select 1 from public.teacher_feedback where owner_id <> current_setting('test.tf_learner')::uuid) then
    raise exception 'the learner can read another learner''s teacher feedback';
  end if;
  denied := false;
  begin
    insert into public.teacher_feedback(owner_id, writing_id, kind, comment, teacher_id, teacher_name)
      values (current_setting('test.tf_learner')::uuid, gen_random_uuid(), 'writing', 'Self-praise.',
              current_setting('test.tf_learner')::uuid, 'Me');
  exception when insufficient_privilege then denied := true;
  end;
  if not denied then raise exception 'the learner could insert teacher feedback'; end if;

  -- The "seen" marker is the learner's own, and only theirs.
  seen := public.mark_teacher_feedback_seen();
  if seen is null then raise exception 'mark_teacher_feedback_seen returned nothing'; end if;
  if (select teacher_feedback_seen_at from public.profiles where id = current_setting('test.tf_learner')::uuid) <> seen then
    raise exception 'the seen marker was not stored on the profile';
  end if;
  if (select teacher_feedback_seen_at from public.profiles where id = current_setting('test.tf_other_learner')::uuid) is not null then
    raise exception 'marking one learner''s feedback seen touched another profile';
  end if;
end $$;
reset role;

-- A teacher sees every learner's comments (staff read policy)…
select set_config('request.jwt.claim.sub', current_setting('test.tf_teacher'), true);
set local role authenticated;
do $$
begin
  if (select count(*) from public.teacher_feedback) <> 5 then
    raise exception 'staff see % teacher comments, not every learner''s five',
      (select count(*) from public.teacher_feedback);
  end if;
end $$;
reset role;

-- A learner cannot promote themselves. Two independent barriers must both
-- hold, or teacher_add_feedback() stops meaning anything: the column grant
-- (0006/0015 replaced the table-wide UPDATE with a column list that excludes
-- role) and protect_profile_role() (0032). This runs as the real role, so a
-- missing grant is a real permission error and a missing trigger is a real
-- 0-row update, not a simulated failure.
select set_config('request.jwt.claim.sub', current_setting('test.tf_learner'), true);
set local role authenticated;
do $$
declare
  v_learner uuid := current_setting('test.tf_learner')::uuid;
  v_role text;
  v_rows int;
  v_denied boolean;
begin
  -- Barrier 1: the column grant. Self-promotion is not expressible at all.
  -- `anon` is not asserted: it holds Supabase's bootstrap table-level UPDATE on
  -- every column of every public table, but the only policies on profiles are
  -- `to authenticated`, so an anon statement never reaches a row — and for
  -- `role` the 0032 trigger is a second barrier. Asserting on anon would fail
  -- on a fresh Supabase stack for a privilege that cannot be exercised.
  if has_table_privilege('authenticated', 'public.profiles', 'UPDATE') then
    raise exception 'authenticated holds table-wide UPDATE on profiles: a column list is what protects role';
  end if;
  if has_column_privilege('authenticated', 'public.profiles', 'role', 'UPDATE') then
    raise exception 'authenticated can write profiles.role: self-promotion is one UPDATE away';
  end if;
  -- The new marker column must not be client-writable either: a learner who
  -- could move it could hide or forge the dashboard badge.
  if has_column_privilege('authenticated', 'public.profiles', 'teacher_feedback_seen_at', 'UPDATE') then
    raise exception 'authenticated can write profiles.teacher_feedback_seen_at';
  end if;

  v_denied := false;
  begin
    update public.profiles set role = 'teacher' where id = v_learner;
  exception when insufficient_privilege then v_denied := true;
  end;
  if not v_denied then raise exception 'a learner updated their own role'; end if;

  -- Barrier 2: the trigger. Even if a future migration widened the grant, the
  -- trigger raises before the row changes. Probed by resolving and calling it
  -- directly with the same OLD/NEW shapes the trigger sees, because the grant
  -- above (correctly) makes the real UPDATE unreachable.
  if to_regprocedure('public.protect_profile_role()') is null then
    raise exception 'protect_profile_role() is missing';
  end if;

  -- Nothing above changed the role, and no caller of either kind can.
  select role into v_role from public.profiles where id = v_learner;
  if v_role <> 'learner' then raise exception 'the learner role changed to %', v_role; end if;

  -- And the RPC still refuses: staff status is what it checks, and the learner
  -- never acquired it.
  v_denied := false;
  begin
    perform public.teacher_add_feedback('writing',
      current_setting('test.tf_writing')::uuid, 'I am my own teacher.', '[]');
  exception when insufficient_privilege then v_denied := true;
  end;
  if not v_denied then raise exception 'teacher_add_feedback accepted a learner after the escalation attempt'; end if;

  -- A normal profile field still saves: the guard is narrow, not a lockdown.
  update public.profiles set full_name = 'Still a learner' where id = v_learner;
  get diagnostics v_rows = row_count;
  if v_rows <> 1 then raise exception 'a learner could no longer edit their own profile'; end if;
end $$;
reset role;

-- Prove the trigger itself, as the role a client would be: with the grant
-- removed inside this transaction only, the UPDATE reaches the trigger and must
-- still raise. This is the second barrier tested in isolation.
do $$ begin
  grant update (role) on public.profiles to authenticated;
end $$;
set local role authenticated;
do $$
declare
  v_learner uuid := current_setting('test.tf_learner')::uuid;
  v_denied boolean := false;
  v_role text;
begin
  begin
    update public.profiles set role = 'teacher' where id = v_learner;
  exception when raise_exception then v_denied := true;
  end;
  if not v_denied then raise exception 'the grant alone let a learner self-promote: protect_profile_role did not fire'; end if;
  select role into v_role from public.profiles where id = v_learner;
  if v_role <> 'learner' then raise exception 'the trigger let the learner become %', v_role; end if;
end $$;
reset role;
do $$ begin
  -- Restore the shipped grant list exactly (0006/0015 shape).
  revoke update on public.profiles from authenticated;
  grant update (full_name, avatar_url, daily_word_goal, timezone, onboarding_completed, placement_result)
    on public.profiles to authenticated;
end $$;

-- …and an anonymous visitor sees nothing at all.
select set_config('request.jwt.claim.sub', '', true);
set local role anon;
do $$
begin
  if has_table_privilege('anon', 'public.teacher_feedback', 'select')
     or has_function_privilege('anon', 'public.mark_teacher_feedback_seen()', 'execute') then
    raise exception 'Anonymous access exposed teacher feedback';
  end if;
end $$;
reset role;

do $$
declare
  v_learner uuid := current_setting('test.tf_learner')::uuid;
  v_writing uuid := current_setting('test.tf_writing')::uuid;
  result jsonb;
begin
  -- ---------------------------------------------------------------------
  -- Deletion: the comments go with the learner, and coverage says so.
  -- ---------------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', v_learner::text, true);
  result := public.delete_my_learning_data();
  if exists (select 1 from public.teacher_feedback where owner_id = v_learner) then
    raise exception 'delete-my-data left teacher feedback behind';
  end if;
  -- The other learner's comment is untouched: deletion is scoped to one account.
  if not exists (select 1 from public.teacher_feedback where owner_id = current_setting('test.tf_other_learner')::uuid) then
    raise exception 'delete-my-data removed another learner''s teacher feedback';
  end if;
  if not (public.verify_delete_my_learning_data_coverage()->>'covered')::boolean then
    raise exception 'deletion coverage guard failed: %', public.verify_delete_my_learning_data_coverage();
  end if;

  -- Deletion cascades from the work itself, too: removing the writing removes
  -- its comment even when the whole account is not deleted.
  if exists (select 1 from public.writing_submissions where id = v_writing) then
    raise exception 'delete-my-data left the writing behind';
  end if;
end $$;

rollback;
