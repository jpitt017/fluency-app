-- Read-only, and it shows no learner data. Run it before 0113, save the result,
-- and run it again afterwards. It gives 28 rows, one for each of Weeks 5-32.
-- Before: every week says "no row: 0113 will add it".
-- After:  every week says "already new, empty".
-- weeks_1_to_4 is a fingerprint of the rows of Weeks 1-4. It must be the same
-- both times.
-- "ANOTHER ROW" means: stop and ask. 0113 would stop too and change nothing.
with expected(payload) as (values ('{"speaking": {"shadowingChunks": [{}, {}, {}]}}'::jsonb))
select w.week_number,
  case when d.week_number is null then 'no row: 0113 will add it'
       when d.payload = e.payload then 'already new, empty'
       when d.payload #- '{speaking,audioUrl}'
                      #- '{speaking,shadowingChunks,0,chunk}' #- '{speaking,shadowingChunks,0,audioUrl}'
                      #- '{speaking,shadowingChunks,1,chunk}' #- '{speaking,shadowingChunks,1,audioUrl}'
                      #- '{speaking,shadowingChunks,2,chunk}' #- '{speaking,shadowingChunks,2,audioUrl}' = e.payload then 'already new, with released content'
       else 'ANOTHER ROW' end as result,
  s.payload as readable_by_everyone,
  (select md5(string_agg(f.payload::text, '|' order by f.week_number))
     from public.syllabus_week_details f where f.week_number between 1 and 4) as weeks_1_to_4
from generate_series(5, 32) as w(week_number)
cross join expected e
left join public.syllabus_week_details d on d.week_number = w.week_number
left join public.syllabus_week_details_safe s on s.week_number = w.week_number
order by w.week_number;
