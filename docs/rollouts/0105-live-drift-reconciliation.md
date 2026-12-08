# 0105: live-drift reconciliation (Session D, Task 23)

Status: in the repo, **not applied to live**. Applying it needs owner approval through the
**Apply reviewed migration** workflow (`.github/workflows/apply-live-migration.yml`). Nothing in
this change writes to live.

## What it does

The owner approved five decisions from `docs/rollouts/live-drift-report.md`. Migration
`supabase-b1-b2/migrations/0105_live_drift_reconciliation.sql` carries them all:

| Owner decision | Function | 0105 change | Live behaviour when applied |
|---|---|---|---|
| 1 | `complete_checkpoint(text,jsonb,integer,integer,uuid,uuid)` | `DROP FUNCTION IF EXISTS` | Removed. No app version calls it (git history of every fetched ref searched). |
| 2 | `evaluate_badges()` | `CREATE OR REPLACE` with the live body, SECURITY DEFINER, pinned `search_path` | None. Same as live. |
| 3 | `reward_lesson_completion()` | `CREATE OR REPLACE` with the 0015 body (output gate), pinned `search_path` | **Changes.** Streak credit needs `output_submitted`. |
| 4 | `review_vocab_card(uuid,review_grade)` | `CREATE OR REPLACE` with the live body (fixed ladder), pinned `search_path` | None. Same as live. |
| 5 | `import_modules(jsonb)` | Not touched. Live stays INVOKER with no anon or authenticated EXECUTE. | None. The repo's 0018 definition still differs, and that is recorded. |

Rules followed:

- Every `CREATE OR REPLACE` sets `search_path = pg_catalog, public, pg_temp`.
- No GRANT or REVOKE. `CREATE OR REPLACE` keeps the owner and the existing EXECUTE grants, so no
  privilege is added or removed on live, and no rolling-deploy grant changes.
- The three bodies were captured read-only from live before the migration was written:
  `docs/rollouts/0105-live-capture.md`. The md5 of each stored `prosrc` is recorded there.
- Replay-safe: re-running the file changes nothing. The post-check at the end aborts if the result
  is not the reconciled state.

## The behaviour change to review first

Decision 3 changes live. Today a completed lesson advances the streak whether or not output was
submitted. After 0105, it advances only when `output_submitted` is true, which happens when a
speaking or writing attempt exists for that lesson. A lesson with `output_required = false` and no
attempt therefore stops adding to the streak. The XP, skill and enrollment updates are unchanged.
This is the owner's decision; this note records its effect.

## Verification (disposable replay, PostgreSQL 17.9)

- Full replay of 0001 to 0105 in order, with the same hooks as CI's isolated-deletion job, the same
  verify steps, and the same re-apply block (0043, 0044, 0059, 0101, 0102, 0103, 0104, then 0105).
- `tests/database/live-drift-0105.sql` (new, transactional, rolled back): the three functions are
  SECURITY DEFINER with the pinned `search_path`, their stored bodies hash to the expected md5s,
  there is no PUBLIC or anon EXECUTE, the reward trigger is still bound, `complete_checkpoint` is
  gone, the vocab ladder (1, 3, 7, 14, 30, 60) holds, a learner cannot grade another's card, the
  streak badge is awarded through the definer, and the streak gate works in both directions.
- `tests/unit/live-drift-0105.test.mjs` (new, 16 tests): the migration's shape, the bodies against
  the captured live md5s, the reward body against 0015, the post-checks, the compatibility evidence
  for both directions, and the CI wiring.
- Existing proofs still pass on the 0105 replay: `search-path-0103.sql`, `anon-grants-0104.sql`,
  `anon-signed-out-reads.sql`, `verify-replay-schema.sql`, the part-3 function delta, and
  `delete-learning-data.sql` (delete coverage is unchanged by 0105).

## Not done by 0105 (still open)

- `consume_ai_usage` and `get_ai_usage_status` clock ordering (report items 4 and 5). Not in the
  owner's 0105 decisions.
- The anon-executable non-definer RPCs, including `get_due_cards`. Any revoke needs the
  `loadReviewQueue` failed-call check first.

## Before applying to live

1. Owner approval of this migration through the apply workflow, with the exact file SHA-256 and
   the reviewed main commit.
2. Owner has accepted the streak change (decision 3).
3. Compare `pg_get_functiondef` for the four functions on live with `docs/rollouts/0105-live-capture.md`
   immediately before the apply, read-only.
