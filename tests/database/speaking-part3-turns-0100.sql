-- Fresh local Supabase/replay database only; all synthetic fixtures roll back.
-- 0100: the spoken Part 3 reservation table, its RPCs, RLS, the patched
-- Storage fence, and deletion coverage. This exercises PostgreSQL RLS and
-- Storage metadata, not the Storage service.
\set ON_ERROR_STOP on
begin;
do $$
declare
  owner uuid := gen_random_uuid(); other uuid := gen_random_uuid(); staff uuid := gen_random_uuid();
  turn1 uuid := gen_random_uuid(); turn2 uuid := gen_random_uuid(); seq_turn uuid;
  p uuid; p_path text; q uuid; q_path text; owner_path text; i int; denied boolean;
  deletion_lock uuid := gen_random_uuid(); owner_gen uuid; other_gen uuid; result jsonb;
begin
  insert into auth.users(id, email, raw_user_meta_data, raw_app_meta_data, aud, role) values
    (owner, 'part3-owner@example.test', '{}', '{}', 'authenticated', 'authenticated'),
    (other, 'part3-other@example.test', '{}', '{}', 'authenticated', 'authenticated'),
    (staff, 'part3-staff@example.test', '{}', '{}', 'authenticated', 'authenticated');
  update public.profiles set role = 'teacher' where id = staff;

  -- The reserve RPC builds the one canonical owner-prefixed key and sequences
  -- turns per week. A database-allocated UUIDv8 key works like any other.
  seq_turn := public.allocate_recording_key();
  if seq_turn::text !~ '^f[0-9a-f]{7}-[0-9a-f]{4}-8[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$' then
    raise exception 'allocate_recording_key did not issue a UUIDv8 key';
  end if;
  owner_path := public.reserve_speaking_part3_turn(owner, 7::smallint, seq_turn, 'webm')->>'path';
  if owner_path is null or owner_path <> owner::text || '/part3/7/' || seq_turn::text || '.webm' then
    raise exception 'Part 3 reservation key is not the canonical owner-prefixed shape: %', owner_path;
  end if;
  if (select turn_index from public.speaking_part3_turns where id = seq_turn) <> 1 then
    raise exception 'first Part 3 turn is not index 1';
  end if;
  p_path := public.reserve_speaking_part3_turn(owner, 7::smallint, turn1, 'm4a')->>'path';
  if (select turn_index from public.speaking_part3_turns where id = turn1) <> 2 then
    raise exception 'second Part 3 turn is not index 2';
  end if;

  -- Invalid requests are rejected.
  denied := false;
  begin perform public.reserve_speaking_part3_turn(owner, 33::smallint, gen_random_uuid(), 'webm');
  exception when raise_exception then denied := true; end;
  if not denied then raise exception 'A week outside 1-32 was accepted'; end if;
  denied := false;
  begin perform public.reserve_speaking_part3_turn(owner, 7::smallint, gen_random_uuid(), 'wav');
  exception when raise_exception then denied := true; end;
  if not denied then raise exception 'An unsupported extension was accepted'; end if;
  denied := false;
  begin insert into public.speaking_part3_turns(id,user_id,week_number,turn_index,recording_path,extension)
    values (gen_random_uuid(), owner, 7, 50, owner::text || '/not-part3.webm', 'webm');
  exception when check_violation then denied := true; end;
  if not denied then raise exception 'A non-canonical recording_path was accepted'; end if;

  -- Finish stores the transcript/reply once; only the owner's uploading row.
  if not public.finish_speaking_part3_upload(owner, turn1, true, 'I think option one.', 'Why not option two?') then
    raise exception 'Finishing an uploading Part 3 turn failed';
  end if;
  if (select status from public.speaking_part3_turns where id = turn1) <> 'ready'
     or (select transcript from public.speaking_part3_turns where id = turn1) <> 'I think option one.'
     or (select reply from public.speaking_part3_turns where id = turn1) <> 'Why not option two?' then
    raise exception 'A finished Part 3 turn did not store its transcript and reply';
  end if;
  if public.finish_speaking_part3_upload(owner, turn1, true, 'again', 'again') then
    raise exception 'A ready turn was finalised twice';
  end if;
  if public.finish_speaking_part3_upload(other, seq_turn, true) then
    raise exception 'Another learner finalised the owner turn';
  end if;
  if not public.finish_speaking_part3_upload(owner, turn2, false) then
    raise exception 'Closing a failed upload returned false';
  end if;
  if (select status from public.speaking_part3_turns where id = turn2) <> 'failed' then
    raise exception 'A failed upload was not marked failed';
  end if;

  -- Twelve turns per week is the cap (two are already reserved above), and
  -- another week is still available.
  for i in 1..10 loop
    perform public.reserve_speaking_part3_turn(owner, 7::smallint, gen_random_uuid(), 'ogg');
  end loop;
  denied := false;
  begin perform public.reserve_speaking_part3_turn(owner, 7::smallint, gen_random_uuid(), 'webm');
  exception when raise_exception then denied := true; end;
  if not denied then raise exception 'The 13th Part 3 turn of a week was accepted'; end if;
  perform public.reserve_speaking_part3_turn(owner, 8::smallint, gen_random_uuid(), 'webm');

  -- A reservation left open for over 30 minutes is recovered as failed.
  update public.speaking_part3_turns set created_at = now() - interval '31 minutes' where id = seq_turn;
  perform public.reserve_speaking_part3_turn(owner, 9::smallint, gen_random_uuid(), 'webm');
  if (select status from public.speaking_part3_turns where id = seq_turn) <> 'failed' then
    raise exception 'A stale Part 3 reservation was not recovered';
  end if;

  -- A pending data deletion blocks new reservations.
  if not public.begin_week_speaking_deletion(owner, deletion_lock) then
    raise exception 'Could not begin the deletion lock fixture';
  end if;
  denied := false;
  begin perform public.reserve_speaking_part3_turn(owner, 10::smallint, gen_random_uuid(), 'webm');
  exception when raise_exception then denied := true; end;
  if not denied then raise exception 'A Part 3 reservation was accepted during data deletion'; end if;
  perform public.end_week_speaking_deletion(owner, deletion_lock);

  -- The live Storage fence (0081, patched by 0100) must accept a fresh Part 3
  -- reservation after a completed deletion, and reject everything else.
  update public.profiles set data_deletion_generation = gen_random_uuid(), data_deletion_completed_at = now() where id = owner;
  select data_deletion_generation into owner_gen from public.profiles where id = owner;
  update public.profiles set data_deletion_generation = gen_random_uuid() where id = other;
  select data_deletion_generation into other_gen from public.profiles where id = other;
  update public.data_deletion_safety_config set enforce_legacy_fence = true where singleton;
  perform set_config('request.jwt.claim.role', 'service_role', true);
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('request.method', 'POST', true);
  perform set_config('request.headers', jsonb_build_object(
    'x-fluency-data-owner', owner, 'x-fluency-data-generation', owner_gen)::text, true);

  perform set_config('request.path', '/object/speaking-recordings/synthetic', true);
  denied := false;
  begin insert into storage.objects(bucket_id, name, user_metadata) values
    ('speaking-recordings', owner::text || '/part3/11/' || gen_random_uuid()::text || '.webm',
     jsonb_build_object('data_deletion_generation', owner_gen, 'data_deletion_client', 'v1'));
  exception when raise_exception then denied := true; end;
  if not denied then raise exception 'An unreserved Part 3 upload was accepted after deletion'; end if;

  p := gen_random_uuid();
  p_path := public.reserve_speaking_part3_turn(owner, 11::smallint, p, 'webm')->>'path';
  insert into storage.objects(bucket_id, name, user_metadata) values
    ('speaking-recordings', p_path,
     jsonb_build_object('data_deletion_generation', owner_gen, 'data_deletion_client', 'v1'));
  perform public.finish_speaking_part3_upload(owner, p, true, 'Option three, surely.', 'Tell me why.');

  -- A finished (ready, not uploading) reservation no longer authorises a write.
  denied := false;
  begin insert into storage.objects(bucket_id, name, user_metadata) values
    ('speaking-recordings', p_path,
     jsonb_build_object('data_deletion_generation', owner_gen, 'data_deletion_client', 'v1'));
  exception when raise_exception then denied := true; end;
  if not denied then raise exception 'A ready (non-uploading) Part 3 reservation still authorised its upload'; end if;

  -- A learner-role request can never write Storage, even with a live
  -- uploading reservation and the right headers.
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claims', jsonb_build_object('role','authenticated','sub',owner)::text, true);
  perform set_config('request.jwt.claim.sub', owner::text, true);
  q := gen_random_uuid();
  q_path := public.reserve_speaking_part3_turn(owner, 13::smallint, q, 'webm')->>'path';
  denied := false;
  begin insert into storage.objects(bucket_id, name, user_metadata) values
    ('speaking-recordings', q_path,
     jsonb_build_object('data_deletion_generation', owner_gen, 'data_deletion_client', 'v1'));
  exception when raise_exception or insufficient_privilege then denied := true; end;
  if not denied then raise exception 'A learner-role request was authorised to write a reserved Part 3 object'; end if;
  perform set_config('request.jwt.claim.role', 'service_role', true);
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);

  -- An expired reservation no longer authorises the object.
  update public.speaking_part3_turns set created_at = now() - interval '31 minutes' where id = p;
  denied := false;
  begin insert into storage.objects(bucket_id, name, user_metadata) values
    ('speaking-recordings', p_path,
     jsonb_build_object('data_deletion_generation', owner_gen, 'data_deletion_client', 'v1'));
  exception when raise_exception then denied := true; end;
  if not denied then raise exception 'An expired Part 3 reservation still authorised its upload'; end if;

  -- The enabled legacy fence requires a reservation for every learner, even
  -- without a deletion marker.
  perform set_config('request.headers', jsonb_build_object(
    'x-fluency-data-owner', other, 'x-fluency-data-generation', other_gen)::text, true);
  denied := false;
  begin insert into storage.objects(bucket_id, name, user_metadata) values
    ('speaking-recordings', other::text || '/part3/5/' || gen_random_uuid()::text || '.webm',
     jsonb_build_object('data_deletion_generation', other_gen, 'data_deletion_client', 'v1'));
  exception when raise_exception then denied := true; end;
  if not denied then raise exception 'The legacy fence accepted an unreserved Part 3 upload'; end if;
  p := gen_random_uuid();
  p_path := public.reserve_speaking_part3_turn(other, 5::smallint, p, 'webm')->>'path';
  insert into storage.objects(bucket_id, name, user_metadata) values
    ('speaking-recordings', p_path,
     jsonb_build_object('data_deletion_generation', other_gen, 'data_deletion_client', 'v1'));
  perform public.finish_speaking_part3_upload(other, p, true, 'We should pick two.', 'What do you think?');

  perform set_config('request.jwt.claim.role', '', true);
  perform set_config('request.jwt.claims', '{}', true);
  perform set_config('request.method', '', true);
  perform set_config('request.path', '', true);
  perform set_config('request.headers', '', true);
  update public.data_deletion_safety_config set enforce_legacy_fence = false where singleton;

  perform set_config('test.part3_owner', owner::text, true);
  perform set_config('test.part3_other', other::text, true);
  perform set_config('test.part3_staff', staff::text, true);
  perform set_config('test.part3_turn1', turn1::text, true);
  perform set_config('test.part3_owner_path', owner_path, true);
  perform set_config('test.part3_other_path', p_path, true);
  perform set_config('test.part3_owner_gen', owner_gen::text, true);
end $$;

-- RLS: the owner reads only their own turns; staff read them; nobody else does.
select set_config('request.jwt.claim.sub', current_setting('test.part3_owner'), true);
set local role authenticated;
do $$
declare denied boolean; forged uuid;
begin
  if (select count(*) from public.speaking_part3_turns where id = current_setting('test.part3_turn1')::uuid) <> 1
     or (select count(*) from public.speaking_part3_turns where user_id = current_setting('test.part3_other')::uuid) <> 0 then
    raise exception 'Part 3 owner/foreign RLS isolation failed';
  end if;
  if has_function_privilege('authenticated', 'public.reserve_speaking_part3_turn(uuid,smallint,uuid,text)', 'execute')
     or has_function_privilege('authenticated', 'public.finish_speaking_part3_upload(uuid,uuid,boolean,text,text)', 'execute') then
    raise exception 'A learner can call the service-only Part 3 RPCs';
  end if;
  -- Authenticated learners are SELECT-only: the Storage fence trusts
  -- 'uploading' reservation rows, so learners must never be able to write
  -- them directly (that would bypass the reserve RPC's turn cap and the
  -- deletion lock).
  if not has_table_privilege('authenticated', 'public.speaking_part3_turns', 'select')
     or has_table_privilege('authenticated', 'public.speaking_part3_turns', 'insert')
     or has_table_privilege('authenticated', 'public.speaking_part3_turns', 'update')
     or has_table_privilege('authenticated', 'public.speaking_part3_turns', 'delete') then
    raise exception 'Authenticated must have SELECT-only privilege on speaking_part3_turns';
  end if;
  -- A learner cannot create a reservation row themselves…
  denied := false;
  forged := gen_random_uuid();
  begin
    insert into public.speaking_part3_turns(id,user_id,week_number,turn_index,recording_path,extension)
      values (forged, current_setting('test.part3_owner')::uuid, 12, 1,
              current_setting('test.part3_owner')::text || '/part3/12/' || forged::text || '.webm', 'webm');
  exception when insufficient_privilege then denied := true; end;
  if not denied then raise exception 'A learner inserted a Part 3 reservation row directly'; end if;
  -- …nor flip an existing row (e.g. uploading -> ready) or delete it.
  denied := false;
  begin
    update public.speaking_part3_turns set status = 'failed' where id = current_setting('test.part3_turn1')::uuid;
  exception when insufficient_privilege then denied := true; end;
  if not denied then raise exception 'A learner updated a Part 3 row directly'; end if;
  denied := false;
  begin
    delete from public.speaking_part3_turns where id = current_setting('test.part3_turn1')::uuid;
  exception when insufficient_privilege then denied := true; end;
  if not denied then raise exception 'A learner deleted a Part 3 row directly'; end if;
  if (select status from public.speaking_part3_turns where id = current_setting('test.part3_turn1')::uuid) <> 'ready' then
    raise exception 'The denied learner writes changed the row';
  end if;
end $$;
reset role;

select set_config('request.jwt.claim.sub', current_setting('test.part3_staff'), true);
set local role authenticated;
do $$
begin
  if (select count(*) from public.speaking_part3_turns where user_id = current_setting('test.part3_owner')::uuid) = 0 then
    raise exception 'Staff cannot read Part 3 turns';
  end if;
end $$;
reset role;

select set_config('request.jwt.claim.sub', '', true);
set local role anon;
do $$
declare denied boolean := false;
begin
  if has_table_privilege('anon', 'public.speaking_part3_turns', 'select') then
    raise exception 'Anonymous access was granted on Part 3 turns';
  end if;
  begin perform (select count(*) from public.speaking_part3_turns);
  exception when insufficient_privilege then denied := true; end;
  if not denied then raise exception 'Anonymous access exposed a Part 3 turn'; end if;
end $$;
reset role;

-- Deletion coverage: the new table is in the census, and Delete my data clears
-- the rows and hands their objects to the worker.
do $$
declare
  result jsonb; paths text[]; owner uuid := current_setting('test.part3_owner')::uuid;
begin
  if not (public.verify_delete_my_learning_data_coverage()->>'covered')::boolean then
    raise exception 'Deletion coverage does not include speaking_part3_turns: %', public.verify_delete_my_learning_data_coverage();
  end if;
  if position('public.speaking_part3_turns' in pg_get_functiondef('public.delete_my_learning_data()'::regprocedure)) = 0 then
    raise exception 'delete_my_learning_data has no Part 3 branch';
  end if;
  perform set_config('request.jwt.claim.sub', owner::text, true);
  perform set_config('request.headers', jsonb_build_object(
    'x-fluency-data-owner', owner, 'x-fluency-data-generation', current_setting('test.part3_owner_gen'))::text, true);
  -- Pilot membership is an entitlement, not learning data: the roster row must
  -- survive Delete my data (the coverage census excludes pilot_learners).
  insert into public.pilot_learners(user_id, assigned_by) values (owner, owner);
  result := public.delete_my_learning_data();
  if result->>'deleted' <> 'true' then raise exception 'Deletion failed'; end if;
  if exists (select 1 from public.speaking_part3_turns where user_id = owner) then
    raise exception 'Delete my data left Part 3 turns behind';
  end if;
  if not exists (select 1 from public.pilot_learners where user_id = owner) then
    raise exception 'Delete my data cleared pilot membership; pilot_learners is an entitlement and must survive';
  end if;
  select coalesce(array_agg(x), '{}'::text[]) into paths
    from jsonb_array_elements_text(result->'audio_paths') as t(x)
   where x = current_setting('test.part3_owner_path');
  if not (current_setting('test.part3_owner_path') = any(paths)) then
    raise exception 'The Part 3 recording path was not handed to the deletion worker: %', result->'audio_paths';
  end if;
end $$;

rollback;
