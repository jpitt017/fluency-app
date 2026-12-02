-- Run only on the disposable migration-replay database. Nothing is committed.
-- Exercises migration 0070: the check date, "finished", the review duration and
-- the first-review date, through the real function and its privileges.
\set ON_ERROR_STOP on
begin;
do $$
declare
  u uuid := gen_random_uuid();
  other uuid := gen_random_uuid();
  c uuid := gen_random_uuid();
  v uuid := gen_random_uuid();
  deck uuid := gen_random_uuid();
  course uuid := gen_random_uuid();
  row_count int;
  result jsonb;
  card public.error_review_cards%rowtype;
  vocab_card public.vocab_cards%rowtype;
begin
  insert into auth.users(id, email, raw_user_meta_data, raw_app_meta_data, aud, role)
    values (u, 'review-schedule@example.test', '{}', '{}', 'authenticated', 'authenticated'),
           (other, 'review-schedule-other@example.test', '{}', '{}', 'authenticated', 'authenticated');

  insert into public.error_review_cards(id, user_id, category, prompt_sentence, corrected_sentence, explanation)
    values (c, u, 'tense', 'I have moved in 2023.', 'I moved in 2023.', 'Past simple for a finished time.');

  insert into public.courses(slug, title, description, total_hours)
    values ('review-schedule', 'Review', 'test', 1) returning id into course;
  insert into public.vocab_decks(course_id, slug, title, topic)
    values (course, 'review-schedule', 'Review', 'test') returning id into deck;
  insert into public.vocab_items(deck_id, term, definition, example)
    values (deck, 'turning point', 'a moment of change', 'It was a turning point.') returning id into v;
  insert into public.vocab_cards(user_id, vocab_item_id)
    values (u, v);

  -- Privileges: learners may grade their own cards through the wrapper, but
  -- never execute it anonymously, and never call apply_fsrs_review directly.
  if has_function_privilege('anon',
      'public.apply_review_grade(text,uuid,review_grade,timestamptz,int,numeric,numeric,smallint,smallint,int,int,timestamptz,boolean,int)',
      'execute') then
    raise exception 'apply_review_grade must not be executable by anon';
  end if;
  if not has_function_privilege('authenticated',
      'public.apply_review_grade(text,uuid,review_grade,timestamptz,int,numeric,numeric,smallint,smallint,int,int,timestamptz,boolean,int)',
      'execute') then
    raise exception 'apply_review_grade must be executable by authenticated';
  end if;

  perform set_config('request.jwt.claim.sub', u::text, true);

  -- Good: the next appearance is the one-more check, a week out, and the card
  -- is not finished.
  result := public.apply_review_grade(
    'error', c, 'good', now() + interval '7 days', 7, 4, 5, 2::smallint, 0::smallint, 1, 0,
    now() + interval '7 days', false, 37);
  if (result->>'finished')::boolean then raise exception 'Good finished the card'; end if;
  if result->>'review_seconds' <> '37' then raise exception 'the card duration was not stored: %', result; end if;

  select * into card from public.error_review_cards where id = c;
  if card.check_due_at is null then raise exception 'Good did not set the one-more check'; end if;
  if card.finished_at is not null then raise exception 'Good finished the card'; end if;
  if card.review_seconds <> 37 then raise exception 'review_seconds is %', card.review_seconds; end if;
  if card.first_reviewed_on is null then raise exception 'the first review date was not recorded'; end if;
  if card.last_reviewed_on is distinct from current_date then raise exception 'the daily cap stamp was not set'; end if;
  if card.lapses <> 0 then raise exception 'Good counted a lapse'; end if;

  -- At the check, Good finishes the card: it leaves the queue and comes back
  -- never.
  result := public.apply_review_grade(
    'error', c, 'good', now(), 0, 5, 5, 2::smallint, 0::smallint, 2, 0,
    null, true, 12);
  if not (result->>'finished')::boolean then raise exception 'the check did not finish the card'; end if;

  select * into card from public.error_review_cards where id = c;
  if card.finished_at is null then raise exception 'finished_at was not set'; end if;
  if card.check_due_at is not null then raise exception 'a finished card kept its check date'; end if;
  if not card.mastered or not card.suspended then raise exception 'a finished card is still in the queue'; end if;

  -- A finished card cannot be resurrected by a later grade.
  result := public.apply_review_grade(
    'error', c, 'again', now() + interval '1 day', 1, 1, 6, 1::smallint, 0::smallint, 3, 1,
    null, false, 5);
  select * into card from public.error_review_cards where id = c;
  if card.finished_at is null then raise exception 'a finished card was resurrected'; end if;

  -- Again on a card that is not finished: back tomorrow, no pending check, and
  -- it counts the lapse.
  insert into public.error_review_cards(id, user_id, category, prompt_sentence, corrected_sentence, explanation, reps)
    values (gen_random_uuid(), u, 'article', 'I am teacher.', 'I am a teacher.', 'Jobs take a/an.', 3)
    returning id into c;
  result := public.apply_review_grade(
    'error', c, 'again', now() + interval '1 day', 1, 1, 6, 1::smallint, 0::smallint, 4, 1,
    null, false, 9);
  select * into card from public.error_review_cards where id = c;
  if card.check_due_at is not null then raise exception 'Again left a pending check'; end if;
  if card.finished_at is not null then raise exception 'Again finished the card'; end if;
  if card.lapses <> 1 then raise exception 'Again did not count a lapse'; end if;

  -- Vocabulary cards go through the same rules, and the history row is still
  -- written by apply_fsrs_review().
  result := public.apply_review_grade(
    'vocab', (select id from public.vocab_cards where user_id = u and vocab_item_id = v),
    'good', now() + interval '7 days', 7, 4, 5, 2::smallint, 0::smallint, 1, 0,
    now() + interval '7 days', false, 21);
  select * into vocab_card from public.vocab_cards where user_id = u and vocab_item_id = v;
  if vocab_card.check_due_at is null then raise exception 'a word card did not get its check date'; end if;
  if vocab_card.review_seconds <> 21 then raise exception 'a word card did not store its duration'; end if;
  if vocab_card.first_reviewed_on is null then raise exception 'a word card did not record its first review'; end if;
  select count(*) into row_count from public.vocab_reviews where user_id = u and card_id = vocab_card.id;
  if row_count <> 1 then raise exception 'apply_fsrs_review no longer records the history row'; end if;

  -- Another learner's card is not touched by this learner's call.
  if exists (select 1 from public.error_review_cards where user_id = other) then
    raise exception 'the test wrote another learner''s card';
  end if;

  -- The duration is bounded: a buggy client cannot write a deadline. The
  -- function clamps rather than failing, so a slow but honest answer is still
  -- saved instead of being thrown away.
  perform public.apply_review_grade(
    'error', c, 'hard', now() + interval '1 day', 1, 1, 6, 1::smallint, 0::smallint, 5, 0,
    null, false, 99999);
  select * into card from public.error_review_cards where id = c;
  if card.review_seconds <> 3600 then
    raise exception 'an absurd duration was stored as %', card.review_seconds;
  end if;

  -- The duration lives on the card row, so "Delete my data" (which deletes the
  -- card; see delete-learning-data.sql) removes it too: nothing is stored in a
  -- separate table the deletion ledger would have to learn about.

  raise notice 'review scheduling fixture passed';
end $$;
rollback;
