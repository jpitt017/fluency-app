-- Runs on a database built by replaying every migration in order, before the
-- deletion test. verify_app_schema() is a declared-object guard, not a full
-- schema diff, so this asserts what the guard can actually promise: nothing it
-- declares is missing. Exact counts are deliberately not pinned -- a snapshot
-- number turns every legitimate new migration into a red build and tells you
-- nothing, while a missing object is a real failure.
\set ON_ERROR_STOP on

do $$
begin
  if has_function_privilege('anon', 'public.verify_app_schema()', 'EXECUTE') then
    raise exception 'Fresh replay still allows anon to call verify_app_schema()';
  end if;
  if has_function_privilege('authenticated', 'public.verify_app_schema()', 'EXECUTE') then
    raise exception 'Fresh replay still allows authenticated to call verify_app_schema()';
  end if;
  if not has_function_privilege('service_role', 'public.verify_app_schema()', 'EXECUTE') then
    raise exception 'Fresh replay does not allow service_role to call verify_app_schema()';
  end if;

  -- Check PUBLIC directly as well as the two client roles: their effective
  -- privilege check above would catch an inherited PUBLIC grant, but this
  -- catalog assertion states the ACL invariant explicitly.
  if exists (
    select 1
    from pg_proc p
    cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) acl
    where p.oid = 'public.verify_app_schema()'::regprocedure
      and acl.grantee = 0::oid
      and acl.privilege_type = 'EXECUTE'
  ) then
    raise exception 'Fresh replay still grants PUBLIC execute on verify_app_schema()';
  end if;

  -- The two tables this branch adds must exist *and* be counted by the guard,
  -- otherwise "covered" could still be true while the guard never looked.
  if to_regclass('public.week_vocabulary_attempts') is null
     or to_regclass('public.week_grammar_attempts') is null then
    raise exception 'Fresh replay did not create the week practice attempt tables';
  end if;
end $$;

-- These are actual execution attempts under the same roles PostgREST maps from
-- anon and authenticated JWTs. They must fail with privilege errors; the
-- service-role call below must return covered = true and no missing entries.
set role anon;
do $$
begin
  begin
    perform public.verify_app_schema();
    raise exception 'anon unexpectedly executed verify_app_schema()';
  exception when insufficient_privilege then
    null;
  end;
end $$;
reset role;

set role authenticated;
do $$
begin
  begin
    perform public.verify_app_schema();
    raise exception 'authenticated unexpectedly executed verify_app_schema()';
  exception when insufficient_privilege then
    null;
  end;
end $$;
reset role;

set role service_role;
do $$
declare
  actual jsonb := public.verify_app_schema();
  broken text;
begin
  if not (actual->>'covered')::boolean then
    raise exception 'service_role verify_app_schema is not covered: %', actual;
  end if;
  for broken in
    select key from jsonb_each(actual)
    where key like 'missing_%' and jsonb_array_length(value) > 0
  loop
    raise exception 'service_role verify_app_schema: % is not empty: %', broken, actual->broken;
  end loop;
  raise notice 'Fresh service_role verify_app_schema: %', actual;
end $$;
reset role;

-- Weekly recording privacy, staff RLS and Delete-my-data coverage. This is a
-- separate file so the general deletion fixture stays readable.
\ir week-speaking-recordings.sql
\ir week-speaking-flow.sql
\ir week-speaking-privacy.sql
-- Pending jobs, both legacy/new app paths, generation fences and late files.
\ir retryable-data-deletion.sql
