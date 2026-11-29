-- Still inside the same psql --single-transaction as preflight and the exact
-- repository wrapper. Any failure here rolls back its DDL, cache purge, NOTIFY,
-- and numeric history row together.
do $postflight_0081$
begin
  if (select count(*) from supabase_migrations.schema_migrations
      where version = '0081' and name = 'retryable_learning_data_deletion'
        and cardinality(statements) = 1
        and encode(sha256(convert_to(statements[1], 'UTF8')), 'hex') =
          'e58e84dee0fd7b7375040f7626cfc53c319664cf8066fad27d66b84ad61c1cfe') <> 1 then
    raise exception 'The exact 0081 migration was not recorded in numeric history';
  end if;
  if to_regclass('public.data_deletion_safety_config') is null
     or to_regclass('public.recording_key_sequence') is null
     or to_regclass('public.ai_evaluation_cache_owner_idx') is null
     or (select count(*) from information_schema.columns where table_schema = 'public' and (
       (table_name = 'profiles' and column_name in ('data_deletion_generation', 'data_deletion_completed_at'))
       or (table_name = 'issue_reports' and column_name = 'data_deletion_generation')
       or (table_name = 'ai_evaluation_cache' and column_name = 'cache_owner_id')
       or (table_name = 'week_speaking_deletion_locks' and column_name = 'retry_claim'))) <> 5 then
    raise exception 'An expected 0081 relation or column is missing';
  end if;
  if (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname in (
        'allocate_recording_key', 'protect_data_deletion_profile_marker', 'promote_retryable_data_deletion',
        'claim_retryable_data_deletion', 'release_retryable_data_deletion', 'guard_pending_data_deletion_row',
        'teacher_get_data_deletion_generations', 'scope_ai_evaluation_cache', 'get_owned_ai_eval_cache',
        'set_owned_ai_eval_cache', 'guard_issue_deletion_generation', 'guard_pending_data_deletion_storage',
        'list_retryable_deletion_files', 'finish_retryable_data_deletion', 'list_late_deletion_files')) <> 15 then
    raise exception 'An expected 0081 function is missing or duplicated';
  end if;
  if (select count(*) from public.data_deletion_safety_config) <> 1
     or not exists (select 1 from public.data_deletion_safety_config
       where singleton and not enforce_legacy_fence and not sweep_enabled)
     or exists (select 1 from public.ai_evaluation_cache where cache_owner_id is null) then
    raise exception 'Safety flags or cache state do not match the reviewed rollout';
  end if;
  if (public.verify_app_schema()->>'covered')::boolean is distinct from true
     or (public.verify_delete_my_learning_data_coverage()->>'covered')::boolean is distinct from true then
    raise exception 'A schema or deletion coverage verifier failed after 0081';
  end if;
  raise notice '0081 postflight passed; flags remain off and exact numeric history is recorded';
end $postflight_0081$;
