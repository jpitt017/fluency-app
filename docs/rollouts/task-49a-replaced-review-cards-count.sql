-- Task 49a: count the Review cards that the replaced vocabulary items own.
-- Outcome: deletion not needed (result at the end); 0109 is cancelled.
-- READ ONLY. It was run against the live project before any deletion migration was
-- written; it changes nothing. Matches by card ID: vocab_cards rows whose
-- vocab_item_id is one of the 16 replaced items in the `weeks-01-04` deck
-- (the module-1..4 decks are listed separately: weekly practice also updates a
-- card there when the learner already owns one for the same term).
-- Cards made from learners' own mistakes live in error_review_cards and are
-- not counted or touched.

with replaced as (
  select vi.id, d.slug as deck, vi.term
  from public.vocab_items vi
  join public.vocab_decks d on d.id = vi.deck_id
   and d.slug in ('weeks-01-04', 'module-1', 'module-2', 'module-3', 'module-4')
  where vi.term in (
    'make a change', 'improve your skills', 'meet a deadline', 'invite (someone) round',
    'adapt', 'turning point', 'memorable', 'take a risk', 'work towards',
    'take the first step', 'rely on', 'keep a promise', 'get around', 'welcoming',
    'take a guided tour', 'travel light'
  )
)
select
  r.deck || ' · ' || r.term as item,
  count(distinct vc.id)       as cards,
  count(distinct vc.user_id)  as accounts,
  count(distinct vr.id)       as review_history_rows
from replaced r
left join public.vocab_cards vc on vc.vocab_item_id = r.id
left join public.vocab_reviews vr on vr.card_id = vc.id
group by r.deck, r.term
union all
select
  'TOTAL',
  count(distinct vc.id),
  count(distinct vc.user_id),
  count(distinct vr.id)
from replaced r
left join public.vocab_cards vc on vc.vocab_item_id = r.id
left join public.vocab_reviews vr on vr.card_id = vc.id
order by 1;

-- Result on live (run by the owner, read only, 23 Dec 2026):
--   2 cards, 1 account, 0 review history rows:
--   module-1 · turning point and module-3 · get around.
--   None in the weeks-01-04 deck.
-- Decision: the deletion is not needed. Migration 0109 is cancelled and will
-- not be written. (The number 0109 was later reused by task 49, session D, for
-- 0109_extra_words.sql, which is unrelated.) The two cards stay as they are; Review still opens and marks
-- an old card for a replaced word (tests/unit/review-replaced-word-cards.test.mjs,
-- tests/e2e/review-replaced-word-card.spec.mjs).
