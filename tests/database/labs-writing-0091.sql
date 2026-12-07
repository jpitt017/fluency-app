-- 0091 in a fully replayed database (CI runs this after every migration).
-- Free Labs writing saves without a week or a task; other shapes still fail;
-- delete-my-data removes it; the retention job never deletes submitted work;
-- the deletion coverage guard still passes.
\set ON_ERROR_STOP on
begin;

do $$
declare
  u uuid := gen_random_uuid();
  labs_id uuid;
  rejected boolean := false;
  retention_def text;
  result jsonb;
begin
  insert into auth.users(id, email, raw_user_meta_data, raw_app_meta_data, aud, role)
    values (u, 'labs-0091@example.test', '{}', '{}', 'authenticated', 'authenticated');

  insert into public.writing_submissions(user_id, body, word_count, source, status, evaluated_at)
    values (u, 'A free Labs answer.', 4, 'labs', 'evaluated', now())
    returning id into labs_id;

  -- No week, no task, not Labs: still rejected by the target check.
  begin
    insert into public.writing_submissions(user_id, body, word_count, source, status)
      values (u, 'No target.', 2, 'placement', 'evaluated');
  exception when check_violation then rejected := true;
  end;
  if not rejected then raise exception 'a non-Labs row without a week or task was accepted'; end if;

  perform set_config('request.jwt.claim.sub', u::text, true);
  result := public.delete_my_learning_data();
  if result->>'deleted' <> 'true' then raise exception 'delete-my-data did not run: %', result; end if;
  if exists (select 1 from public.writing_submissions where id = labs_id) then
    raise exception 'delete-my-data left a free Labs answer behind';
  end if;

  retention_def := pg_get_functiondef('public.cleanup_expired_retention_data()'::regprocedure);
  if position('delete from public.writing_submissions' in lower(retention_def)) > 0 then
    raise exception 'the retention job deletes submitted writing';
  end if;

  if not (public.verify_delete_my_learning_data_coverage()->>'covered')::boolean then
    raise exception 'deletion coverage guard failed: %', public.verify_delete_my_learning_data_coverage();
  end if;
end $$;

rollback;
