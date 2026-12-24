-- Take the teacher's notes out of five Review card examples.
--
-- A Review card shows vocab_items.example. Five examples in the weeks-01-04
-- deck still end with a note, such as "Mainly BrE.", which the course file
-- (weeks-01-04-details.json) no longer has. "invite (someone) round" left the
-- course, but learners may still have its card.
--
-- One column of five rows, and nothing else: no learner table, no new or
-- deleted row, no change to a policy or a grant.
--
-- An old text is changed and a new text is left alone, so it is safe to run
-- twice. A missing card or any other text stops the whole file with a message
-- that names the card, and nothing is changed.
--
-- The other database copies of the course texts stay as they are: the app does
-- not use them (docs/CONTENT_PIPELINE.md §4).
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
    raise exception '0111 changed nothing: the weeks-01-04 card deck is missing';
  end if;

  for v_row in
    select * from (values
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
    order by term
  loop
    -- Lock the row, so that the text cannot change between the check and the update.
    select example into v_example from public.vocab_items
     where deck_id = v_deck and term = v_row.term for update;
    if not found then
      raise exception '0111 changed nothing: the card "%" is missing', v_row.term;
    elsif v_example = v_row.new_example then
      v_already := v_already + 1;
    elsif v_example = v_row.old_example then
      update public.vocab_items set example = v_row.new_example
       where deck_id = v_deck and term = v_row.term;
      v_changed := v_changed + 1;
    else
      raise exception '0111 changed nothing: the card "%" has an example it does not expect: "%"', v_row.term, v_example;
    end if;

    -- Check at the end of each row: the table holds the text this file wants.
    if not exists (select 1 from public.vocab_items
        where deck_id = v_deck and term = v_row.term and example = v_row.new_example) then
      raise exception '0111 changed nothing: the card "%" did not take the new example', v_row.term;
    end if;
  end loop;

  if v_changed + v_already <> 5 then
    raise exception '0111 changed nothing: it checked % cards, not 5', v_changed + v_already;
  end if;
  raise notice '0111: % example(s) changed, % already right', v_changed, v_already;
end $$;
