-- 0114: from Week 5, the Labs and the week page each have their own Part 3
-- ("Discuss and decide") conversation.
--
-- Plan: docs/plans/week-5-plan.md, section 8 C, PR 10.
-- Rollout and undo: docs/rollouts/part3-conversation-source-0114.md.
--
-- In Weeks 1-4 both places have the same topic, so they share one conversation
-- and one limit of 12 turns. That stays exactly as it is. From Week 5 the two
-- topics are different, and each place gets its own turn numbers and its own
-- limit of 12 turns.
--
-- What this migration does:
--   1. adds one column, speaking_part3_turns.source: 'week', 'labs' or empty.
--      Every row that exists stays empty. Weeks 1-4 are always empty;
--   2. puts the source in the rule for unique turn numbers;
--   3. adds a second reserve_speaking_part3_turn() with a source, for Weeks 5-32.
--
-- It changes and deletes no row. The function without a source is not touched:
-- the old app calls it for every week, and the new app calls it for Weeks 1-4.
-- The recording path, the row rules, the deletion functions, the 12-month
-- clean-up and the Storage rules name a turn by its learner, its id or its path,
-- never by its number, so they work for both sources as they are.

-- ---------------------------------------------------------------------------
-- 1 and 2. The column and the unique rule. An empty source counts as one value,
--    so rows without a source keep the rule they have today. The new rule is
--    there before the old one goes.
-- ---------------------------------------------------------------------------
do $$
begin
  -- Wait at most five seconds for a busy table. Then stop: run the file again.
  perform set_config('lock_timeout', '5s', true);

  alter table public.speaking_part3_turns add column if not exists source text;
  alter table public.speaking_part3_turns drop constraint if exists speaking_part3_turns_source_check;
  alter table public.speaking_part3_turns add constraint speaking_part3_turns_source_check
    check (source is null or (source in ('week', 'labs') and week_number >= 5));

  create unique index if not exists speaking_part3_turns_conversation_turn_key
    on public.speaking_part3_turns (user_id, week_number, coalesce(source, ''), turn_index);
  alter table public.speaking_part3_turns
    drop constraint if exists speaking_part3_turns_user_id_week_number_turn_index_key;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Reserve a turn in one of the two conversations of a week from Week 5.
--    This is the 0110 function, with the search_path pinned by 0103 and the
--    same grants. Everything new is between the "0114 source" markers.
--    p_source has no default, so a call without it always means the old one.
-- ---------------------------------------------------------------------------
create or replace function public.reserve_speaking_part3_turn(
  p_user_id uuid, p_week_number smallint, p_turn_id uuid, p_extension text, p_source text
) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  v_index smallint;
  v_path text;
  -- >>> 0110 recording retention
  v_recent integer;
  -- <<< 0110 recording retention
begin
  if p_user_id is null or p_turn_id is null or p_week_number is null
     or p_week_number not between 1 and 32
     or p_extension not in ('webm', 'ogg', 'm4a') then
    raise exception 'Invalid Part 3 recording request' using errcode = 'P0001';
  end if;
  -- >>> 0114 source
  -- Weeks 1-4 have one shared conversation: they use the function without a source.
  if p_week_number < 5 or p_source is null or p_source not in ('week', 'labs') then
    raise exception 'Invalid Part 3 conversation' using errcode = 'P0001';
  end if;
  -- <<< 0114 source
  p_turn_id := lower(p_turn_id::text)::uuid;
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));
  -- A reservation left open by a lost response expires; its object write was
  -- already rejected by the Storage fence once a deletion lock exists.
  update public.speaking_part3_turns
     set status = 'failed', finished_at = now()
   where user_id = p_user_id and status = 'uploading' and created_at < now() - interval '30 minutes';
  if exists (select 1 from public.week_speaking_deletion_locks where user_id = p_user_id and expires_at > now()) then
    raise exception 'Data deletion is in progress' using errcode = 'P0001';
  end if;
  -- >>> 0110 recording retention
  -- Old turns are kept now, so the number and the limit are two questions.
  -- Number: one more than the highest ever used for this week.
  -- Limit: every turn of the last 12 months counts, failed ones too.
  select coalesce(max(turn_index), 0) + 1,
         count(*) filter (where created_at >= now() - interval '12 months')
    into v_index, v_recent
    from public.speaking_part3_turns
   where user_id = p_user_id and week_number = p_week_number
     -- >>> 0114 source
     -- Both are asked about this conversation only.
     and source = p_source
     -- <<< 0114 source
     ;
  if v_recent >= 12 then
  -- <<< 0110 recording retention
    raise exception 'Part 3 discussion limit reached for this week' using errcode = 'P0001';
  end if;
  v_path := lower(p_user_id::text) || '/part3/' || p_week_number::text || '/' || p_turn_id::text || '.' || p_extension;
  insert into public.speaking_part3_turns (id, user_id, week_number, turn_index, recording_path, extension
    -- >>> 0114 source
    , source
    -- <<< 0114 source
    )
    values (p_turn_id, p_user_id, p_week_number, v_index, v_path, p_extension
    -- >>> 0114 source
    , p_source
    -- <<< 0114 source
    );
  return jsonb_build_object('turnId', p_turn_id, 'weekNumber', p_week_number, 'turnIndex', v_index, 'path', v_path,
    -- >>> 0110 recording retention
    'turnsUsed', v_recent + 1
    -- <<< 0110 recording retention
  );
end $$;

revoke all on function public.reserve_speaking_part3_turn(uuid, smallint, uuid, text, text) from public, anon, authenticated;
grant execute on function public.reserve_speaking_part3_turn(uuid, smallint, uuid, text, text) to service_role;

-- ---------------------------------------------------------------------------
-- Postconditions: stop, and change nothing, unless all of this holds.
-- ---------------------------------------------------------------------------
do $$
declare
  v_name text;
  v_rules text[];
begin
  -- Both functions: the 0103 search_path, and the server role only.
  foreach v_name in array array[
    'public.reserve_speaking_part3_turn(uuid,smallint,uuid,text)',
    'public.reserve_speaking_part3_turn(uuid,smallint,uuid,text,text)'
  ] loop
    if not exists (select 1 from pg_proc p where p.oid = v_name::regprocedure and p.prosecdef and p.pronargdefaults = 0
        and p.proconfig is not distinct from array['search_path=pg_catalog, public, pg_temp']) then
      raise exception '0114: % does not have the search_path pinned by 0103', v_name;
    end if;
    if not has_function_privilege('service_role', v_name, 'execute')
       or has_function_privilege('anon', v_name, 'execute')
       or has_function_privilege('authenticated', v_name, 'execute')
       or exists (select 1 from pg_proc p, aclexplode(p.proacl) g
                   where p.oid = v_name::regprocedure and g.grantee = 0) then
      raise exception '0114: % must be executable by service_role only', v_name;
    end if;
  end loop;

  -- Exactly one rule for turn numbers, and it has the source in it.
  select array_agg(c.relname::text order by c.relname) into v_rules
    from pg_index i join pg_class c on c.oid = i.indexrelid
   where i.indrelid = 'public.speaking_part3_turns'::regclass and i.indisunique and not i.indisprimary and i.indisvalid;
  if v_rules is distinct from array['speaking_part3_turns_conversation_turn_key'] then
    raise exception '0114: the unique rules are %', v_rules;
  end if;

  -- Learners still only read their turns, in the new column too.
  if has_any_column_privilege('authenticated', 'public.speaking_part3_turns', 'INSERT, UPDATE')
     or has_table_privilege('authenticated', 'public.speaking_part3_turns', 'DELETE')
     or not has_column_privilege('authenticated', 'public.speaking_part3_turns', 'source', 'SELECT')
     or has_any_column_privilege('anon', 'public.speaking_part3_turns', 'SELECT, INSERT, UPDATE') then
    raise exception '0114: the permissions of speaking_part3_turns are not what they were';
  end if;
  if not (public.verify_delete_my_learning_data_coverage()->>'covered')::boolean then
    raise exception '0114: deletion coverage guard failed: %', public.verify_delete_my_learning_data_coverage();
  end if;
  if not (public.verify_app_schema()->>'covered')::boolean then
    raise exception '0114: schema guard failed: %', public.verify_app_schema();
  end if;
end $$;

notify pgrst, 'reload schema';
