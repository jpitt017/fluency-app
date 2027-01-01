-- 0113: one Week 5 row in syllabus_week_details, as a place for the addresses
-- of the talk and the three pieces to repeat.
--
-- Plan: docs/plans/week-5-plan.md, section 8 B, PR 4.
-- Rollout and undo: docs/rollouts/week-5-audio-addresses-0113.md.
--
-- speaking-release saves the addresses in this row and the app reads them from
-- it. The row holds only the three sentences to repeat: the app plays a clip
-- only beside the exact sentence that is saved with its address. Anyone can
-- read the row through syllabus_week_details_safe, so nothing else is in it.
--
-- It opens no week and releases no audio. It changes no other row, and it
-- names no permission, policy, function or deletion rule.
--
-- A Week 5 row that is already there is never changed. If it is this row, with
-- or without released addresses, the file does nothing, so it is safe to run
-- twice. Any other Week 5 row stops the file with a message.
do $$
declare
  v_new constant jsonb := '{"speaking": {"shadowingChunks": [
    {"chunk": "It can''t be from a friend."},
    {"chunk": "My brother told me that it was probably a scam."},
    {"chunk": "It turned out to be a very kind message."}
  ]}}';
  v_live jsonb;
begin
  -- Wait at most five seconds for a busy row. Then stop: run the file again.
  perform set_config('lock_timeout', '5s', true);

  insert into public.syllabus_week_details (week_number, payload)
  values (5, v_new)
  on conflict (week_number) do nothing;

  select payload into v_live from public.syllabus_week_details where week_number = 5;
  if v_live #- '{speaking,audioUrl}'
            #- '{speaking,shadowingChunks,0,audioUrl}'
            #- '{speaking,shadowingChunks,1,audioUrl}'
            #- '{speaking,shadowingChunks,2,audioUrl}' is distinct from v_new then
    raise exception '0113 changed nothing: syllabus_week_details already has another Week 5 row';
  end if;
end $$;
