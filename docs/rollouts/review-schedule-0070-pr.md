## Review time and scheduling

Two problems, one root cause: Review promised more than it could keep. A card
graded Good vanished for ten minutes and then came back as if nothing had been
learned; a learner with 300 forgotten sentences was shown twenty a day with no
end in sight; and a right typed answer removed the card before the learner could
say how it felt.

### 1. Scheduling (requirement 1)

| Grade | Button | What happens |
|---|---|---|
| Again | `Again · later today` | repeats later in the same sitting, then returns tomorrow, on normal FSRS spacing |
| Hard | `Hard · tomorrow` | back tomorrow, on normal FSRS spacing |
| Good | `Good · one more check in a week` | gone ~7 days, then once more; right at that check, finished |
| Easy | `Easy · finished` | never returns |

Applies to both mistake cards and word cards. A right typed answer is Good, with
no ten-minute return. At the one-more check the Good button reads
`Good · finished`, because that is what it does.

Finished cards are dropped from the queue, so they no longer use up a daily
slot, and the count of them is shown as "Cards finished: N". Existing cards keep
their current schedule and change at their next review, so **no learner data is
rewritten** (1g).

**One behaviour change worth flagging:** the rewrite check used to call
`mark_error_card_mastered()` the instant a correct answer was marked, which
removed the card from Review. The grade pressed afterwards could therefore never
be honoured — Good would promise "one more check in a week" for a card that had
already gone. The check now only records the attempt text; the grade schedules
the card, and the five-XP mastery bonus moved into `apply_review_grade()` and is
paid once, when the card is actually finished. `mark_error_card_mastered()` is
left in place and untouched.

### 2. Review time (requirement 2)

- Word cards are costed at 20 s, sentence repairs at 45 s (`SECONDS_PER_CARD`
  is gone). "Rule" and "Practise this" blocks are excluded from the estimate but
  their time counts, because the sitting is stopped by the real clock too.
- A sitting stops at **15 minutes or 20 cards**, whichever comes first. The page
  shows "About N minutes left". At 15 minutes the learner finishes the card in
  front of them, and then reads "Good work! That's today's review. The other
  cards will come back tomorrow."
- Cards that were never reached keep their due date: **no FSRS penalty**, and
  nothing is written for them.
- Per-card seconds are stored on the card row (`review_seconds`), so "Delete my
  data" removes them with the card.

### 3. Keeping Review from growing (requirement 3)

- 10 new cards a day (due cards first, then new ones), so a backlog cannot
  arrive at once.
- At most **3 new mistake cards per writing/speaking/mediation task**, this
  week's grammar point first, then the most serious error.
- The same mistake again does not make a second card: it raises
  `occurrence_count` and re-dates the existing card.
- The Review page says "You have N cards waiting. We'll show you about 15
  minutes a day."; the dashboard says "Review · about N minutes"; the staff view
  shows each learner's due and waiting counts.

### Migration 0070 (not applied)

`0070_review_schedule_and_time.sql` adds `check_due_at`, `finished_at`,
`review_seconds` and `first_reviewed_on` to both card tables (nullable, no
backfill), plus a fourteen-argument `apply_review_grade()` that **reuses the
existing eleven-argument `apply_fsrs_review()`**, so XP, `vocab_reviews`,
`last_reviewed_on` and the daily cap keep one implementation. `apply_fsrs_review`
is deliberately not replaced: `verify_app_schema()` pins it at arity 11.

`verify_app_schema()` is **patched, not rewritten**: the migration reads the live
definition, appends only the four columns and the `apply_review_grade|14` entry,
and executes the result. Its regex was checked read-only against production
(each group string occurs exactly once), and the migration then asserts that the
guard covers exactly these objects rather than demanding `covered = true`
overall, which another branch's undeployed object could legitimately falsify.

Rollout notes and the live `apply_fsrs_review` definition captured before the
change: `docs/rollouts/review-schedule-0070.md` and
`docs/rollouts/review-schedule-0070-live-before.md`.

### Applying 0070 (after #113)

`scripts/prepare-review-schedule-0070-rollout.mjs` prints — never runs — one
atomic statement: the reviewed file, MD5 pins on the live `apply_fsrs_review()`
and `verify_app_schema()` definitions captured beforehand, refusals if 0070 looks
already applied, and the numeric history row
`('0070', 'review_schedule_and_time', statements)` in the same block.

Because 0081 rewrites the guard (and may touch `apply_fsrs_review`), the capture
is refreshed after #113 with `scripts/recapture-review-schedule-0070.mjs`, which
refuses any definition the guard patch could not survive — a moved or duplicated
anchor, a changed arity, a dropped `last_reviewed_on` stamp, or a guard that
already names the new columns.

The statement is checked before it is sent, since the apply tool takes typed
text: `--digest` prints its SHA-256 and `--verify <file>` hashes the text about
to be pasted, exiting non-zero on any difference. A ~15 KB statement is exactly
the size where a silent truncation is possible.

### Rolling deployment (both directions)

The repository requires every migration to survive a rolling deploy in both
directions, and this one adds objects rather than changing them:

- **Old app, new schema.** Nothing it uses changes. `apply_fsrs_review()` keeps
  its eleven-argument signature and body, the four columns are nullable with no
  backfill, and `verify_app_schema()` is patched by appending objects, so an old
  app's guard call still answers the same. No column is dropped or renamed and no
  grant is revoked.
- **New app, old schema.** `lib/b1b2/schema-compat.mjs` asks once whether
  `check_due_at`/`finished_at`/`first_reviewed_on` exist. If they do not, the
  Review queue, `POST /api/srs/review` and the weekly vocabulary helper read and
  write only 0080's columns, and a grade goes through the old
  `apply_fsrs_review()`. Two features are simply absent for those minutes: the
  one-more check and "finished" (a Good on the old schema returns on its FSRS
  date, and the five-XP mastery bonus waits for the wrapper), and per-card
  seconds. With no `first_reviewed_on` the 10-new-cards limit has no history to
  count; the daily cap still applies. A missing *wrapper* with the columns
  present falls back the same way, and any error that is not "missing column" or
  "missing function" is still a failure — degraded, never silently "saved".

`tests/unit/review-schedule-compat.test.mjs` exercises that path: the queue, the
grade route and the weekly helper against a schema without 0070. Both directions
are registered in `tests/migration-compatibility.json`, which CI runs.

### Tests

- `tests/unit/review-scheduling.test.mjs` (20): every grade on a new card and on
  a card at its one-more check, the labels, the finished rule, the migration's
  invariants and the live-state capture.
- `tests/unit/review-queue.test.mjs` (38): costs, the 15-minute/20-card stop, the
  10-new-a-day limit, ordering, "Review more", and the three time lines the UI
  promises.
- `tests/unit/review-session.test.mjs` (8), `tests/unit/review-new-cards.test.mjs`
  (12): the clock helpers, the 3-per-task cap, weekly-grammar-first ordering,
  duplicate detection.
- `tests/database/review-schedule.sql`: replay-database fixture for 0070 —
  privileges, the finished rule (including that a later grade cannot resurrect a
  finished card), the lapse count, the word-card path, the duration clamp.
- `tests/unit/review-schedule-compat.test.mjs` (7): the overlap — old-schema
  grading through `apply_fsrs_review`, the wrapper-missing fallback, the probe's
  narrow error matching, and that a real failure is still a failure.
- `tests/unit/review-schedule-rollout.test.mjs` (9): the capture's digests, the
  single atomic statement, the numeric history row, the abort conditions, the
  re-capture checks and the paste hash.
- `tests/e2e/review-daily-cap.spec.mjs` updated: the top line is the waiting
  backlog and the 15-minute sitting, and a correct answer now ends with the Good
  press rather than a vanishing card.

`npx tsc --noEmit`, `npx eslint .`, `npm run build` and every unit command in
`.github/workflows/ci.yml` pass locally.

### Choices made

- **20 cards / 15 minutes / 10 new cards** were kept as the day's limits; only
  the per-card cost and the "finished" concept are new.
- **"Review more" now hands over everything still due**, not one sitting's worth.
  The learner has explicitly asked for the rest; the real 15 minutes still stop
  the sitting in the browser, so it cannot become an unbounded session. Before,
  the estimate silently withheld cards the learner had just asked for.
- **Good at the check finishes the card** even though the spec's table only says
  "correct then → finished"; Again/Hard at the check drop it back to normal
  spacing, which is what "else back to normal spacing" describes.
- **No live database change.** The migration is prepared and documented but not
  applied, and no history row has been written.
