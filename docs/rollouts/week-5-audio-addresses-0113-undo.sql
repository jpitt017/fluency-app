-- NOT a migration. The undo text for 0113, kept here for review only.
-- To use it, copy it into a new numbered migration, with the owner's approval,
-- and apply that with the "Apply reviewed migration" workflow.
--
-- READ THIS FIRST. It deletes the Week 5 row only while the row is exactly the
-- one that 0113 added. If audio addresses are saved in it, or anything else is
-- different, it stops and changes nothing: run speaking-revoke for Week 5
-- first, so that no public file is left behind.
--
-- No Week 5 row: it does nothing. tests/database/week-5-audio-addresses-0113.mjs
-- rehearses it.
do $$
declare
  v_added constant jsonb := '{"speaking": {"shadowingChunks": [
    {"chunk": "It can''t be from a friend."},
    {"chunk": "My brother told me that it was probably a scam."},
    {"chunk": "It turned out to be a very kind message."}
  ]}}';
begin
  perform set_config('lock_timeout', '5s', true);

  delete from public.syllabus_week_details where week_number = 5 and payload = v_added;

  if exists (select 1 from public.syllabus_week_details where week_number = 5) then
    raise exception 'Undo 0113 changed nothing: the Week 5 row has audio addresses or other content';
  end if;
end $$;
