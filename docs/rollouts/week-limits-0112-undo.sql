-- NOT a migration. The undo text for 0112, kept here for review only.
-- To use it, copy it into a new numbered migration, with the owner's approval,
-- and apply that with the "Apply reviewed migration" workflow.
--
-- READ THIS FIRST. It works only while no work is saved in Weeks 5-32. If there
-- is any, it stops, names the table and changes nothing: it never deletes a
-- learner's work. Then keep 0112 and close the week in the app instead
-- (docs/rollouts/week-limits-0112.md).
--
-- It puts back the limit 1-4 in nine tables and three functions, and the longer
-- Week 5 can-do. tests/database/week-limits-0112.mjs rehearses it.
do $$
declare
  v_table text;
  v_count bigint;
  v_function record;
  v_definition text;
  v_old_can_do constant text := 'say how sure I am about what is happening or has happened, and report what others said';
  v_new_can_do constant text := 'say how sure I am about what is happening, and report what others said';
begin
  perform set_config('lock_timeout', '5s', true);

  foreach v_table in array array[
    'week_grammar_attempts', 'week_vocabulary_attempts', 'week_input_answers',
    'week_skill_completions', 'week_sentence_practice', 'week_speaking_attempts',
    'week_speaking_flows', 'week_speaking_takes', 'week_speaking_checks'
  ] loop
    -- Lock first, so that nothing is saved between the count and the new limit.
    execute format('lock table public.%I in access exclusive mode', v_table);
    execute format('select count(*) from public.%I where week_number > 4', v_table) into v_count;
    if v_count > 0 then
      raise exception 'Undo 0112 changed nothing: % holds % row(s) of work from Weeks 5-32', v_table, v_count;
    end if;
    execute format('alter table public.%I drop constraint %I, add constraint %I check (week_number between 1 and 4)',
      v_table, v_table || '_week_number_check', v_table || '_week_number_check');
  end loop;

  for v_function in
    select * from (values
      ('public.claim_week_sentence_check(uuid,smallint,text,text,text,smallint)',
        'p_week_number not between 1 and 32', 'p_week_number not between 1 and 4'),
      ('public.reserve_week_speaking_take(uuid,smallint,uuid,text,text,jsonb,jsonb,uuid)',
        'p_week_number not between 1 and 32', 'p_week_number not between 1 and 4'),
      ('public.guard_week_speaking_storage_object()',
        '/([1-9]|[12][0-9]|3[0-2])/', '/[1-4]/')
    ) as t(signature, new_limit, old_limit)
  loop
    v_definition := pg_get_functiondef(v_function.signature::regprocedure);
    if array_length(string_to_array(v_definition, v_function.new_limit), 1) <> 2 then
      raise exception 'Undo 0112 changed nothing: % does not have the limit of 0112', v_function.signature;
    end if;
    execute replace(v_definition, v_function.new_limit, v_function.old_limit);
  end loop;

  update public.syllabus_weeks set cefr = jsonb_set(cefr, '{canDo}', to_jsonb(v_old_can_do))
   where week_number = 5 and cefr->>'canDo' = v_new_can_do;
  update public.syllabus_course
     set payload = replace(payload::text, to_jsonb(v_new_can_do)::text, to_jsonb(v_old_can_do)::text)::jsonb
   where key = 'two-stage-b1-b2';
end $$;
