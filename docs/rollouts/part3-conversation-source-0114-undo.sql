-- NOT a migration. The undo text for 0114, kept here for review only.
-- To use it, copy it into a new numbered migration, with the owner's approval,
-- and apply that with the "Apply reviewed migration" workflow.
--
-- READ THIS FIRST. It works only while no turn has a source: that is, before
-- anyone talks in Week 5 or later with the new app. After that it stops and
-- changes nothing, because without the source the two conversations of a week
-- would be mixed again. If only the app is the problem, redeploy the previous
-- app instead: it works with 0114.
--
-- It changes and deletes no row. tests/database/part3-conversation-source-0114.mjs
-- rehearses it.
do $$
declare
  v_weeks text;
begin
  perform set_config('lock_timeout', '5s', true);
  -- No new turn between the check and the change.
  lock table public.speaking_part3_turns in access exclusive mode;
  if exists (select 1 from information_schema.columns where table_schema = 'public'
      and table_name = 'speaking_part3_turns' and column_name = 'source') then
    select string_agg(distinct week_number::text, ', ') into v_weeks
      from public.speaking_part3_turns where source is not null;
    if v_weeks is not null then
      raise exception 'Undo 0114 changed nothing: turns with a source are saved for week(s) %', v_weeks;
    end if;
  end if;

  if not exists (select 1 from pg_constraint where conrelid = 'public.speaking_part3_turns'::regclass
      and conname = 'speaking_part3_turns_user_id_week_number_turn_index_key') then
    alter table public.speaking_part3_turns
      add constraint speaking_part3_turns_user_id_week_number_turn_index_key unique (user_id, week_number, turn_index);
  end if;
  drop index if exists public.speaking_part3_turns_conversation_turn_key;
  alter table public.speaking_part3_turns drop constraint if exists speaking_part3_turns_source_check;
  alter table public.speaking_part3_turns drop column if exists source;
  drop function if exists public.reserve_speaking_part3_turn(uuid, smallint, uuid, text, text);
end $$;

notify pgrst, 'reload schema';
