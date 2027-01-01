-- Read-only, and it shows no learner data. Run it before 0113, save the result,
-- and run it again afterwards.
-- Before: Week 5 says "no row: 0113 will add it".
-- After:  Week 5 says "already new", with the three sentences and no address.
-- Weeks 1-4 must show the same fingerprint both times.
-- "ANOTHER ROW" means: stop and ask. 0113 would stop too and change nothing.
with expected(payload) as (values ('{"speaking": {"shadowingChunks": [
    {"chunk": "It can''t be from a friend."},
    {"chunk": "My brother told me that it was probably a scam."},
    {"chunk": "It turned out to be a very kind message."}
  ]}}'::jsonb))
select w.week_number,
  case when w.week_number <> 5 then 'not touched by 0113'
       when d.week_number is null then 'no row: 0113 will add it'
       when d.payload = e.payload then 'already new'
       when d.payload #- '{speaking,audioUrl}'
                      #- '{speaking,shadowingChunks,0,audioUrl}'
                      #- '{speaking,shadowingChunks,1,audioUrl}'
                      #- '{speaking,shadowingChunks,2,audioUrl}' = e.payload then 'already new, with audio addresses'
       else 'ANOTHER ROW' end as result,
  md5(d.payload::text) as fingerprint,
  case when w.week_number = 5 then s.payload end as readable_by_everyone
from generate_series(1, 5) as w(week_number)
cross join expected e
left join public.syllabus_week_details d on d.week_number = w.week_number
left join public.syllabus_week_details_safe s on s.week_number = w.week_number
order by w.week_number;
