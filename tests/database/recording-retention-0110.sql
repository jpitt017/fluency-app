-- 0110 acceptance test: the 12-turn limit, the two lists of expired files, the
-- daily clean-up and "Delete my learning data" with files already gone.
-- Fake learners and fake file rows only, in one transaction that rolls back.
\set ON_ERROR_STOP on
begin;

-- Every row of one learner's speaking work, to prove that nothing changes.
create function pg_temp.speaking_rows(p_user uuid) returns text language sql as $$
  select md5(concat_ws('|',
    (select jsonb_agg(to_jsonb(x) order by x.id) from public.speaking_attempts x where x.user_id = p_user),
    (select jsonb_agg(to_jsonb(x) order by x.id) from public.speaking_part3_turns x where x.user_id = p_user),
    (select jsonb_agg(to_jsonb(x) order by x.id) from public.week_speaking_attempts x where x.user_id = p_user),
    (select jsonb_agg(to_jsonb(x) order by x.id) from public.week_speaking_takes x where x.user_id = p_user),
    (select jsonb_agg(to_jsonb(x) order by x.id) from public.teacher_feedback x where x.owner_id = p_user)))
$$;
create function pg_temp.new_learner(p_label text) returns uuid language plpgsql as $$
declare v_id uuid := gen_random_uuid();
begin
  insert into auth.users(id, email, raw_user_meta_data, raw_app_meta_data, aud, role)
    values (v_id, p_label || '@example.test', '{}', '{}', 'authenticated', 'authenticated');
  return v_id;
end $$;
create function pg_temp.new_file(p_name text, p_age interval) returns void language sql as $$
  insert into storage.objects(bucket_id, name, created_at, updated_at)
    values ('speaking-recordings', p_name, now() - p_age, now() - p_age)
$$;
create function pg_temp.new_turn(p_user uuid, p_week int, p_index int, p_age interval, p_file boolean) returns uuid language plpgsql as $$
declare v_id uuid := gen_random_uuid(); v_path text;
begin
  v_path := p_user::text || '/part3/' || p_week || '/' || v_id::text || '.webm';
  insert into public.speaking_part3_turns(id, user_id, week_number, turn_index, status, recording_path, extension, transcript, reply, created_at)
    values (v_id, p_user, p_week, p_index, 'ready', v_path, 'webm', 'fake transcript', 'fake reply', now() - p_age);
  if p_file then perform pg_temp.new_file(v_path, p_age); end if;
  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- A. search_path and grants: the 0103 setting, and the server role only.
-- ---------------------------------------------------------------------------
do $$
declare v_name text; v_role text; v_denied boolean;
begin
  foreach v_name in array array[
    'public.reserve_speaking_part3_turn(uuid,smallint,uuid,text)',
    'public.cleanup_expired_retention_data()',
    'public.list_expired_practice_files(timestamptz,text,integer)',
    'public.list_expired_week_speaking_files(timestamptz,text,integer)'
  ] loop
    if not exists (select 1 from pg_proc where oid = v_name::regprocedure and prosecdef
        and proconfig = array['search_path=pg_catalog, public, pg_temp']) then
      raise exception '% lost the search_path pinned by 0103', v_name;
    end if;
    -- The exact grants: the owner and service_role, nobody else, no PUBLIC.
    if (select array_agg(g.grantee::regrole::text || ':' || g.privilege_type order by 1)
          from pg_proc p, aclexplode(p.proacl) g where p.oid = v_name::regprocedure)
       is distinct from array['postgres:EXECUTE', 'service_role:EXECUTE'] then
      raise exception '% has other grants than before', v_name;
    end if;
  end loop;

  -- And really calling them is refused.
  foreach v_role in array array['anon', 'authenticated'] loop
    foreach v_name in array array[
      'select public.reserve_speaking_part3_turn(gen_random_uuid(), 1::smallint, gen_random_uuid(), ''webm'')',
      'select public.cleanup_expired_retention_data()',
      'select * from public.list_expired_practice_files()',
      'select * from public.list_expired_week_speaking_files()'
    ] loop
      v_denied := false;
      begin
        execute format('set local role %I', v_role);
        execute v_name;
      exception when insufficient_privilege then v_denied := true;
      end;
      reset role;
      if not v_denied then raise exception '% could run: %', v_role, v_name; end if;
    end loop;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- B. The limit: every turn of the last 12 months counts, failed ones too.
--    The number: one more than the highest ever used for that week.
-- ---------------------------------------------------------------------------
do $$
declare
  u uuid := pg_temp.new_learner('limit-0110'); v_other uuid := pg_temp.new_learner('limit-other-0110');
  r jsonb; v_turn uuid; v_denied boolean; i int;
begin
  -- A first go: as before, 1 to 12, and a failed turn uses a place.
  for i in 1..12 loop
    v_turn := gen_random_uuid();
    r := public.reserve_speaking_part3_turn(u, 3::smallint, v_turn, 'webm');
    if (r->>'turnIndex')::int <> i or (r->>'turnsUsed')::int <> i then raise exception 'turn % was numbered %', i, r; end if;
    perform public.finish_speaking_part3_upload(u, v_turn, i <> 5, 'fake', 'fake');
  end loop;
  v_denied := false;
  begin perform public.reserve_speaking_part3_turn(u, 3::smallint, gen_random_uuid(), 'webm');
  exception when raise_exception then v_denied := sqlerrm like '%limit reached%'; end;
  if not v_denied then raise exception 'the 13th turn in 12 months was accepted'; end if;

  -- One day under 12 months, and exactly 12 months: they still count.
  update public.speaking_part3_turns set created_at = now() - interval '12 months' + interval '1 day' where user_id = u;
  update public.speaking_part3_turns set created_at = now() - interval '12 months' where user_id = u and turn_index = 1;
  v_denied := false;
  begin perform public.reserve_speaking_part3_turn(u, 3::smallint, gen_random_uuid(), 'webm');
  exception when raise_exception then v_denied := true; end;
  if not v_denied then raise exception 'turns that are not yet over 12 months old stopped counting'; end if;

  -- Four turns get too old, the failed one among them: four new places, numbered 13 to 16.
  update public.speaking_part3_turns set created_at = now() - interval '12 months' - interval '1 day'
   where user_id = u and turn_index in (2, 3, 4, 5);
  for i in 13..16 loop
    r := public.reserve_speaking_part3_turn(u, 3::smallint, gen_random_uuid(), 'webm');
    if (r->>'turnIndex')::int <> i or (r->>'turnsUsed')::int <> i - 4 then raise exception 'after 12 months, turn % was %', i, r; end if;
  end loop;
  v_denied := false;
  begin perform public.reserve_speaking_part3_turn(u, 3::smallint, gen_random_uuid(), 'webm');
  exception when raise_exception then v_denied := true; end;
  if not v_denied then raise exception 'more than 12 turns were accepted in 12 months'; end if;
  if (select count(*) from public.speaking_part3_turns where user_id = u and week_number = 3) <> 16 then
    raise exception 'an old turn was lost';
  end if;

  -- Everything is old: 12 new places again, and the numbering goes on.
  update public.speaking_part3_turns set created_at = now() - interval '2 years' where user_id = u;
  r := public.reserve_speaking_part3_turn(u, 3::smallint, gen_random_uuid(), 'webm');
  if (r->>'turnIndex')::int <> 17 or (r->>'turnsUsed')::int <> 1 then raise exception 'a repeat did not start correctly: %', r; end if;

  -- Another week and another learner are not affected.
  if (public.reserve_speaking_part3_turn(u, 4::smallint, gen_random_uuid(), 'webm')->>'turnIndex')::int <> 1
     or (public.reserve_speaking_part3_turn(v_other, 3::smallint, gen_random_uuid(), 'webm')->>'turnIndex')::int <> 1 then
    raise exception 'the numbering is not per learner and week';
  end if;
  -- The number rule still refuses 0 and a repeated number.
  v_denied := false;
  begin perform pg_temp.new_turn(u, 6, 0, interval '1 day', false); exception when check_violation then v_denied := true; end;
  if not v_denied then raise exception 'turn number 0 was accepted'; end if;
  v_denied := false;
  begin perform pg_temp.new_turn(u, 3, 17, interval '1 day', false); exception when unique_violation then v_denied := true; end;
  if not v_denied then raise exception 'a turn number was used twice'; end if;
end $$;

-- ---------------------------------------------------------------------------
-- C. Practice and Part 3: which files are listed, and the daily clean-up.
-- ---------------------------------------------------------------------------
do $$
declare
  u uuid := pg_temp.new_learner('practice-0110'); v_other uuid := pg_temp.new_learner('practice-other-0110');
  v_teacher uuid := pg_temp.new_learner('practice-teacher-0110');
  v_finished uuid; v_early uuid; v_unfinished uuid; v_new_turn uuid; v_attempt uuid;
  v_expected text[]; v_listed text[]; v_before text; v_before_other text; r jsonb; v_denied boolean;
  v_last record; v_page record; v_count int; v_seen text[] := '{}'; v_stuck text[];
begin
  if exists (select 1 from public.list_expired_practice_files()) then raise exception 'the test database is not empty'; end if;

  -- Week 1 is finished: its last file is named in both tables.
  v_early := pg_temp.new_turn(u, 1, 1, interval '15 months', true);
  v_finished := pg_temp.new_turn(u, 1, 2, interval '14 months', true);
  insert into public.speaking_attempts(user_id, week_number, source, status, audio_path, transcript, feedback, created_at)
    select u, 1, 'labs', 'evaluated', recording_path, 'fake', '{"partType":"discuss_and_decide"}', created_at
      from public.speaking_part3_turns where id = v_finished returning id into v_attempt;
  -- Week 2 was never finished.
  v_unfinished := pg_temp.new_turn(u, 2, 1, interval '13 months', true);
  -- Practice: one old file, one file that is already gone, and files to keep.
  insert into public.speaking_attempts(user_id, week_number, source, audio_path, transcript, created_at) values
    (u, 5, 'labs', u::text || '/practice-old.webm', 'fake', now() - interval '16 months'),
    (u, 5, 'labs', u::text || '/practice-gone.webm', 'fake', now() - interval '16 months'),
    (u, 5, 'labs', u::text || '/practice-one-day-under.webm', 'fake', now() - interval '12 months' + interval '1 day'),
    (u, 5, 'labs', u::text || '/practice-newer-file.webm', 'fake', now() - interval '16 months'),
    (u, 5, 'labs', u::text || '/practice-replaced-file.webm', 'fake', now() - interval '16 months'),
    (u, 5, 'labs', u::text || '/practice-no-date.webm', 'fake', now() - interval '16 months'),
    (u, 5, 'labs', u::text || '/practice-no-change-date.webm', 'fake', now() - interval '16 months'),
    (u, 5, 'labs', u::text || '/practice-recent.webm', 'fake', now()),
    -- Never list another learner's file, or a weekly file, from this table.
    (u, 5, 'labs', v_other::text || '/practice-theirs.webm', 'fake', now() - interval '16 months'),
    (u, 5, 'labs', u::text || '/week-speaking/1/' || gen_random_uuid() || '/take-1.webm', 'fake', now() - interval '16 months');
  perform pg_temp.new_file(u::text || '/practice-old.webm', interval '16 months');
  perform pg_temp.new_file(u::text || '/practice-one-day-under.webm', interval '12 months' - interval '1 day');
  perform pg_temp.new_file(u::text || '/practice-newer-file.webm', interval '2 months');
  perform pg_temp.new_file(u::text || '/practice-recent.webm', interval '16 months');
  perform pg_temp.new_file(v_other::text || '/practice-theirs.webm', interval '16 months');
  insert into storage.objects(bucket_id, name, created_at, updated_at) values
    ('speaking-recordings', u::text || '/practice-replaced-file.webm', now() - interval '16 months', now() - interval '1 month'),
    ('speaking-recordings', u::text || '/practice-no-date.webm', null, now() - interval '16 months'),
    ('speaking-recordings', u::text || '/practice-no-change-date.webm', now() - interval '16 months', null);
  insert into storage.objects(bucket_id, name, created_at, updated_at)
    select 'speaking-recordings', audio_path, now() - interval '16 months', now() - interval '16 months'
      from public.speaking_attempts where user_id = u and audio_path like '%/week-speaking/%';
  v_new_turn := pg_temp.new_turn(u, 1, 3, interval '1 month', true);

  -- Teacher comments on a turn whose file will be deleted, and on the attempt.
  update public.profiles set role = 'teacher', full_name = 'Fake Teacher' where id = v_teacher;
  perform set_config('request.jwt.claim.sub', v_teacher::text, true);
  perform public.teacher_add_feedback('part3', v_early, 'A fake comment on a turn.', '[]');
  perform public.teacher_add_feedback('attempt', v_attempt, 'A fake comment on an attempt.', '[]');
  perform set_config('request.jwt.claim.sub', '', true);

  v_expected := array[
    u::text || '/practice-old.webm',
    (select recording_path from public.speaking_part3_turns where id = v_early),
    (select recording_path from public.speaking_part3_turns where id = v_finished),
    (select recording_path from public.speaking_part3_turns where id = v_unfinished)];
  v_before := pg_temp.speaking_rows(u); v_before_other := pg_temp.speaking_rows(v_other);

  -- Exactly the expired files that exist: oldest first, and none twice.
  select array_agg(object_name) into v_listed from public.list_expired_practice_files();
  if v_listed is distinct from v_expected then raise exception 'practice list is %, not %', v_listed, v_expected; end if;

  r := public.cleanup_expired_retention_data();
  if r->'expired_audio_paths' <> to_jsonb(v_expected) then raise exception 'clean-up listed %', r; end if;
  if (r->>'part3_turns_deleted')::int <> 0 or not r ?& array['cache_deleted','logs_deleted','usage_deleted','drafts_deleted'] then
    raise exception 'the clean-up result lost a field: %', r;
  end if;
  -- Nothing was deleted yet, so the next day lists the same files again.
  if public.cleanup_expired_retention_data()->'expired_audio_paths' <> to_jsonb(v_expected) then raise exception 'a failed file was not listed again'; end if;

  -- Storage deletes three of the four. Only the failed one is left.
  perform set_config('storage.allow_delete_query', 'true', true);
  delete from storage.objects where bucket_id = 'speaking-recordings' and name = any(v_expected[2:4]);
  if public.cleanup_expired_retention_data()->'expired_audio_paths' <> to_jsonb(v_expected[1:1]) then raise exception 'the list did not shrink to the failed file'; end if;

  -- Rows, transcripts, feedback, references and teacher comments: unchanged.
  if pg_temp.speaking_rows(u) <> v_before or pg_temp.speaking_rows(v_other) <> v_before_other then
    raise exception 'the clean-up changed a speaking row';
  end if;
  if (select count(*) from public.teacher_feedback where owner_id = u) <> 2 then raise exception 'a teacher comment was lost'; end if;
  -- "Finished" is this exact match. It stays for week 1's old discussion, and
  -- never appears for week 2.
  if not exists (select 1 from public.speaking_attempts a join public.speaking_part3_turns t on t.recording_path = a.audio_path
        where t.id = v_finished and a.status = 'evaluated' and a.feedback->>'partType' = 'discuss_and_decide')
     or exists (select 1 from public.speaking_attempts a join public.speaking_part3_turns t on t.recording_path = a.audio_path
        where t.id in (v_unfinished, v_early)) then
    raise exception 'the finished state of a discussion changed';
  end if;

  -- Many old rows with no file come first; the files after them still show.
  insert into public.speaking_attempts(user_id, week_number, source, audio_path, transcript, created_at)
    select u, 6, 'labs', u::text || '/gone-' || n || '.webm', 'fake', now() - interval '3 years' from generate_series(1, 700) n;
  -- 620 files that exist: more than one run's 500.
  insert into public.speaking_attempts(user_id, week_number, source, audio_path, transcript, created_at)
    select v_other, 6, 'labs', v_other::text || '/many-' || lpad(n::text, 4, '0') || '.webm', 'fake', now() - interval '20 months' from generate_series(1, 620) n;
  insert into storage.objects(bucket_id, name, created_at, updated_at)
    select 'speaking-recordings', v_other::text || '/many-' || lpad(n::text, 4, '0') || '.webm',
           -- Pairs share one date, so the page order must also use the name.
           now() - interval '20 months' + (n / 2) * interval '1 minute', now() - interval '20 months'
      from generate_series(1, 620) n;
  v_listed := array(select jsonb_array_elements_text(public.cleanup_expired_retention_data()->'expired_audio_paths'));
  if cardinality(v_listed) <> 500 or v_listed[1] <> v_other::text || '/many-0001.webm' or v_listed[500] <> v_other::text || '/many-0500.webm' then
    raise exception 'one run is not the oldest 500 files: %', cardinality(v_listed);
  end if;
  if (select count(*) from public.list_expired_practice_files(null, '', 100000)) <> 500
     or (select count(*) from public.list_expired_practice_files(null, '', null)) <> 100
     or (select count(*) from public.list_expired_practice_files(null, '', 0)) <> 1 then
    raise exception 'the page size is not kept between 1 and 500';
  end if;

  -- The first 100 files fail every time; every other file is deleted. Going on
  -- from the last line of each page reaches every later file, once.
  v_stuck := array(select object_name from public.list_expired_practice_files(null, '', 100));
  select null::timestamptz as at, ''::text as name into v_last;
  loop
    select array_agg(object_name order by file_created_at, object_name collate "C") as names, count(*) as n,
           (array_agg(file_created_at order by file_created_at desc, object_name collate "C" desc))[1] as at,
           (array_agg(object_name order by file_created_at desc, object_name collate "C" desc))[1] as name
      into v_page from public.list_expired_practice_files(v_last.at, v_last.name, 90);
    exit when v_page.n = 0;
    v_seen := v_seen || v_page.names;
    delete from storage.objects where bucket_id = 'speaking-recordings' and name = any(v_page.names) and not name = any(v_stuck);
    select v_page.at as at, v_page.name as name into v_last;
  end loop;
  select count(distinct x) into v_count from unnest(v_seen) x;
  if v_count <> 621 or cardinality(v_seen) <> 621 then raise exception 'paging saw % files, % different', cardinality(v_seen), v_count; end if;
  -- The next day: only the 100 that failed.
  if public.cleanup_expired_retention_data()->'expired_audio_paths' <> to_jsonb(v_stuck) then raise exception 'failed files are not retried the next day'; end if;

  -- One learner's unfinished "Delete my learning data" does not stop the run.
  insert into public.week_speaking_deletion_locks(user_id, lock_id, expires_at) values (u, gen_random_uuid(), '9999-12-31 23:59:59+00');
  perform public.cleanup_expired_retention_data();
  delete from public.week_speaking_deletion_locks where user_id = u;

  delete from storage.objects where bucket_id = 'speaking-recordings' and lower(split_part(name, '/', 1)) in (u::text, v_other::text);
end $$;

-- ---------------------------------------------------------------------------
-- D. Weekly lessons: only listed, never by the clean-up.
-- ---------------------------------------------------------------------------
do $$
declare
  u uuid := pg_temp.new_learner('week-0110'); v_other uuid := pg_temp.new_learner('week-other-0110');
  a1 uuid := gen_random_uuid(); a2 uuid := gen_random_uuid(); a3 uuid := gen_random_uuid(); b1 uuid := gen_random_uuid();
  a4 uuid := gen_random_uuid(); a5 uuid := gen_random_uuid();
  t1 uuid := gen_random_uuid(); t2 uuid := gen_random_uuid(); t3 uuid := gen_random_uuid();
  p1 text; p2 text; v_expected text[]; v_listed text[]; v_before text; v_first record; v_take record;
begin
  p1 := u::text || '/week-speaking/1/' || a1::text;
  p2 := u::text || '/week-speaking/2/' || a2::text;
  -- Week 1: the older kind. Its second recording is new, so it stays.
  insert into public.week_speaking_attempts(id, user_id, week_number, first_recording_path, first_transcript, second_recording_path, second_transcript, created_at)
    values (a1, u, 1, p1 || '/take-1.webm', 'fake', p1 || '/take-2.ogg', 'fake', now() - interval '18 months');
  perform pg_temp.new_file(p1 || '/take-1.webm', interval '18 months');
  perform pg_temp.new_file(p1 || '/take-2.ogg', interval '3 months');
  -- Week 2: one file named in both tables, a later old try, and a new one.
  insert into public.week_speaking_attempts(id, user_id, week_number, first_recording_path, first_transcript, created_at)
    values (a2, u, 2, p2 || '/recording-' || t1::text || '.webm', 'fake', now() - interval '17 months');
  insert into public.week_speaking_takes(id, user_id, week_number, attempt_id, kind, sequence, recording_path, status, transcript, created_at) values
    (t1, u, 2, a2, 'first', 1, p2 || '/recording-' || t1::text || '.webm', 'uploading', 'fake', now() - interval '17 months'),
    (t2, u, 2, a2, 'retry', 1, p2 || '/recording-' || t2::text || '.m4a', 'uploading', 'fake', now() - interval '16 months'),
    (t3, u, 2, a2, 'retry', 2, p2 || '/recording-' || t3::text || '.webm', 'uploading', null, now() - interval '12 months' + interval '1 day');
  -- The upload check accepts a weekly file only while its take is uploading.
  insert into public.week_speaking_flows(user_id, week_number, attempt_id) values (u, 2, a2);
  for v_take in select id, recording_path, now() - created_at as age from public.week_speaking_takes where user_id = u loop
    update public.week_speaking_flows set active_upload_id = v_take.id, active_since = now() where user_id = u;
    perform pg_temp.new_file(v_take.recording_path, v_take.age);
  end loop;
  update public.week_speaking_flows set active_upload_id = null, active_since = null where user_id = u;
  update public.week_speaking_takes set status = 'checked' where user_id = u;
  -- Paths that are not this row's own weekly path are never listed.
  insert into public.week_speaking_attempts(id, user_id, week_number, first_recording_path, first_transcript, second_recording_path, created_at) values
    (a3, u, 3, u::text || '/week-speaking/4/' || a3::text || '/take-1.webm', 'fake', u::text || '/something-else.webm', now() - interval '18 months'),
    (b1, v_other, 1, p1 || '/take-1.wav', 'fake', u::text || '/week-speaking/1/' || b1::text || '/take-2.webm', now() - interval '18 months');
  perform pg_temp.new_file(x, interval '18 months') from unnest(array[
    u::text || '/week-speaking/4/' || a3::text || '/take-1.webm', u::text || '/something-else.webm',
    p1 || '/take-1.wav', u::text || '/week-speaking/1/' || b1::text || '/take-2.webm']) x;
  -- An old row keeps its file when either file date is newer, or when its own
  -- take row is newer.
  insert into public.week_speaking_attempts(id, user_id, week_number, first_recording_path, first_transcript, second_recording_path, created_at) values
    (a4, u, 4, u::text || '/week-speaking/4/' || a4::text || '/take-1.webm', 'fake', u::text || '/week-speaking/4/' || a4::text || '/take-2.webm', now() - interval '18 months'),
    (a5, u, 4, u::text || '/week-speaking/4/' || a5::text || '/take-1.webm', 'fake', null, now() - interval '18 months');
  insert into public.week_speaking_takes(id, user_id, week_number, attempt_id, kind, sequence, recording_path, status, created_at)
    values (gen_random_uuid(), u, 4, a5, 'first', 1, u::text || '/week-speaking/4/' || a5::text || '/take-1.webm', 'checked', now() - interval '3 months');
  insert into storage.objects(bucket_id, name, created_at, updated_at) values
    ('speaking-recordings', u::text || '/week-speaking/4/' || a4::text || '/take-1.webm', now() - interval '3 months', now() - interval '18 months'),
    ('speaking-recordings', u::text || '/week-speaking/4/' || a4::text || '/take-2.webm', now() - interval '18 months', now() - interval '3 months');
  perform pg_temp.new_file(u::text || '/week-speaking/4/' || a5::text || '/take-1.webm', interval '18 months');
  -- Many old rows with no file do not hide the files that exist.
  insert into public.week_speaking_attempts(id, user_id, week_number, first_recording_path, first_transcript, created_at)
    select g, v_other, 4, v_other::text || '/week-speaking/4/' || g::text || '/take-1.webm', 'fake', now() - interval '3 years'
      from (select gen_random_uuid() as g from generate_series(1, 300)) x;

  v_expected := array[p1 || '/take-1.webm', p2 || '/recording-' || t1::text || '.webm', p2 || '/recording-' || t2::text || '.m4a'];
  v_before := pg_temp.speaking_rows(u);
  select array_agg(object_name) into v_listed from public.list_expired_week_speaking_files();
  if v_listed is distinct from v_expected then raise exception 'weekly list is %, not %', v_listed, v_expected; end if;
  -- A page can go on past a file that failed.
  select * into v_first from public.list_expired_week_speaking_files(null, '', 1);
  select array_agg(object_name) into v_listed from public.list_expired_week_speaking_files(v_first.file_created_at, v_first.object_name, 200);
  if v_listed is distinct from v_expected[2:3] then raise exception 'the second weekly page is %', v_listed; end if;
  -- A file with no date is kept.
  perform set_config('storage.allow_delete_query', 'true', true);
  delete from storage.objects where name = v_expected[1];
  insert into storage.objects(bucket_id, name, created_at, updated_at)
    values ('speaking-recordings', v_expected[1], null, now() - interval '18 months');
  if (select count(*) from public.list_expired_week_speaking_files()) <> 2 then raise exception 'a weekly file with no date was listed'; end if;

  -- The daily clean-up and the Practice list never name a weekly file.
  if jsonb_array_length(public.cleanup_expired_retention_data()->'expired_audio_paths') <> 0
     or exists (select 1 from public.list_expired_practice_files()) then
    raise exception 'a weekly file reached the Practice clean-up';
  end if;
  if pg_temp.speaking_rows(u) <> v_before then raise exception 'listing changed a weekly row'; end if;
end $$;

-- ---------------------------------------------------------------------------
-- E. "Delete my learning data" when most referenced files are already gone.
-- ---------------------------------------------------------------------------
do $$
declare
  u uuid := pg_temp.new_learner('delete-0110'); v_other uuid := pg_temp.new_learner('delete-other-0110');
  v_teacher uuid := pg_temp.new_learner('delete-teacher-0110');
  v_old_turn uuid; v_other_turn uuid; v_week uuid := gen_random_uuid(); v_lock uuid := gen_random_uuid();
  v_claim jsonb; v_files jsonb; v_all int := 0; v_left text[]; r jsonb; v_other_before text; t record; n int; v_denied boolean;
begin
  -- 900 Practice references, 32 weeks of old Part 3 rows and a weekly attempt
  -- whose files are gone, and 130 files that are still there.
  insert into public.speaking_attempts(user_id, week_number, source, audio_path, transcript, created_at)
    select u, 7, 'labs', u::text || '/gone-' || g || '.webm', 'fake', now() - interval '2 years' from generate_series(1, 900) g;
  perform pg_temp.new_turn(u, w, i, interval '14 months', false) from generate_series(1, 32) w, generate_series(1, 20) i;
  v_old_turn := pg_temp.new_turn(u, 1, 21, interval '13 months', true);
  insert into public.week_speaking_attempts(id, user_id, week_number, first_recording_path, first_transcript, created_at)
    values (v_week, u, 1, u::text || '/week-speaking/1/' || v_week::text || '/take-1.webm', 'fake', now() - interval '14 months');
  insert into public.speaking_attempts(user_id, week_number, source, audio_path, transcript, created_at)
    select u, 7, 'labs', u::text || '/left-' || g || '.webm', 'fake', now() - interval '2 years' from generate_series(1, 129) g;
  perform pg_temp.new_file(u::text || '/left-' || g || '.webm', interval '2 years') from generate_series(1, 129) g;
  v_other_turn := pg_temp.new_turn(v_other, 1, 1, interval '14 months', true);

  update public.profiles set role = 'teacher', full_name = 'Fake Teacher' where id = v_teacher;
  perform set_config('request.jwt.claim.sub', v_teacher::text, true);
  perform public.teacher_add_feedback('part3', x.id, 'A fake comment.', '[]')
    from (select id from public.speaking_part3_turns where user_id = u and week_number <= 2) x;
  perform public.teacher_add_feedback('part3', v_other_turn, 'A fake comment to keep.', '[]');
  perform set_config('request.jwt.claim.sub', '', true);
  perform public.cleanup_expired_retention_data();
  if (select count(*) from public.teacher_feedback where owner_id = u and part3_turn_id is not null) <> 41 then
    raise exception 'the teacher comment fixture is wrong';
  end if;
  v_other_before := pg_temp.speaking_rows(v_other);

  -- The real steps of the deletion worker.
  if not public.begin_week_speaking_deletion(u, v_lock) or not public.promote_retryable_data_deletion(u, v_lock) then
    raise exception 'could not start the deletion';
  end if;
  v_claim := public.claim_retryable_data_deletion(u, v_lock);
  -- It must not finish while a file is still there.
  v_denied := false;
  begin perform public.finish_retryable_data_deletion(u, v_lock, (v_claim->>'expiry')::timestamptz, (v_claim->>'token')::uuid);
  exception when raise_exception then v_denied := true; end;
  if not v_denied then raise exception 'the deletion finished with files left'; end if;
  perform set_config('storage.allow_delete_query', 'true', true);
  loop
    v_files := public.list_retryable_deletion_files(u, v_lock, (v_claim->>'expiry')::timestamptz, (v_claim->>'token')::uuid);
    exit when jsonb_array_length(v_files) = 0;
    v_all := v_all + jsonb_array_length(v_files);
    select array_agg(f->>'path') into v_left from jsonb_array_elements(v_files) f;
    delete from storage.objects where bucket_id = 'speaking-recordings' and name = any(v_left);
  end loop;
  -- Only files that exist are worked through, not the 1,541 missing ones.
  if v_all <> 130 then raise exception 'the worker handled % files, not 130', v_all; end if;
  r := public.finish_retryable_data_deletion(u, v_lock, (v_claim->>'expiry')::timestamptz, (v_claim->>'token')::uuid);
  if r->>'deleted' <> 'true' then raise exception 'the deletion did not finish: %', r; end if;

  for t in select c.table_name, c.column_name from information_schema.columns c join information_schema.tables tb using (table_schema, table_name)
    where c.table_schema = 'public' and tb.table_type = 'BASE TABLE' and c.column_name in ('user_id', 'owner_id')
      and c.table_name not in ('subscriptions', 'pilot_learners') loop
    execute format('select count(*) from public.%I where %I = $1', t.table_name, t.column_name) into n using u;
    if n <> 0 then raise exception '% rows are left in %', n, t.table_name; end if;
  end loop;
  if exists (select 1 from storage.objects where lower(split_part(name, '/', 1)) = u::text) then raise exception 'a file is left'; end if;
  if pg_temp.speaking_rows(v_other) <> v_other_before
     or not exists (select 1 from storage.objects where name = (select recording_path from public.speaking_part3_turns where id = v_other_turn)) then
    raise exception 'deleting one learner changed another';
  end if;
  -- The learner can start again.
  if (public.reserve_speaking_part3_turn(u, 1::smallint, gen_random_uuid(), 'webm')->>'turnIndex')::int <> 1 then
    raise exception 'numbering did not start again after the deletion';
  end if;
  perform set_config('test.retention_owner', v_other::text, true);
  perform set_config('test.retention_stranger', u::text, true);
end $$;

-- ---------------------------------------------------------------------------
-- F. A learner still reads their own old turns, and nobody else's.
-- ---------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claim.sub', current_setting('test.retention_owner'), true),
       set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', current_setting('test.retention_owner'))::text, true) \g /dev/null
do $$ begin
  if (select count(*) from public.speaking_part3_turns) <> 1 then raise exception 'the learner cannot read their own old turn'; end if;
end $$;
select set_config('request.jwt.claim.sub', current_setting('test.retention_stranger'), true),
       set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', current_setting('test.retention_stranger'))::text, true) \g /dev/null
do $$ begin
  if exists (select 1 from public.speaking_part3_turns where user_id = current_setting('test.retention_owner')::uuid) then
    raise exception 'a learner can read another learner''s turn';
  end if;
end $$;
reset role;
set local role anon;
do $$ declare v_denied boolean := false; begin
  begin perform 1 from public.speaking_part3_turns limit 1; exception when insufficient_privilege then v_denied := true; end;
  if not v_denied then raise exception 'a signed-out visitor can read Part 3 turns'; end if;
end $$;
reset role;
rollback;
