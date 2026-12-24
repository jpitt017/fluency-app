# Five Review card examples: migration 0111

File: `supabase-b1-b2/migrations/0111_review_card_examples.sql`.

A Review card shows `vocab_items.example`. Five examples still ended with a
teacher's note that the course file no longer has.

| Card | Old example | New example |
|---|---|---|
| catch up (with) | Can we meet after work and catch up? Here: exchange news. | Can we meet after work and catch up? |
| pop round | Can I pop round after work? Informal BrE; short visit. | Can I pop round after work? |
| break your journey | We broke our journey with an overnight stay in York. Mainly BrE. | We broke our journey with an overnight stay in York. |
| put (something) off | Don't put off booking the course. With a pronoun: put it off. | Don't put off booking the course. |
| invite (someone) round (retired) | Can I invite some friends round on Saturday? BrE. | Can I invite some friends round on Saturday? |

## What it does

- It finds each card by deck (`weeks-01-04`) and term, and locks its row.
- An old text is changed. A new text is left alone, so it is safe to run twice.
- A missing card or any other text stops the file with a message that names the
  card. Nothing is changed then, because the file is one statement.
- At the end of each row it checks that the table holds the new text.

It changes no learner table, no other column, no policy and no grant, and it
adds and deletes no row.

## The other database copies

`syllabus_week_details` and the other `syllabus_*` tables also hold old course
texts. They stay as they are: the app does not use their texts. See
[`CONTENT_PIPELINE.md`](../CONTENT_PIPELINE.md) §4.

## Before and after

The app works with the old and the new examples, so the order of the deployment
and the migration does not matter. Run
`docs/rollouts/review-card-examples-0111.select.sql` first and save the result:
all five lines must say "old: 0111 will change it". Apply 0111 only with the
**Apply reviewed migration** workflow. Then run the same `select` again: all
five lines must say "already new".

## How to undo it

`docs/rollouts/review-card-examples-0111-undo.sql` is the exact reverse, with
the same checks. Copy it into a new reviewed migration, with the owner's
approval. `tests/database/review-card-examples-0111.mjs` rehearses it in CI.
