-- 0112: weekly work may be saved for Weeks 1-32, not only Weeks 1-4.
--
-- Plan: docs/plans/week-5-plan.md, section 8 B, PR 3.
-- Rollout and undo: docs/rollouts/week-limits-0112.md.
--
-- What it changes:
--   1. the week_number CHECK of nine tables: 1-4 becomes 1-32;
--   2. the same limit in three functions, and nothing else in them;
--   3. the Week 5 can-do in the two database copies of the syllabus.
--
-- It opens no week: the app decides that. It adds and deletes no row, and it
-- names no permission, policy, trigger or deletion rule.
--
-- The functions are changed in place: the file reads the definition that the
-- database has now, swaps the limit and writes it back. So a body that is
-- different on live is kept, with its owner, grants, SECURITY DEFINER and the
-- search_path pinned by 0103.
--
-- Everything is one statement: a surprise stops it and changes nothing. A new
-- limit or text is left alone, so it is safe to run twice.
do $$
declare
  v_tables constant text[] := array[
    'week_grammar_attempts', 'week_vocabulary_attempts', 'week_input_answers',
    'week_skill_completions', 'week_sentence_practice', 'week_speaking_attempts',
    'week_speaking_flows', 'week_speaking_takes', 'week_speaking_checks'
  ];
  v_old_check constant text := 'CHECK (((week_number >= 1) AND (week_number <= 4)))';
  v_new_check constant text := 'CHECK (((week_number >= 1) AND (week_number <= 32)))';
  v_old_can_do constant text := 'say how sure I am about what is happening or has happened, and report what others said';
  v_new_can_do constant text := 'say how sure I am about what is happening, and report what others said';
  v_table text;
  v_found text[];
  v_function record;
  v_before pg_proc%rowtype;
  v_after pg_proc%rowtype;
  v_definition text;
  v_can_do text;
begin
  -- Wait at most five seconds for a busy table. Then stop: run the file again.
  perform set_config('lock_timeout', '5s', true);

  -- 1. Nine tables.
  foreach v_table in array v_tables loop
    select array_agg(conname || ': ' || pg_get_constraintdef(oid)) into v_found
      from pg_constraint
     where conrelid = format('public.%I', v_table)::regclass and contype = 'c'
       and pg_get_constraintdef(oid) like '%week_number%';
    if v_found = array[v_table || '_week_number_check: ' || v_old_check] then
      execute format('alter table public.%I drop constraint %I, add constraint %I check (week_number between 1 and 32)',
        v_table, v_table || '_week_number_check', v_table || '_week_number_check');
    elsif v_found is distinct from array[v_table || '_week_number_check: ' || v_new_check] then
      raise exception '0112 changed nothing: % has a week limit it does not expect: %', v_table, v_found;
    end if;
    if not exists (select 1 from pg_constraint
        where conrelid = format('public.%I', v_table)::regclass and convalidated
          and conname = v_table || '_week_number_check' and pg_get_constraintdef(oid) = v_new_check) then
      raise exception '0112 changed nothing: % did not take the new week limit', v_table;
    end if;
  end loop;

  -- 2. Three functions. The third is the rule for recording addresses: without
  --    it, a Week 5 upload would skip the check for an active upload and for a
  --    deletion in progress.
  for v_function in
    select * from (values
      ('public.claim_week_sentence_check(uuid,smallint,text,text,text,smallint)',
        'p_week_number not between 1 and 4', 'p_week_number not between 1 and 32'),
      ('public.reserve_week_speaking_take(uuid,smallint,uuid,text,text,jsonb,jsonb,uuid)',
        'p_week_number not between 1 and 4', 'p_week_number not between 1 and 32'),
      ('public.guard_week_speaking_storage_object()',
        '/[1-4]/', '/([1-9]|[12][0-9]|3[0-2])/')
    ) as t(signature, old_limit, new_limit)
  loop
    -- A missing function stops the file here, with its name.
    select * into v_before from pg_proc where oid = v_function.signature::regprocedure;
    if array_length(string_to_array(v_before.prosrc, v_function.old_limit), 1) = 2
       and position(v_function.new_limit in v_before.prosrc) = 0 then
      v_definition := pg_get_functiondef(v_before.oid);
      if array_length(string_to_array(v_definition, v_function.old_limit), 1) <> 2 then
        raise exception '0112 changed nothing: the limit in % is not in one place', v_function.signature;
      end if;
      execute replace(v_definition, v_function.old_limit, v_function.new_limit);
    elsif array_length(string_to_array(v_before.prosrc, v_function.new_limit), 1) is distinct from 2
       or position(v_function.old_limit in v_before.prosrc) > 0 then
      raise exception '0112 changed nothing: % has a week limit it does not expect', v_function.signature;
    end if;

    -- Only the limit is new. Everything else about the function is as it was.
    select * into v_after from pg_proc where oid = v_function.signature::regprocedure;
    if v_after.prosrc <> replace(v_before.prosrc, v_function.old_limit, v_function.new_limit)
       or (v_after.oid, v_after.proowner, v_after.prosecdef, v_after.proconfig::text, v_after.proacl::text)
          is distinct from
          (v_before.oid, v_before.proowner, v_before.prosecdef, v_before.proconfig::text, v_before.proacl::text) then
      raise exception '0112 changed nothing: more than the limit would change in %', v_function.signature;
    end if;
    if not v_after.prosecdef
       or v_after.proconfig is distinct from array['search_path=pg_catalog, public, pg_temp']
       or has_function_privilege('anon', v_after.oid, 'execute')
       or has_function_privilege('authenticated', v_after.oid, 'execute') then
      raise exception '0112 changed nothing: % does not have the expected security settings', v_function.signature;
    end if;
  end loop;

  -- 3. The Week 5 can-do. Guesses about the past are practised in Week 17. The
  --    app reads the text from two-stage-syllabus.json; these are copies. The
  --    course copy may have no can-do, and is then left as it is.
  select cefr->>'canDo' into v_can_do from public.syllabus_weeks where week_number = 5 for update;
  if v_can_do = v_old_can_do then
    update public.syllabus_weeks set cefr = jsonb_set(cefr, '{canDo}', to_jsonb(v_new_can_do)) where week_number = 5;
  elsif v_can_do is distinct from v_new_can_do then
    raise exception '0112 changed nothing: Week 5 has a can-do it does not expect: "%"', v_can_do;
  end if;
  update public.syllabus_course
     set payload = replace(payload::text, to_jsonb(v_old_can_do)::text, to_jsonb(v_new_can_do)::text)::jsonb
   where key = 'two-stage-b1-b2' and position(to_jsonb(v_old_can_do)::text in payload::text) > 0;

  if not (public.verify_delete_my_learning_data_coverage()->>'covered')::boolean then
    raise exception '0112 changed nothing: deletion coverage guard failed: %', public.verify_delete_my_learning_data_coverage();
  end if;
  if not (public.verify_app_schema()->>'covered')::boolean then
    raise exception '0112 changed nothing: schema guard failed: %', public.verify_app_schema();
  end if;
end $$;
