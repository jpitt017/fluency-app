-- NOT a migration. The undo text for 0111, kept here for review only.
-- To use it, copy it into a new numbered migration, with the owner's approval,
-- and apply that with the "Apply reviewed migration" workflow.
--
-- It puts the five old examples back, notes included, under the same rules as
-- 0111: a text that is neither the new nor the old one stops the whole file.
-- tests/database/review-card-examples-0111.mjs rehearses it.
do $$
declare
  v_deck uuid;
  v_row record;
  v_example text;
  v_changed integer := 0;
  v_already integer := 0;
begin
  select id into v_deck from public.vocab_decks where slug = 'weeks-01-04';
  if v_deck is null then
    raise exception 'Undo 0111 changed nothing: the weeks-01-04 card deck is missing';
  end if;

  for v_row in
    select * from (values
      ('catch up (with)',
        'Can we meet after work and catch up?',
        'Can we meet after work and catch up? Here: exchange news.'),
      ('pop round',
        'Can I pop round after work?',
        'Can I pop round after work? Informal BrE; short visit.'),
      ('break your journey',
        'We broke our journey with an overnight stay in York.',
        'We broke our journey with an overnight stay in York. Mainly BrE.'),
      ('put (something) off',
        'Don''t put off booking the course.',
        'Don''t put off booking the course. With a pronoun: put it off.'),
      ('invite (someone) round',
        'Can I invite some friends round on Saturday?',
        'Can I invite some friends round on Saturday? BrE.')
    ) as t(term, old_example, new_example)
    order by term
  loop
    -- Lock the row, so that the text cannot change between the check and the update.
    select example into v_example from public.vocab_items
     where deck_id = v_deck and term = v_row.term for update;
    if not found then
      raise exception 'Undo 0111 changed nothing: the card "%" is missing', v_row.term;
    elsif v_example = v_row.new_example then
      v_already := v_already + 1;
    elsif v_example = v_row.old_example then
      update public.vocab_items set example = v_row.new_example
       where deck_id = v_deck and term = v_row.term;
      v_changed := v_changed + 1;
    else
      raise exception 'Undo 0111 changed nothing: the card "%" has an example it does not expect: "%"', v_row.term, v_example;
    end if;

    -- Check at the end of each row: the table holds the text this file wants.
    if not exists (select 1 from public.vocab_items
        where deck_id = v_deck and term = v_row.term and example = v_row.new_example) then
      raise exception 'Undo 0111 changed nothing: the card "%" did not take the new example', v_row.term;
    end if;
  end loop;

  if v_changed + v_already <> 5 then
    raise exception 'Undo 0111 changed nothing: it checked % cards, not 5', v_changed + v_already;
  end if;
  raise notice 'Undo 0111: % example(s) put back, % already right', v_changed, v_already;
end $$;
