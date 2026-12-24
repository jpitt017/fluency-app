-- NOT a migration. The full removal of 0109, kept here for review only.
-- It deletes learners' extra words, minutes, notes, review time and test
-- results. Use it only with the owner's approval, after the app that uses 0109
-- is retired, as a new numbered migration through the reviewed workflow.
-- Rehearsed on the local replay database: afterwards both shared functions are
-- byte for byte what they were before 0109.
do $$
declare
  definition text;
  removed text;
begin
  select pg_get_functiondef('public.delete_my_learning_data()'::regprocedure) into definition;
  definition := regexp_replace(definition, '  -- >>> 0109 extra words and practice.*?-- <<< 0109 extra words and practice\n', '');
  execute definition;

  select pg_get_functiondef('public.verify_app_schema()'::regprocedure) into definition;
  foreach removed in array array[
    'extra_word_settings,learner_extra_words,extra_input_log,review_time_daily,external_test_results,',
    substring(definition from 'extra_word_settings=.*?external_test_results=[^;]*;'),
    substring(definition from 'extra_word_week\|1,.*?teacher_get_extra_practice\|0,'),
    substring(definition from 'public\|extra_word_settings\|.*?public\|review_time_daily\|review time own select,'),
    substring(definition from 'public\|learner_extra_words\|enforce_extra_word_limit,.*?public\|external_test_results\|guard_pending_data_deletion,')
  ] loop
    if removed is null or position(removed in definition) = 0 then raise exception '0109 names not found in verify_app_schema()'; end if;
    definition := replace(definition, removed, '');
  end loop;
  execute definition;
end $$;

drop function public.teacher_get_extra_practice();
drop function public.record_review_time(int);
drop function public.apply_extra_word_review(uuid, review_grade, timestamptz, int, numeric, numeric, smallint, smallint, int, int, timestamptz, boolean);
drop function public.claim_extra_word_meaning(uuid, uuid);
drop function public.remove_saved_word(uuid);
drop function public.set_extra_word_kept(uuid, boolean);
drop function public.add_extra_words(uuid, text, smallint, text, jsonb);
drop function public.release_waiting_extra_words();
drop function public.release_waiting_extra_words_for(uuid);
drop function public.extra_word_has_place(uuid, text);
drop table public.learner_extra_words, public.extra_input_log, public.review_time_daily, public.external_test_results, public.extra_word_settings;
drop function public.enforce_extra_word_limit();
drop function public.enforce_extra_input_limit();
drop function public.extra_word_week(timestamptz);

do $$
begin
  if not (public.verify_delete_my_learning_data_coverage()->>'covered')::boolean
     or not (public.verify_app_schema()->>'covered')::boolean then
    raise exception 'The 0109 removal left a guard uncovered';
  end if;
end $$;
notify pgrst, 'reload schema';
