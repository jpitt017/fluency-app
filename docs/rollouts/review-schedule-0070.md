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

## Applied to live on 2026-11-29 — verified

0070 is applied to `ebzmkhrssgnzmixfsuso`. The statement sent was
`ebaed30f14463fff16838e8b8cba9153b95d37afb69d7805f9f7e226f550f64d` (15 138
bytes), checked against the printed digest before it was sent.

Verification after the apply, all read-only:

| Check | Result |
|---|---|
| `verify_app_schema()` | `covered = true`, `missing_columns = []`, `missing_functions = []` |
| `apply_review_grade` arity | 14 |
| `apply_fsrs_review` arity | 11, md5 still `971318cb672b7ef01de8a407d12de849` |
| history row | `0070 / review_schedule_and_time`, one row, `statements` length 1 |
| timestamp rows | 39 before, 39 after — none added |
| columns | all 8 (`check_due_at`, `finished_at`, `first_reviewed_on`, `review_seconds` on both card tables) |
| `verify_delete_my_learning_data_coverage()` | `covered = true`, nothing missing |

No probe or trial SQL was run against live at any point of the rollout: the
only writes were this one statement, and it left nothing but 0070.

## Re-capture after 0081 (#113) landed — done, nothing changed

0081 changes `verify_app_schema()` (and possibly `apply_fsrs_review()`), and 0070
pins both by MD5. #113 merged on 2026-11-29 (`83a7fe9`); 0081 is a migration the
owner applies by hand, and it does not touch the guard, `apply_fsrs_review` or
`review_seconds`, so the pins are still the ones in
[`review-schedule-0070-live-before.json`](review-schedule-0070-live-before.json)
(`apply_fsrs_review` `971318cb672b7ef01de8a407d12de849`, `verify_app_schema`
`b0582a06e0ff5692a0a504e179d528ef`, 16 787 bytes), and the rollout statement's
SHA-256 is still
`ebaed30f14463fff16838e8b8cba9153b95d37afb69d7805f9f7e226f550f64d`.

**Before the apply, re-run the same capture anyway** — the point of the pin is
to catch a guard that moved between now and then (an 0081 apply, for instance).
The sequence is:

1. Update from `main` and confirm the newest migration number is still free.
2. Read both definitions **read-only** from live and save them to files:

   ```sql
   -- run one at a time; read-only
   select pg_get_functiondef('public.apply_fsrs_review(text, uuid, review_grade, timestamptz, int, numeric, numeric, smallint, smallint, int, int)'::regprocedure) as def;
   select pg_get_functiondef('public.verify_app_schema()'::regprocedure) as def;
   ```

   The connector returns JSON; extract the `def` string *exactly* (trailing
   newline included — the digests are over the raw text).

3. Re-capture and check the anchors the guard patch depends on:

   ```bash
   node scripts/recapture-review-schedule-0070.mjs --fsrs fsrs.txt --guard guard.txt        # prints, writes nothing
   node scripts/recapture-review-schedule-0070.mjs --fsrs fsrs.txt --guard guard.txt --write # only after reviewing the output
   node --test tests/unit/review-schedule-rollout.test.mjs
   ```

   The helper refuses the capture — and the tests fail — if either definition
   moved in a way 0070 cannot survive: `apply_fsrs_review` no longer 11
   arguments, no longer stamping `last_reviewed_on`, or `verify_app_schema`
   missing/duplicating any patch anchor (`error_review_cards=`, `vocab_cards=`,
   `apply_fsrs_review|11,`), or already naming the 0070 columns or
   `apply_review_grade` (which would mean 0070 is already applied).

4. If the anchors moved, **stop and rewrite the migration's guard patch**, not
   the capture: the pin exists to catch exactly that.

## A dollar-quote bug that stopped the first apply

The first attempt to apply 0070 was rejected by Postgres with
`42601: syntax error at or near "alter"`, and **nothing was applied** (the whole
payload is one statement, and it never ran). The cause was in the wrapper, not
the reviewed file: it quoted the payload with the *same* tag as the enclosing
block,

```sql
do $fluency_migration_0070$
declare
  migration_sql text := $fluency_migration_0070$ alter table … $fluency_migration_0070$;
```

Postgres does not parse inside a dollar-quoted string — it ends at the first
repeat of the same tag — so the block's body stopped at the second tag and the
rest was loose SQL. A different tag for the payload fixes it
(`$fluency_migration_0070_body$`), which nested quoting supports because the
inner tag is not special to the outer string.

`tests/unit/review-schedule-rollout.test.mjs` now checks the generated statement
that way: the block tag appears exactly twice, the payload tag exactly twice and
inside it, and the payload between them is the reviewed file byte for byte. The
test fails against the old generator.

**The fix changes the statement's SHA-256** — the SQL inside is identical, only
the wrapper differs — so the printed digest is now
`ebaed30f…` above, not the `348a555…` recorded before. Do not trust a digest
remembered from an earlier session; print it with `--digest` and check the text
you are about to send with `--verify`.

## Rolling deployment

0070 only adds objects, so the old app keeps its guard result and its
`apply_fsrs_review()` while the new schema rolls out. The other direction is
handled in code: `lib/b1b2/schema-compat.mjs` recognises a missing
`check_due_at`/`finished_at`/`first_reviewed_on` (or a missing
`apply_review_grade`) and the queue, the grade route and the weekly vocabulary
helper then use 0080's columns and `apply_fsrs_review()`. During that window a
card cannot finish and does not get its one-more check, per-card seconds are not
stored, and the 10-new-cards limit has no history to count — the daily cap still
applies. Anything that is not "missing column/function" is still an error, and a
degraded write is never reported as a saved one. Evidence:
`tests/unit/review-schedule-compat.test.mjs`, registered for both directions in
`tests/migration-compatibility.json`.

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
node scripts/prepare-review-schedule-0070-rollout.mjs > /var/tmp/0070-apply.sql
```

### Check the text before it is sent

The apply tool takes SQL as **typed text**, and a copied statement can be
truncated or edited in transit — that is what went wrong with 0081. The
statement is therefore hashed, and the text about to be pasted can be checked
against it before it is sent:

```bash
node scripts/prepare-review-schedule-0070-rollout.mjs --digest          # SHA-256 of the exact statement
node scripts/prepare-review-schedule-0070-rollout.mjs --verify <paste>  # hashes what you are about to send
```

`--verify` prints `OK <sha256>` and exits 0 only on an exact match; otherwise it
prints `MISMATCH`, both hashes, and exits 1 — do not apply on a mismatch, re-print
and copy again. The same value can be checked by hand with
`sha256sum /var/tmp/0070-apply.sql`. If the paste cannot be verified, use the
general `.github/workflows/apply-live-migration.yml` path instead of hand-typing.

The statement is ~15 KB, which is why the guard blocks inside it (the idempotence
checks and the MD5 pins) matter: a truncated paste that happens to parse would
still abort before changing anything.

## Verification after the apply (read-only)

Run these read-only checks, in this order, and keep the output with the rollout
notes:

1. `select version, name, statements is not null from supabase_migrations.schema_migrations where version = '0070';`
   → exactly one row, `review_schedule_and_time`, `statements` present; and no
   new timestamp-format row appeared.
2. `select public.verify_app_schema();` → `covered = true`, and the
   `missing_columns`/`missing_functions` arrays empty. This is the guard 0070
   patched, so it is also the check that the patch landed.
3. `select column_name from information_schema.columns where table_schema = 'public' and table_name in ('error_review_cards','vocab_cards') and column_name in ('check_due_at','finished_at','review_seconds','first_reviewed_on') order by 1;`
   → eight rows.
4. `select proname, pronargs from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and proname in ('apply_review_grade','apply_fsrs_review');`
   → `apply_review_grade` with 14 arguments and `apply_fsrs_review` still with 11.
5. `select public.verify_delete_my_learning_data_coverage();` → still covered
   (0070 adds no table and no `user_id` column).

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
