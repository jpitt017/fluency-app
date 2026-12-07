# 0100 — spoken "Discuss and decide" (Part 3) turns

Migration: `supabase-b1-b2/migrations/0100_speaking_part3_turns.sql`
App: `/api/speaking/part3/turn` (capture one spoken turn), `/api/speaking/part3/recording/[turnId]`
(playback), the reworked `ConversationalSpeakingLab`, Part 3 as a required part on the
Weeks 1–4 pages, and a per-week Part 3 scenario in Labs for all 32 weeks.

## What changes

- New table `public.speaking_part3_turns`: one row per recorded discussion turn.
  Authenticated learners get **SELECT only** (own rows, staff via `is_staff()`);
  all inserts/updates go through the two service-role RPCs and deletion through
  `delete_my_learning_data`, because the 0081 Storage fence trusts `uploading`
  reservation rows — a learner-writable table would bypass the reserve RPC's
  turn cap and deletion lock,
  key `<user id>/part3/<week 1-32>/<turn uuid>.<ext>` in the existing private
  `speaking-recordings` bucket. The key is allocated by the global
  `allocate_recording_key` UUIDv8 sequence and reserved before upload, exactly
  like the 0080 weekly takes.
- New service-role-only RPCs `reserve_speaking_part3_turn` / `finish_speaking_part3_upload`
  (12 turns per week, 30-minute stale-reservation recovery, deletion-lock refusal).
- The 0081 row guard is attached explicitly (its DO loop predated the table).
- The four affected functions are written out **in full** as `CREATE OR REPLACE`
  definitions in 0100 (reviewable, no `pg_get_functiondef` string surgery):
  `guard_pending_data_deletion_storage` and `list_late_deletion_files` are the
  0081 originals; `delete_my_learning_data` and `cleanup_expired_retention_data`
  are the definitions the migrations up to 0099 produce (0024 originals plus the
  0041/0044/0080/0081/0090 patches — verified byte-exact against the live
  read-only catalog before authoring). Only the blocks marked
  `>>> 0100 part3` / `<<< 0100 part3` are added, and grants/security settings are
  restated unchanged after each function.
- The additions: the Storage fence accepts a fresh `uploading` Part 3 reservation
  in both reservation checks (after a completed deletion, and under the enabled
  legacy fence); `delete_my_learning_data` collects the Part 3 paths and deletes
  the rows; `cleanup_expired_retention_data` expires them on the 12-month window;
  `list_late_deletion_files` protects fresh Part 3 objects after a completed
  deletion.
- `delete_my_learning_data` deliberately does NOT clear `pilot_learners`:
  pilot membership is an entitlement, not learning data. The coverage census
  excludes that table on purpose and the live pre-0100 function never deleted
  it; the delta proof strips that one guarded line from both sides before its
  token comparison, and `tests/database/speaking-part3-turns-0100.sql` asserts
  the roster row survives Delete my data.
- `tests/database/part3-function-delta.mjs` (CI) captures the live definitions
  just before 0100 is applied and asserts afterwards that 0100's definitions
  minus the marked blocks are token-identical to the captured pre-0100 ones,
  and that the live functions now equal 0100's written definitions exactly.
- No new bucket: the deletion listers/workers keep their two-bucket hardcoding.

## Rolling-deployment overlap

- **Old app on the new schema**: the old app never names the new table, RPCs or
  key shape; the patched fence accepts weekly-take reservations exactly as before.
  Evidence: `tests/unit/speaking-part3.test.mjs`, `tests/unit/part3-turn-route.test.mjs`.
- **New app on the old schema**: every read/write of `speaking_part3_turns`
  tolerates its absence — the turn route's reservations fail closed with a 409
  (the page shows "cannot be saved now"), the evaluate route saves the Part 3
  attempt without a recording reference (as Labs did before 0090), and
  `loadRecordings` simply has no Part 3 rows. Evidence: the same unit tests plus
  `tests/unit/week-work-storage.test.mjs`.
- Key allocation is the same non-cycling sequence in both directions, disjoint
  from old-app UUIDv4 keys, so a request spanning the schema expansion cannot
  collide; neither counter is reset on deletion or restore.

## Verification

- Unit: `node --test tests/unit/speaking-part3.test.mjs tests/unit/part3-turn-route.test.mjs`
  (path helpers, per-week scenario generator for all 32 weeks, shared partner
  prompt, the turn route's reserve→transcribe→reply→upload→finish ordering,
  quota-before-reservation, reservation cleanup on failure, no Storage key in
  any response).
- SQL (CI db-replay): `tests/database/speaking-part3-turns-0100.sql` (RPC
  contract, canonical-key check constraint, turn cap, stale recovery,
  deletion-lock refusal, the patched fence accepting/rejecting Part 3 objects
  after a completed deletion and under the legacy fence, RLS owner/staff/anon,
  deletion coverage) and the Part 3 fixture in
  `tests/database/delete-learning-data.sql`.
- Compat manifest: `tests/migration-compatibility.json` entry for
  `0100_speaking_part3_turns.sql`.

## Live-checklist before applying to the live project

1. Read-only check against live `pg_get_functiondef`/`pg_proc` for
   `guard_pending_data_deletion_storage`, `delete_my_learning_data`,
   `cleanup_expired_retention_data` and `list_late_deletion_files`: the live
   bodies must be token-identical to the corresponding definitions written in
   0100 with the `>>> 0100 part3` blocks stripped, and `speaking_part3_turns`
   must not yet appear in any of them.
2. Apply through the reviewed migration workflow; the postconditions raise if
   any patch did not apply, coverage is not `covered`, a policy is missing, or
   the RPC grants are wrong.
3. After deploy, one signed-in learner records one Part 3 turn on a preview
   project: the row is `ready`, `/api/speaking/part3/recording/[turnId]` returns
   a 302 to a 60-second signed URL, and "Finish and get feedback" stores the
   attempt with the turn's `audio_path`.
