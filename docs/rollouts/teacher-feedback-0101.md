# 0101 — teacher feedback on a learner's writing and speaking

Migration: `supabase-b1-b2/migrations/0101_teacher_feedback.sql`
App: `/teacher?tab=feedback` (the console's Feedback tab), `POST /api/teacher/feedback`,
`components/b1b2/TeacherFeedbackCard.tsx` (the learner's view of a comment),
`lib/curriculum/teacher-feedback.ts` (learner reads), and the dashboard badge in
`src/app/dashboard/page.tsx`.

## What changes

- New table `public.teacher_feedback`: one row per comment on **one** piece of
  work. `owner_id` is the learner, `teacher_id` the author, and exactly one of
  `writing_id` / `take_id` / `attempt_id` / `part3_turn_id` is set (CHECK), with
  `kind` tied to that choice (CHECK). All four target foreign keys are
  `on delete cascade`, so a comment cannot outlive the work it describes.
  `teacher_name` is stored on the row (the teacher's display name when they
  wrote it) so an older comment still reads "Teacher feedback from James" after
  a rename, and so the learner never needs to read a teacher's profile.
- `profiles.teacher_feedback_seen_at timestamptz` (nullable): the learner's one
  "I have seen my feedback" marker. The dashboard badge is a comparison against
  it, not a per-row read flag.
- RLS on and **SELECT only** for learners: `teacher feedback own read`
  (`owner_id = auth.uid() or public.is_staff()`). No INSERT/UPDATE/DELETE policy,
  no anon policy, `grant select` only. All writes go through the
  `security definer` RPC below, so a learner cannot write a comment and a teacher
  cannot file one against work that is not that learner's.
- Two new RPCs:
  - `teacher_add_feedback(p_target_kind, p_target_id, p_comment, p_mistakes)` —
    staff-gated (`is_teacher()`), derives the owner from the target row, caps the
    comment at 500 characters and the ticks at 2 **server-side**, writes the
    `teacher_feedback` row, keeps the existing `teacher_status` / `teacher_notes`
    / `teacher_reviewed_at` columns in step on `writing_submissions` and
    `speaking_attempts` (and the `feedback` JSON on `week_speaking_takes`), and
    turns each ticked mistake into a `learner_errors` row
    (`source_type = 'teacher_feedback'`) plus a due `error_review_cards` row
    (`card_format = 'fix_sentence'`, deduplicated on the existing
    `(user_id, category, normalized_key)` rule).
  - `mark_teacher_feedback_seen()` — `auth.uid()` only, sets `now()` on the
    caller's own marker. The column is **not** added to the client UPDATE list,
    so a learner cannot move the marker directly (to hide or to forge the badge).
- `learner_errors_source_type_check` is rebuilt as a superset of 0023's list with
  one added value, `teacher_feedback`, because a ticked mistake must be recorded
  in the same taxonomy the Review queue already reads.
- The 0081 row guard is attached to the new table explicitly (that migration's DO
  loop only saw tables that existed at its replay time).
- `delete_my_learning_data()` is 0100's definition with two marked
  `>>> 0101 teacher feedback` blocks: a direct `delete … where owner_id = v_uid`
  at the weekly-take collection point and the `execute` form on the per-recording
  path. Both are `to_regclass`-guarded so an older live schema still deletes.
  `tests/unit/teacher-feedback-deletion-delta.test.mjs` proves the surviving token
  stream is 0100's.
- `verify_delete_my_learning_data_coverage()` now counts `owner_id` as well as
  `user_id`. This is the **one** predicate that changes from the live definition
  (checked with `pg_get_functiondef` before review); without it, the new table
  would be invisible to the census that is meant to catch exactly this.
- `verify_app_schema()` gains the new table, its columns, its policy, its row
  guard, the profile marker column and both RPCs.
- **No retention change, deliberately.** `cleanup_expired_retention_data` is
  untouched: the 12-month window exists for recorded audio, and a comment carries
  no audio path. Deleting a teacher's comment at 12 months is not what the
  learner-facing retention notice says, so 0101 does not do it.

## Privilege escalation: `profiles.role`

`is_teacher()` and `is_staff()` both read `profiles.role`, so any write path to
that column is the whole staff gate. It is already blocked twice, and 0101
changes neither:

1. **Column grants.** 0003 granted `insert, update` table-wide on `profiles`;
   0006 and 0015 replaced that with an explicit column list
   (`full_name, avatar_url, daily_word_goal, timezone, onboarding_completed,
   placement_result`) that excludes `role`. Live confirms it:
   `has_column_privilege('authenticated','profiles','role','UPDATE') = false`,
   `has_table_privilege('authenticated','profiles','UPDATE') = false`.
2. **Trigger** `protect_profile_role()` (0032) raises on any change to `role`
   made as `authenticated`/`anon`, so even a widened grant would not land.

Both barriers are tested as the real role in
`tests/database/teacher-feedback-0101.sql`, and each was probed by deliberately
breaking it: widening the grant fails the test at the grant assertion, the
migration's own guard raises on the same change, and dropping the trigger while
keeping the narrow grant fails at the trigger assertion. The same block asserts
that the new marker column is **not** client-writable, and that a learner still
cannot call `teacher_add_feedback()` (42501) afterwards.

One subtler point, because it took a CI failure to find it: `anon` holds
Supabase's bootstrap **table-level** UPDATE on every column of every public table.
That is inert for `profiles` — the only policies on that table are
`to authenticated`, so an anon statement never reaches a row — and for `role` the
0032 trigger is a second barrier. The guard therefore asserts on
`authenticated` only, and uses `has_column_privilege` rather than
`information_schema.column_privileges`, which reports neither column-level grants
nor privileges held through PUBLIC and so is the wrong catalog for a security
check. Asserting on `anon` would have failed every apply on a real Supabase
database.

## Rolling-deployment overlap

- **Old app on the new schema**: nothing is dropped, renamed or revoked, and no
  existing row changes. The old app never names `teacher_feedback` or the marker
  column; its `teacher_status`/`teacher_notes` writes still work (0101 writes the
  same columns, additively). Evidence: `tests/unit/teacher-feedback.test.mjs`,
  `tests/unit/teacher-feedback-route.test.mjs`.
- **New app on the old schema**: `lib/curriculum/teacher-feedback.ts` and the
  console queue treat a missing `teacher_feedback` table (42P01/PGRST205) as
  `supported: false` — the console lists the work and says comments cannot be
  saved yet, the learner pages show no teacher block, the badge is 0 — instead of
  throwing. A missing marker column is handled with `isMissingColumn`.
  Evidence: the same unit tests plus `tests/unit/e2e-pool-reset-tables.test.mjs`.
- The one deliberate gap in both directions: teacher comments are unavailable
  until every instance runs the new code. Nothing else degrades.

## Verification

- Unit: `node --test tests/unit/teacher-feedback.test.mjs
  tests/unit/teacher-feedback-route.test.mjs
  tests/unit/teacher-feedback-deletion-delta.test.mjs
  tests/unit/e2e-pool-reset-tables.test.mjs` (limits, target mapping, the badge
  comparison, the route's validation and status mapping, the deletion-function
  and census deltas, the E2E pool's `owner_id` reset).
- SQL (CI db-replay): `tests/database/teacher-feedback-0101.sql` — one target per
  row, owner derived from the work, staff-only writes, the 500-character cap and
  the two-tick limit enforced by the database, Review cards created once and
  deduplicated on a re-tick, learner/staff/anon RLS isolation, the escalation
  checks above, the seen marker, and deletion coverage including "another
  learner's comments are untouched".
- E2E (isolated project): `tests/e2e/teacher-feedback.spec.mjs` — the teacher
  comments in the real console and through the real route, the tick becomes a
  due Review card, the 500/501 boundary, the learner seeing the comment on
  `/week/7` and `/portfolio`, the badge until the marker moves and gone after,
  and a learner getting 403 from the route.
- Compat manifest: `tests/migration-compatibility.json` entry for
  `0101_teacher_feedback.sql`.
- 0100's function-delta proof (`tests/database/part3-function-delta.mjs`) now
  strips later migrations' own marked blocks before comparing, listed in one
  `LATER_ADDITIONS` table, so it still proves exactly "0100's function plus the
  Part 3 blocks and nothing else" after a later migration appends to the same
  function. When no later block is present the byte-for-byte check stands; with
  one present it falls back to a token comparison (removing whole lines leaves
  blank lines behind, and whitespace cannot change SQL semantics).

## Live-checklist before applying to the live project

1. Read-only: the live `verify_delete_my_learning_data_coverage()` body must be
   token-identical to 0101's with the census predicate changed back to
   `c.column_name = 'user_id'`; `delete_my_learning_data()` must be token-identical
   to 0101's with the `>>> 0101 teacher feedback` blocks stripped; and no public
   table may own rows through `owner_id` yet (live currently has none — the
   tables with `owner_id`-like columns are `ai_evaluation_cache.cache_owner_id`,
   which 0081 already clears by `cache_owner_id`, and none else).
2. Read-only: `profiles.role` must not be an `authenticated`-writable column and
   `protect_profile_role()` must exist — the migration's own guard raises if that
   is ever false, but confirming it before the apply keeps the failure out of the
   apply step.
3. Apply through the reviewed migration workflow; the postconditions raise if the
   table is missing RLS, a policy is wrong, the RPC grants are too broad, the
   deletion census does not cover the new table, or `verify_app_schema()` is not
   `covered`.
4. After deploy, one teacher account comments on one learner's writing from a
   preview environment: the learner's `/portfolio` shows "Teacher feedback from
   …", the dashboard shows the badge until the comment is opened, and a ticked
   mistake appears in that learner's Review queue.
