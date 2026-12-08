-- ============================================================================
-- 0103: pin search_path on every public SECURITY DEFINER function.
--
-- Session D item 1. A SECURITY DEFINER function runs with its owner's rights,
-- so an unpinned search_path lets a caller who can create objects earlier on the
-- path shadow a table or function the body refers to. Every public definer
-- function is pinned to:
--
--     search_path = pg_catalog, public, pg_temp
--
-- Choice: ALTER FUNCTION ... SET, not a full rewrite. Only the configuration
-- changes. The function bodies are untouched, so no body is copied from an
-- older migration and nothing 0100/0101 wrote (including delete_my_learning_data
-- from 0101) can be overwritten. Re-running this file is a no-op.
--
-- Live drift this file deliberately does NOT repair (details in
-- docs/rollouts/0103-0104-security-hardening.md):
--   * complete_checkpoint(text,jsonb,integer,integer,uuid,uuid) exists on live
--     only; no migration in the repo defines it. It is pinned only if present.
--   * import_modules(jsonb) is defined by 0004/0015-0018 but is absent on live.
--     It is pinned only if present.
--   * evaluate_badges() and review_vocab_card(uuid,review_grade) are
--     SECURITY INVOKER in the repo (0003/0008, verified on a fresh replay) but
--     SECURITY DEFINER on live. They are pinned either way. Their security mode
--     is NOT changed here.
--   * Several function bodies differ between live and a fresh replay (for
--     example award_xp, consume_ai_usage, handle_new_user, is_staff). This file
--     changes only configuration and never rewrites a body.
--
-- The post-check at the end aborts the migration if any public SECURITY DEFINER
-- function, including one not listed here, is not pinned.
-- ============================================================================
-- ============================================================================
-- Plain statements: these functions exist on both live and a fresh replay.
alter function public.allocate_recording_key() set search_path = pg_catalog, public, pg_temp;
alter function public.apply_fsrs_review(text,uuid,review_grade,timestamp with time zone,integer,numeric,numeric,smallint,smallint,integer,integer) set search_path = pg_catalog, public, pg_temp;
alter function public.apply_review_grade(text,uuid,review_grade,timestamp with time zone,integer,numeric,numeric,smallint,smallint,integer,integer,timestamp with time zone,boolean,integer) set search_path = pg_catalog, public, pg_temp;
alter function public.award_xp(uuid,xp_source,integer,text,uuid,text) set search_path = pg_catalog, public, pg_temp;
alter function public.begin_week_speaking_deletion(uuid,uuid) set search_path = pg_catalog, public, pg_temp;
alter function public.claim_ai_failure_alert(text,integer) set search_path = pg_catalog, public, pg_temp;
alter function public.claim_retryable_data_deletion(uuid,uuid) set search_path = pg_catalog, public, pg_temp;
alter function public.claim_week_sentence_check(uuid,smallint,text,text,text,smallint) set search_path = pg_catalog, public, pg_temp;
alter function public.cleanup_app_error_daily() set search_path = pg_catalog, public, pg_temp;
alter function public.cleanup_expired_retention_data() set search_path = pg_catalog, public, pg_temp;
alter function public.consume_ai_usage(text,integer) set search_path = pg_catalog, public, pg_temp;
alter function public.delete_my_learning_data() set search_path = pg_catalog, public, pg_temp;
alter function public.end_week_speaking_deletion(uuid,uuid) set search_path = pg_catalog, public, pg_temp;
alter function public.enforce_output_before_progress() set search_path = pg_catalog, public, pg_temp;
alter function public.evaluate_badges() set search_path = pg_catalog, public, pg_temp;
alter function public.finish_retryable_data_deletion(uuid,uuid,timestamp with time zone,uuid) set search_path = pg_catalog, public, pg_temp;
alter function public.finish_speaking_part3_upload(uuid,uuid,boolean,text,text) set search_path = pg_catalog, public, pg_temp;
alter function public.finish_week_sentence_check(uuid,smallint,text,uuid,boolean,jsonb) set search_path = pg_catalog, public, pg_temp;
alter function public.finish_week_speaking_check(uuid,uuid,text,text,jsonb) set search_path = pg_catalog, public, pg_temp;
alter function public.finish_week_speaking_deletion(uuid,uuid) set search_path = pg_catalog, public, pg_temp;
alter function public.finish_week_speaking_upload(uuid,uuid,boolean) set search_path = pg_catalog, public, pg_temp;
alter function public.get_ai_eval_cache(text) set search_path = pg_catalog, public, pg_temp;
alter function public.get_ai_usage_status() set search_path = pg_catalog, public, pg_temp;
alter function public.get_app_error_daily(integer) set search_path = pg_catalog, public, pg_temp;
alter function public.guard_issue_deletion_generation() set search_path = pg_catalog, public, pg_temp;
alter function public.guard_pending_data_deletion_row() set search_path = pg_catalog, public, pg_temp;
alter function public.guard_pending_data_deletion_storage() set search_path = pg_catalog, public, pg_temp;
alter function public.guard_week_speaking_storage_object() set search_path = pg_catalog, public, pg_temp;
alter function public.handle_new_user() set search_path = pg_catalog, public, pg_temp;
alter function public.import_curriculum_preference() set search_path = pg_catalog, public, pg_temp;
alter function public.is_staff() set search_path = pg_catalog, public, pg_temp;
alter function public.is_teacher() set search_path = pg_catalog, public, pg_temp;
alter function public.list_late_deletion_files(text,text,integer,uuid) set search_path = pg_catalog, public, pg_temp;
alter function public.list_retryable_deletion_files(uuid,uuid,timestamp with time zone,uuid,text,text) set search_path = pg_catalog, public, pg_temp;
alter function public.log_ai_request(text,text,smallint,integer,boolean,integer,integer,integer,integer,numeric,text) set search_path = pg_catalog, public, pg_temp;
alter function public.mark_error_card_mastered(uuid,text) set search_path = pg_catalog, public, pg_temp;
alter function public.mark_teacher_feedback_seen() set search_path = pg_catalog, public, pg_temp;
alter function public.promote_retryable_data_deletion(uuid,uuid) set search_path = pg_catalog, public, pg_temp;
alter function public.record_activity(uuid,date) set search_path = pg_catalog, public, pg_temp;
alter function public.record_app_error(text,text,text) set search_path = pg_catalog, public, pg_temp;
alter function public.refresh_current_week() set search_path = pg_catalog, public, pg_temp;
alter function public.release_retryable_data_deletion(uuid,uuid,timestamp with time zone,uuid) set search_path = pg_catalog, public, pg_temp;
alter function public.release_week_sentence_check(uuid,smallint,text,uuid) set search_path = pg_catalog, public, pg_temp;
alter function public.reserve_issue_report() set search_path = pg_catalog, public, pg_temp;
alter function public.reserve_speaking_part3_turn(uuid,smallint,uuid,text) set search_path = pg_catalog, public, pg_temp;
alter function public.reserve_week_speaking_check(uuid,uuid,uuid) set search_path = pg_catalog, public, pg_temp;
alter function public.reserve_week_speaking_take(uuid,smallint,uuid,text,text,jsonb,jsonb,uuid) set search_path = pg_catalog, public, pg_temp;
alter function public.reveal_error_card_hint(uuid) set search_path = pg_catalog, public, pg_temp;
alter function public.review_vocab_card(uuid,review_grade) set search_path = pg_catalog, public, pg_temp;
alter function public.reward_checkpoint() set search_path = pg_catalog, public, pg_temp;
alter function public.reward_lesson_completion() set search_path = pg_catalog, public, pg_temp;
alter function public.reward_speaking_attempt() set search_path = pg_catalog, public, pg_temp;
alter function public.reward_writing_submission() set search_path = pg_catalog, public, pg_temp;
alter function public.scope_ai_evaluation_cache() set search_path = pg_catalog, public, pg_temp;
alter function public.set_ai_eval_cache(text,text,text,jsonb) set search_path = pg_catalog, public, pg_temp;
alter function public.teacher_add_feedback(text,uuid,text,jsonb) set search_path = pg_catalog, public, pg_temp;
alter function public.teacher_get_data_deletion_generations() set search_path = pg_catalog, public, pg_temp;
alter function public.teacher_get_roster() set search_path = pg_catalog, public, pg_temp;
alter function public.teacher_set_pilot(uuid,boolean) set search_path = pg_catalog, public, pg_temp;
alter function public.teacher_submit_review(text,uuid,text,text,text,text) set search_path = pg_catalog, public, pg_temp;
alter function public.touch_skill(uuid,skill_area,numeric,integer) set search_path = pg_catalog, public, pg_temp;
alter function public.verify_app_schema() set search_path = pg_catalog, public, pg_temp;
alter function public.verify_delete_my_learning_data_coverage() set search_path = pg_catalog, public, pg_temp;
alter function public.week_speaking_recover_stale(uuid) set search_path = pg_catalog, public, pg_temp;

-- Drift-tolerant statements (see header). Explicit signatures, one per function.
do $$
begin
  if to_regprocedure('public.complete_checkpoint(text,jsonb,integer,integer,uuid,uuid)') is not null then
    alter function public.complete_checkpoint(text,jsonb,integer,integer,uuid,uuid) set search_path = pg_catalog, public, pg_temp;
  end if;
  if to_regprocedure('public.import_modules(jsonb)') is not null then
    alter function public.import_modules(jsonb) set search_path = pg_catalog, public, pg_temp;
  end if;
end $$;

-- Post-check: every public SECURITY DEFINER function must now carry exactly the
-- pinned search_path. Any miss aborts the migration.
do $$
declare
  offending text;
begin
  select string_agg(p.oid::regprocedure::text, ', ' order by p.oid::regprocedure::text) into offending
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prosecdef
     and coalesce(p.proconfig, '{}'::text[]) is distinct from array['search_path=pg_catalog, public, pg_temp'];
  if offending is not null then
    raise exception '0103: SECURITY DEFINER functions without the pinned search_path: %', offending;
  end if;
end $$;
