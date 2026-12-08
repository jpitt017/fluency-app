-- Run after the complete numeric migration replay as postgres on the disposable
-- local Supabase database. These checks rely on grants established by 0102;
-- missing migration grants are a hard failure; no test-created privileges are used.
\set ON_ERROR_STOP on
BEGIN;

DO $$
begin
  if has_table_privilege('anon', 'public.app_error_daily', 'select')
     or has_table_privilege('authenticated', 'public.app_error_daily', 'select')
     or has_table_privilege('service_role', 'public.app_error_daily', 'select') then
    raise exception 'app_error_daily must not grant direct reads to API roles';
  end if;
  if has_function_privilege('anon', 'public.record_app_error(text,text,text)', 'execute')
     or has_function_privilege('authenticated', 'public.record_app_error(text,text,text)', 'execute')
     or not has_function_privilege('service_role', 'public.record_app_error(text,text,text)', 'execute') then
    raise exception 'record_app_error grants do not match the reviewed server-only policy';
  end if;
  if has_function_privilege('anon', 'public.get_app_error_daily(integer)', 'execute')
     or has_function_privilege('authenticated', 'public.get_app_error_daily(integer)', 'execute')
     or not has_function_privilege('service_role', 'public.get_app_error_daily(integer)', 'execute') then
    raise exception 'get_app_error_daily must be executable only by service_role';
  end if;
  if has_function_privilege('anon', 'public.cleanup_app_error_daily()', 'execute')
     or has_function_privilege('authenticated', 'public.cleanup_app_error_daily()', 'execute')
     or not has_function_privilege('service_role', 'public.cleanup_app_error_daily()', 'execute') then
    raise exception 'cleanup_app_error_daily must be executable only by service_role';
  end if;
  if exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'app_error_daily'
  ) then
    raise exception 'app_error_daily must have no learner or anonymous RLS policies';
  end if;
end $$;

SET LOCAL ROLE anon;
DO $$
begin
  begin
    perform public.record_app_error('/', 'page-error', 'client_error');
    raise exception 'anon unexpectedly executed record_app_error';
  exception when insufficient_privilege then
    null;
  end;
end $$;
RESET ROLE;

SET LOCAL ROLE authenticated;
DO $$
begin
  begin
    perform public.get_app_error_daily(1);
    raise exception 'authenticated unexpectedly executed get_app_error_daily';
  exception when insufficient_privilege then
    null;
  end;
end $$;
RESET ROLE;

-- Fixture rows are inserted by the migration-test superuser, not by a client.
-- The cleanup RPC must remove the 90-day-old bucket and preserve the day-89 bucket.
INSERT INTO public.app_error_daily (day_utc, page, action, event_kind, event_count)
VALUES
  (timezone('utc', current_timestamp)::date - 90, '/other', 'server-request', 'client_error', 1),
  (timezone('utc', current_timestamp)::date - 89, '/other', 'server-request', 'server_error', 1);

SET LOCAL ROLE service_role;
DO $$
declare
  first_ok boolean;
  second_ok boolean;
  v_count integer;
  v_deleted integer;
  v_started timestamptz := clock_timestamp();
begin
  first_ok := public.record_app_error('/teacher', 'api-save', 'save_failure');
  second_ok := public.record_app_error('/teacher', 'api-save', 'save_failure');
  if not first_ok then raise exception 'server write path did not accept the first event'; end if;
  if clock_timestamp() - v_started < interval '1 second' and second_ok then
    raise exception 'server write path did not rate-limit identical events';
  end if;
  select event_count into v_count from public.get_app_error_daily(1)
  where page = '/teacher' and action = 'api-save' and event_kind = 'save_failure';
  if (second_ok and v_count <> 2) or (not second_ok and v_count <> 1) then
    raise exception 'unexpected save failure aggregate count: %', v_count;
  end if;
  begin
    perform public.record_app_error('/teacher', 'api-save', 'secret value');
    raise exception 'invalid label was accepted';
  exception when invalid_parameter_value then
    null;
  end;
  v_deleted := public.cleanup_app_error_daily();
  if v_deleted <> 1 then raise exception 'retention removed % rows instead of one', v_deleted; end if;
  select count(*) into v_count from public.get_app_error_daily(90)
  where page = '/other' and action = 'server-request' and event_kind = 'server_error';
  if v_count <> 1 then raise exception '90-day cleanup removed a retained day-89 bucket'; end if;
end $$;
RESET ROLE;

-- Rows contain only the fixed label tuple and a daily count; no user or content.
DO $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'app_error_daily'
      and column_name in ('user_id', 'owner_id', 'message', 'error_message', 'details', 'recording_path', 'request_body')
  ) then raise exception 'error monitoring schema contains identity or content columns'; end if;
  if position('app_error_daily' in pg_get_functiondef('public.delete_my_learning_data()'::regprocedure)) > 0 then
    raise exception 'aggregate operational logs must not be wired to learner-data deletion';
  end if;
end $$;

ROLLBACK;
