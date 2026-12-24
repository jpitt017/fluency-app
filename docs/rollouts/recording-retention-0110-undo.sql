-- NOT a migration. The undo text for 0110, kept here for review only.
-- To use it, copy it into a new numbered migration, with the owner's approval,
-- and apply that with the "Apply reviewed migration" workflow.
--
-- READ THIS FIRST. After the undo, the old daily clean-up is back. On its next
-- run it deletes every Part 3 row over 12 months old, with its transcript and
-- its teacher comments, and clears the file reference of old Practice attempts.
-- A learner with turn numbers above 12 in a week cannot record more there.
-- If only the app is the problem, redeploy the previous app instead: it works
-- with 0110.
--
-- Both functions go back to exactly what they were before 0110: the 0100
-- bodies, the search_path pinned by 0103, and the same grants. The wider
-- turn-number rule stays, because rows above 12 may exist by then.
-- tests/database/recording-retention-0110-undo.mjs rehearses this file.

create or replace function public.reserve_speaking_part3_turn(
  p_user_id uuid, p_week_number smallint, p_turn_id uuid, p_extension text
) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  v_index smallint;
  v_path text;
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
  select coalesce(max(turn_index), 0) + 1 into v_index
    from public.speaking_part3_turns
   where user_id = p_user_id and week_number = p_week_number;
  if v_index > 12 then
    raise exception 'Part 3 discussion limit reached for this week' using errcode = 'P0001';
  end if;
  v_path := lower(p_user_id::text) || '/part3/' || p_week_number::text || '/' || p_turn_id::text || '.' || p_extension;
  insert into public.speaking_part3_turns (id, user_id, week_number, turn_index, recording_path, extension)
    values (p_turn_id, p_user_id, p_week_number, v_index, v_path, p_extension);
  return jsonb_build_object('turnId', p_turn_id, 'weekNumber', p_week_number, 'turnIndex', v_index, 'path', v_path);
end $$;

revoke all on function public.reserve_speaking_part3_turn(uuid, smallint, uuid, text) from public, anon, authenticated;
grant execute on function public.reserve_speaking_part3_turn(uuid, smallint, uuid, text) to service_role;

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
  -- >>> 0100 part3
  v_part3_turns_deleted int := 0;
  -- <<< 0100 part3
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

  select coalesce(array_agg(audio_path) filter (where audio_path is not null and audio_path <> ''), '{}')
    into v_audio_paths
    from public.speaking_attempts
   where created_at < now() - interval '12 months'
     and audio_path is not null;

  update public.speaking_attempts
     set audio_path = null
   where created_at < now() - interval '12 months'
     and audio_path is not null;
  -- >>> 0100 part3
  -- Spoken Part 3 recordings expire on the same 12-month window: the object
  -- path goes to the worker, the row (with its playback reference) goes too.
  select coalesce(v_audio_paths, '{}'::text[]) || coalesce(array_agg(recording_path) filter (where recording_path is not null and recording_path <> ''), '{}'::text[])
    into v_audio_paths
    from public.speaking_part3_turns
   where created_at < now() - interval '12 months';
  delete from public.speaking_part3_turns
   where created_at < now() - interval '12 months';
  get diagnostics v_part3_turns_deleted = row_count;
  -- <<< 0100 part3

  return jsonb_build_object(
    'cache_deleted', v_cache_deleted,
    'logs_deleted', v_logs_deleted,
    'usage_deleted', v_usage_deleted,
    'drafts_deleted', v_drafts_deleted,
    -- >>> 0100 part3
    'part3_turns_deleted', v_part3_turns_deleted,
    -- <<< 0100 part3
    'expired_audio_paths', to_jsonb(v_audio_paths)
  );
end;

$$;

revoke all on function public.cleanup_expired_retention_data() from public, anon, authenticated;
grant execute on function public.cleanup_expired_retention_data() to service_role;

drop function public.list_expired_practice_files(timestamptz, text, integer);
drop function public.list_expired_week_speaking_files(timestamptz, text, integer);

do $$
begin
  if exists (select 1 from pg_proc p where p.oid in (
        'public.reserve_speaking_part3_turn(uuid,smallint,uuid,text)'::regprocedure,
        'public.cleanup_expired_retention_data()'::regprocedure)
      and p.proconfig is distinct from array['search_path=pg_catalog, public, pg_temp']) then
    raise exception 'The 0110 undo lost the search_path pinned by 0103';
  end if;
  if not (public.verify_delete_my_learning_data_coverage()->>'covered')::boolean
     or not (public.verify_app_schema()->>'covered')::boolean then
    raise exception 'The 0110 undo left a guard uncovered';
  end if;
end $$;

notify pgrst, 'reload schema';
