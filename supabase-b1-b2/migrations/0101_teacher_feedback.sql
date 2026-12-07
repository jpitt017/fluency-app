-- ============================================================================
-- 0101: teacher feedback on a learner's writing and speaking.
--
-- The teacher console already had a per-learner roster with scores and notes,
-- but nothing a learner could see about *one piece of work*: the review table
-- held a status and a private note on the submission itself
-- (`writing_submissions.teacher_status/teacher_notes`, the same on
-- `speaking_attempts`), weekly speaking takes carried a teacher note inside
-- `feedback` JSON, and there was no way for a teacher to turn a mistake they
-- spotted into Review work for that learner.
--
-- This migration adds one append-only table, `teacher_feedback`, plus a
-- learner-visible "when did new feedback arrive" marker. A teacher comment is
-- one row pointing at exactly one piece of work:
--
--   * writing  -> writing_submissions(id)
--   * speaking -> week_speaking_takes(id), speaking_attempts(id) or
--                 speaking_part3_turns(id)
--
-- and a Review-worthy mistake ticked against it becomes a `learner_errors` row
-- (source_type 'teacher_feedback') and a due `error_review_cards` row for the
-- same learner, created in the same transaction by `teacher_add_feedback()`.
-- Nothing is inferred by the app: the teacher's own comment text is the card's
-- explanation, and the teacher types the incorrect and corrected sentence.
--
-- Rolling deployment / compatibility (both directions):
--
--   * old app on this schema — the new table and the new profile column are
--     invisible to it; it writes the teacher note columns exactly as before and
--     its RLS, grants and Storage rules are untouched. Nothing is dropped,
--     renamed, revoked or tightened.
--   * new app on the old schema — every read and write that names
--     `teacher_feedback` or `profiles.teacher_feedback_seen_at` tolerates it
--     being absent (`lib/b1b2/schema-compat.mjs` classification); the teacher
--     console then says feedback cannot be saved yet and the learner pages
--     simply show no teacher comment, instead of throwing.
--
-- Deletion and retention: `teacher_feedback` has an `owner_id` (the learner)
-- and is cleared by `delete_my_learning_data()`; the 0081 row guard is attached
-- to it explicitly because that migration's DO loop only saw tables that
-- existed at its own replay time. `verify_delete_my_learning_data_coverage()`
-- counts `owner_id` as well as `user_id`, so this table cannot be forgotten.
--
-- `writing_submissions` and `speaking_attempts` also gain a
-- `teacher_reviewed_at`-based "new feedback" input: the learner's marker is a
-- single `teacher_feedback_seen_at` timestamp on their profile, and the
-- dashboard badge counts work whose newest feedback is newer than it.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- The table.
-- ---------------------------------------------------------------------------
create table if not exists public.teacher_feedback (
  id              uuid primary key default gen_random_uuid(),
  -- The learner the feedback is about. Deliberately not `user_id`: this is a
  -- teacher's write about a learner, and the deletion census treats `owner_id`
  -- as the owner column (see the coverage function below).
  owner_id        uuid not null references auth.users(id) on delete cascade,
  -- One piece of work. Exactly one of these is set (CHECK below).
  writing_id      uuid references public.writing_submissions(id) on delete cascade,
  take_id         uuid references public.week_speaking_takes(id) on delete cascade,
  attempt_id      uuid references public.speaking_attempts(id) on delete cascade,
  part3_turn_id   uuid references public.speaking_part3_turns(id) on delete cascade,
  -- Where the work lives, for a label the learner recognises ("Week 4 ·
  -- Writing") without a second query per row.
  week_number     smallint check (week_number is null or week_number between 1 and 32),
  kind            text not null check (kind in ('writing', 'speaking')),
  comment         text not null check (length(btrim(comment)) between 1 and 500),
  teacher_id      uuid not null references auth.users(id) on delete cascade,
  -- The teacher's display name at the time of writing. Kept so an older
  -- comment still reads "Teacher feedback from James" after a rename, without
  -- a join to a profile the learner cannot read.
  teacher_name    text not null check (length(btrim(teacher_name)) between 1 and 80),
  created_at      timestamptz not null default now()
);

-- Exactly one target, and the kind must match it.
alter table public.teacher_feedback drop constraint if exists teacher_feedback_one_target;
alter table public.teacher_feedback add constraint teacher_feedback_one_target check (
  (writing_id is not null)::int + (take_id is not null)::int + (attempt_id is not null)::int
    + (part3_turn_id is not null)::int = 1
);
alter table public.teacher_feedback drop constraint if exists teacher_feedback_kind_matches_target;
alter table public.teacher_feedback add constraint teacher_feedback_kind_matches_target check (
  (kind = 'writing' and writing_id is not null)
  or (kind = 'speaking' and (take_id is not null or attempt_id is not null or part3_turn_id is not null))
);

create index if not exists teacher_feedback_owner_idx
  on public.teacher_feedback (owner_id, created_at desc);
create index if not exists teacher_feedback_writing_idx
  on public.teacher_feedback (writing_id, created_at desc) where writing_id is not null;
create index if not exists teacher_feedback_take_idx
  on public.teacher_feedback (take_id, created_at desc) where take_id is not null;
create index if not exists teacher_feedback_attempt_idx
  on public.teacher_feedback (attempt_id, created_at desc) where attempt_id is not null;
create index if not exists teacher_feedback_part3_idx
  on public.teacher_feedback (part3_turn_id, created_at desc) where part3_turn_id is not null;

-- ---------------------------------------------------------------------------
-- RLS: the learner reads their own feedback; staff read everything. Writes go
-- only through `teacher_add_feedback()` (security definer, staff-gated) so a
-- learner can never write a comment, and a teacher can never write one for a
-- piece of work that is not that learner's.
-- ---------------------------------------------------------------------------
alter table public.teacher_feedback enable row level security;
revoke all on public.teacher_feedback from public, anon, authenticated;
grant select on public.teacher_feedback to authenticated;
grant all on public.teacher_feedback to service_role;

drop policy if exists "teacher feedback own read" on public.teacher_feedback;
create policy "teacher feedback own read" on public.teacher_feedback
  for select to authenticated using (owner_id = auth.uid() or public.is_staff());

-- The 0081 row guard predates this table, so attach it explicitly: no write
-- while a data deletion is pending, and a fenced write must carry the current
-- epoch. Deletion itself bypasses the guard through its own token.
drop trigger if exists guard_pending_data_deletion on public.teacher_feedback;
create trigger guard_pending_data_deletion before insert or update or delete on public.teacher_feedback
  for each row execute function public.guard_pending_data_deletion_row('owner_id');

-- ---------------------------------------------------------------------------
-- The dashboard badge marker: when this learner last *saw* their teacher
-- feedback. Null means "never opened it", so every comment is new.
-- ---------------------------------------------------------------------------
alter table public.profiles add column if not exists teacher_feedback_seen_at timestamptz;

-- ---------------------------------------------------------------------------
-- The new profile column must not widen what a client in the `authenticated`
-- role may write.
--
-- `is_teacher()` / `is_staff()` read `profiles.role`, so any write path to that
-- column is the whole staff gate. It is already blocked twice: 0006 and 0015
-- replace the table-wide UPDATE grant with a column list that excludes `role`,
-- and `protect_profile_role()` (0032) raises on any role change made as
-- `authenticated`/`anon`. Both stay exactly as they are — this migration revokes
-- nothing on profiles, so an old app keeps working mid-rollout.
--
-- What this migration adds is a new writable-looking column on the same table.
-- It is deliberately NOT added to the client's UPDATE list: only
-- `mark_teacher_feedback_seen()` (security definer, `now()` only) writes it, so
-- a learner cannot move their own marker to hide the badge — or forge one to
-- clear it.
--
-- Only `authenticated` is asserted, and via `has_column_privilege` rather than
-- `information_schema.column_privileges`:
--
--   * `anon` holds Supabase's bootstrap table-level UPDATE on every column of
--     every public table. It is inert for profiles — the only policies on that
--     table are `to authenticated`, so no anon statement ever reaches a row —
--     and 0032's trigger is a second barrier for the role column itself.
--     Asserting on `anon` would contradict the live bootstrap and fail the
--     apply for a privilege that cannot be exercised.
--   * `information_schema.column_privileges` reports neither column-level
--     grants nor privileges a role holds through PUBLIC, so it is the wrong
--     catalog for a security guard; `has_column_privilege` asks the attribute
--     ACLs directly.
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'teacher_feedback_seen_at'
  ) then
    raise exception 'profiles.teacher_feedback_seen_at was not created';
  end if;
  if has_table_privilege('authenticated', 'public.profiles', 'UPDATE')
     or has_column_privilege('authenticated', 'public.profiles', 'role', 'UPDATE') then
    raise exception 'profiles.role is an authenticated-writable column: a learner could make themselves staff';
  end if;
  if has_column_privilege('authenticated', 'public.profiles', 'teacher_feedback_seen_at', 'UPDATE') then
    raise exception 'profiles.teacher_feedback_seen_at is client-writable: the seen marker must only move through mark_teacher_feedback_seen()';
  end if;
  if to_regprocedure('public.protect_profile_role()') is null then
    raise exception 'protect_profile_role() is missing: nothing would stop a direct role write';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- A ticked mistake is a real learner error, so it reuses the existing taxonomy
-- with one new source: 'teacher_feedback'. The constraint is rebuilt in full
-- with the same name, as a superset of 0023's list: every existing row and
-- every old-app insert still passes.
-- ---------------------------------------------------------------------------
alter table public.learner_errors drop constraint if exists learner_errors_source_type_check;
alter table public.learner_errors add constraint learner_errors_source_type_check
  check (source_type in ('writing', 'speaking', 'checkpoint_writing', 'checkpoint_speaking', 'mediation', 'teacher_feedback'));

-- ---------------------------------------------------------------------------
-- One RPC for "teacher comments on this work, plus optional Review cards".
--
-- Staff-gated. The owner is derived from the target row, never from the
-- caller's request, so a teacher cannot file feedback against a learner by
-- passing an id: the target row decides who owns it. Ticked mistakes are
-- written as `learner_errors` (source_type 'teacher_feedback') and as due
-- `error_review_cards`, deduplicated on the existing
-- (user_id, category, normalized_key) rule so re-ticking the same sentence
-- bumps the existing card rather than adding a second one.
-- ---------------------------------------------------------------------------
create or replace function public.teacher_add_feedback(
  p_target_kind  text,
  p_target_id    uuid,
  p_comment      text,
  p_mistakes     jsonb default '[]'::jsonb
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public as $$
declare
  v_teacher   uuid := auth.uid();
  v_name      text;
  v_owner     uuid;
  v_week      smallint;
  v_kind      text;
  v_comment   text := btrim(coalesce(p_comment, ''));
  v_feedback  public.teacher_feedback%rowtype;
  v_mistake   jsonb;
  v_count     int := 0;
  v_cards     int := 0;
  v_category  public.error_category;
  v_prompt    text;
  v_corrected text;
  v_explain   text;
  v_norm      text;
  v_error_id  uuid;
  v_card_id   uuid;
begin
  if v_teacher is null or not public.is_teacher() then
    raise exception 'Teacher access required' using errcode = '42501';
  end if;
  if p_target_kind not in ('writing', 'take', 'attempt', 'part3') then
    raise exception 'Invalid feedback target' using errcode = '22023';
  end if;
  if p_target_id is null then
    raise exception 'Invalid feedback target' using errcode = '22023';
  end if;
  if length(v_comment) < 1 or length(v_comment) > 500 then
    raise exception 'A comment must be between 1 and 500 characters' using errcode = '22023';
  end if;
  if jsonb_typeof(coalesce(p_mistakes, '[]'::jsonb)) <> 'array'
     or jsonb_array_length(coalesce(p_mistakes, '[]'::jsonb)) > 2 then
    raise exception 'Tick at most two review-worthy mistakes' using errcode = '22023';
  end if;

  -- The target row owns the work. A missing row is a 404 for the caller.
  if p_target_kind = 'writing' then
    select user_id, week_number into v_owner, v_week
      from public.writing_submissions where id = p_target_id;
    v_kind := 'writing';
  elsif p_target_kind = 'take' then
    select user_id, week_number into v_owner, v_week
      from public.week_speaking_takes where id = p_target_id;
    v_kind := 'speaking';
  elsif p_target_kind = 'attempt' then
    select user_id, week_number into v_owner, v_week
      from public.speaking_attempts where id = p_target_id;
    v_kind := 'speaking';
  else
    select user_id, week_number into v_owner, v_week
      from public.speaking_part3_turns where id = p_target_id;
    v_kind := 'speaking';
  end if;
  if v_owner is null then
    raise exception 'Target work not found' using errcode = 'P0002';
  end if;

  select coalesce(nullif(btrim(full_name), ''), nullif(split_part(coalesce(email, ''), '@', 1), ''), 'your teacher')
    into v_name
    from public.profiles where id = v_teacher;
  if v_name is null then raise exception 'Teacher profile not found' using errcode = 'P0002'; end if;

  insert into public.teacher_feedback
    (owner_id, writing_id, take_id, attempt_id, part3_turn_id, week_number, kind, comment, teacher_id, teacher_name)
  values (
    v_owner,
    case when p_target_kind = 'writing' then p_target_id end,
    case when p_target_kind = 'take' then p_target_id end,
    case when p_target_kind = 'attempt' then p_target_id end,
    case when p_target_kind = 'part3' then p_target_id end,
    v_week, v_kind, v_comment, v_teacher, left(v_name, 80)
  )
  returning * into v_feedback;

  if p_target_kind = 'writing' then
    update public.writing_submissions
       set teacher_status = 'confirmed', teacher_notes = v_comment,
           teacher_reviewed_at = now(), teacher_reviewed_by = v_teacher
     where id = p_target_id;
  elsif p_target_kind = 'attempt' then
    update public.speaking_attempts
       set teacher_status = 'confirmed', teacher_notes = v_comment,
           teacher_reviewed_at = now(), teacher_reviewed_by = v_teacher
     where id = p_target_id;
  elsif p_target_kind = 'take' then
    -- Weekly takes keep their teacher note in the feedback JSON (0080's shape),
    -- merged rather than replaced so nothing else in it is lost.
    update public.week_speaking_takes
       set feedback = coalesce(feedback, '{}'::jsonb) || jsonb_build_object(
             'teacherStatus', 'confirmed',
             'teacherNotes', v_comment,
             'teacherReviewedAt', now()
           )
     where id = p_target_id;
  end if;

  for v_mistake in select * from jsonb_array_elements(coalesce(p_mistakes, '[]'::jsonb)) loop
    v_prompt    := btrim(coalesce(v_mistake->>'original', ''));
    v_corrected := btrim(coalesce(v_mistake->>'corrected', ''));
    v_explain   := btrim(coalesce(v_mistake->>'explanation', ''));
    if length(v_prompt) < 1 or length(v_prompt) > 300
       or length(v_corrected) < 1 or length(v_corrected) > 400 then
      raise exception 'A ticked mistake needs the learner''s sentence and its correction' using errcode = '22023';
    end if;
    begin
      v_category := coalesce(nullif(v_mistake->>'category', ''), 'other')::public.error_category;
    exception when invalid_text_representation then
      raise exception 'Unknown mistake category' using errcode = '22023';
    end;
    if v_explain = '' then v_explain := v_comment; end if;
    v_count := v_count + 1;

    insert into public.learner_errors
      (user_id, source_type, source_id, category, original, corrected, explanation, severity)
    values
      (v_owner, 'teacher_feedback', v_feedback.id, v_category, v_prompt, v_corrected, left(v_explain, 500), 'moderate')
    returning id into v_error_id;

    v_norm := regexp_replace(lower(btrim(v_prompt)), '[^a-z0-9 ]+', '', 'g');
    if v_norm = '' then v_norm := 'teacher-feedback-' || v_error_id::text; end if;

    insert into public.error_review_cards
      (user_id, learner_error_id, category, prompt_sentence, corrected_sentence, explanation,
       card_format, normalized_key, due_at)
    values
      (v_owner, v_error_id, v_category, v_prompt, v_corrected, left(v_explain, 500),
       'fix_sentence', v_norm, now())
    on conflict (user_id, category, normalized_key) where normalized_key is not null
    do update set due_at = now(), learner_error_id = excluded.learner_error_id
    returning id into v_card_id;
    if v_card_id is not null then v_cards := v_cards + 1; end if;
  end loop;

  return jsonb_build_object(
    'ok', true,
    'id', v_feedback.id,
    'owner_id', v_owner,
    'kind', v_kind,
    'week_number', v_week,
    'teacher_name', v_feedback.teacher_name,
    'created_at', v_feedback.created_at,
    'mistakes', v_count,
    'review_cards', v_cards
  );
end $$;

revoke all on function public.teacher_add_feedback(text, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.teacher_add_feedback(text, uuid, text, jsonb) to authenticated;

-- The learner's own "I have seen my feedback" marker. One timestamp, never a
-- per-row read flag: a new comment moves it, and the badge is a comparison.
create or replace function public.mark_teacher_feedback_seen()
returns timestamptz
language plpgsql
security definer
set search_path = pg_catalog, public as $$
declare
  v_uid uuid := auth.uid();
  v_now timestamptz := now();
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  update public.profiles set teacher_feedback_seen_at = v_now where id = v_uid;
  if not found then raise exception 'Profile not found' using errcode = 'P0002'; end if;
  return v_now;
end $$;

revoke all on function public.mark_teacher_feedback_seen() from public, anon, authenticated;
grant execute on function public.mark_teacher_feedback_seen() to authenticated;

-- ---------------------------------------------------------------------------
-- Deletion coverage counts `owner_id` as well as `user_id`, so a table whose
-- rows belong to a learner through a differently named column is still caught.
-- The body is otherwise the live definition, character for character: one
-- predicate changes (`c.column_name = 'user_id'` becomes `c.column_name in
-- ('user_id', 'owner_id')`), nothing else. Checked against live with
-- pg_get_functiondef before this file was reviewed.
--
-- This is what keeps the coverage guard honest after 0101: teacher_feedback
-- owns its rows through owner_id, and without this change the census would
-- never look at it.
-- ---------------------------------------------------------------------------
create or replace function public.verify_delete_my_learning_data_coverage()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_fn_def text;
  v_missing text[] := '{}';
  v_tbl text;
begin
  select pg_get_functiondef('public.delete_my_learning_data()'::regprocedure) into v_fn_def;
  for v_tbl in
    select c.table_name from information_schema.columns c
    join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name
    where c.table_schema = 'public' and c.column_name in ('user_id', 'owner_id') and t.table_type = 'BASE TABLE'
      and c.table_name not in ('subscriptions', 'pilot_learners')
    order by c.table_name
  loop
    if position('public.' || v_tbl in v_fn_def) = 0
       and not (v_tbl = any(array['vocabulary_review_items', 'cefr_checkpoint_attempts', 'cefr_objective_progress', 'progress_logs'])
                and position(quote_literal(v_tbl) in v_fn_def) > 0) then
      v_missing := array_append(v_missing, v_tbl);
    end if;
  end loop;
  return jsonb_build_object('covered', cardinality(v_missing) = 0, 'missing_tables', to_jsonb(v_missing));
end;
$$;

revoke all on function public.verify_delete_my_learning_data_coverage() from public, anon, authenticated;
grant execute on function public.verify_delete_my_learning_data_coverage() to service_role;
-- ---------------------------------------------------------------------------
-- Delete my data must also clear the teacher's comments on this learner's
-- work. The definition below is 0100's, byte for byte, with only the two
-- blocks marked ">>> 0101 teacher feedback" added;
-- tests/database/teacher-feedback-0101.sql proves that on the replay database.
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

  -- >>> 0101 teacher feedback
  if to_regclass('public.teacher_feedback') is not null then
    delete from public.teacher_feedback where owner_id = v_uid;
  end if;
  -- <<< 0101 teacher feedback
  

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
  -- >>> 0101 teacher feedback
  -- The comments on those takes and turns go with them, in the same pass.
  if to_regclass('public.teacher_feedback') is not null then
    execute 'delete from public.teacher_feedback where owner_id = $1' using v_uid;
  end if;
  -- <<< 0101 teacher feedback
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
-- Extend verify_app_schema() so the live schema check knows about everything
-- this migration adds: the teacher_feedback table, its read policy and its
-- deletion row guard, its columns, the profile marker column, and the two
-- RPCs. The body below is the current definition with exactly those entries
-- inserted, so this migration cannot weaken an existing check.
-- ---------------------------------------------------------------------------
create or replace function public.verify_app_schema()
returns jsonb
language sql
stable
security definer
set search_path to 'public', 'pg_catalog'
as $$
  with expected_tables(name) as (
    select unnest(string_to_array('ai_evaluation_cache,ai_request_logs,ai_usage_events,badges,checkpoint_attempts,checkpoints,content_inputs,courses,curriculum_preferences,daily_sessions,enrollments,error_review_cards,learner_errors,lesson_blocks,lesson_progress,lesson_vocab,lessons,listening_audio_trials,mediation_attempts,modules,placement_questions,practice_attempts,practice_items,profiles,skill_levels,speaking_attempts,speaking_tasks,stripe_events,subscriptions,syllabus_assessments,syllabus_checkpoint_items,syllabus_checkpoints,syllabus_course,syllabus_grammar_items,syllabus_input_items,syllabus_skill_ladders,syllabus_stages,syllabus_vocab_items,syllabus_week_details,syllabus_weekly_tasks,syllabus_weeks,user_badges,vocab_cards,vocab_decks,vocab_items,vocab_reviews,weekly_reports,writing_drafts,teacher_feedback,writing_submissions,writing_tasks,xp_events', ','))
  ), column_groups(value) as (
    select unnest(string_to_array('ai_evaluation_cache=cache_key,created_at,endpoint,hit_count,last_hit_at,model,response;ai_request_logs=audio_seconds,cache_hit,completion_tokens,created_at,endpoint,error_message,estimated_cost_usd,id,input_chars,latency_ms,model,prompt_tokens,status_code,user_id;ai_usage_events=endpoint,id,occurred_at,units,user_id;badges=code,created_at,criteria,description,icon,id,title,xp_reward;checkpoint_attempts=checkpoint_id,completed_at,id,result,scores,speaking_attempt_id,started_at,status,teacher_status,user_id,writing_submission_id;checkpoints=code,course_id,created_at,description,duration_minutes,id,module_id,skills,tasks,timing_label,title;content_inputs=accent,audio_url,body,created_at,duration_seconds,id,kind,lesson_id,module_id,questions,source_label,speaker_accents,title,word_count;courses=created_at,daily_flow,daily_minutes_max,daily_minutes_min,description,duration_weeks,id,level_from,level_to,min_hours,published,skill_balance,slug,subtitle,title,total_hours,updated_at,weekly_hours;curriculum_preferences=target_hours_per_week,updated_at,user_id;daily_sessions=completed_blocks,created_at,id,lesson_id,plan,session_date,total_minutes,user_id;enrollments=completed_at,course_id,current_lesson_number,id,started_at,target_completion_date,user_id;error_review_cards=card_format,category,context_sentence,corrected_sentence,created_at,difficulty,due_at,ease,explanation,fsrs_state,hint_revealed_at,id,interval_days,lapses,last_attempt_text,last_review_at,learner_error_id,learning_steps,mastered,mastered_at,normalized_key,occurrence_count,prompt_sentence,reps,stability,suspended,updated_at,user_id;learner_errors=category,corrected,created_at,explanation,id,lesson_id,original,other_label,severity,source_id,source_type,source_word_count,user_id;lesson_blocks=block_kind,content,created_at,id,lesson_id,minutes,sort_order,title;lesson_progress=blocks_completed,completed_at,id,last_viewed_at,lesson_id,output_submitted,practice_correct,practice_total,started_at,status,user_id;lesson_vocab=lesson_id,sort_order,vocab_item_id;lessons=can_do,course_id,created_at,day_of_week,duration_minutes,explanation,grammar_point,grammar_point_key,id,lesson_number,module_id,module_lesson_number,objective,primary_skill,title,updated_at,xp_reward;listening_audio_trials=audio_url,caption_cues,captions_url,duration_seconds,generated_at,model,released,released_at,source,updated_at,voices,week;mediation_attempts=created_at,disputed,feedback,id,needs_review,response_text,review_reason,task_key,transcript,user_id,week;modules=course_id,created_at,grammar_focus,hours,id,lesson_end,lesson_start,module_number,skill_mix,summary,title,updated_at,vocab_pack,vocabulary_topic,week_number;placement_questions=active,answer_index,area,created_at,id,options,question,sort_order;practice_attempts=attempted_at,id,is_correct,item_id,lesson_id,response,user_id;practice_items=accepted_answers,answer,created_at,difficulty,explanation,grammar_point,id,kind,lesson_id,options,prompt,sort_order;profiles=avatar_url,created_at,daily_word_goal,email,full_name,id,last_active_on,learner_band,longest_streak,onboarding_completed,placement_result,role,streak_days,stripe_customer_id,target_band,teacher_feedback_seen_at,timezone,updated_at,xp_total;teacher_feedback=attempt_id,comment,created_at,id,kind,owner_id,part3_turn_id,take_id,teacher_id,teacher_name,week_number,writing_id;skill_levels=lessons_completed,score,skill,updated_at,user_id,xp;speaking_attempts=ai_model,audio_path,coherence,created_at,duration_seconds,evaluated_at,feedback,fluency,grammar_accuracy,id,improvements,lesson_id,lexical_range,mime_type,overall,pronunciation,source,status,strengths,task_id,teacher_status,transcript,user_id,week_number,word_count;speaking_tasks=created_at,id,kind,lesson_id,model_answer,module_id,prompt,rubric,target_linkers,target_seconds,target_terms,title,useful_phrases,xp_reward;stripe_events=created_at,id,type;subscriptions=cancel_at_period_end,created_at,current_period_end,id,price_id,quantity,status,user_id;syllabus_assessments=code,payload,title;syllabus_checkpoint_items=id,key,options,prompt,reason,reserve,sort_order,target,week_number;syllabus_checkpoints=after_week,assessed,checkpoint_number,code,stage_number,title;syllabus_course=key,payload,source,version;syllabus_grammar_items=id,payload,sort_order,step,target,week_number;syllabus_input_items=id,mode,payload,sort_order,step,week_number;syllabus_skill_ladders=label,skill_key,sort_order,value,week_range;syllabus_stages=aim,checkpoint_weeks,extra_input,grammar_focus,hours,listening_reading,phases,slug,speaking,stage_number,starting_level,title,vocabulary_focus,week_end,week_start,weeks,writing;syllabus_vocab_items=card,cefr,example,group_kind,id,sort_order,target,use_role,week_number;syllabus_week_details=payload,week_number;syllabus_weekly_tasks=href,requirement_kind,requirement_label,sort_order,suggested_order,task_key,time_label,title;syllabus_weeks=cefr,checkpoint_number,main_grammar,phase,secondary_grammar,secondary_grammar_label,skills_focus,stage_number,theme,week_number;user_badges=badge_id,earned_at,user_id;vocab_cards=card_kind,created_at,due_at,ease,id,interval_days,ladder_step,lapses,reps,stability,suspended,updated_at,user_id,vocab_item_id;vocab_decks=course_id,created_at,daily_target,description,id,module_id,slug,title,topic;vocab_items=audio_url,band,collocations,created_at,deck_id,definition,example,id,ipa,part_of_speech,teaching_role,term,translation_es,usage_note,word_family;vocab_reviews=card_id,due_at,grade,id,interval_days,reviewed_at,user_id,vocab_item_id;weekly_reports=created_at,id,payload,recordings,study_minutes,user_id,weakest_skill,week_start,words_learned,writing_tasks;writing_drafts=created_at,plan_notes,source,text,updated_at,user_id,week_number;writing_submissions=ai_model,body,corrections,created_at,evaluated_at,feedback,grammar_accuracy,id,lesson_id,lexical_range,organisation,overall,revised_from,source,status,style,task_id,task_response,teacher_status,user_id,week_number,word_count;writing_tasks=created_at,format,id,lesson_id,module_id,outline,prompt,title,word_max,word_min,xp_reward;xp_events=created_at,id,note,points,ref_id,ref_type,source,user_id', ';'))
  ), expected_columns(value) as (
    select split_part(cg.value, '=', 1) || '|' || col
    from column_groups cg,
      unnest(string_to_array(split_part(cg.value, '=', 2), ',')) as col
  ), expected_functions(value) as (
    select unnest(string_to_array('apply_fsrs_review|11,award_xp|6,build_weekly_report|1,cleanup_expired_retention_data|0,consume_ai_usage|2,delete_my_learning_data|0,enforce_output_before_progress|0,ensure_vocab_cards|1,evaluate_badges|0,get_ai_eval_cache|1,get_ai_observability_summary|1,get_curriculum_outline|0,get_due_cards|1,get_learner_dashboard|0,get_lesson|1,handle_new_user|0,import_assessments|1,import_course|1,import_curriculum_preference|0,import_modules|1,is_staff|0,is_teacher|0,level_for_xp|1,log_ai_request|11,mark_error_card_mastered|2,record_activity|2,reveal_error_card_hint|1,review_vocab_card|2,reward_checkpoint|0,reward_lesson_completion|0,reward_speaking_attempt|0,reward_writing_submission|0,set_ai_eval_cache|4,strip_answer_fields|1,teacher_get_roster|0,teacher_add_feedback|4,mark_teacher_feedback_seen|0,teacher_submit_review|6,touch_skill|4,touch_updated_at|0,verify_app_schema|0,verify_delete_my_learning_data_coverage|0', ','))
  ), expected_policies(value) as (
    select unnest(string_to_array('public|ai_request_logs|own ai logs select,public|badges|public can read badges,public|checkpoint_attempts|own rows delete,public|checkpoint_attempts|own rows insert,public|checkpoint_attempts|own rows select,public|checkpoint_attempts|own rows update,public|checkpoints|signed-in can read checkpoints,public|content_inputs|public preview content_inputs,public|content_inputs|signed-in can read content_inputs,public|courses|public can read courses,public|curriculum_preferences|own prefs insert,public|curriculum_preferences|own prefs select,public|curriculum_preferences|own prefs update,public|daily_sessions|own rows delete,public|daily_sessions|own rows insert,public|daily_sessions|own rows select,public|daily_sessions|own rows update,public|enrollments|own rows delete,public|enrollments|own rows insert,public|enrollments|own rows select,public|enrollments|own rows update,public|error_review_cards|own error cards delete,public|error_review_cards|own error cards insert,public|error_review_cards|own error cards select,public|error_review_cards|own error cards update,public|learner_errors|own errors delete,public|learner_errors|own errors insert,public|learner_errors|own errors select,public|learner_errors|own errors update,public|lesson_blocks|public preview lesson_blocks,public|lesson_blocks|signed-in can read lesson_blocks,public|lesson_progress|own rows delete,public|lesson_progress|own rows insert,public|lesson_progress|own rows select,public|lesson_progress|own rows update,public|lesson_vocab|signed-in can read lesson_vocab,public|lessons|public preview lessons,public|lessons|signed-in can read lessons,public|listening_audio_trials|public can read listening audio trials,public|mediation_attempts|own mediation attempts insert,public|mediation_attempts|own mediation attempts select,public|mediation_attempts|own mediation attempts update,public|modules|public can read modules,public|placement_questions|placement_questions_staff_read,public|placement_questions|public read placement questions,public|practice_attempts|own rows delete,public|practice_attempts|own rows insert,public|practice_attempts|own rows select,public|practice_attempts|own rows update,public|practice_items|signed-in can read practice_items,public|profiles|own profile insert,public|profiles|own profile select,public|profiles|own profile update,public|skill_levels|own skill meters select,public|speaking_attempts|own rows delete,public|speaking_attempts|own rows insert,public|speaking_attempts|own rows select,public|speaking_attempts|own rows update,public|speaking_tasks|public preview speaking_tasks,public|speaking_tasks|signed-in can read speaking_tasks,public|subscriptions|own subscriptions select,public|syllabus_assessments|syllabus_assessments_staff_read,public|syllabus_checkpoint_items|syllabus_checkpoint_items_staff_read,public|syllabus_checkpoints|syllabus_checkpoints_public_read,public|syllabus_course|syllabus_course_public_read,public|syllabus_grammar_items|syllabus_grammar_items_staff_read,public|syllabus_input_items|syllabus_input_items_staff_read,public|syllabus_skill_ladders|syllabus_skill_ladders_public_read,public|syllabus_stages|syllabus_stages_public_read,public|syllabus_vocab_items|syllabus_vocab_items_public_read,public|syllabus_week_details|syllabus_week_details_staff_read,public|syllabus_weekly_tasks|syllabus_weekly_tasks_public_read,public|syllabus_weeks|syllabus_weeks_public_read,public|user_badges|own badges select,public|vocab_cards|own rows delete,public|vocab_cards|own rows insert,public|vocab_cards|own rows select,public|vocab_cards|own rows update,public|vocab_decks|public preview vocab_decks,public|vocab_decks|signed-in can read vocab_decks,public|vocab_items|public preview vocab_items,public|vocab_items|signed-in can read vocab_items,public|vocab_reviews|own rows delete,public|vocab_reviews|own rows insert,public|vocab_reviews|own rows select,public|vocab_reviews|own rows update,public|weekly_reports|own rows delete,public|weekly_reports|own rows insert,public|weekly_reports|own rows select,public|weekly_reports|own rows update,public|writing_drafts|writing drafts own delete,public|writing_drafts|writing drafts own insert,public|writing_drafts|writing drafts own read,public|writing_drafts|writing drafts own update,public|writing_submissions|own rows delete,public|writing_submissions|own rows insert,public|writing_submissions|own rows select,public|teacher_feedback|teacher feedback own read,public|writing_submissions|own rows update,public|writing_tasks|public preview writing_tasks,public|writing_tasks|signed-in can read writing_tasks,public|xp_events|own rows delete,public|xp_events|own rows insert,public|xp_events|own rows select,public|xp_events|own rows update,storage|objects|public read course audio,storage|objects|recordings own delete,storage|objects|recordings own read,storage|objects|recordings own update,storage|objects|recordings own write', ','))
  ), expected_triggers(value) as (
    select unnest(string_to_array('auth|users|on_auth_user_created,public|checkpoint_attempts|checkpoint_reward,public|courses|courses_touch,public|error_review_cards|error_review_cards_touch,public|lesson_progress|lesson_progress_output_gate,public|lesson_progress|lesson_progress_reward,public|lessons|lessons_touch,public|listening_audio_trials|listening_audio_trials_touch,public|modules|modules_touch,public|profiles|profiles_default_prefs,public|profiles|profiles_touch,public|speaking_attempts|speaking_attempt_reward,public|vocab_cards|vocab_cards_touch,public|teacher_feedback|guard_pending_data_deletion,public|writing_drafts|writing_drafts_touch,public|writing_submissions|writing_submission_reward', ','))
  ), expected_buckets(name) as (
    select unnest(string_to_array('course-audio,course-audio-review,speaking-recordings', ','))
  ),
  missing_tables as (
    select name from expected_tables where to_regclass('public.' || name) is null
  ),
  missing_columns as (
    select e.value from expected_columns e
    where not exists (
      select 1 from information_schema.columns c
      where c.table_schema = 'public'
        and c.table_name = split_part(e.value, '|', 1)
        and c.column_name = split_part(e.value, '|', 2)
    )
  ),
  missing_functions as (
    select e.value from expected_functions e
    where not exists (
      select 1 from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'
        and p.proname = split_part(e.value, '|', 1)
        and coalesce(array_length(p.proargtypes, 1), 0) = split_part(e.value, '|', 2)::int
    )
  ),
  missing_policies as (
    select e.value from expected_policies e
    where not exists (
      select 1 from pg_policies pol
      where pol.schemaname = split_part(e.value, '|', 1)
        and pol.tablename = split_part(e.value, '|', 2)
        and pol.policyname = split_part(e.value, '|', 3)
    )
  ),
  missing_triggers as (
    select e.value from expected_triggers e
    where not exists (
      select 1 from pg_trigger t
      join pg_class c on c.oid = t.tgrelid
      join pg_namespace n on n.oid = c.relnamespace
      where not t.tgisinternal
        and n.nspname = split_part(e.value, '|', 1)
        and c.relname = split_part(e.value, '|', 2)
        and t.tgname = split_part(e.value, '|', 3)
    )
  ),
  missing_buckets as (
    select e.name from expected_buckets e
    where not exists (select 1 from storage.buckets b where b.id = e.name)
  )
  select jsonb_build_object(
    'covered', (
      (select count(*) from missing_tables) = 0
      and (select count(*) from missing_columns) = 0
      and (select count(*) from missing_functions) = 0
      and (select count(*) from missing_policies) = 0
      and (select count(*) from missing_triggers) = 0
      and (select count(*) from missing_buckets) = 0
    ),
    'missing_tables', (select coalesce(jsonb_agg(name order by name), '[]'::jsonb) from missing_tables),
    'missing_columns', (select coalesce(jsonb_agg(value order by value), '[]'::jsonb) from missing_columns),
    'missing_functions', (select coalesce(jsonb_agg(value order by value), '[]'::jsonb) from missing_functions),
    'missing_policies', (select coalesce(jsonb_agg(value order by value), '[]'::jsonb) from missing_policies),
    'missing_triggers', (select coalesce(jsonb_agg(value order by value), '[]'::jsonb) from missing_triggers),
    'missing_buckets', (select coalesce(jsonb_agg(name order by name), '[]'::jsonb) from missing_buckets),
    'checked', jsonb_build_object(
      'tables', (select count(*) from expected_tables),
      'columns', (select count(*) from expected_columns),
      'functions', (select count(*) from expected_functions),
      'policies', (select count(*) from expected_policies),
      'triggers', (select count(*) from expected_triggers),
      'buckets', (select count(*) from expected_buckets)
    )
  );
$$;
-- ---------------------------------------------------------------------------
-- Postconditions: everything below must hold on both a fresh replay and the
-- live project, and nothing here may leave a learner's data less private.
-- ---------------------------------------------------------------------------
do $$
declare
  v_def text;
begin
  if not exists (
    select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'teacher_feedback' and c.relrowsecurity
  ) then
    raise exception 'teacher_feedback must exist with RLS enabled';
  end if;

  if exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'teacher_feedback' and roles @> array['anon']::name[]
  ) then
    raise exception 'An anonymous policy must not exist on teacher_feedback';
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'teacher_feedback' and policyname = 'teacher feedback own read'
  ) then
    raise exception 'Missing policy "teacher feedback own read" on teacher_feedback';
  end if;
  if exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'teacher_feedback'
      and cmd in ('INSERT', 'UPDATE', 'DELETE') and roles @> array['authenticated']::name[]
  ) then
    raise exception 'Learners must not have insert/update/delete policies on teacher_feedback';
  end if;
  if has_table_privilege('authenticated', 'public.teacher_feedback', 'INSERT')
     or has_table_privilege('authenticated', 'public.teacher_feedback', 'UPDATE')
     or has_table_privilege('authenticated', 'public.teacher_feedback', 'DELETE') then
    raise exception 'Authenticated learners must have SELECT-only table privilege on teacher_feedback';
  end if;
  if not has_table_privilege('authenticated', 'public.teacher_feedback', 'SELECT') then
    raise exception 'Authenticated learners must retain SELECT on teacher_feedback';
  end if;
  if not exists (
    select 1 from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    where not t.tgisinternal and n.nspname = 'public' and c.relname = 'teacher_feedback'
      and t.tgname = 'guard_pending_data_deletion'
  ) then
    raise exception 'The 0081 row guard is not attached to teacher_feedback';
  end if;

  -- The one-target / kind-consistency rules are the table's whole contract.
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.teacher_feedback'::regclass and conname = 'teacher_feedback_one_target'
  ) then
    raise exception 'teacher_feedback must require exactly one target';
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.teacher_feedback'::regclass and conname = 'teacher_feedback_kind_matches_target'
  ) then
    raise exception 'teacher_feedback must tie kind to its target';
  end if;

  if not has_function_privilege('authenticated', 'public.teacher_add_feedback(text,uuid,text,jsonb)', 'execute')
     or has_function_privilege('anon', 'public.teacher_add_feedback(text,uuid,text,jsonb)', 'execute') then
    raise exception 'teacher_add_feedback must be executable by authenticated only';
  end if;
  if not has_function_privilege('authenticated', 'public.mark_teacher_feedback_seen()', 'execute')
     or has_function_privilege('anon', 'public.mark_teacher_feedback_seen()', 'execute') then
    raise exception 'mark_teacher_feedback_seen must be executable by authenticated only';
  end if;

  -- Both RPCs must be staff-gated, and the comment length cap must be a
  -- server rule rather than a browser convention.
  v_def := pg_get_functiondef('public.teacher_add_feedback(text,uuid,text,jsonb)'::regprocedure);
  if position('public.is_teacher()' in v_def) = 0 then
    raise exception 'teacher_add_feedback is not staff-gated';
  end if;
  if position('500' in v_def) = 0 then
    raise exception 'teacher_add_feedback does not enforce the 500-character cap';
  end if;

  if position('public.teacher_feedback' in pg_get_functiondef('public.delete_my_learning_data()'::regprocedure)) = 0 then
    raise exception 'Delete my data does not clear teacher_feedback';
  end if;
  if not ((public.verify_delete_my_learning_data_coverage()->>'covered')::boolean) then
    raise exception 'Deletion coverage guard failed: %', public.verify_delete_my_learning_data_coverage();
  end if;

  -- The live schema check must be able to see these objects, or "covered"
  -- could stay true while nobody ever looked for them.
  if public.verify_app_schema()->'missing_tables' @> to_jsonb('teacher_feedback'::text) then
    raise exception 'verify_app_schema() does not cover teacher_feedback';
  end if;
  if public.verify_app_schema()->'missing_columns' @> to_jsonb('profiles|teacher_feedback_seen_at'::text) then
    raise exception 'verify_app_schema() does not cover profiles.teacher_feedback_seen_at';
  end if;
  if public.verify_app_schema()->'missing_policies' @> to_jsonb('public|teacher_feedback|teacher feedback own read'::text) then
    raise exception 'verify_app_schema() does not cover the teacher_feedback read policy';
  end if;
  if public.verify_app_schema()->'covered' <> 'true'::jsonb then
    raise exception 'verify_app_schema() is not covered after 0101: %', public.verify_app_schema();
  end if;

  if exists (select 1 from storage.buckets where id = 'speaking-recordings' and public) then
    raise exception 'speaking-recordings must never be a public bucket';
  end if;
end $$;

notify pgrst, 'reload schema';
