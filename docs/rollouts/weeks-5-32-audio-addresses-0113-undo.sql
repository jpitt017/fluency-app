-- NOT a migration. The undo text for 0113, kept here for review only.
-- To use it, copy it into a new numbered migration, with the owner's approval,
-- and apply that with the "Apply reviewed migration" workflow.
--
-- READ THIS FIRST. It deletes the rows of Weeks 5-32 only while all of them are
-- empty, as 0113 added them. If one holds released sentences or addresses, or
-- anything else, it stops, names the week and changes nothing: run
-- speaking-revoke for that week first, so that no public file is left behind.
--
-- No rows: it does nothing. tests/database/weeks-5-32-audio-addresses-0113.mjs
-- rehearses it.
do $$
declare
  v_empty constant jsonb := '{"speaking": {"shadowingChunks": [{}, {}, {}]}}';
  v_other text;
begin
  perform set_config('lock_timeout', '5s', true);

  delete from public.syllabus_week_details where week_number between 5 and 32 and payload = v_empty;

  select string_agg(week_number::text, ', ' order by week_number) into v_other
    from public.syllabus_week_details where week_number between 5 and 32;
  if v_other is not null then
    raise exception 'Undo 0113 changed nothing: released audio or other content is saved for week(s) %', v_other;
  end if;
end $$;
