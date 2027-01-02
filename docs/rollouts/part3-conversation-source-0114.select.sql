-- Read-only. It shows rules, functions, counts and one fingerprint: no learner
-- text, no name and no id. Run it before 0114, save the result, and run it again
-- afterwards.
-- Before: rows 1-4 say "old: 0114 will change it".
-- After:  rows 1-4 say "already new".
-- Rows 5-7 say "as expected" both times.
-- Row 8: the same count and fingerprint both times, if nobody recorded or
-- deleted a Part 3 turn in between.
-- Row 9: turns from Week 5 with no source. They stay in "My work", but neither
-- place shows them as its conversation.
-- "DIFFERENT" or "MISSING" means: stop and ask.
with facts as (
  select 'public.speaking_part3_turns'::regclass as tbl,
    to_regprocedure('public.reserve_speaking_part3_turn(uuid,smallint,uuid,text)') as old_fn,
    to_regprocedure('public.reserve_speaking_part3_turn(uuid,smallint,uuid,text,text)') as new_fn
), col as (
  select format_type(a.atttypid, a.atttypmod) || case when a.attnotnull then ' not null' else '' end
      || case when a.atthasdef then ' default' else '' end as value
  from facts join pg_attribute a on a.attrelid = tbl and a.attname = 'source' and not a.attisdropped
), source_rule as (
  select pg_get_constraintdef(c.oid) as value from facts join pg_constraint c on c.conrelid = tbl and c.conname = 'speaking_part3_turns_source_check'
), unique_rules as (
  select string_agg(pg_get_indexdef(i.indexrelid), ' + ' order by i.indexrelid::regclass::text) as value
  from facts join pg_index i on i.indrelid = tbl and i.indisunique and not i.indisprimary
), fns as (
  select p.oid, md5(p.prosrc) as body, p.prosecdef and p.proconfig = array['search_path=pg_catalog, public, pg_temp']
      and (select array_agg(g.grantee::regrole::text || ':' || g.privilege_type order by g.grantee::regrole::text) from aclexplode(p.proacl) g)
        = array['postgres:EXECUTE', 'service_role:EXECUTE'] as safe, p.proacl::text as grants
  from facts join pg_proc p on p.oid in (old_fn, new_fn)
), turns as (
  -- "source" is read this way so that the query also runs before 0114.
  select t.id, t.week_number, to_jsonb(t) ->> 'source' as source, md5((to_jsonb(t) - 'source')::text) as print
  from public.speaking_part3_turns t
)
select 1 as row, 'column source' as what,
  case coalesce((select value from col), '') when '' then 'old: 0114 will change it' when 'text' then 'already new' else 'DIFFERENT' end as result,
  (select value from col) as live_value
union all
select 2, 'rule for source', case (select value from source_rule)
    when 'CHECK (((source IS NULL) OR ((source = ANY (ARRAY[''week''::text, ''labs''::text])) AND (week_number >= 5))))' then 'already new'
    else case when (select value from source_rule) is null then 'old: 0114 will change it' else 'DIFFERENT' end end,
  (select value from source_rule)
union all
select 3, 'rule for unique turn numbers', case (select value from unique_rules)
    when 'CREATE UNIQUE INDEX speaking_part3_turns_user_id_week_number_turn_index_key ON public.speaking_part3_turns USING btree (user_id, week_number, turn_index)' then 'old: 0114 will change it'
    when 'CREATE UNIQUE INDEX speaking_part3_turns_conversation_turn_key ON public.speaking_part3_turns USING btree (user_id, week_number, COALESCE(source, ''''::text), turn_index)' then 'already new'
    else 'DIFFERENT' end,
  (select value from unique_rules)
union all
select 4, 'reserve a turn, with a source', case when new_fn is null then 'old: 0114 will change it'
    when f.body = 'd2674d6b532035d2683347ef654bbf63' and f.safe then 'already new' else 'DIFFERENT' end,
  f.body || ' ' || f.grants
from facts left join fns f on f.oid = new_fn
union all
select 5, 'reserve a turn, without a source', case when old_fn is null then 'MISSING'
    when f.body = '5dae7384b71a376bbfc42029dde2284d' and f.safe then 'as expected' else 'DIFFERENT' end,
  f.body || ' ' || f.grants
from facts left join fns f on f.oid = old_fn
union all
select 6, 'learners only read', case when has_table_privilege('authenticated', tbl, 'SELECT')
    and not has_any_column_privilege('authenticated', tbl, 'INSERT, UPDATE') and not has_table_privilege('authenticated', tbl, 'DELETE')
    and not has_any_column_privilege('anon', tbl, 'SELECT, INSERT, UPDATE') then 'as expected' else 'DIFFERENT' end,
  (select relacl::text from pg_class where oid = tbl)
from facts
union all
select 7, 'who sees a row', case when c.relrowsecurity and p.rules = 'part3 turns own read SELECT ((user_id = auth.uid()) OR is_staff())' then 'as expected' else 'DIFFERENT' end, p.rules
from facts join pg_class c on c.oid = tbl
cross join (select string_agg(policyname || ' ' || cmd || ' ' || qual, ' + ' order by policyname) as rules
  from pg_policies where schemaname = 'public' and tablename = 'speaking_part3_turns') p
union all
select 8, 'all turns', count(*) || ' turns', md5(coalesce(string_agg(print, '|' order by id), '')) from turns
union all
select 9, 'turns from Week 5', count(*) filter (where source is null) || ' with no source',
  count(*) filter (where source = 'week') || ' week, ' || count(*) filter (where source = 'labs') || ' labs'
from turns where week_number >= 5
order by 1;
