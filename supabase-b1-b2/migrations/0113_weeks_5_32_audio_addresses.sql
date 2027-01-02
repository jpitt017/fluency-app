-- 0113: one empty row for each of Weeks 5-32 in syllabus_week_details, as a
-- place for the addresses of the talk and the three pieces to repeat.
--
-- Plan: docs/plans/week-5-plan.md, section 8 B, PR 4.
-- Rollout and undo: docs/rollouts/weeks-5-32-audio-addresses-0113.md.
--
-- The rows hold no course text and no address. Everyone can read them through
-- syllabus_week_details_safe, so speaking-release writes the three sentences of
-- a week from its course file, together with the addresses, and speaking-revoke
-- takes both out again.
--
-- It opens no week and releases no audio. It changes no row that exists, and it
-- names no permission, policy, function or deletion rule.
--
-- A row that is already there is never changed. If it is this row, with or
-- without released sentences and addresses, it is skipped, so the file is safe
-- to run twice. Any other row stops the whole file with a message.
do $$
declare
  v_empty constant jsonb := '{"speaking": {"shadowingChunks": [{}, {}, {}]}}';
  v_other text;
begin
  -- Wait at most five seconds for a busy row. Then stop: run the file again.
  perform set_config('lock_timeout', '5s', true);

  insert into public.syllabus_week_details (week_number, payload)
  select week, v_empty from generate_series(5, 32) as week
  on conflict (week_number) do nothing;

  select string_agg(week_number::text, ', ' order by week_number) into v_other
    from public.syllabus_week_details
   where week_number between 5 and 32
     and payload #- '{speaking,audioUrl}'
                 #- '{speaking,shadowingChunks,0,chunk}' #- '{speaking,shadowingChunks,0,audioUrl}'
                 #- '{speaking,shadowingChunks,1,chunk}' #- '{speaking,shadowingChunks,1,audioUrl}'
                 #- '{speaking,shadowingChunks,2,chunk}' #- '{speaking,shadowingChunks,2,audioUrl}'
         is distinct from v_empty;
  if v_other is not null then
    raise exception '0113 changed nothing: syllabus_week_details already has another row for week(s) %', v_other;
  end if;
end $$;
