-- 0107: optional, unmarked reading/listening reflections.
--
-- A reflection is not a checked answer, a weekly writing draft or a submission:
-- it must not affect marks, completion, unlocks or AI usage. Keep it in its own
-- learner-owned table so one reflection cannot overwrite the weekly writing
-- draft (0090's unique key is user/source/week) or acquire checked-answer
-- semantics (0043's correct flag is used by review and completion).
--
-- This migration is additive and repeatable. Old app instances ignore the new
-- table. New app instances tolerate the table being absent during a rolling
-- deploy. No live database is changed by this file; the reviewed-migration
-- workflow is the only live apply path.

create table if not exists public.week_input_reflections (
  user_id uuid not null default auth.uid()
    references auth.users(id) on delete cascade,
  week smallint not null,
  skill text not null,
  response text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint week_input_reflections_week_check check (week between 1 and 32),
  constraint week_input_reflections_skill_check check (skill in ('reading', 'listening')),
  constraint week_input_reflections_response_check check (length(response) <= 2000),
  constraint week_input_reflections_owner_week_skill_key unique (user_id, week, skill)
);

alter table public.week_input_reflections enable row level security;
revoke all on table public.week_input_reflections from public, anon, authenticated;
grant select, insert, update, delete on table public.week_input_reflections to authenticated;
grant all on table public.week_input_reflections to service_role;

drop policy if exists "week input reflections own select" on public.week_input_reflections;
create policy "week input reflections own select" on public.week_input_reflections
  for select to authenticated using (auth.uid() = user_id);

drop policy if exists "week input reflections own insert" on public.week_input_reflections;
create policy "week input reflections own insert" on public.week_input_reflections
  for insert to authenticated with check (auth.uid() = user_id);

drop policy if exists "week input reflections own update" on public.week_input_reflections;
create policy "week input reflections own update" on public.week_input_reflections
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "week input reflections own delete" on public.week_input_reflections;
create policy "week input reflections own delete" on public.week_input_reflections
  for delete to authenticated using (auth.uid() = user_id);

drop trigger if exists guard_pending_data_deletion on public.week_input_reflections;
create trigger guard_pending_data_deletion before insert or update or delete on public.week_input_reflections
  for each row execute function public.guard_pending_data_deletion_row('user_id');

drop trigger if exists week_input_reflections_touch on public.week_input_reflections;
create trigger week_input_reflections_touch before update on public.week_input_reflections
  for each row execute function public.touch_updated_at();

-- Patch the function as it exists at this point in the replay (0101's marked
-- blocks, with the search_path pin from 0103). Do not replace it with a copied
-- body: that would discard any later live-only body changes. The exact anchor is
-- the 0101 week_input_answers delete; fail closed if the current definition is
-- not the reviewed 0101-based shape.
do $$
declare
  definition text;
  anchor constant text := '  if to_regclass(''public.week_input_answers'') is not null then execute ''delete from public.week_input_answers where user_id = $1'' using v_uid; end if;';
  branch constant text := '  -- >>> 0107 week input reflections
  if to_regclass(''public.week_input_reflections'') is not null then execute ''delete from public.week_input_reflections where user_id = $1'' using v_uid; end if;
  -- <<< 0107 week input reflections';
begin
  select pg_get_functiondef('public.delete_my_learning_data()'::regprocedure) into definition;
  if position('public.week_input_reflections' in definition) = 0 then
    if position(anchor in definition) = 0 then
      raise exception '0107 deletion anchor missing in delete_my_learning_data(); review the current function before applying';
    end if;
    definition := replace(definition, anchor, branch || chr(10) || anchor);
    if position('public.week_input_reflections' in definition) = 0 then
      raise exception '0107 deletion patch did not apply';
    end if;
    execute definition;
  end if;
end $$;

-- 0106 is the current schema guard. Patch only its declared-object inventory,
-- preserving its current body and proconfig, and abort if any anchor has drifted.
do $$
declare
  definition text;
  old_tables constant text := 'weekly_reports,writing_drafts,teacher_feedback,writing_submissions';
  new_tables constant text := 'weekly_reports,week_input_reflections,writing_drafts,teacher_feedback,writing_submissions';
  old_columns constant text := 'writing_drafts=created_at,plan_notes,source,text,updated_at,user_id,week_number;';
  new_columns constant text := 'week_input_reflections=created_at,response,skill,updated_at,user_id,week;writing_drafts=created_at,plan_notes,source,text,updated_at,user_id,week_number;';
  old_policies constant text := 'public|writing_drafts|writing drafts own delete';
  new_policies constant text := 'public|week_input_reflections|week input reflections own delete,public|week_input_reflections|week input reflections own insert,public|week_input_reflections|week input reflections own select,public|week_input_reflections|week input reflections own update,public|writing_drafts|writing drafts own delete';
  old_triggers constant text := 'public|writing_drafts|writing_drafts_touch';
  new_triggers constant text := 'public|week_input_reflections|guard_pending_data_deletion,public|week_input_reflections|week_input_reflections_touch,public|writing_drafts|writing_drafts_touch';
begin
  select pg_get_functiondef('public.verify_app_schema()'::regprocedure) into definition;
  if position('week_input_reflections=created_at,response,skill,updated_at,user_id,week' in definition) = 0 then
    if position(old_tables in definition) = 0
       or position(old_columns in definition) = 0
       or position(old_policies in definition) = 0
       or position(old_triggers in definition) = 0 then
      raise exception '0107 verify_app_schema() anchor missing; review the latest schema guard before applying';
    end if;
    definition := replace(definition, old_tables, new_tables);
    definition := replace(definition, old_columns, new_columns);
    definition := replace(definition, old_policies, new_policies);
    definition := replace(definition, old_triggers, new_triggers);
    if position('week_input_reflections=created_at,response,skill,updated_at,user_id,week' in definition) = 0
       or position('public|week_input_reflections|week input reflections own update' in definition) = 0
       or position('public|week_input_reflections|week_input_reflections_touch' in definition) = 0 then
      raise exception '0107 verify_app_schema() patch did not add all reflection objects';
    end if;
    execute definition;
  end if;
end $$;

-- CREATE OR REPLACE from pg_get_functiondef preserves the 0106 guard body; pin
-- its recorded path again explicitly, as required for this SECURITY DEFINER.
alter function public.verify_app_schema() set search_path = pg_catalog, public, pg_temp;
alter function public.delete_my_learning_data() set search_path = pg_catalog, public, pg_temp;

-- Post-checks: the row contract, owner-only access, deletion coverage and both
-- schema guards must agree before the migration can commit.
do $$
declare
  table_oid oid := 'public.week_input_reflections'::regclass;
  default_expr text;
  definition text;
  schema_check jsonb;
  policy_count integer;
begin
  if not exists (
    select 1 from pg_class c where c.oid = table_oid and c.relrowsecurity
  ) then raise exception 'week_input_reflections must have RLS enabled'; end if;

  select pg_get_expr(d.adbin, d.adrelid) into default_expr
    from pg_attrdef d join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
   where d.adrelid = table_oid and a.attname = 'user_id';
  if default_expr is null or position('auth.uid()' in lower(default_expr)) = 0 then
    raise exception 'week_input_reflections.user_id must default to auth.uid()';
  end if;

  if not exists (
    select 1 from pg_constraint c
     where c.conrelid = table_oid and c.contype = 'f'
       and c.confrelid = 'auth.users'::regclass and c.confdeltype = 'c'
       and pg_get_constraintdef(c.oid) ilike '%FOREIGN KEY (user_id)%'
  ) then raise exception 'week_input_reflections.user_id must cascade from auth.users'; end if;
  if not exists (
    select 1 from pg_constraint c where c.conrelid = table_oid and c.contype = 'u'
      and pg_get_constraintdef(c.oid) ilike 'UNIQUE (user_id, week, skill)'
  ) then raise exception 'week_input_reflections must be unique per owner, week and skill'; end if;
  if not exists (
    select 1 from pg_constraint c where c.conrelid = table_oid and c.contype = 'c'
      and c.conname = 'week_input_reflections_week_check'
  ) then raise exception 'week_input_reflections.week must be in 1..32'; end if;
  if not exists (
    select 1 from pg_constraint c where c.conrelid = table_oid and c.contype = 'c'
      and c.conname = 'week_input_reflections_skill_check'
  ) then raise exception 'week_input_reflections.skill must be reading or listening'; end if;
  if not exists (
    select 1 from pg_constraint c where c.conrelid = table_oid and c.contype = 'c'
      and c.conname = 'week_input_reflections_response_check'
  ) then raise exception 'week_input_reflections.response must be at most 2000 characters'; end if;

  if has_table_privilege('anon', table_oid, 'SELECT')
     or has_table_privilege('anon', table_oid, 'INSERT')
     or has_table_privilege('anon', table_oid, 'UPDATE')
     or has_table_privilege('anon', table_oid, 'DELETE') then
    raise exception 'anon must have no privileges on week_input_reflections';
  end if;
  if not has_table_privilege('authenticated', table_oid, 'SELECT')
     or not has_table_privilege('authenticated', table_oid, 'INSERT')
     or not has_table_privilege('authenticated', table_oid, 'UPDATE')
     or not has_table_privilege('authenticated', table_oid, 'DELETE') then
    raise exception 'authenticated must have CRUD privileges on week_input_reflections';
  end if;

  select count(*) into policy_count from pg_policies
   where schemaname = 'public' and tablename = 'week_input_reflections';
  if policy_count <> 4 then raise exception 'Expected exactly four owner policies on week_input_reflections; found %', policy_count; end if;
  if exists (
    select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = 'week_input_reflections'
      and (p.roles <> array['authenticated']::name[]
        or coalesce(p.qual, '') not ilike '%auth.uid()%user_id%'
          and coalesce(p.with_check, '') not ilike '%auth.uid()%user_id%')
  ) then raise exception 'week_input_reflections policies must be authenticated owner-only'; end if;
  if exists (
    select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = 'week_input_reflections'
      and (p.roles @> array['anon']::name[] or p.roles @> array['public']::name[]
        or p.policyname ilike '%teacher%' or p.policyname ilike '%staff%')
  ) then raise exception 'week_input_reflections must not grant anon, public or teacher access'; end if;
  if not exists (
    select 1 from pg_trigger t where t.tgrelid = table_oid and not t.tgisinternal
      and t.tgname = 'guard_pending_data_deletion'
  ) then raise exception 'week_input_reflections must use the pending-deletion row guard'; end if;
  if not exists (
    select 1 from pg_trigger t where t.tgrelid = table_oid and not t.tgisinternal
      and t.tgname = 'week_input_reflections_touch'
  ) then raise exception 'week_input_reflections must update updated_at'; end if;

  select pg_get_functiondef('public.delete_my_learning_data()'::regprocedure) into definition;
  if position('public.week_input_reflections' in definition) = 0 then
    raise exception 'Delete my data does not clear week_input_reflections';
  end if;
  if not exists (
    select 1 from pg_proc p where p.oid = 'public.delete_my_learning_data()'::regprocedure
      and p.proconfig @> array['search_path=pg_catalog, public, pg_temp']
  ) then raise exception 'delete_my_learning_data() search_path changed'; end if;
  if not ((public.verify_delete_my_learning_data_coverage()->>'covered')::boolean) then
    raise exception 'Deletion coverage guard failed: %', public.verify_delete_my_learning_data_coverage();
  end if;
  if position('week_input_reflections' in pg_get_functiondef('public.verify_delete_my_learning_data_coverage()'::regprocedure)) = 0 then
    -- The coverage function scans every public user_id table at runtime; it
    -- need not hard-code the table, but its successful result must include it.
    if not ((public.verify_delete_my_learning_data_coverage()->>'covered')::boolean) then
      raise exception 'Deletion coverage does not include week_input_reflections';
    end if;
  end if;

  schema_check := public.verify_app_schema();
  if schema_check->'missing_tables' @> to_jsonb('week_input_reflections'::text) then
    raise exception 'verify_app_schema() does not cover week_input_reflections';
  end if;
  if schema_check->'missing_columns' @> to_jsonb('week_input_reflections|response'::text)
     or schema_check->'missing_columns' @> to_jsonb('week_input_reflections|week'::text) then
    raise exception 'verify_app_schema() does not cover week_input_reflections columns: %', schema_check;
  end if;
  if schema_check->'missing_policies' @> to_jsonb('public|week_input_reflections|week input reflections own select'::text)
     or schema_check->'missing_policies' @> to_jsonb('public|week_input_reflections|week input reflections own update'::text) then
    raise exception 'verify_app_schema() does not cover week_input_reflections policies: %', schema_check;
  end if;
  if schema_check->'missing_triggers' @> to_jsonb('public|week_input_reflections|guard_pending_data_deletion'::text)
     or schema_check->'missing_triggers' @> to_jsonb('public|week_input_reflections|week_input_reflections_touch'::text) then
    raise exception 'verify_app_schema() does not cover week_input_reflections triggers: %', schema_check;
  end if;
  if schema_check->'covered' <> 'true'::jsonb then
    raise exception 'verify_app_schema() is not covered after 0107: %', schema_check;
  end if;
  if not exists (
    select 1 from pg_proc p where p.oid = 'public.verify_app_schema()'::regprocedure
      and p.proconfig @> array['search_path=pg_catalog, public, pg_temp']
  ) then raise exception 'verify_app_schema() search_path changed'; end if;
end $$;

notify pgrst, 'reload schema';
