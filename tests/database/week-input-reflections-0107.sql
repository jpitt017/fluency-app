-- 0107 acceptance on the disposable migration-replay database (never live).
-- Exercises optional reflection storage, owner-only RLS, deletion and the
-- runtime schema/deletion guards. Every fixture is rolled back at the end.
\set ON_ERROR_STOP on
begin;

do $$
declare
  v_owner uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_teacher uuid := gen_random_uuid();
  v_result jsonb;
  v_count integer;
  v_updated timestamptz;
  v_definition text;
begin
  insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data, aud, role)
  values
    (v_owner, 'reflection-owner-' || left(v_owner::text, 8) || '@example.test', '{}', '{}', 'authenticated', 'authenticated'),
    (v_other, 'reflection-other-' || left(v_other::text, 8) || '@example.test', '{}', '{}', 'authenticated', 'authenticated'),
    (v_teacher, 'reflection-teacher-' || left(v_teacher::text, 8) || '@example.test', '{}', '{}', 'authenticated', 'authenticated');
  update public.profiles set role = 'learner' where id in (v_owner, v_other);
  update public.profiles set role = 'teacher' where id = v_teacher;

  perform set_config('test.reflection_owner', v_owner::text, true);
  perform set_config('test.reflection_other', v_other::text, true);
  perform set_config('test.reflection_teacher', v_teacher::text, true);

  -- The owner key is per week and skill, so reading and listening are separate.
  insert into public.week_input_reflections (user_id, week, skill, response)
  values (v_owner, 2, 'reading', 'I noticed the writer changed their mind.');

  -- Bounds and vocabulary are database constraints, not client-only checks.
  begin
    insert into public.week_input_reflections (user_id, week, skill, response)
    values (v_owner, 33, 'reading', 'too late');
    raise exception 'Week 33 must be rejected';
  exception when check_violation then null;
  end;
  begin
    insert into public.week_input_reflections (user_id, week, skill, response)
    values (v_owner, 2, 'speaking', 'not an input reflection');
    raise exception 'Only reading and listening are valid';
  exception when check_violation then null;
  end;
  begin
    insert into public.week_input_reflections (user_id, week, skill, response)
    values (v_owner, 2, 'listening', repeat('x', 2001));
    raise exception 'A reflection over 2000 characters must be rejected';
  exception when check_violation then null;
  end;

  -- The server-side touch trigger must move updated_at when a saved response changes.
  update public.week_input_reflections set updated_at = now() - interval '2 days'
   where user_id = v_owner and week = 2 and skill = 'reading';
  update public.week_input_reflections set response = 'I noticed a different detail.'
   where user_id = v_owner and week = 2 and skill = 'reading';
  select updated_at into v_updated from public.week_input_reflections
   where user_id = v_owner and week = 2 and skill = 'reading';
  if v_updated < now() - interval '1 day' then raise exception 'Reflection updated_at did not move'; end if;

  -- The app's upsert key is the same composite key, so saving an edited
  -- reflection replaces its own row rather than creating a second one.
  insert into public.week_input_reflections (user_id, week, skill, response)
  values (v_owner, 2, 'reading', 'The last saved thought.')
  on conflict (user_id, week, skill) do update set response = excluded.response;
  select count(*) into v_count from public.week_input_reflections
   where user_id = v_owner and week = 2 and skill = 'reading';
  if v_count <> 1 then raise exception 'A learner/week/skill reflection must be a single upserted row'; end if;

  -- Schema and deletion contracts are part of the migration, not optional app checks.
  if not ((public.verify_delete_my_learning_data_coverage()->>'covered')::boolean) then
    raise exception 'Delete-my-data coverage: %', public.verify_delete_my_learning_data_coverage();
  end if;
  v_result := public.verify_app_schema();
  if v_result->>'covered' <> 'true' then raise exception 'Schema guard is not covered: %', v_result; end if;
  select pg_get_functiondef('public.delete_my_learning_data()'::regprocedure) into v_definition;
  if position('public.week_input_reflections' in v_definition) = 0 then
    raise exception 'Delete my data does not clear week_input_reflections';
  end if;

  if has_table_privilege('anon', 'public.week_input_reflections', 'SELECT')
     or has_table_privilege('anon', 'public.week_input_reflections', 'INSERT')
     or has_table_privilege('anon', 'public.week_input_reflections', 'UPDATE')
     or has_table_privilege('anon', 'public.week_input_reflections', 'DELETE') then
    raise exception 'Anon must have no reflection table privileges';
  end if;
  if exists (
    select 1 from pg_policies where schemaname = 'public'
      and tablename = 'week_input_reflections' and roles @> array['anon']::name[]
  ) then raise exception 'Anon must have no reflection RLS policy'; end if;
end $$;

-- RLS behaves as it does through PostgREST: the learner sees and writes only
-- their own rows, and staff do not receive a separate read policy.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('test.reflection_owner'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
declare n integer;
begin
  select count(*) into n from public.week_input_reflections;
  if n <> 1 then raise exception 'The owner should see exactly one reflection, saw %', n; end if;

  -- The auth.uid() default and INSERT WITH CHECK work together. The body does
  -- not submit user_id; the database derives it from the signed-in identity.
  insert into public.week_input_reflections (week, skill, response)
  values (2, 'listening', 'The speaker sounded unsure.');
  select count(*) into n from public.week_input_reflections;
  if n <> 2 then raise exception 'The owner should be able to save their second skill reflection'; end if;

  begin
    insert into public.week_input_reflections (user_id, week, skill, response)
    values (current_setting('test.reflection_other')::uuid, 2, 'reading', 'foreign');
    raise exception 'An owner must not insert another learner reflection';
  exception when insufficient_privilege then null;
  end;

  insert into public.week_input_reflections (week, skill, response)
  values (2, 'reading', 'Final response from this device.')
  on conflict (user_id, week, skill) do update set response = excluded.response;
  select count(*) into n from public.week_input_reflections where week = 2 and skill = 'reading';
  if n <> 1 then raise exception 'The owner upsert must preserve one row'; end if;

  begin
    update public.week_input_reflections set user_id = current_setting('test.reflection_other')::uuid
     where week = 2 and skill = 'reading';
    raise exception 'An owner must not transfer a reflection to another learner';
  exception when insufficient_privilege then null;
  end;

  delete from public.week_input_reflections where week = 2 and skill = 'listening';
  select count(*) into n from public.week_input_reflections;
  if n <> 1 then raise exception 'The owner must be able to clear their reflection'; end if;
end $$;
reset role;

select set_config('request.jwt.claims', json_build_object('sub', current_setting('test.reflection_other'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
declare n integer;
begin
  select count(*) into n from public.week_input_reflections;
  if n <> 0 then raise exception 'Another learner must not read another learner reflection data'; end if;
end $$;
reset role;

select set_config('request.jwt.claims', json_build_object('sub', current_setting('test.reflection_teacher'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
declare n integer;
begin
  select count(*) into n from public.week_input_reflections;
  if n <> 0 then raise exception 'A teacher must not read owner-only reflections'; end if;
end $$;
reset role;

-- Back as database owner: Delete my data removes the owner's rows but leaves
-- the other learner untouched. Both writes and the deletion are rolled back.
do $$
declare
  v_owner uuid := current_setting('test.reflection_owner')::uuid;
  v_other uuid := current_setting('test.reflection_other')::uuid;
  v_result jsonb;
  v_count integer;
begin
  insert into public.week_input_reflections (user_id, week, skill, response)
  values (v_other, 2, 'reading', 'other learner keeps this');
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  v_result := public.delete_my_learning_data();
  if v_result->>'deleted' <> 'true' then raise exception 'Delete my data failed: %', v_result; end if;
  select count(*) into v_count from public.week_input_reflections where user_id = v_owner;
  if v_count <> 0 then raise exception 'Delete my data left % owner reflections', v_count; end if;
  select count(*) into v_count from public.week_input_reflections where user_id = v_other;
  if v_count <> 1 then raise exception 'Deleting the owner must leave the other learner reflection intact'; end if;
  if not ((public.verify_delete_my_learning_data_coverage()->>'covered')::boolean) then
    raise exception 'Deletion coverage failed after Delete my data';
  end if;
end $$;

rollback;
