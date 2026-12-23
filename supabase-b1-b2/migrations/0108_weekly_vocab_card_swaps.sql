-- Task 49a (1.6, 1.13): give the 16 replacement Weeks 1–4 vocabulary cards a
-- row in the weekly deck, so weekly practice updates their FSRS card the same
-- way it does for every other card (lib/b1b2/week-vocab-review.ts looks the
-- word up by term in the `weeks-01-04` deck that 0048 created).
--
-- The replacements come from Vocabulary, Weeks 1–4 (19–20 Dec 2026): the
-- English Vocabulary Profile check replaced 4 low-value cards and the B1 → B2
-- level order replaced 12 more. The definitions and examples are the authored
-- ones in lib/curriculum/vocabulary-meanings.json and weeks-01-04-details.json;
-- the IPA is the British IPA the Words step shows until a recording exists.
--
-- Additive only. The 16 replaced items stay in the deck here: learners may
-- still hold Review cards for them, and those are removed (with their review
-- history) only by a separate, approved migration. Nothing is renamed,
-- dropped or tightened, so the old app keeps working: it never asks for these
-- terms, and a deck with extra rows changes nothing it reads.
--
-- Idempotent: re-running inserts nothing new and updates nothing.
do $$
declare
  v_deck uuid;
begin
  select id into v_deck from public.vocab_decks where slug = 'weeks-01-04';
  if v_deck is null then
    raise exception 'The weeks-01-04 vocabulary deck is missing (migration 0048 first)';
  end if;

  insert into public.vocab_items (deck_id, term, part_of_speech, ipa, definition, example, band)
  select v_deck, v.term, 'phrase', v.ipa, v.definition, v.example, v.band::public.cefr_level
  from jsonb_to_recordset($rows$[{"term": "lonely", "definition": "unhappy because you are alone", "example": "I felt lonely in my first few weeks in Leeds.", "ipa": "/ˈləʊnli/", "band": "B1"},
{"term": "experience", "definition": "something that happens to you and teaches you something", "example": "Living abroad was a great experience.", "ipa": "/ɪkˈspɪəriəns/", "band": "B1"},
{"term": "proud (of)", "definition": "pleased about something you or someone else did", "example": "I'm proud of how much my English has improved.", "ipa": "/ˈpraʊd əv/", "band": "B1"},
{"term": "make friends", "definition": "meet people and start to be their friend", "example": "I made friends at a running club.", "ipa": "/ˌmeɪk ˈfrendz/", "band": "B1"},
{"term": "settle down", "definition": "start to feel comfortable in a new place", "example": "It took me a few months to settle down after I moved to Leeds.", "ipa": "/ˌsetl ˈdaʊn/", "band": "B2"},
{"term": "aim to", "definition": "try or plan to do something", "example": "I aim to finish the course by June. My aim is to work in design.", "ipa": "/ˈeɪm tə/", "band": "B1"},
{"term": "plan to", "definition": "decide and get ready to do something in the future", "example": "I'm planning to retrain as a nurse.", "ipa": "/ˈplæn tə/", "band": "B1"},
{"term": "gain experience", "definition": "learn skills by doing something", "example": "Volunteering is a good way to gain experience.", "ipa": "/ˌɡeɪn ɪkˈspɪəriəns/", "band": "B1"},
{"term": "miss a deadline", "definition": "not finish something by the last day", "example": "If we miss the deadline, we'll have to wait until next year.", "ipa": "/ˌmɪs ə ˈdedlaɪn/", "band": "B2"},
{"term": "reliable", "definition": "you can trust them to do things", "example": "We need a reliable bus service.", "ipa": "/rɪˈlaɪəbl/", "band": "B1"},
{"term": "fall out (with)", "definition": "stop being friendly with someone after an argument", "example": "Flatmates often fall out over the washing-up.", "ipa": "/ˌfɔːl ˈaʊt/", "band": "B2"},
{"term": "move in", "definition": "start living in a new home", "example": "When are you moving in? We'll have your keys ready.", "ipa": "/ˌmuːv ˈɪn/", "band": "B1"},
{"term": "accommodation", "definition": "a place to stay, such as a hotel or a flat", "example": "The accommodation where we stayed was near the beach.", "ipa": "/əˌkɒməˈdeɪʃn/", "band": "B1"},
{"term": "souvenir", "definition": "something you buy to remember a place", "example": "I bought a small souvenir at the castle shop.", "ipa": "/ˌsuːvəˈnɪə/", "band": "B1"},
{"term": "be delayed", "definition": "happen later than planned", "example": "Our train was delayed by an hour.", "ipa": "/bi dɪˈleɪd/", "band": "B1"},
{"term": "plan a trip", "definition": "decide where and when you will travel", "example": "We're planning a trip to Scotland in May.", "ipa": "/ˌplæn ə ˈtrɪp/", "band": "B1"}]$rows$::jsonb)
    as v(term text, definition text, example text, ipa text, band text)
  on conflict (deck_id, term) do nothing;
end $$;

-- Guard: every replacement term is in the deck, so a weekly answer always finds
-- its card.
do $$
declare
  v_missing text;
begin
  select string_agg(t.term, ', ') into v_missing
  from unnest(array['lonely', 'experience', 'proud (of)', 'make friends', 'settle down', 'aim to', 'plan to', 'gain experience', 'miss a deadline', 'reliable', 'fall out (with)', 'move in', 'accommodation', 'souvenir', 'be delayed', 'plan a trip']) as t(term)
  where not exists (
    select 1 from public.vocab_items vi
    join public.vocab_decks d on d.id = vi.deck_id and d.slug = 'weeks-01-04'
    where vi.term = t.term
  );
  if v_missing is not null then
    raise exception 'weeks-01-04 deck is missing replacement terms: %', v_missing;
  end if;
end $$;
