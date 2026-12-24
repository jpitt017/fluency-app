-- Read-only. Run it before 0111, save the result, and run it again afterwards.
-- Before: five rows, all "old: 0111 will change it" (or "already new").
-- After: five rows, all "already new".
-- "MISSING" or "DIFFERENT" means that 0111 would stop and change nothing.
select t.term,
       v.example as live_example,
       case
         when v.id is null then 'MISSING'
         when v.example = t.new_example then 'already new'
         when v.example = t.old_example then 'old: 0111 will change it'
         else 'DIFFERENT'
       end as result
from (values
  ('catch up (with)',
   'Can we meet after work and catch up? Here: exchange news.',
   'Can we meet after work and catch up?'),
  ('pop round',
   'Can I pop round after work? Informal BrE; short visit.',
   'Can I pop round after work?'),
  ('break your journey',
   'We broke our journey with an overnight stay in York. Mainly BrE.',
   'We broke our journey with an overnight stay in York.'),
  ('put (something) off',
   'Don''t put off booking the course. With a pronoun: put it off.',
   'Don''t put off booking the course.'),
  ('invite (someone) round',
   'Can I invite some friends round on Saturday? BrE.',
   'Can I invite some friends round on Saturday?')
) as t(term, old_example, new_example)
left join public.vocab_decks d on d.slug = 'weeks-01-04'
left join public.vocab_items v on v.deck_id = d.id and v.term = t.term
order by t.term;
