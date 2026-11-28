-- Only for the reviewed 0081 workflow. psql must run this, the exact checked-in
-- wrapper, and postflight in the SAME --single-transaction invocation.
-- The environment approval and fresh external read-only preflight are separate.
set local lock_timeout = '10s';
set local statement_timeout = '5min';
set local idle_in_transaction_session_timeout = '6min';
select set_config('fluency.approved_0081_cache_rows', :'approved_cache_rows', true) as configured \gset

-- Coordinate 0081 runners, prevent a concurrent migration-history insert, and
-- freeze the cache count and active weekly work while this transaction applies.
select pg_advisory_xact_lock(hashtext('fluency-migration-0081'));
lock table supabase_migrations.schema_migrations in share row exclusive mode;
lock table public.ai_evaluation_cache in access exclusive mode;
lock table public.week_speaking_flows, public.week_speaking_deletion_locks in share row exclusive mode;

do $preflight_0081$
declare
  actual_history text;
  actual_cache_rows bigint;
  expected_cache_rows text := current_setting('fluency.approved_0081_cache_rows', true);
  item record;
begin
  if current_database() <> 'postgres' or current_user <> 'postgres'
     or current_setting('server_version_num')::integer < 170000
     or current_setting('server_version_num')::integer >= 180000 then
    raise exception 'Unexpected database, database user or PostgreSQL major version';
  end if;

  -- Fingerprint every recorded version, name and statement from the reviewed
  -- read-only snapshot. Unexpected history, including timestamped migrations,
  -- requires a new review; it is not silently skipped.
  select encode(sha256(convert_to(coalesce(jsonb_agg(jsonb_build_array(version, name, statements)
    order by version)::text, '[]'), 'UTF8')), 'hex') into actual_history
    from supabase_migrations.schema_migrations;
  if actual_history <> 'b816dc3344fabef66b8d7611f49b2886bb32fb8089ceefc43cea1674da796fa3'
     or (select max(version) from supabase_migrations.schema_migrations where version ~ '^[0-9]{4}$')
       is distinct from '0080'
     or not exists (select 1 from supabase_migrations.schema_migrations
       where version = '0080' and name = 'week_speaking_feedback' and cardinality(statements) = 1
         and encode(sha256(convert_to(statements[1], 'UTF8')), 'hex') =
           '42e0a581e9faafe5b2ca05f3ce794c870095a0f79d6a8a6a26165ec05232c178')
     or exists (select 1 from supabase_migrations.schema_migrations
       where version = '0081' or name = 'retryable_learning_data_deletion') then
    raise exception 'Migration history differs from the reviewed 0080 snapshot';
  end if;

  if exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname in ('data_deletion_safety_config',
        'data_deletion_safety_config_pkey', 'recording_key_sequence', 'ai_evaluation_cache_owner_idx'))
     or exists (select 1 from information_schema.columns where table_schema = 'public' and (
       (table_name = 'profiles' and column_name in ('data_deletion_generation', 'data_deletion_completed_at'))
       or (table_name = 'issue_reports' and column_name = 'data_deletion_generation')
       or (table_name = 'ai_evaluation_cache' and column_name = 'cache_owner_id')
       or (table_name = 'week_speaking_deletion_locks' and column_name = 'retry_claim')))
     or exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname in (
         'allocate_recording_key', 'protect_data_deletion_profile_marker', 'promote_retryable_data_deletion',
         'claim_retryable_data_deletion', 'release_retryable_data_deletion', 'guard_pending_data_deletion_row',
         'teacher_get_data_deletion_generations', 'scope_ai_evaluation_cache', 'get_owned_ai_eval_cache',
         'set_owned_ai_eval_cache', 'guard_issue_deletion_generation', 'guard_pending_data_deletion_storage',
         'list_retryable_deletion_files', 'finish_retryable_data_deletion', 'list_late_deletion_files'))
     or exists (select 1 from pg_trigger t join pg_class c on c.oid = t.tgrelid
       join pg_namespace n on n.oid = c.relnamespace where not t.tgisinternal
         and n.nspname in ('public', 'storage') and t.tgname in (
           'protect_data_deletion_profile_marker', 'guard_pending_data_deletion', 'a_scope_ai_evaluation_cache',
           'guard_issue_deletion_generation', 'guard_pending_data_deletion_storage')) then
    raise exception 'A new 0081 object already exists; review live state first';
  end if;

  for item in select * from (values
    ('public.delete_my_learning_data()', '75a7e808db9ce87dcd131ea8b9e70d1eb75af0342312e9c4a95895c660282365'),
    ('public.finish_week_speaking_deletion(uuid,uuid)', '1dd7c261593beb988bacdcdd7b8dc80668487926a102985b522e766dfe1d340d'),
    ('public.get_ai_eval_cache(text)', 'e44587fb9941fe37e52dcde3024b17a61dd23ec41826b9e98752e6707d0aa0ae'),
    ('public.set_ai_eval_cache(text,text,text,jsonb)', 'e60fbc1cf15e329cddd5f5c6dca1d91101d78ea8b878a69e021b17bc6e5a26b1')
  ) as expected(signature, sha256) loop
    if encode(sha256(convert_to(pg_get_functiondef(to_regprocedure(item.signature)), 'UTF8')), 'hex')
       is distinct from item.sha256 then
      raise exception 'A captured function changed: %', item.signature;
    end if;
  end loop;

  if not has_table_privilege('service_role', 'public.ai_request_logs', 'select')
     or not has_table_privilege('service_role', 'public.ai_request_logs', 'insert')
     or not has_table_privilege('service_role', 'public.ai_request_logs', 'delete') then
    raise exception 'The 0080 recording-key compatibility grants are missing';
  end if;
  if (public.verify_app_schema()->>'covered')::boolean is distinct from true
     or (public.verify_delete_my_learning_data_coverage()->>'covered')::boolean is distinct from true then
    raise exception 'An existing schema or deletion coverage verifier failed';
  end if;
  if (select count(*) from storage.buckets where id in ('speaking-recordings', 'issue-attachments')
      and public is false) <> 2 then
    raise exception 'Required Storage buckets are missing or not private';
  end if;
  if exists (select 1 from public.week_speaking_flows
      where active_upload_id is not null or active_check_id is not null)
     or exists (select 1 from public.week_speaking_deletion_locks where expires_at > clock_timestamp()) then
    raise exception 'Weekly work or a deletion lock is active; obtain a fresh preflight';
  end if;

  if expected_cache_rows is null or expected_cache_rows !~ '^(0|[1-9][0-9]{0,11})$' then
    raise exception 'The approved cache count is missing or invalid';
  end if;
  select count(*) into actual_cache_rows from public.ai_evaluation_cache;
  if actual_cache_rows <> expected_cache_rows::bigint then
    raise exception 'The shared cache count changed: approved %, actual %; do not apply',
      expected_cache_rows, actual_cache_rows;
  end if;
  raise notice '0081 preflight passed. Approved shared cache rows to discard: %', actual_cache_rows;
end $preflight_0081$;
