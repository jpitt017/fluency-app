-- ============================================================================
-- 0106: authenticated-executable definers, invoker search_path pins,
--        the course-audio listing policy, and the is_staff() anon revoke.
--
-- Security advisor follow-up (Session D, Task 24; live project ebzmkhrssgnzmixfsuso).
-- See docs/rollouts/0106-authenticated-revoke.md for the full audit table and the
-- owner decisions, and docs/rollouts/0106-live-capture.md for the read-only live
-- capture taken before this file was written.
--
-- What this migration does, in order:
--   1. REVOKE EXECUTE from authenticated and PUBLIC on the eight SECURITY
--      DEFINER functions that are only called by triggers or from inside other
--      definer functions (which run as the function owner). The app never calls
--      any of them as an RPC (verified in src, lib, components, scripts and
--      tests; every call site is a trigger binding). service_role keeps its
--      explicit grant. A trigger's EXECUTE check happens at CREATE TRIGGER
--      time, not when the trigger fires, so nothing about trigger behaviour
--      changes (the same reasoning as 0104, and anon-grants-0104.sql F proves
--      the signup trigger survives revokes).
--   1b. REVOKE authenticated EXECUTE on the two raw eval-cache functions
--      get_ai_eval_cache(text) and set_ai_eval_cache(text,text,text,jsonb).
--      The live bodies are already owner-scoped (v_owner-prefixed cache keys
--      and a cache_owner_id filter; captured 2026-12-08), so no cross-learner
--      planting or reading was possible. Nothing in the app calls them: every
--      call site uses the owner-scoped pair get_owned_ai_eval_cache /
--      set_owned_ai_eval_cache (0081, lib/b1b2/eval-cache.ts, user JWT). Only
--      the privileged rollout/CI tooling references them. service_role keeps
--      its explicit grant; PUBLIC and anon were already revoked by 0104.
--   2. REVOKE anon EXECUTE on is_staff(). Amended from the 0104 decision by
--      owner approval on 2026-12-08. Exactly one anon-role policy calls
--      is_staff() ("public read placement questions"); it is dormant because
--      anon has no SELECT privilege on the placement_questions base table
--      (verified on live 2026-12-08). Condition of the approval: the policy is
--      narrowed to {authenticated} in step 3, keeping its USING expression
--      byte-for-byte. No *_safe view and no anon-readable content table policy
--      references is_staff() (verified on live). Authenticated keeps EXECUTE;
--      the staff-read RLS policies depend on it.
--   3. Narrow the "public read placement questions" policy on
--      public.placement_questions from {anon,authenticated} to {authenticated}.
--      Only the roles change. The USING expression stays exactly `is_staff()`,
--      and the policy name is unchanged (the drift guard in verify_app_schema()
--      expects the name). Learners never read the base table (they read
--      placement_questions_safe); staff keep exactly the access they had.
--   4. ALTER FUNCTION ... SET search_path = pg_catalog, public, pg_temp on the
--      eight non-definer functions that had none and exist in a fresh replay,
--      plus get_due_cards(integer, text), which is live-only (it exists on the
--      live project but not in this repo's history; see the rollout doc), so
--      it is pinned only when it exists. Configuration only. No body is
--      rewritten and no grant is changed. pg_trgm stays in the public schema,
--      untouched.
--   5. DROP the "public read course audio" SELECT policy on storage.objects
--      ({anon,authenticated}, qual bucket_id = 'course-audio'). That policy is
--      what let any signed-out or signed-in client LIST every object in the
--      public course-audio bucket and read any object directly through the
--      Storage API. The app plays audio by public URL only (lib/b1b2/audio.ts
--      builds /storage/v1/object/public/course-audio/<key>), which is served
--      without any storage policy because the bucket is public; the bucket
--      itself stays public = true and no other storage policy changes. The
--      scripts that list the bucket (scripts/lib/course-audio/publish.mjs,
--      delete-plan.mjs) run with the service role, which bypasses RLS.
--   5b. verify_app_schema(): the declared-object guard is replaced with the
--      0101 definition minus exactly one expected policy
--      (storage|objects|public read course audio). Without this, the guard
--      reports the policy missing on every fresh replay and on live after
--      0106 is applied. No other list entry or behaviour changes; the
--      proconfig is re-pinned as 0103 left it. This is the only function
--      body in this file.
--   6. Post-check: aborts unless the new state holds exactly.
--
-- What this migration deliberately does NOT do (owner decisions and scope):
--   * consume_ai_usage(text,integer) is NOT rewritten: the live definition
--     already requires auth.uid(), restricts endpoints to the allowlist and
--     rejects p_units null, < 1 (i.e. <= 0, since units are integer) or > 20,
--     so the negative/zero-unit bypass is closed on live (ownership decision
--     2026-12-08: do not rewrite the working body; the regression tests for
--     p_units = 0 and p_units < 0 live in authenticated-revoke-0106.sql).
--   * log_ai_request(...) and record_activity(uuid,date) bodies are NOT
--     rewritten: no limit is bypassed and no other user's data can be touched
--     through either. Optional hardening (clamp estimated_cost_usd; reject
--     p_day > current_date) is recorded in the rollout doc for a future,
--     owner-approved migration.
--   * review_vocab_card(uuid,review_grade), mark_error_card_mastered(uuid,text)
--     and evaluate_badges() keep authenticated EXECUTE: no app caller for the
--     first two by design and they are pinned by tests/database/live-drift-0105.sql,
--     and evaluate_badges() IS called by the speaking and writing routes with
--     the user's JWT. None can affect another user's rows (all are scoped to
--     auth.uid()).
--   * is_teacher() keeps authenticated EXECUTE (boolean about the caller only).
--   * Nothing in 0103/0104/0105 is reversed or re-applied. Live migration
--     history is untouched.
--
-- Compatibility: no app code path calls the ten revoked functions as an RPC,
-- and no app code path listed or directly read course-audio through the Storage
-- API; every revoke is invisible to the deployed app (old app on new schema and
-- new app on old schema are both safe). The signed-out placement page reads
-- placement_questions_safe, which keeps its anon SELECT grant; the base table
-- was never readable by anon (no grant since 0104) and still is not.
--
-- Re-running this file is a no-op: REVOKE and DROP POLICY IF EXISTS are
-- idempotent, CREATE POLICY only runs after its DROP, ALTER FUNCTION SET is
-- repeatable, and the verify_app_schema() replacement is the same text it
-- replaces. The post-check is part of the file.
-- ============================================================================

-- 1. The eight DEFINER functions only triggers or owner-internal calls use.
revoke execute on function public.enforce_output_before_progress() from authenticated, public;
revoke execute on function public.handle_new_user() from authenticated, public;
revoke execute on function public.import_curriculum_preference() from authenticated, public;
revoke execute on function public.record_activity(uuid, date) from authenticated, public;
revoke execute on function public.reward_checkpoint() from authenticated, public;
revoke execute on function public.reward_lesson_completion() from authenticated, public;
revoke execute on function public.reward_speaking_attempt() from authenticated, public;
revoke execute on function public.reward_writing_submission() from authenticated, public;

-- 1b. The two raw eval-cache wrappers (nothing in the app calls them; the
--     app uses the owner-scoped 0081 pair). service_role keeps its grant.
revoke execute on function public.get_ai_eval_cache(text) from authenticated, public;
revoke execute on function public.set_ai_eval_cache(text,text,text,jsonb) from authenticated, public;

-- 2. is_staff(): anon EXECUTE revoked (owner-approved; see header and the
--    rollout doc). Authenticated keeps it.
revoke execute on function public.is_staff() from anon, public;

-- 3. Narrow the placement-questions anon policy to authenticated. The USING
--    expression is byte-for-byte the live one (is_staff()); only the roles change.
drop policy if exists "public read placement questions" on public.placement_questions;
create policy "public read placement questions"
  on public.placement_questions
  for select
  to authenticated
  using (is_staff());

-- 4. Pin the eight replay-present non-definer functions that carried no
--    search_path (plus the live-only two-argument overload, conditionally).
alter function public.touch_updated_at() set search_path = pg_catalog, public, pg_temp;
alter function public.level_for_xp(integer) set search_path = pg_catalog, public, pg_temp;
alter function public.get_learner_dashboard() set search_path = pg_catalog, public, pg_temp;
alter function public.strip_answer_fields(jsonb) set search_path = pg_catalog, public, pg_temp;
alter function public.import_course(jsonb) set search_path = pg_catalog, public, pg_temp;
alter function public.import_assessments(jsonb) set search_path = pg_catalog, public, pg_temp;
alter function public.get_due_cards(integer) set search_path = pg_catalog, public, pg_temp;
-- get_due_cards(integer, text) is live-only drift: it is not created by any
-- migration in this repo, so a fresh replay must not fail on its absence.
-- Pin it only where it exists (live, or a future reconciliation); the
-- post-check asserts it is pinned wherever it is present.
do $$
begin
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'get_due_cards' and p.pronargs = 2
  ) then
    alter function public.get_due_cards(integer, text) set search_path = pg_catalog, public, pg_temp;
  end if;
end $$;
alter function public.get_ai_observability_summary(integer) set search_path = pg_catalog, public, pg_temp;

-- 5. course-audio: the SELECT (listing) policy goes. The bucket stays public,
--    so public-URL playback is unaffected; listing is no longer possible.
drop policy if exists "public read course audio" on storage.objects;

-- 5b. verify_app_schema(): the declared-object guard must not keep expecting
--     the policy that step 5 drops (otherwise every fresh replay and every
--     call of the guard reports the policy missing, and 0071/0101's
--     contract is broken). This is the 0101 definition with exactly one
--     allowlist entry removed (storage|objects|public read course audio);
--     the proconfig is re-pinned exactly as 0103 left it.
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
    select unnest(string_to_array('public|ai_request_logs|own ai logs select,public|badges|public can read badges,public|checkpoint_attempts|own rows delete,public|checkpoint_attempts|own rows insert,public|checkpoint_attempts|own rows select,public|checkpoint_attempts|own rows update,public|checkpoints|signed-in can read checkpoints,public|content_inputs|public preview content_inputs,public|content_inputs|signed-in can read content_inputs,public|courses|public can read courses,public|curriculum_preferences|own prefs insert,public|curriculum_preferences|own prefs select,public|curriculum_preferences|own prefs update,public|daily_sessions|own rows delete,public|daily_sessions|own rows insert,public|daily_sessions|own rows select,public|daily_sessions|own rows update,public|enrollments|own rows delete,public|enrollments|own rows insert,public|enrollments|own rows select,public|enrollments|own rows update,public|error_review_cards|own error cards delete,public|error_review_cards|own error cards insert,public|error_review_cards|own error cards select,public|error_review_cards|own error cards update,public|learner_errors|own errors delete,public|learner_errors|own errors insert,public|learner_errors|own errors select,public|learner_errors|own errors update,public|lesson_blocks|public preview lesson_blocks,public|lesson_blocks|signed-in can read lesson_blocks,public|lesson_progress|own rows delete,public|lesson_progress|own rows insert,public|lesson_progress|own rows select,public|lesson_progress|own rows update,public|lesson_vocab|signed-in can read lesson_vocab,public|lessons|public preview lessons,public|lessons|signed-in can read lessons,public|listening_audio_trials|public can read listening audio trials,public|mediation_attempts|own mediation attempts insert,public|mediation_attempts|own mediation attempts select,public|mediation_attempts|own mediation attempts update,public|modules|public can read modules,public|placement_questions|placement_questions_staff_read,public|placement_questions|public read placement questions,public|practice_attempts|own rows delete,public|practice_attempts|own rows insert,public|practice_attempts|own rows select,public|practice_attempts|own rows update,public|practice_items|signed-in can read practice_items,public|profiles|own profile insert,public|profiles|own profile select,public|profiles|own profile update,public|skill_levels|own skill meters select,public|speaking_attempts|own rows delete,public|speaking_attempts|own rows insert,public|speaking_attempts|own rows select,public|speaking_attempts|own rows update,public|speaking_tasks|public preview speaking_tasks,public|speaking_tasks|signed-in can read speaking_tasks,public|subscriptions|own subscriptions select,public|syllabus_assessments|syllabus_assessments_staff_read,public|syllabus_checkpoint_items|syllabus_checkpoint_items_staff_read,public|syllabus_checkpoints|syllabus_checkpoints_public_read,public|syllabus_course|syllabus_course_public_read,public|syllabus_grammar_items|syllabus_grammar_items_staff_read,public|syllabus_input_items|syllabus_input_items_staff_read,public|syllabus_skill_ladders|syllabus_skill_ladders_public_read,public|syllabus_stages|syllabus_stages_public_read,public|syllabus_vocab_items|syllabus_vocab_items_public_read,public|syllabus_week_details|syllabus_week_details_staff_read,public|syllabus_weekly_tasks|syllabus_weekly_tasks_public_read,public|syllabus_weeks|syllabus_weeks_public_read,public|user_badges|own badges select,public|vocab_cards|own rows delete,public|vocab_cards|own rows insert,public|vocab_cards|own rows select,public|vocab_cards|own rows update,public|vocab_decks|public preview vocab_decks,public|vocab_decks|signed-in can read vocab_decks,public|vocab_items|public preview vocab_items,public|vocab_items|signed-in can read vocab_items,public|vocab_reviews|own rows delete,public|vocab_reviews|own rows insert,public|vocab_reviews|own rows select,public|vocab_reviews|own rows update,public|weekly_reports|own rows delete,public|weekly_reports|own rows insert,public|weekly_reports|own rows select,public|weekly_reports|own rows update,public|writing_drafts|writing drafts own delete,public|writing_drafts|writing drafts own insert,public|writing_drafts|writing drafts own read,public|writing_drafts|writing drafts own update,public|writing_submissions|own rows delete,public|writing_submissions|own rows insert,public|writing_submissions|own rows select,public|teacher_feedback|teacher feedback own read,public|writing_submissions|own rows update,public|writing_tasks|public preview writing_tasks,public|writing_tasks|signed-in can read writing_tasks,public|xp_events|own rows delete,public|xp_events|own rows insert,public|xp_events|own rows select,public|xp_events|own rows update,storage|objects|recordings own delete,storage|objects|recordings own read,storage|objects|recordings own update,storage|objects|recordings own write', ','))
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
alter function public.verify_app_schema() set search_path = pg_catalog, public, pg_temp;

-- 6. Post-check: the new state, or abort.
do $$
declare
  fn text;
  revoked text[] := array[
    'enforce_output_before_progress()',
    'handle_new_user()',
    'import_curriculum_preference()',
    'record_activity(uuid,date)',
    'reward_checkpoint()',
    'reward_lesson_completion()',
    'reward_speaking_attempt()',
    'reward_writing_submission()',
    'get_ai_eval_cache(text)',
    'set_ai_eval_cache(text,text,text,jsonb)'
  ];
  keep_authenticated text[] := array[
    'apply_fsrs_review(text,uuid,review_grade,timestamp with time zone,integer,numeric,numeric,smallint,smallint,integer,integer)',
    'apply_review_grade(text,uuid,review_grade,timestamp with time zone,integer,numeric,numeric,smallint,smallint,integer,integer,timestamp with time zone,boolean,integer)',
    'consume_ai_usage(text,integer)',
    'evaluate_badges()',
    'get_ai_usage_status()',
    'is_staff()',
    'is_teacher()',
    'log_ai_request(text,text,smallint,integer,boolean,integer,integer,integer,integer,numeric,text)',
    'mark_error_card_mastered(uuid,text)',
    'mark_teacher_feedback_seen()',
    'refresh_current_week()',
    'reserve_issue_report()',
    'reveal_error_card_hint(uuid)',
    'review_vocab_card(uuid,review_grade)',
    'teacher_add_feedback(text,uuid,text,jsonb)',
    'teacher_get_data_deletion_generations()',
    'teacher_get_roster()',
    'teacher_set_pilot(uuid,boolean)',
    'teacher_submit_review(text,uuid,text,text,text,text)'
  ];
  pinned_always text[] := array[
    'touch_updated_at()',
    'level_for_xp(integer)',
    'get_learner_dashboard()',
    'strip_answer_fields(jsonb)',
    'import_course(jsonb)',
    'import_assessments(jsonb)',
    'get_due_cards(integer)',
    'get_ai_observability_summary(integer)'
  ];
  pinned_if_present text[] := array['get_due_cards(integer,text)'];
  trig record;
  offending text;
begin
  -- 6a. The ten revokes hold, and service_role kept its explicit grant.
  foreach fn in array revoked loop
    if has_function_privilege('authenticated', 'public.' || fn, 'EXECUTE') then
      raise exception '0106: authenticated can still execute %', fn;
    end if;
    if has_function_privilege('public', 'public.' || fn, 'EXECUTE') then
      raise exception '0106: PUBLIC can still execute %', fn;
    end if;
    if not has_function_privilege('service_role', 'public.' || fn, 'EXECUTE') then
      raise exception '0106: service_role lost EXECUTE on % (explicit grant must survive)', fn;
    end if;
  end loop;

  -- 6b. The app-callable keep-list is executable by authenticated.
  foreach fn in array keep_authenticated loop
    if not has_function_privilege('authenticated', 'public.' || fn, 'EXECUTE') then
      raise exception '0106: authenticated lost EXECUTE on app RPC %', fn;
    end if;
  end loop;

  -- 6c. No definer function at all is executable by anon (the 0104 rule, now strict).
  select string_agg(p.oid::regprocedure::text, ', ' order by p.oid::regprocedure::text)
    into offending
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef
      and has_function_privilege('anon', p.oid, 'EXECUTE');
  if offending is not null then
    raise exception '0106: anon can still execute SECURITY DEFINER functions: %', offending;
  end if;

  -- 6d. The invoker pins hold: the eight every replay has, plus the
  --     live-only two-argument get_due_cards wherever it exists.
  foreach fn in array pinned_always loop
    if not exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'
        and p.oid::regprocedure::text = fn
        and coalesce(p.proconfig, '{}'::text[]) = array['search_path=pg_catalog, public, pg_temp']
    ) then
      raise exception '0106: % is not pinned to the search_path', fn;
    end if;
  end loop;
  foreach fn in array pinned_if_present loop
    if exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.oid::regprocedure::text = fn
    ) and not exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'
        and p.oid::regprocedure::text = fn
        and coalesce(p.proconfig, '{}'::text[]) = array['search_path=pg_catalog, public, pg_temp']
    ) then
      raise exception '0106: % is present but not pinned to the search_path', fn;
    end if;
  end loop;

  -- 6e. Every public SECURITY DEFINER function still carries the pinned search_path.
  select string_agg(p.oid::regprocedure::text, ', ' order by p.oid::regprocedure::text)
    into offending
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prosecdef
     and coalesce(p.proconfig, '{}'::text[]) is distinct from array['search_path=pg_catalog, public, pg_temp'];
  if offending is not null then
    raise exception '0106: SECURITY DEFINER functions without the pinned search_path: %', offending;
  end if;

  -- 6f. The placement policy is {authenticated} with the unchanged USING expression.
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'placement_questions'
      and policyname = 'public read placement questions'
      and roles::text = '{authenticated}'
      and cmd = 'SELECT'
      and replace(qual, ' ', '') = 'is_staff()'
  ) then
    raise exception '0106: the placement-questions policy does not match the expected authenticated-only is_staff() shape';
  end if;
  -- No anon-role policy anywhere calls is_staff().
  select string_agg(schemaname || '.' || tablename || '/' || policyname, ', ' order by schemaname, tablename, policyname)
    into offending
    from pg_policies
    where roles::text like '%anon%'
      and (qual ilike '%is_staff%' or with_check ilike '%is_staff%');
  if offending is not null then
    raise exception '0106: anon-role policies still reference is_staff(): %', offending;
  end if;

  -- 6g. The course-audio listing policy is gone.
  if exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname = 'public read course audio'
  ) then
    raise exception '0106: the public read course audio storage policy still exists';
  end if;

  -- 6h. The triggers the eight functions back are all still in place and bound.
  for trig in
    select t.tgname, p.proname, c.relname
      from pg_trigger t
      join pg_class c on c.oid = t.tgrelid
      join pg_namespace n on n.oid = c.relnamespace
      join pg_proc p on p.oid = t.tgfoid
     where not t.tgisinternal
       and n.nspname in ('public', 'auth')
       and t.tgname in ('lesson_progress_output_gate', 'on_auth_user_created',
                        'profiles_default_prefs', 'checkpoint_reward',
                        'lesson_progress_reward', 'speaking_attempt_reward',
                        'writing_submission_reward')
  loop
    if (trig.tgname, trig.proname) not in (('lesson_progress_output_gate', 'enforce_output_before_progress'),
                                            ('on_auth_user_created', 'handle_new_user'),
                                            ('profiles_default_prefs', 'import_curriculum_preference'),
                                            ('checkpoint_reward', 'reward_checkpoint'),
                                            ('lesson_progress_reward', 'reward_lesson_completion'),
                                            ('speaking_attempt_reward', 'reward_speaking_attempt'),
                                            ('writing_submission_reward', 'reward_writing_submission')) then
      raise exception '0106: trigger % is bound to %, expected the matching reward/engine function', trig.tgname, trig.proname;
    end if;
  end loop;
  if (select count(*) from pg_trigger t
        join pg_class c on c.oid = t.tgrelid
        join pg_namespace n on n.oid = c.relnamespace
       where not t.tgisinternal
         and n.nspname = 'public'
         and t.tgname in ('lesson_progress_output_gate', 'profiles_default_prefs', 'checkpoint_reward',
                          'lesson_progress_reward', 'speaking_attempt_reward', 'writing_submission_reward')
     ) <> 6
     or (select count(*) from pg_trigger t
          join pg_class c on c.oid = t.tgrelid
          join pg_namespace n on n.oid = c.relnamespace
         where not t.tgisinternal
           and n.nspname = 'auth'
           and t.tgname = 'on_auth_user_created') <> 1 then
    raise exception '0106: an expected trigger is missing';
  end if;
end $$;
