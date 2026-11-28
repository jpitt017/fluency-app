# Review scheduling and time (migration 0070) — rollout notes

**Branch:** `arena/9697d7d5-fluency-app`
**Migration:** `supabase-b1-b2/migrations/0070_review_schedule_and_time.sql`
**Live project:** `ebzmkhrssgnzmixfsuso` (English Fluency B1-B2)
**Status:** prepared, **not applied**. Nothing has been written to the live
database or its history by this branch.

## Why a migration at all

The new scheduling needs four things per card that no column held:

| Column | Why |
|---|---|
| `check_due_at` | The card's next appearance is the one-more check after a Good ("about 7 days"). |
| `finished_at` | The card is done for good (Easy, or right at the check) and must not come back. |
| `review_seconds` | How long the learner took on that card, bounded 0–3600. Removed with the card by "Delete my data". |
| `first_reviewed_on` | The day the card first entered Review; this is what "10 new cards a day" counts. |

Both `error_review_cards` and `vocab_cards` get all four. They are nullable, and
`NULL` reads as *on normal spacing, not finished, never counted as new*, so an
existing card changes at its next review and not before (requirement 1g).

## What it changes on the server

1. **New wrapper, not a new `apply_fsrs_review`.** `apply_review_grade(...)` takes
   the fourteen values the app now computes, calls the existing eleven-argument
   `apply_fsrs_review(...)` unchanged (so XP, `vocab_reviews`, `last_reviewed_on`
   and the daily cap keep one implementation), then stamps the four new fields.
   `apply_fsrs_review` is deliberately **not** replaced: `verify_app_schema()`
   pins it at eleven arguments and a twelfth-with-default would make the
   eleven-argument call ambiguous.
2. **Finished is enforced in SQL as well as in the app.** A card that already has
   `finished_at` stays finished for any later grade, so two racing tabs cannot
   resurrect it. Error cards also get `mastered`/`suspended`; word cards get
   `suspended`. Every existing "in the queue" query therefore keeps excluding it.
3. **The mastery bonus moved.** `mark_error_card_mastered()` used to remove a
   card from Review the moment a right answer was marked, which meant the grade
   the learner pressed next could not be honoured. The rewrite check no longer
   calls it; the five-XP bonus is paid inside `apply_review_grade`, only the
   first time a card is finished. The function itself is left in place and
   untouched.
4. **The schema guard is extended, not rewritten.** `verify_app_schema()` is
   ~17 KB of inventory that several branches extend. 0070 reads the live
   definition, appends the four columns (sorted) and the
   `apply_review_grade|14` entry, and executes the result. It then asserts that
   the guard now covers exactly those objects — not `covered = true` overall,
   which could be false for another branch's not-yet-deployed object.

## Before/after

The live definition of `apply_fsrs_review` captured before the apply, and what
each object looked like, is in
[`review-schedule-0070-live-before.md`](review-schedule-0070-live-before.md).

## Patch safety, checked read-only

The guard patch (`substring(... from 'error_review_cards=([^;']*)')`, then one
`replace()`) is only safe if each group string occurs exactly once in the live
`verify_app_schema()` definition. Checked read-only against
`ebzmkhrssgnzmixfsuso`:

```
err_count = 1, voc_count = 1
```

So the replacement touches the inventory entry and nothing else. If a future
edit made either string appear twice, the guard block at the end of the
migration would still pass (the columns would be declared) but the wrong
occurrence could be edited; re-run that count before applying if
`verify_app_schema()` has changed since this note.

`create or replace function` keeps the function's owner and grants, and this
migration grants nothing on `verify_app_schema()` (it is unchanged there), so
the live grants on the guard are preserved.

## Apply procedure (needs the owner's approval first)

Per [`docs/CONTENT_PIPELINE.md`](../CONTENT_PIPELINE.md) §3.1, the live apply is
one `execute_query` statement — the reviewed file's SQL and the numeric history
row `('0070', 'review_schedule_and_time', statements)` together, as printed by
the helper above. Never a timestamp version, never a later hand correction, and
never a probe: connector SQL commits immediately.

## Printing the apply statement

`scripts/prepare-review-schedule-0070-rollout.mjs` prints the one statement to
send — it never connects to Supabase and never executes. It wraps the reviewed
file in a single `do $fluency_migration_0070$ … $fluency_migration_0070$;` block
(the connector does not preserve an interactive transaction), pins the live
`apply_fsrs_review()` and `verify_app_schema()` definitions by MD5 against
[`review-schedule-0070-live-before.json`](review-schedule-0070-live-before.json),
aborts if a `0070` history row, `apply_review_grade()` or any of the four columns
already exists, and records the numeric history row in the same block with the
applied SQL kept in `statements`.

```bash
node scripts/prepare-review-schedule-0070-rollout.mjs
```

## Verification after the apply

`select public.verify_app_schema()` must show `apply_review_grade` and the four
columns present. The same checks run in CI against a replay database in
[`tests/database/review-schedule.sql`](../../tests/database/review-schedule.sql),
which also exercises privileges, the finished rule, the lapse count, the word
card path and the duration clamp.

## Product change on merge

- A right typed answer now ends with the learner pressing **Good · one more
  check in a week** (or **Easy · finished**) instead of the card silently
  disappearing. The card is no longer removed by the check route.
- Existing cards keep their schedule until their next review; nothing is
  rewritten by the migration.
- The sitting is 15 minutes or 20 cards, whichever comes first, with 20 s per
  word card and 45 s per sentence repair in the estimate.
