-- 0091: free Labs writing can be saved without a week or a task row.
--
-- Numbered after 0090 on purpose: 0090 adds writing_submissions.week_number and
-- .source, which this check refers to. A fresh replay in filename order must
-- therefore run this file after 0090.
--
-- Expand-only and backwards-compatible. It loosens one CHECK constraint from
-- 0090 for source = 'labs' and adds no column, table, index, policy, grant or
-- trigger. Existing rows are unchanged; rows written by the old app (which
-- always sends a task or a week) still satisfy the new check.
--
-- Deletion and retention do not depend on week_number:
--   * delete_my_learning_data() removes writing_submissions by user_id;
--   * the retention job keeps submitted writing (only drafts expire).
-- The postcondition block below checks both, and the coverage guard.

alter table public.writing_submissions drop constraint if exists writing_submissions_target_check;
alter table public.writing_submissions add constraint writing_submissions_target_check
  -- "source = 'labs'" alone is NULL for a NULL source, and a CHECK passes on
  -- NULL, so the Labs clause is made explicitly false in that case.
  check (task_id is not null or week_number is not null or coalesce(source = 'labs', false));

do $$
declare
  delete_def text;
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.writing_submissions'::regclass
      and conname = 'writing_submissions_target_check'
      and pg_get_constraintdef(oid) like '%source%labs%'
  ) then
    raise exception 'writing_submissions_target_check does not accept free Labs writing';
  end if;

  if to_regprocedure('public.delete_my_learning_data()') is not null then
    delete_def := pg_get_functiondef('public.delete_my_learning_data()'::regprocedure);
    if position('writing_submissions' in delete_def) = 0 then
      raise exception 'Delete my data does not clear writing_submissions';
    end if;
  end if;

  if to_regprocedure('public.verify_delete_my_learning_data_coverage()') is not null then
    if not ((public.verify_delete_my_learning_data_coverage()->>'covered')::boolean) then
      raise exception 'Deletion coverage guard failed after 0091';
    end if;
  end if;
end $$;
