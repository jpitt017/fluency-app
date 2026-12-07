-- 0100: the spoken "Discuss and decide" (Part 3) turns, saved to the account.
--
-- Part 3 is a required speaking part on every week. The learner answers the
-- AI partner out loud, turn by turn; each answer is one recording stored in
-- the existing private `speaking-recordings` bucket under a reserved key
--
--   speaking-recordings/<auth user id>/part3/<week 1-32>/<turn uuid>.<ext>
--
-- The key is allocated by `allocate_recording_key` (the global UUIDv8
-- sequence, disjoint from old-app UUIDv4 keys) and reserved in the new
-- `speaking_part3_turns` table BEFORE any byte is written, exactly like the
-- weekly takes in 0080. The upload itself is unchanged: the server POSTs it
-- with the current `data_deletion_generation`/`data_deletion_client` metadata
-- from the pinned request epoch.
--
-- What this migration changes and what it deliberately does not:
--
--   * it rewrites four existing functions as full, reviewable CREATE OR REPLACE
--     definitions — `guard_pending_data_deletion_storage` and
--     `list_late_deletion_files` (0081 originals) plus `delete_my_learning_data`
--     and `cleanup_expired_retention_data` (0024 originals including the
--     0041/0044/0080/0081/0090 patches) — adding only the blocks marked
--     ">>> 0100 part3" / "<<< 0100 part3": the Storage fence accepts a fresh
--     `uploading` Part 3 reservation in addition to a weekly take (no new
--     bucket, so every deletion lister and worker keeps working), deletion
--     covers the new rows and their objects, the retention cron expires them,
--     and the late-deletion sweep protects fresh Part 3 objects;
--   * it attaches the 0081 row guard trigger explicitly — the 0081 DO loop
--     only covered tables that existed at its migration time;
--   * nothing is dropped, renamed or revoked; the bucket stays private and
--     owner-prefixed; both rolling directions keep working (old app on this
--     schema: the new table is invisible to it; new app on the old schema: the
--     app tolerates the missing table and saves the attempt without a
--     recording reference).

-- ---------------------------------------------------------------------------
-- The reservation table: one row per recorded discussion turn.
-- ---------------------------------------------------------------------------
create table if not exists public.speaking_part3_turns (
  id             uuid        primary key,
  user_id        uuid        not null references auth.users(id) on delete cascade,
  week_number    smallint    not null check (week_number between 1 and 32),
  turn_index     smallint    not null check (turn_index between 1 and 12),
  status         text        not null default 'uploading' check (status in ('uploading', 'ready', 'failed')),
  recording_path text        not null,
  extension      text        not null check (extension in ('webm', 'ogg', 'm4a')),
  transcript     text,
  reply          text,
  created_at     timestamptz not null default now(),
  finished_at    timestamptz,
  unique (user_id, week_number, turn_index),
  -- The stored key is always the canonical owner-prefixed reservation key.
  check (recording_path = lower(user_id::text) || '/part3/' || week_number::text || '/' || lower(id::text) || '.' || extension),
  check (transcript is null or length(transcript) <= 4000),
  check (reply is null or length(reply) <= 1000)
);

create index if not exists speaking_part3_turns_owner_week_idx
  on public.speaking_part3_turns (user_id, week_number, created_at desc);

alter table public.speaking_part3_turns enable row level security;
revoke all on public.speaking_part3_turns from public, anon, authenticated;
-- Learners get SELECT only. They must never insert or update rows directly:
-- the 0081 Storage fence trusts 'uploading' reservation rows, so a learner
-- who could write them would bypass reserve_speaking_part3_turn (the 12-turn
-- cap and the deletion lock). All writes go through the service-role RPCs
-- below (called via the admin client, which pins the owner/epoch headers, so
-- the row guard still applies); deletion goes through delete_my_learning_data.
grant select on public.speaking_part3_turns to authenticated;
grant all on public.speaking_part3_turns to service_role;

-- A learner reads only their own turns; staff may read them for teaching,
-- exactly like the weekly speaking tables. There are deliberately no
-- insert/update/delete policies for authenticated.
drop policy if exists "part3 turns own read" on public.speaking_part3_turns;
create policy "part3 turns own read" on public.speaking_part3_turns
  for select to authenticated using (user_id = auth.uid() or public.is_staff());

-- The 0081 DO loop could not see this table, so attach the row guard
-- explicitly: no owner write while a data deletion is pending, and a fenced
-- write must carry the current epoch.
drop trigger if exists guard_pending_data_deletion on public.speaking_part3_turns;
create trigger guard_pending_data_deletion before insert or update or delete on public.speaking_part3_turns
  for each row execute function public.guard_pending_data_deletion_row('user_id');

-- ---------------------------------------------------------------------------
-- Reserve/finish RPCs. Service-role only, like the 0080 weekly-take RPCs: the
-- app calls them through its admin client, which pins the inbound owner/epoch
-- headers, so the row guard above still applies to these writes.
-- ---------------------------------------------------------------------------
create or replace function public.reserve_speaking_part3_turn(
  p_user_id uuid, p_week_number smallint, p_turn_id uuid, p_extension text
) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public as $$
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

create or replace function public.finish_speaking_part3_upload(
  p_user_id uuid, p_turn_id uuid, p_success boolean, p_transcript text default null, p_reply text default null
) returns boolean
language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  if p_user_id is null or p_turn_id is null then
    raise exception 'Invalid Part 3 recording request' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));
  update public.speaking_part3_turns
     set status = case when p_success then 'ready' else 'failed' end,
         finished_at = now(),
         transcript = case when p_success then nullif(left(coalesce(p_transcript, ''), 4000), '') else transcript end,
         reply = case when p_success then nullif(left(coalesce(p_reply, ''), 1000), '') else reply end
   where id = lower(p_turn_id::text)::uuid and user_id = p_user_id and status = 'uploading';
  if found then return true; end if;
  -- Closing a turn that no longer exists is an idempotent success; a row that
  -- exists but is not the caller's uploading turn is a conflict.
  return not exists (select 1 from public.speaking_part3_turns where id = lower(p_turn_id::text)::uuid);
end $$;

revoke all on function public.reserve_speaking_part3_turn(uuid, smallint, uuid, text) from public, anon, authenticated;
revoke all on function public.finish_speaking_part3_upload(uuid, uuid, boolean, text, text) from public, anon, authenticated;
grant execute on function public.reserve_speaking_part3_turn(uuid, smallint, uuid, text) to service_role;
grant execute on function public.finish_speaking_part3_upload(uuid, uuid, boolean, text, text) to service_role;

-- ---------------------------------------------------------------------------
-- Full function definitions, written out for review (no pg_get_functiondef
-- string surgery). Each is the exact definition the migrations up to 0099
-- produce — the 0081 originals for the two fence functions, the 0024
-- originals plus the 0041/0044/0080/0081/0090 patches for the deletion RPCs —
-- with only the blocks marked ">>> 0100 part3" ... "<<< 0100 part3" added.
-- tests/database/part3-function-delta.mjs proves that in CI: it captures the
-- live definitions just before 0100 and asserts that stripping the marked
-- blocks from this file reproduces them byte for byte. Grants and security
-- settings are restated unchanged after each function.
-- ---------------------------------------------------------------------------

-- The 0081 Storage fence must also accept a fresh Part 3 reservation in the
-- two places that require an uploading reservation: after a completed
-- deletion, and under the enabled legacy fence for every learner.
-- ---------------------------------------------------------------------------
create or replace function public.guard_pending_data_deletion_storage()
returns trigger language plpgsql security definer set search_path = pg_catalog, public as $$
declare old_owner uuid; new_owner uuid; v_owner uuid; v_lock uuid;
  v_generation uuid; v_finished timestamptz; v_enforce boolean;
  v_uuid constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
begin
  if tg_op = 'UPDATE' and old.bucket_id in ('speaking-recordings', 'issue-attachments')
     and position('/' in old.name) > 0 and split_part(old.name, '/', 1) ~* v_uuid then
    old_owner := split_part(old.name, '/', 1)::uuid;
  end if;
  if new.bucket_id in ('speaking-recordings', 'issue-attachments')
     and position('/' in new.name) > 0 and split_part(new.name, '/', 1) ~* v_uuid then
    new_owner := split_part(new.name, '/', 1)::uuid;
  end if;
  for v_owner in select distinct x from unnest(array[old_owner, new_owner]) as owners(x)
    where x is not null order by x loop
    perform pg_advisory_xact_lock(hashtextextended(v_owner::text, 0));
    select lock_id into v_lock from public.week_speaking_deletion_locks
      where user_id = v_owner and expires_at >= '6000-01-01 00:00:00+00'::timestamptz;
    if found then
      raise exception 'Data deletion is pending; this upload cannot be saved' using errcode = 'P0001';
    end if;
  end loop;
  select enforce_legacy_fence into v_enforce from public.data_deletion_safety_config where singleton;
  if coalesce(v_enforce, false) and (
      new.bucket_id in ('speaking-recordings', 'issue-attachments')
      or (tg_op = 'UPDATE' and old.bucket_id in ('speaking-recordings', 'issue-attachments'))
    ) then
    -- The supported application writes both buckets through its server. A
    -- browser must not bypass the contract by copying current metadata onto a
    -- direct upload, even when it guesses an active recording reservation.
    if auth.role() is distinct from 'service_role' then
      raise exception 'Direct learner uploads are no longer supported; refresh the app' using errcode = 'P0001';
    end if;
    if new.bucket_id in ('speaking-recordings', 'issue-attachments') and new_owner is null then
      raise exception 'An owned storage key is required' using errcode = 'P0001';
    end if;
    if tg_op = 'UPDATE' and (old.bucket_id is distinct from new.bucket_id or old.name is distinct from new.name) then
      raise exception 'Protected storage keys cannot be moved' using errcode = 'P0001';
    end if;
    -- A previously signed upload URL can execute as Storage's service role.
    -- Accept only the ordinary server POST endpoint used by this app; signed,
    -- resumable and S3 upload paths are not supported after the contract step.
    -- Fail closed if Storage does not supply its trusted request context.
    if new.bucket_id in ('speaking-recordings', 'issue-attachments') and (
        coalesce(current_setting('request.method', true), '') <> 'POST'
        or not (
          coalesce(current_setting('request.path', true), '') like '/object/' || new.bucket_id || '/%'
          or coalesce(current_setting('request.path', true), '') like '/storage/v1/object/' || new.bucket_id || '/%'
        )
      ) then
      raise exception 'Only current server uploads are supported; refresh the app' using errcode = 'P0001';
    end if;
  end if;
  if new_owner is null then return new; end if;
  select data_deletion_generation, data_deletion_completed_at into v_generation, v_finished
    from public.profiles where id = new_owner;
  if tg_op = 'UPDATE' and (old.bucket_id is distinct from new.bucket_id or old.name is distinct from new.name)
     and (split_part(old.name, '/', 2) = 'deletion-v1' or split_part(new.name, '/', 2) = 'deletion-v1') then
    raise exception 'Protected storage keys cannot be moved' using errcode = 'P0001';
  end if;
  if new.bucket_id = 'issue-attachments' and split_part(new.name, '/', 2) = 'deletion-v1' then
    if v_generation is null or split_part(new.name, '/', 3) !~* v_uuid or split_part(new.name, '/', 4) = ''
       or lower(split_part(new.name, '/', 3)) <> v_generation::text then
      raise exception 'This upload began before data deletion; please send it again' using errcode = 'P0001';
    end if;
  elsif new.bucket_id = 'speaking-recordings' and new.user_metadata ? 'data_deletion_generation' then
    if v_generation is null or coalesce(lower(new.user_metadata->>'data_deletion_generation'), '') <> v_generation::text then
      raise exception 'This upload began before data deletion; please record it again' using errcode = 'P0001';
    end if;
    -- A delayed Storage removal is key-based. After a deletion, do not let a
    -- current-generation upload reuse an arbitrary legacy key the worker may
    -- already have snapshotted. Supported new uploads reserve a fresh
    -- weekly-take key before writing metadata, even with the legacy fence off.
    if v_finished is not null and not exists (
      select 1 from public.week_speaking_takes t join public.week_speaking_flows f
        on f.user_id = t.user_id and f.week_number = t.week_number and f.active_upload_id = t.id
      where t.user_id = new_owner and t.recording_path = new.name and t.status = 'uploading'
        and f.active_since >= clock_timestamp() - interval '30 minutes'
    )
    -- >>> 0100 part3
    and not exists (
      select 1 from public.speaking_part3_turns r
      where r.user_id = new_owner and r.recording_path = new.name and r.status = 'uploading'
        and r.created_at >= clock_timestamp() - interval '30 minutes'
    )
    -- <<< 0100 part3
     then raise exception 'A fresh recording key must be reserved' using errcode = 'P0001'; end if;
  end if;
  -- This contract gate applies to every learner, not only those with an
  -- existing deletion marker. Otherwise an obsolete browser could keep
  -- uploading for accounts that have never deleted data after the pilot starts.
  if coalesce(v_enforce, false) then
    -- The new server labels the request according to the browser's explicit
    -- start epoch. This check occurs in Storage's final write too: an old tab
    -- whose request started just before activation cannot slip through later.
    if coalesce(new.user_metadata->>'data_deletion_client', '') <> 'v1' then
      raise exception 'This legacy upload is no longer supported; refresh the app' using errcode = 'P0001';
    end if;
    if new.bucket_id = 'issue-attachments' and split_part(new.name, '/', 2) <> 'deletion-v1' then
      raise exception 'This legacy upload is no longer supported; refresh the app' using errcode = 'P0001';
    elsif new.bucket_id = 'speaking-recordings' and (
      v_generation is null or coalesce(lower(new.user_metadata->>'data_deletion_generation'), '') <> v_generation::text or not exists (
        select 1 from public.week_speaking_takes t join public.week_speaking_flows f
          on f.user_id = t.user_id and f.week_number = t.week_number and f.active_upload_id = t.id
        where t.user_id = new_owner and t.recording_path = new.name and t.status = 'uploading'
          and f.active_since >= clock_timestamp() - interval '30 minutes'
      )
      -- >>> 0100 part3
      and not exists (
        select 1 from public.speaking_part3_turns r
        where r.user_id = new_owner and r.recording_path = new.name and r.status = 'uploading'
          and r.created_at >= clock_timestamp() - interval '30 minutes'
      )
      -- <<< 0100 part3
    ) then raise exception 'This legacy upload is no longer supported; refresh the app' using errcode = 'P0001'; end if;
  end if;
  return new;
end 
$$;

revoke all on function public.guard_pending_data_deletion_storage() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Delete my data must clear Part 3 turns and hand their objects to the
-- deletion worker, at the weekly-take collection point.
-- ---------------------------------------------------------------------------
create or replace function public.delete_my_learning_data()
returns jsonb
language plpgsql
security definer
set search_path = public as $$

declare
  v_uid         uuid := auth.uid();
  v_audio_paths text[];
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select coalesce(array_agg(audio_path) filter (where audio_path is not null and audio_path <> ''), '{}')
    into v_audio_paths
    from public.speaking_attempts
   where user_id = v_uid;

  if to_regclass('public.mediation_attempts') is not null then execute 'delete from public.mediation_attempts where user_id = $1' using v_uid; end if;
  if to_regclass('public.issue_reports') is not null then execute 'delete from public.issue_reports where user_id = $1' using v_uid; end if;
  if to_regclass('public.issue_report_attempts') is not null then execute 'delete from public.issue_report_attempts where user_id = $1' using v_uid; end if;
  if to_regclass('public.week_input_submissions') is not null then execute 'delete from public.week_input_submissions where user_id = $1' using v_uid; end if;
  if to_regclass('public.week_input_answers') is not null then execute 'delete from public.week_input_answers where user_id = $1' using v_uid; end if;
  if to_regclass('public.week_output_submissions') is not null then execute 'delete from public.week_output_submissions where user_id = $1' using v_uid; end if;
  if to_regclass('public.week_grammar_attempts') is not null then execute 'delete from public.week_grammar_attempts where user_id = $1' using v_uid; end if;
  if to_regclass('public.error_review_cards') is not null then execute 'delete from public.error_review_cards where user_id = $1' using v_uid; end if;
  if to_regclass('public.learner_errors') is not null then execute 'delete from public.learner_errors where user_id = $1' using v_uid; end if;
  if to_regclass('public.vocab_reviews') is not null then execute 'delete from public.vocab_reviews where user_id = $1' using v_uid; end if;
  if to_regclass('public.vocab_cards') is not null then execute 'delete from public.vocab_cards where user_id = $1' using v_uid; end if;
  if to_regclass('public.vocabulary_review_items') is not null then execute 'delete from public.vocabulary_review_items where user_id = $1' using v_uid; end if;
  if to_regclass('public.practice_attempts') is not null then execute 'delete from public.practice_attempts where user_id = $1' using v_uid; end if;
  if to_regclass('public.checkpoint_attempts') is not null then execute 'delete from public.checkpoint_attempts where user_id = $1' using v_uid; end if;
  if to_regclass('public.cefr_checkpoint_attempts') is not null then execute 'delete from public.cefr_checkpoint_attempts where user_id = $1' using v_uid; end if;
  if to_regclass('public.cefr_objective_progress') is not null then execute 'delete from public.cefr_objective_progress where user_id = $1' using v_uid; end if;
  if to_regclass('public.speaking_attempts') is not null then execute 'delete from public.speaking_attempts where user_id = $1' using v_uid; end if;
  if to_regclass('public.writing_drafts') is not null then execute 'delete from public.writing_drafts where user_id = $1' using v_uid; end if;
  if to_regclass('public.writing_submissions') is not null then execute 'delete from public.writing_submissions where user_id = $1' using v_uid; end if;
  if to_regclass('public.lesson_progress') is not null then execute 'delete from public.lesson_progress where user_id = $1' using v_uid; end if;
  if to_regclass('public.daily_sessions') is not null then execute 'delete from public.daily_sessions where user_id = $1' using v_uid; end if;
  if to_regclass('public.progress_logs') is not null then execute 'delete from public.progress_logs where user_id = $1' using v_uid; end if;
  if to_regclass('public.skill_levels') is not null then execute 'delete from public.skill_levels where user_id = $1' using v_uid; end if;
  if to_regclass('public.weekly_reports') is not null then execute 'delete from public.weekly_reports where user_id = $1' using v_uid; end if;
  if to_regclass('public.xp_events') is not null then execute 'delete from public.xp_events where user_id = $1' using v_uid; end if;
  if to_regclass('public.user_badges') is not null then execute 'delete from public.user_badges where user_id = $1' using v_uid; end if;
  if to_regclass('public.curriculum_preferences') is not null then execute 'delete from public.curriculum_preferences where user_id = $1' using v_uid; end if;
  if to_regclass('public.enrollments') is not null then execute 'delete from public.enrollments where user_id = $1' using v_uid; end if;
  if to_regclass('public.ai_request_logs') is not null then execute 'delete from public.ai_request_logs where user_id = $1' using v_uid; end if;
  if to_regclass('public.ai_usage_events') is not null then execute 'delete from public.ai_usage_events where user_id = $1' using v_uid; end if;
  if to_regclass('public.week_vocabulary_attempts') is not null then execute 'delete from public.week_vocabulary_attempts where user_id = $1' using v_uid; end if;
  if to_regclass('public.ai_usage_resets') is not null then execute 'delete from public.ai_usage_resets where user_id = $1' using v_uid; end if;
  -- pilot_learners is pilot membership (an entitlement, not learning data):
  -- Delete my data must NOT clear it. The coverage check excludes it on
  -- purpose, and the live pre-0100 function never deleted it.

  -- Expired cache is handled by the retention job.

  update public.profiles
     set learner_band         = 'B1_low',
         target_band          = 'B2_solid',
         xp_total             = 0,
         streak_days          = 0,
         longest_streak       = 0,
         last_active_on       = null,
         daily_word_goal      = 10,
         timezone             = 'Europe/Madrid',
         onboarding_completed = false,
         placement_result     = null,
         current_week         = 1,
         updated_at           = now()
   where id = v_uid;

  if to_regclass('public.week_skill_completions') is not null then execute 'delete from public.week_skill_completions where user_id = $1' using v_uid; end if;
  if to_regclass('public.week_sentence_practice') is not null then execute 'delete from public.week_sentence_practice where user_id = $1' using v_uid; end if;
  

  perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 0));
  if exists (select 1 from public.week_speaking_flows where user_id = v_uid and (active_upload_id is not null or active_check_id is not null)) then
    raise exception 'A weekly speaking recording is in progress';
  end if;
  -- >>> 0100 part3
  -- Spoken Part 3 turns are learner data too: hand their objects to the
  -- deletion worker and remove the rows.
  if to_regclass('public.speaking_part3_turns') is not null then
    select coalesce(v_audio_paths, '{}'::text[]) || coalesce(array_agg(recording_path) filter (where recording_path is not null and recording_path <> ''), '{}'::text[])
      into v_audio_paths from public.speaking_part3_turns where user_id = v_uid;
    execute 'delete from public.speaking_part3_turns where user_id = $1' using v_uid;
  end if;
  -- <<< 0100 part3
  select coalesce(v_audio_paths, '{}'::text[]) || coalesce(array_agg(recording_path), '{}'::text[])
    into v_audio_paths from public.week_speaking_takes where user_id = v_uid;
  delete from public.week_speaking_checks where user_id = v_uid;
  delete from public.week_speaking_takes where user_id = v_uid;
  delete from public.week_speaking_flows where user_id = v_uid;
  delete from public.week_speaking_deletion_locks where user_id = v_uid;

  if to_regclass('public.week_speaking_attempts') is not null then
    select coalesce(v_audio_paths, '{}'::text[]) || coalesce(
      array_agg(recording_path) filter (where recording_path is not null and recording_path <> ''),
      '{}'::text[]
    ) into v_audio_paths
    from public.week_speaking_attempts,
      lateral unnest(array[first_recording_path, second_recording_path]) as paths(recording_path)
    where user_id = v_uid;
    execute 'delete from public.week_speaking_attempts where user_id = $1' using v_uid;
  end if;

  return jsonb_build_object(
    'deleted', true,
    'audio_paths', to_jsonb(v_audio_paths)
  );
end;

$$;

revoke all on function public.delete_my_learning_data() from public, anon, authenticated;
grant execute on function public.delete_my_learning_data() to service_role;

-- ---------------------------------------------------------------------------
-- The retention cron expires Part 3 recordings on the same 12-month window
-- as the other recordings: the object path goes to `expired_audio_paths` for
-- the worker to remove, and the row (with its playback reference) is deleted.
-- ---------------------------------------------------------------------------
create or replace function public.cleanup_expired_retention_data()
returns jsonb
language plpgsql
security definer
set search_path = public as $$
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

-- ---------------------------------------------------------------------------
-- The daily late-deletion sweep must keep a fresh Part 3 recording whose row
-- was created after the completed deletion, like a fresh weekly take.
-- ---------------------------------------------------------------------------
create or replace function public.list_late_deletion_files(p_after_bucket text default '', p_after_name text default '', p_limit integer default 100, p_user_id uuid default null)
returns table(bucket_id text, object_name text) language sql stable security definer set search_path = pg_catalog, public as $$
  select o.bucket_id, o.name
  from storage.objects o join public.profiles p on lower(split_part(o.name, '/', 1)) = p.id::text
  where o.bucket_id in ('speaking-recordings', 'issue-attachments') and position('/' in o.name) > 0
    and p.data_deletion_completed_at is not null and (p_user_id is null or p.id = p_user_id)
    and (o.bucket_id collate "C", o.name collate "C") >
        (coalesce(p_after_bucket, '') collate "C", coalesce(p_after_name, '') collate "C")
    and not (
      (o.bucket_id = 'issue-attachments' and split_part(o.name, '/', 2) = 'deletion-v1'
        and lower(split_part(o.name, '/', 3)) = p.data_deletion_generation::text and split_part(o.name, '/', 4) <> '')
      or (o.bucket_id = 'speaking-recordings' and (
        coalesce(lower(o.user_metadata->>'data_deletion_generation') = p.data_deletion_generation::text, false)
        or exists (select 1 from public.week_speaking_takes t where t.user_id = p.id and t.recording_path = o.name
          and t.created_at >= p.data_deletion_completed_at)
        -- >>> 0100 part3
        or exists (select 1 from public.speaking_part3_turns r where r.user_id = p.id and r.recording_path = o.name
          and r.created_at >= p.data_deletion_completed_at)
        -- <<< 0100 part3
      ))
    )
  order by o.bucket_id collate "C", o.name collate "C"
  limit least(greatest(coalesce(p_limit, 100), 1), 500)

$$;

revoke all on function public.list_late_deletion_files(text,text,integer,uuid) from public, anon, authenticated;
grant execute on function public.list_late_deletion_files(text,text,integer,uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Postconditions: safe to replay, and every privacy and deletion invariant is
-- exactly as it was.
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'speaking_part3_turns' and c.relrowsecurity
  ) then
    raise exception 'speaking_part3_turns must exist with RLS enabled';
  end if;
  if exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'speaking_part3_turns' and roles @> array['anon']::name[]
  ) then
    raise exception 'An anonymous policy must not exist on speaking_part3_turns';
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'speaking_part3_turns' and policyname = 'part3 turns own read'
  ) then
    raise exception 'Missing policy "part3 turns own read" on speaking_part3_turns';
  end if;
  if exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'speaking_part3_turns'
      and cmd in ('INSERT', 'UPDATE', 'DELETE') and roles @> array['authenticated']::name[]
  ) then
    raise exception 'Authenticated learners must not have insert/update/delete policies on speaking_part3_turns';
  end if;
  if has_table_privilege('authenticated', 'public.speaking_part3_turns', 'INSERT')
     or has_table_privilege('authenticated', 'public.speaking_part3_turns', 'UPDATE')
     or has_table_privilege('authenticated', 'public.speaking_part3_turns', 'DELETE') then
    raise exception 'Authenticated learners must have SELECT-only table privilege on speaking_part3_turns';
  end if;
  if not has_table_privilege('authenticated', 'public.speaking_part3_turns', 'SELECT') then
    raise exception 'Authenticated learners must retain SELECT on speaking_part3_turns';
  end if;
  if not exists (
    select 1 from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    where not t.tgisinternal and n.nspname = 'public' and c.relname = 'speaking_part3_turns'
      and t.tgname = 'guard_pending_data_deletion'
  ) then
    raise exception 'The 0081 row guard is not attached to speaking_part3_turns';
  end if;
  if not has_function_privilege('service_role', 'public.reserve_speaking_part3_turn(uuid,smallint,uuid,text)', 'execute')
     or has_function_privilege('authenticated', 'public.reserve_speaking_part3_turn(uuid,smallint,uuid,text)', 'execute')
     or not has_function_privilege('service_role', 'public.finish_speaking_part3_upload(uuid,uuid,boolean,text,text)', 'execute')
     or has_function_privilege('authenticated', 'public.finish_speaking_part3_upload(uuid,uuid,boolean,text,text)', 'execute') then
    raise exception 'Part 3 RPCs must be executable by service_role only';
  end if;
  if (length(pg_get_functiondef('public.guard_pending_data_deletion_storage()'::regprocedure))
      - length(replace(pg_get_functiondef('public.guard_pending_data_deletion_storage()'::regprocedure), 'speaking_part3_turns', '')))
      / length('speaking_part3_turns') <> 2 then
    raise exception 'The Storage fence does not accept exactly two Part 3 reservation checks';
  end if;
  -- Each rewritten function carries exactly its intended 0100 part3 blocks.
  if (length(pg_get_functiondef('public.guard_pending_data_deletion_storage()'::regprocedure))
      - length(replace(pg_get_functiondef('public.guard_pending_data_deletion_storage()'::regprocedure), '-- >>> 0100 part3', '')))
      / length('-- >>> 0100 part3') <> 2
     or (length(pg_get_functiondef('public.delete_my_learning_data()'::regprocedure))
      - length(replace(pg_get_functiondef('public.delete_my_learning_data()'::regprocedure), '-- >>> 0100 part3', '')))
      / length('-- >>> 0100 part3') <> 1
     or (length(pg_get_functiondef('public.cleanup_expired_retention_data()'::regprocedure))
      - length(replace(pg_get_functiondef('public.cleanup_expired_retention_data()'::regprocedure), '-- >>> 0100 part3', '')))
      / length('-- >>> 0100 part3') <> 3
     or (length(pg_get_functiondef('public.list_late_deletion_files(text,text,integer,uuid)'::regprocedure))
      - length(replace(pg_get_functiondef('public.list_late_deletion_files(text,text,integer,uuid)'::regprocedure), '-- >>> 0100 part3', '')))
      / length('-- >>> 0100 part3') <> 1 then
    raise exception 'The 0100 part3 blocks are not present exactly once per addition site';
  end if;
  if position('public.speaking_part3_turns' in pg_get_functiondef('public.delete_my_learning_data()'::regprocedure)) = 0 then
    raise exception 'Delete my data does not clear speaking_part3_turns';
  end if;
  if position('public.speaking_part3_turns' in pg_get_functiondef('public.cleanup_expired_retention_data()'::regprocedure)) = 0 then
    raise exception 'The retention job does not expire speaking_part3_turns';
  end if;
  if position('speaking_part3_turns' in pg_get_functiondef('public.list_late_deletion_files(text,text,integer,uuid)'::regprocedure)) = 0 then
    raise exception 'The late-deletion sweep does not protect fresh Part 3 recordings';
  end if;
  if not (public.verify_delete_my_learning_data_coverage()->>'covered')::boolean then
    raise exception 'Deletion coverage guard failed: %', public.verify_delete_my_learning_data_coverage();
  end if;
  if exists (select 1 from storage.buckets where id = 'speaking-recordings' and public) then
    raise exception 'speaking-recordings must never be a public bucket';
  end if;
end $$;

notify pgrst, 'reload schema';
