-- Read-only, and it shows no learner data: only rules, functions and one course text.
-- Run it before 0112, save the result (it holds the live functions), and run it
-- again afterwards.
-- Before: 13 rows, all "old: 0112 will change it". After: 13 rows, all "already new".
-- "body differs" is no blocker: 0112 keeps the live body and changes only the
-- limit. Send the result for a look before you apply 0112.
-- "DIFFERENT", "MISSING" or "ANOTHER 1-4 LIMIT" means: stop and ask.
with limits(name) as (values
  ('week_grammar_attempts'), ('week_vocabulary_attempts'), ('week_input_answers'),
  ('week_skill_completions'), ('week_sentence_practice'), ('week_speaking_attempts'),
  ('week_speaking_flows'), ('week_speaking_takes'), ('week_speaking_checks')
), functions(name, old_body, old_limit, new_limit) as (values
  ('claim_week_sentence_check', '7d36d6598f2a585822e51780b94e1576', 'between 1 and 4', 'between 1 and 32'),
  ('reserve_week_speaking_take', 'fd839e0f93bfe6b14d275dc2336a75fd', 'between 1 and 4', 'between 1 and 32'),
  ('guard_week_speaking_storage_object', '6a46d2de0d587128118ffff1bf8644a1', '/[1-4]/', '/([1-9]|[12][0-9]|3[0-2])/')
), checks as (
  select conrelid, conname, pg_get_constraintdef(oid) as rule from pg_constraint
  where contype = 'c' and connamespace = 'public'::regnamespace
), bodies as (
  select oid, proname, prosrc, prosecdef, proconfig::text as config, proacl::text as grants
  from pg_proc where pronamespace = 'public'::regnamespace and prokind = 'f'
)
select 1 as part, 'table' as kind, l.name,
  case when c.rule = 'CHECK (((week_number >= 1) AND (week_number <= 4)))' then 'old: 0112 will change it'
       when c.rule = 'CHECK (((week_number >= 1) AND (week_number <= 32)))' then 'already new'
       when c.rule is null then 'MISSING' else 'DIFFERENT' end as result,
  c.rule as live_value
from limits l left join checks c on c.conrelid = to_regclass('public.' || l.name) and c.conname = l.name || '_week_number_check'
union all
select 2, 'function', f.name,
  case when b.oid is null then 'MISSING'
       when not b.prosecdef or b.config is distinct from '{"search_path=pg_catalog, public, pg_temp"}' then 'DIFFERENT'
       when position(f.new_limit in b.prosrc) > 0 then
         case when md5(replace(b.prosrc, f.new_limit, f.old_limit)) = f.old_body then 'already new' else 'already new (body differs)' end
       when position(f.old_limit in b.prosrc) > 0 then
         case when md5(b.prosrc) = f.old_body then 'old: 0112 will change it' else 'old: 0112 will change it (body differs)' end
       else 'DIFFERENT' end,
  pg_get_functiondef(b.oid) || E'\n-- grants: ' || coalesce(b.grants, 'default')
from functions f left join bodies b on b.proname = f.name
union all
select 3, 'can-do', 'Week 5',
  case cefr->>'canDo'
    when 'say how sure I am about what is happening or has happened, and report what others said' then 'old: 0112 will change it'
    when 'say how sure I am about what is happening, and report what others said' then 'already new'
    else 'DIFFERENT' end,
  cefr->>'canDo'
from public.syllabus_weeks where week_number = 5
union all
select 4, 'table', c.conrelid::regclass::text, 'ANOTHER 1-4 LIMIT', c.rule
from checks c where c.rule ~ 'week[a-z_]* <= 4\M' and c.conrelid::regclass::text not in (select name from limits)
union all
select 4, 'function', b.proname, 'ANOTHER 1-4 LIMIT', pg_get_functiondef(b.oid)
from bodies b where (b.prosrc ~ 'week[a-z_]* (not )?between 1 and 4\M' or b.prosrc like '%/[1-4]/%')
  and b.proname not in (select name from functions)
order by part, name;
