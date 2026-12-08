-- 0103 proof: every public SECURITY DEFINER function carries exactly the pinned
-- search_path. Run after the migration (CI replay, and the live-apply rehearsal).
-- Read-only. The migration's own post-check does the same job; this file keeps
-- the check visible in CI and fails with a list of names.
do $$
declare
  offending text;
  pinned constant text[] := array['search_path=pg_catalog, public, pg_temp'];
  n int;
begin
  select count(*) into n
    from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
   where ns.nspname = 'public' and p.prosecdef;
  if n = 0 then
    raise exception '0103: no SECURITY DEFINER functions found in public, which cannot be right';
  end if;

  select string_agg(p.oid::regprocedure::text, ', ' order by p.oid::regprocedure::text) into offending
    from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
   where ns.nspname = 'public' and p.prosecdef
     and coalesce(p.proconfig, '{}'::text[]) is distinct from pinned;
  if offending is not null then
    raise exception '0103: SECURITY DEFINER functions without the pinned search_path: %', offending;
  end if;
  raise notice '0103 search_path: all % SECURITY DEFINER functions pinned', n;
end $$;
