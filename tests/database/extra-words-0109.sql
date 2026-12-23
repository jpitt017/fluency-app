-- 0109 acceptance on the disposable migration-replay database (never live).
-- Extra words, their weekly limit, the listening/reading log, review time and
-- outside test results. Every fixture is rolled back at the end.
\set ON_ERROR_STOP on
begin;

create function pg_temp.words(p_prefix text, p_count int) returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('word_key', p_prefix || n, 'term', p_prefix || n, 'sentence', 'A sentence.', 'meaning', 'a meaning', 'meaning_es', 'es') order by n)
    from generate_series(1, p_count) n
$$;
create function pg_temp.act_as(p_name text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', current_setting('test.' || p_name), 'role', 'authenticated')::text, true),
         set_config('request.jwt.claim.sub', current_setting('test.' || p_name), true)
$$;

do $$
declare
  v_owner uuid := gen_random_uuid(); v_other uuid := gen_random_uuid(); v_teacher uuid := gen_random_uuid();
  v_week date := public.extra_word_week(); r jsonb; n int; v_id uuid;
begin
  insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data, aud, role)
  select id, 'extra-' || left(id::text, 8) || '@example.test', '{}', '{}', 'authenticated', 'authenticated'
    from unnest(array[v_owner, v_other, v_teacher]) id;
  update public.profiles set role = 'learner' where id in (v_owner, v_other);
  update public.profiles set role = 'teacher' where id = v_teacher;
  perform set_config('test.owner', v_owner::text, true);
  perform set_config('test.other', v_other::text, true);
  perform set_config('test.teacher', v_teacher::text, true);

  -- The week runs from Monday to Sunday in Spain, in winter and in summer.
  if public.extra_word_week('2026-12-27 22:59:59+00') <> date '2026-12-21'
     or public.extra_word_week('2026-12-27 23:00:00+00') <> date '2026-12-28'
     or public.extra_word_week('2026-07-05 21:59:59+00') <> date '2026-06-29'
     or public.extra_word_week('2026-07-05 22:00:00+00') <> date '2026-07-06' then
    raise exception 'The week must change at midnight on Monday, Spanish time';
  end if;

  -- The same word in reading and listening is one card (Week 3 "rota").
  r := public.add_extra_words(v_owner, 'words_to_know', 3::smallint, 'reading', '[{"word_key":"rota","term":"a rota","sentence":"We have a rota."}]');
  if r->0->>'status' <> 'active' then raise exception 'rota should be active: %', r; end if;
  r := public.add_extra_words(v_owner, 'words_to_know', 3::smallint, 'listening', '[{"word_key":"ROTA ","term":"a rota"}]');
  select count(*) into n from public.learner_extra_words where user_id = v_owner and word_key = 'rota';
  if n <> 1 or not (r->0->>'existed')::boolean then raise exception 'rota must make one card'; end if;

  -- 15 a week: the rest wait, none is lost.
  perform public.add_extra_words(v_owner, 'words_to_know', 1::smallint, 'reading', pg_temp.words('a', 12));
  r := public.add_extra_words(v_owner, 'words_to_know', 2::smallint, 'reading', pg_temp.words('b', 5));
  select count(*) into n from public.learner_extra_words where user_id = v_owner and counted_week = v_week;
  if n <> 15 then raise exception 'Expected 15 counted words, found %', n; end if;
  select count(*) into n from public.learner_extra_words where user_id = v_owner and status = 'waiting';
  if n <> 3 then raise exception 'Expected 3 waiting words, found %', n; end if;

  -- Even a direct write by the server role cannot make a 16th.
  begin
    insert into public.learner_extra_words (user_id, source, week_number, skill, word_key, term, status, counted_week)
    values (v_owner, 'words_to_know', 1, 'reading', 'sixteen', 'sixteen', 'active', v_week);
    raise exception 'A 16th word must be refused';
  exception when raise_exception then if sqlerrm <> 'Weekly extra word limit reached' then raise; end if; end;
  begin
    update public.learner_extra_words set status = 'active', counted_week = v_week where user_id = v_owner and word_key = 'b5';
    raise exception 'A waiting word must not be forced in';
  exception when raise_exception then if sqlerrm <> 'Weekly extra word limit reached' then raise; end if; end;
  -- Nor by borrowing last week's or next week's places.
  begin
    update public.learner_extra_words set status = 'active', counted_week = v_week - 7 where user_id = v_owner and word_key = 'b5';
    raise exception 'Another week must be refused';
  exception when invalid_parameter_value then null; end;
  begin
    update public.extra_word_settings set weekly_limit = 16;
    raise exception 'The setting must never go above 15';
  exception when check_violation then null; end;

  -- Saved words: five a week, and they share the 15.
  r := public.add_extra_words(v_other, 'personal', 1::smallint, 'reading', pg_temp.words('s', 6));
  if (select count(*) from jsonb_array_elements(r) e where e->>'status' = 'active') <> 5 or r->5->>'status' <> 'saved_limit' then
    raise exception 'Only five saved words a week: %', r;
  end if;
  perform public.add_extra_words(v_other, 'words_to_know', 1::smallint, 'reading', pg_temp.words('w', 12));
  select count(*) into n from public.learner_extra_words where user_id = v_other and counted_week = v_week;
  if n <> 15 then raise exception 'Saved words and Words to know share the 15, found %', n; end if;

  -- A saved phrase remembers where it stands in the text.
  begin
    update public.learner_extra_words set text_start = 4, text_end = 3 where user_id = v_other and word_key = 's1';
    raise exception 'A phrase must not end before it starts';
  exception when check_violation then null; end;
  update public.learner_extra_words set text_start = 4, text_end = 6 where user_id = v_other and word_key = 's3';

  -- One AI meaning per saved word.
  update public.learner_extra_words set meaning = null, meaning_source = null where user_id = v_other and word_key = 's1' returning id into v_id;
  if not public.claim_extra_word_meaning(v_other, v_id) then raise exception 'The first request may ask the AI'; end if;
  if public.claim_extra_word_meaning(v_other, v_id) then raise exception 'A second tap must not ask the AI'; end if;
  update public.learner_extra_words set meaning = 'saved', meaning_source = 'ai', meaning_requested_at = now() - interval '1 day' where id = v_id;
  if public.claim_extra_word_meaning(v_other, v_id) then raise exception 'A saved meaning must not be asked for again'; end if;
  if public.claim_extra_word_meaning(v_owner, v_id) then raise exception 'Another learner must not claim it'; end if;

  -- Next week: the waiting words go in by themselves, before newer ones.
  alter table public.learner_extra_words disable trigger enforce_extra_word_limit;
  update public.learner_extra_words set counted_week = v_week - 7 where user_id = v_owner and counted_week is not null;
  alter table public.learner_extra_words enable trigger enforce_extra_word_limit;
  r := public.add_extra_words(v_owner, 'words_to_know', 4::smallint, 'reading', pg_temp.words('c', 14));
  select count(*) into n from public.learner_extra_words where user_id = v_owner and word_key like 'b%' and status = 'active';
  if n <> 5 then raise exception 'Words that waited must go in first'; end if;
  select count(*) into n from public.learner_extra_words where user_id = v_owner and word_key like 'c%' and status = 'waiting';
  if n <> 2 then raise exception '2 of the 14 new words should wait, found %', n; end if;
end $$;

select pg_temp.act_as('owner');
set local role authenticated;
do $$
declare v_id uuid; v_other_id uuid; r jsonb; n int;
begin
  -- Own rows only, and no direct writes.
  if exists (select 1 from public.learner_extra_words where user_id <> auth.uid()) then raise exception 'Another learner''s words are visible'; end if;
  begin
    insert into public.learner_extra_words (source, week_number, skill, word_key, term, status) values ('personal', 1, 'reading', 'mine', 'mine', 'waiting');
    raise exception 'The browser must not write a word';
  exception when insufficient_privilege then null; end;
  begin
    update public.learner_extra_words set meaning = 'mine';
    raise exception 'The browser must not change a word';
  exception when insufficient_privilege then null; end;
  begin
    perform public.add_extra_words(auth.uid(), 'personal', 1::smallint, 'reading', '[{"word_key":"x","term":"x"}]');
    raise exception 'The browser must not send its own text';
  exception when insufficient_privilege then null; end;

  -- Unticking gives the place to the word that has waited longest.
  select id into v_id from public.learner_extra_words where word_key = 'c1';
  r := public.set_extra_word_kept(v_id, false);
  if r->>'status' <> 'unticked' then raise exception 'c1 should be unticked: %', r; end if;
  if (select status from public.learner_extra_words where word_key = 'c13') <> 'active' then raise exception 'c13 should take the place'; end if;
  r := public.set_extra_word_kept(v_id, true);
  if r->>'status' <> 'waiting' then raise exception 'With no place left, c1 should wait: %', r; end if;

  -- A reviewed word keeps its place when unticked, so words cannot be swapped.
  select id into v_id from public.learner_extra_words where word_key = 'c2';
  r := public.apply_extra_word_review(v_id, 'good', now() + interval '3 days', 3, 3, 5, 2::smallint, 0::smallint, 1, 0);
  if r->>'card_type' <> 'extra' then raise exception 'Review not saved: %', r; end if;
  perform public.set_extra_word_kept(v_id, false);
  select count(*) into n from public.learner_extra_words where counted_week = public.extra_word_week();
  if n <> 15 or (select status from public.learner_extra_words where word_key = 'c1') <> 'waiting' then
    raise exception 'A reviewed word must keep its place';
  end if;
  begin
    perform public.apply_extra_word_review(v_id, 'good', now(), 1, 1, 5, 2::smallint, 0::smallint, 2, 0);
    raise exception 'An unticked word must not be reviewed';
  exception when no_data_found then null; end;

  -- The log: own minutes and note, inside the limits.
  insert into public.extra_input_log (skill, minutes, note) values ('listening', 180, repeat('é', 200));
  begin insert into public.extra_input_log (skill, minutes) values ('reading', 181); raise exception '181 minutes must be refused'; exception when check_violation then null; end;
  begin insert into public.extra_input_log (skill, minutes) values ('reading', 0); raise exception '0 minutes must be refused'; exception when check_violation then null; end;
  begin insert into public.extra_input_log (skill, minutes, note) values ('reading', 5, repeat('x', 201)); raise exception 'A 201-character note must be refused'; exception when check_violation then null; end;
  begin insert into public.extra_input_log (skill, minutes, logged_on) values ('reading', 5, '2020-01-01'); raise exception 'The learner must not set the date'; exception when insufficient_privilege then null; end;

  -- Ten entries a day. An 11th is refused, a repeat of a saved one is a repeat,
  -- and taking one out makes room again.
  insert into public.extra_input_log (skill, minutes) select 'reading', 1 from generate_series(1, 9);
  begin insert into public.extra_input_log (skill, minutes) values ('reading', 1); raise exception 'An 11th entry must be refused';
  exception when raise_exception then if sqlerrm <> 'Daily extra practice limit reached' then raise; end if; end;
  select id into v_id from public.extra_input_log where minutes = 1 limit 1;
  begin insert into public.extra_input_log (id, skill, minutes) values (v_id, 'reading', 1); raise exception 'A repeat must not save twice';
  exception when unique_violation then null; end;
  delete from public.extra_input_log where id = v_id;
  insert into public.extra_input_log (skill, minutes) values ('reading', 1);
  delete from public.extra_input_log where minutes = 1;

  perform public.record_review_time(90);
  perform public.record_review_time(999999);
  if (select seconds from public.review_time_daily) <> 3690 or (select cards from public.review_time_daily) <> 2 then
    raise exception 'Review time should add up, at most an hour a card';
  end if;
  begin perform 1 from public.external_test_results; raise exception 'Test results must be hidden'; exception when insufficient_privilege then null; end;
  begin perform public.teacher_get_extra_practice(); raise exception 'A learner must not read the teacher numbers'; exception when insufficient_privilege then null; end;
end $$;
reset role;

-- Another learner sees none of it and cannot change it.
do $$ begin
  perform set_config('test.owner_word', (select id::text from public.learner_extra_words where user_id = current_setting('test.owner')::uuid and word_key = 'c3'), true);
end $$;
select pg_temp.act_as('other');
set local role authenticated;
do $$
begin
  if exists (select 1 from public.learner_extra_words where user_id <> auth.uid())
     or exists (select 1 from public.extra_input_log) or exists (select 1 from public.review_time_daily) then
    raise exception 'Another learner''s data is visible';
  end if;
  begin
    perform public.set_extra_word_kept(current_setting('test.owner_word')::uuid, false);
    raise exception 'Another learner''s word must not be changed';
  exception when no_data_found then null; end;
  if public.remove_saved_word(current_setting('test.owner_word')::uuid) then raise exception 'Another learner''s word must not be removed'; end if;
end $$;
-- Removing: an unreviewed saved word goes; a reviewed one leaves no text.
do $$
declare v_id uuid;
begin
  select id into v_id from public.learner_extra_words where word_key = 's2';
  if not public.remove_saved_word(v_id) then raise exception 's2 should be removed'; end if;
  if exists (select 1 from public.learner_extra_words where id = v_id) then raise exception 's2 should be gone'; end if;
  select id into v_id from public.learner_extra_words where word_key = 's3';
  perform public.apply_extra_word_review(v_id, 'good', now() + interval '3 days', 3, 3, 5, 2::smallint, 0::smallint, 1, 0);
  perform public.remove_saved_word(v_id);
  if not exists (select 1 from public.learner_extra_words where id = v_id and status = 'removed' and term = '' and sentence = '' and text_start is null and meaning is null and counted_week is not null and word_key not like '%s3%') then
    raise exception 'A removed, reviewed word must keep only its place';
  end if;
end $$;
reset role;

-- A teacher sees numbers through the function, and no rows.
select pg_temp.act_as('teacher');
set local role authenticated;
do $$
declare r jsonb; v jsonb; k text;
begin
  if exists (select 1 from public.learner_extra_words) or exists (select 1 from public.extra_input_log) or exists (select 1 from public.review_time_daily) then
    raise exception 'A teacher must not read learner rows';
  end if;
  r := public.teacher_get_extra_practice();
  v := r->current_setting('test.owner');
  if (v->>'words_unticked')::int <> 1 or (v->>'words_this_week')::int <> 15 or (v->>'extra_minutes_this_week')::int <> 180
     or (v->>'review_minutes_a_week')::numeric <> 61.5 then raise exception 'Unexpected teacher numbers: %', v; end if;
  for k in select value #>> '{}' from jsonb_each(v) loop
    if k is not null and k !~ '^[0-9.]+$' then raise exception 'Teachers get numbers only: %', v; end if;
  end loop;
end $$;
reset role;

-- The daily limit counts one learner and one day at a time.
do $$
declare v_other uuid := current_setting('test.other')::uuid; v_today date := (now() at time zone 'Europe/Madrid')::date;
begin
  insert into public.extra_input_log (user_id, skill, minutes, logged_on) select v_other, 'reading', 1, v_today - 1 from generate_series(1, 10);
  insert into public.extra_input_log (user_id, skill, minutes) select v_other, 'reading', 1 from generate_series(1, 10);
  begin
    update public.extra_input_log set logged_on = v_today where user_id = v_other and logged_on = v_today - 1;
    raise exception 'Entries must not be moved into a full day';
  exception when raise_exception then if sqlerrm <> 'Daily extra practice limit reached' then raise; end if; end;
  delete from public.extra_input_log where user_id = v_other;
end $$;

-- The server role cannot read a note either.
set local role service_role;
do $$ begin
  perform minutes from public.extra_input_log;
  begin perform note from public.extra_input_log; raise exception 'The note must be private'; exception when insufficient_privilege then null; end;
end $$;
reset role;

-- Delete my learning data removes all of it, for this learner only.
do $$
declare v_owner uuid := current_setting('test.owner')::uuid; v_other uuid := current_setting('test.other')::uuid; t text; n int; r jsonb;
begin
  insert into public.external_test_results (user_id, test_kind, test_point, score, taken_on) values
    (v_owner, 'vocabulary_size', 'sign_up', 4000, current_date), (v_other, 'ef_set', 'sign_up', 55, current_date);
  insert into public.extra_input_log (user_id, skill, minutes) values (v_other, 'reading', 10);
  insert into public.review_time_daily (user_id, review_date, seconds) values (v_other, current_date, 10);
  perform pg_temp.act_as('owner');
  r := public.delete_my_learning_data();
  if r->>'deleted' <> 'true' then raise exception 'Delete my learning data failed: %', r; end if;
  foreach t in array array['learner_extra_words', 'extra_input_log', 'review_time_daily', 'external_test_results'] loop
    execute format('select count(*) from public.%I where user_id = $1', t) into n using v_owner;
    if n <> 0 then raise exception '% rows left in %', n, t; end if;
    execute format('select count(*) from public.%I where user_id = $1', t) into n using v_other;
    if n = 0 then raise exception 'Another learner lost rows in %', t; end if;
  end loop;
end $$;

rollback;
