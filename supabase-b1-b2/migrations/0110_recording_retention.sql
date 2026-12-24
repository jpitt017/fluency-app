-- 0110: delete speaking recordings after 12 months, and keep the learner's work.
--
-- Plan: docs/plans/task-51-recording-retention.md. Rollout and undo:
-- docs/rollouts/recording-retention-0110.md.
--
-- What this migration does:
--   1. widens the turn-number rule on speaking_part3_turns from 1-12 to 1 or
--      more (the limit of 12 turns stays, in part 4);
--   2. adds list_expired_practice_files(): Practice and Part 3 files over 12
--      months old that still exist;
--   3. adds list_expired_week_speaking_files(): the same for weekly lessons.
--      Nothing in the database calls it. The app decides whether to delete;
--   4. reserve_speaking_part3_turn(): only turns of the last 12 months count
--      towards the 12, and numbering continues from the highest number used;
--   5. cleanup_expired_retention_data(): lists the files from part 2, and no
--      longer deletes Part 3 rows or clears the file reference of an attempt.
--
-- It changes and deletes no existing row, and it never deletes a file: these
-- functions only list. Both rewritten functions start from their 0100 bodies,
-- with the search_path that 0103 pinned and the same grants. Everything new in
-- them is between the "0110 recording retention" markers.
--
-- Age: a file is listed only when its row AND its own Storage dates are more
-- than 12 months old. A missing date never compares as old, so it means keep.

-- ---------------------------------------------------------------------------
-- 1. Turn numbers. Old rows are kept, so a learner who repeats a week needs
--    numbers after 12. (user_id, week_number, turn_index) stays unique.
-- ---------------------------------------------------------------------------
alter table public.speaking_part3_turns drop constraint if exists speaking_part3_turns_turn_index_check;
alter table public.speaking_part3_turns add constraint speaking_part3_turns_turn_index_check check (turn_index >= 1);

-- ---------------------------------------------------------------------------
-- 2. Expired Practice and Part 3 files. Read-only.
--    One line per file: a finished discussion's last file is named in both
--    tables. Oldest file first. To get past files that could not be deleted,
--    pass the date and name of the last line of the page before.
-- ---------------------------------------------------------------------------
create or replace function public.list_expired_practice_files(
  p_after_created_at timestamptz default null, p_after_name text default '', p_limit integer default 100
) returns table(object_name text, file_created_at timestamptz)
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select o.name, o.created_at
  from (
    select a.user_id, a.audio_path as path
      from public.speaking_attempts a
     where a.created_at < now() - interval '12 months' and a.audio_path is not null
    union
    select t.user_id, t.recording_path
      from public.speaking_part3_turns t
     where t.created_at < now() - interval '12 months'
  ) r
  join storage.objects o on o.bucket_id = 'speaking-recordings' and o.name = r.path
  where lower(split_part(o.name, '/', 1)) = r.user_id::text
    and lower(split_part(o.name, '/', 2)) not in ('', 'week-speaking')
    and o.created_at < now() - interval '12 months'
    and o.updated_at < now() - interval '12 months'
    and (o.created_at, o.name collate "C") >
        (coalesce(p_after_created_at, '-infinity'::timestamptz), coalesce(p_after_name, '') collate "C")
  order by o.created_at, o.name collate "C"
  limit least(greatest(coalesce(p_limit, 100), 1), 500)
$$;

revoke all on function public.list_expired_practice_files(timestamptz, text, integer) from public, anon, authenticated;
grant execute on function public.list_expired_practice_files(timestamptz, text, integer) to service_role;

-- ---------------------------------------------------------------------------
-- 3. Expired weekly-lesson files. Read-only, same pages and same order.
--    The path must be the exact weekly path of that row's own learner, week
--    and attempt. An old attempt can hold a newer second recording: the file's
--    own date, and its newer take row, keep it.
-- ---------------------------------------------------------------------------
create or replace function public.list_expired_week_speaking_files(
  p_after_created_at timestamptz default null, p_after_name text default '', p_limit integer default 100
) returns table(object_name text, file_created_at timestamptz)
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select o.name, o.created_at
  from (
    select a.user_id, a.week_number, a.id as attempt_id, p.path
      from public.week_speaking_attempts a,
        lateral unnest(array[a.first_recording_path, a.second_recording_path]) as p(path)
     where a.created_at < now() - interval '12 months' and p.path is not null
    union
    select t.user_id, t.week_number, t.attempt_id, t.recording_path
      from public.week_speaking_takes t
     where t.created_at < now() - interval '12 months'
  ) r
  join storage.objects o on o.bucket_id = 'speaking-recordings' and o.name = r.path
  where lower(o.name) ~ ('^' || r.user_id::text || '/week-speaking/' || r.week_number::text || '/' || r.attempt_id::text
      || '/(take-[12]|recording-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})[.](webm|ogg|m4a)$')
    and o.created_at < now() - interval '12 months'
    and o.updated_at < now() - interval '12 months'
    and not exists (
      select 1 from public.week_speaking_takes n
       where n.recording_path = o.name and n.created_at >= now() - interval '12 months'
    )
    and (o.created_at, o.name collate "C") >
        (coalesce(p_after_created_at, '-infinity'::timestamptz), coalesce(p_after_name, '') collate "C")
  order by o.created_at, o.name collate "C"
  limit least(greatest(coalesce(p_limit, 100), 1), 500)
$$;

revoke all on function public.list_expired_week_speaking_files(timestamptz, text, integer) from public, anon, authenticated;
grant execute on function public.list_expired_week_speaking_files(timestamptz, text, integer) to service_role;

-- ---------------------------------------------------------------------------
-- 4. The 12-turn limit counts the last 12 months; numbering never restarts.
-- ---------------------------------------------------------------------------
create or replace function public.reserve_speaking_part3_turn(
  p_user_id uuid, p_week_number smallint, p_turn_id uuid, p_extension text
) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  v_index smallint;
  v_path text;
  -- >>> 0110 recording retention
  v_recent integer;
  -- <<< 0110 recording retention
begin
  if p_user_id is null or p_turn_id is null or p_week_number is null
     or p_week_number not between 1 and 32
     or p_extension not in ('webm', 'ogg', 'm4a') then
    raise exception 'Invalid Part 3 recording request' using errcode = 'P0001';
  end if;
  p_turn_id := lower(p_turn_id::text)::uuid;
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));
  -- A reservation left open by a lost response expires; its object write was
  -- already rejected by the Storage fence once a deletion lock exists.
  update public.speaking_part3_turns
     set status = 'failed', finished_at = now()
   where user_id = p_user_id and status = 'uploading' and created_at < now() - interval '30 minutes';
  if exists (select 1 from public.week_speaking_deletion_locks where user_id = p_user_id and expires_at > now()) then
    raise exception 'Data deletion is in progress' using errcode = 'P0001';
  end if;
  -- >>> 0110 recording retention
  -- Old turns are kept now, so the number and the limit are two questions.
  -- Number: one more than the highest ever used for this week.
  -- Limit: every turn of the last 12 months counts, failed ones too.
  select coalesce(max(turn_index), 0) + 1,
         count(*) filter (where created_at >= now() - interval '12 months')
    into v_index, v_recent
    from public.speaking_part3_turns
   where user_id = p_user_id and week_number = p_week_number;
  if v_recent >= 12 then
  -- <<< 0110 recording retention
    raise exception 'Part 3 discussion limit reached for this week' using errcode = 'P0001';
  end if;
  v_path := lower(p_user_id::text) || '/part3/' || p_week_number::text || '/' || p_turn_id::text || '.' || p_extension;
  insert into public.speaking_part3_turns (id, user_id, week_number, turn_index, recording_path, extension)
    values (p_turn_id, p_user_id, p_week_number, v_index, v_path, p_extension);
  return jsonb_build_object('turnId', p_turn_id, 'weekNumber', p_week_number, 'turnIndex', v_index, 'path', v_path,
    -- >>> 0110 recording retention
    'turnsUsed', v_recent + 1
    -- <<< 0110 recording retention
  );
end $$;

revoke all on function public.reserve_speaking_part3_turn(uuid, smallint, uuid, text) from public, anon, authenticated;
grant execute on function public.reserve_speaking_part3_turn(uuid, smallint, uuid, text) to service_role;

-- ---------------------------------------------------------------------------
-- 5. The daily clean-up keeps Part 3 rows and every file reference.
--    'part3_turns_deleted' stays in the result, always 0, for older readers.
-- ---------------------------------------------------------------------------
create or replace function public.cleanup_expired_retention_data()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp as $$
declare
  v_cache_deleted int := 0;
  v_logs_deleted  int := 0;
  v_usage_deleted int := 0;
  v_audio_paths   text[];
  v_drafts_deleted int := 0;
begin
  delete from public.ai_evaluation_cache
   where last_hit_at < now() - interval '90 days';
  get diagnostics v_cache_deleted = row_count;

  delete from public.ai_request_logs
   where created_at < now() - interval '12 months';
  get diagnostics v_logs_deleted = row_count;

  delete from public.ai_usage_events
   where occurred_at < now() - interval '12 months';
  get diagnostics v_usage_deleted = row_count;

  delete from public.writing_drafts
   where updated_at < now() - interval '12 months';
  get diagnostics v_drafts_deleted = row_count;

  -- >>> 0110 recording retention
  -- Practice and Part 3: list the expired files that still exist, oldest
  -- first, at most 500 a run. No row is changed or deleted, so a file that
  -- could not be deleted is listed again on the next run. Weekly-lesson files
  -- are never in this list.
  select coalesce(array_agg(f.object_name order by f.file_created_at, f.object_name collate "C"), '{}'::text[])
    into v_audio_paths
    from public.list_expired_practice_files(null, '', 500) f;
  -- <<< 0110 recording retention

  return jsonb_build_object(
    'cache_deleted', v_cache_deleted,
    'logs_deleted', v_logs_deleted,
    'usage_deleted', v_usage_deleted,
    'drafts_deleted', v_drafts_deleted,
    -- >>> 0110 recording retention
    'part3_turns_deleted', 0,
    -- <<< 0110 recording retention
    'expired_audio_paths', to_jsonb(v_audio_paths)
  );
end;

$$;

revoke all on function public.cleanup_expired_retention_data() from public, anon, authenticated;
grant execute on function public.cleanup_expired_retention_data() to service_role;

-- ---------------------------------------------------------------------------
-- Postconditions: stop, and change nothing, unless all of this holds.
-- ---------------------------------------------------------------------------
do $$
declare
  v_name text;
  v_pinned constant text[] := array['search_path=pg_catalog, public, pg_temp'];
  v_body text;
begin
  foreach v_name in array array[
    'public.list_expired_practice_files(timestamptz,text,integer)',
    'public.list_expired_week_speaking_files(timestamptz,text,integer)',
    'public.reserve_speaking_part3_turn(uuid,smallint,uuid,text)',
    'public.cleanup_expired_retention_data()'
  ] loop
    if not exists (select 1 from pg_proc p where p.oid = v_name::regprocedure
        and p.prosecdef and p.proconfig is not distinct from v_pinned) then
      raise exception '0110: % does not have the search_path pinned by 0103', v_name;
    end if;
    if not has_function_privilege('service_role', v_name, 'execute')
       or has_function_privilege('anon', v_name, 'execute')
       or has_function_privilege('authenticated', v_name, 'execute')
       or exists (select 1 from pg_proc p, aclexplode(p.proacl) g
                   where p.oid = v_name::regprocedure and g.grantee = 0) then
      raise exception '0110: % must be executable by service_role only', v_name;
    end if;
  end loop;

  if (select count(*) from pg_constraint where conrelid = 'public.speaking_part3_turns'::regclass
        and contype = 'c' and pg_get_constraintdef(oid) like '%turn_index%') <> 1
     or not exists (select 1 from pg_constraint where conrelid = 'public.speaking_part3_turns'::regclass
        and conname = 'speaking_part3_turns_turn_index_check' and pg_get_constraintdef(oid) = 'CHECK ((turn_index >= 1))') then
    raise exception '0110: the turn-number rule is not "1 or more"';
  end if;

  select prosrc into v_body from pg_proc where oid = 'public.cleanup_expired_retention_data()'::regprocedure;
  if v_body ~* '(delete from|update) public[.]speaking' or position('week_speaking' in v_body) > 0 then
    raise exception '0110: the clean-up must not change speaking rows or list weekly files';
  end if;
  if not (public.verify_delete_my_learning_data_coverage()->>'covered')::boolean then
    raise exception '0110: deletion coverage guard failed: %', public.verify_delete_my_learning_data_coverage();
  end if;
  if not (public.verify_app_schema()->>'covered')::boolean then
    raise exception '0110: schema guard failed: %', public.verify_app_schema();
  end if;
end $$;

notify pgrst, 'reload schema';
