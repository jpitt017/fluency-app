# Rollout: 0103 search_path pins and 0104 anon privilege reduction (Session D, Task 23)

Status: **drafted on branch `arena/e0b90f23-fluency-app`; not applied to live.**
Live apply needs owner approval and goes through `.github/workflows/apply-live-migration.yml` only.

## Evidence (read-only on live project `ebzmkhrssgnzmixfsuso`, 2026-12-08)

- SECURITY DEFINER functions in `public`: 65. Their bodies, `proconfig`, and EXECUTE grants were read with `pg_proc` and `has_function_privilege`. Pre-PR `proconfig` was `search_path=public` (26 functions), `search_path=pg_catalog, public` (about 38), or `search_path=public, pg_catalog` (`verify_app_schema`). None had `pg_temp`.
- Live migration history (`list_migrations`): repo versions 0040–0102 applied, plus timestamp-named migrations (`b1b2_*`, `cefr_alignment`, `extend_schema_guard`, and others). Those timestamp-named migrations are the source of the live-only functions below. See `docs/MIGRATION_HISTORY.md`.
- Every public table has RLS enabled. Anon held full table grants on learner tables with no anon policy, so RLS denied them today.
- The seven `*_safe` views are owned by postgres without `security_invoker`, so they bypass base-table RLS. Anon held SELECT, INSERT, UPDATE and DELETE on all seven. A trial on a disposable copy showed an anon UPDATE and DELETE reaching base rows.
- anon EXECUTE on SECURITY DEFINER functions (18): the 16 revoked by 0104, plus `is_staff()` (kept) and `is_teacher()` (revoked; 0015 revoked it and 0024 granted it to authenticated only, so the anon grant is live drift).
- The 0104 anon-key policies: `badges`, `courses`, `listening_audio_trials`, `modules`, `syllabus_*` (SELECT, true), the "public preview" content tables (SELECT, anon), and `placement_questions` (SELECT, `is_staff()`, anon+authenticated; anon has no base-table SELECT grant, so this policy is dormant for anon).

### Live versus replay (function bodies and names)

- Name level, SECURITY DEFINER: replay has 63 = 62 shared + `import_modules`. Live has 65 = 62 shared + `complete_checkpoint` + `evaluate_badges` + `review_vocab_card`. `import_modules` is absent on live. `complete_checkpoint` is defined in no repo migration. `evaluate_badges` and `review_vocab_card` are SECURITY INVOKER in the repo (0003, 0008) and SECURITY DEFINER on live.
- Body level: an aggregate md5 of `prosrc` over the 62 shared functions differs between live and replay. Per-function examples that differ: `award_xp`, `consume_ai_usage`, `handle_new_user`, `is_staff`, `record_activity`, `refresh_current_week`, `reward_checkpoint`, `touch_skill`, `teacher_set_pilot`, `claim_ai_failure_alert`, `get_ai_usage_status`. Those bodies were changed on live outside the numbered repo migrations (timestamp-named migrations or direct edits). **This PR does not repair them.** 0103 changes configuration only. 0104 changes privileges only.
- Public function counts (live 119, replay 152) include extension functions (pg_trgm 31, pgcrypto 36, plpgsql 3 on replay). The non-definer count gap is not fully reconciled. No proof in this PR depends on it.

## 0103: pin search_path on every public SECURITY DEFINER function

- **Choice: `ALTER FUNCTION ... SET`, not a full rewrite.** Only configuration changes. Bodies are untouched, so nothing 0100 or 0101 wrote is overwritten.
- Pins `search_path = pg_catalog, public, pg_temp` on 64 functions unconditionally and on `complete_checkpoint` and `import_modules` only where they exist.
- Includes `evaluate_badges()` and `review_vocab_card(uuid,review_grade)`, which are INVOKER on the repo and DEFINER on live. Their security mode is not changed.
- Post-check aborts the migration if any public SECURITY DEFINER function is not pinned.
- **Verified on the disposable replay**: 0103 applies cleanly and reruns as a no-op. The post-check passes. The post-check fails when an unpinned definer function is present (a probe function). **`CREATE OR REPLACE` without a SET clause clears `proconfig`** (verified: it returned NULL). Any future full rewrite of a pinned function must restate `SET search_path = pg_catalog, public, pg_temp`.
- **Delta proof (`tests/database/part3-function-delta.mjs`)**: the four 0100 functions now have an exact expected `proconfig` after 0103 (`PINNED_SEARCH_PATH`). It was not bypassed; body, security, and ACL checks are unchanged.
- **CI**: the 0059 and 0101 re-apply rewrites reset those pins. The re-apply block now re-runs 0103 (and 0104) before the delta verify, and proves the pins again.

## 0104: reduce anon to what signed-out pages read

What it does (see the migration header for the full list):

1. Revokes all table and view privileges from anon in `public`.
2. Restores SELECT only on: the 18 tables with an anon SELECT policy, `placement_questions_safe`, `placement_texts_safe`, and `syllabus_week_details_safe`.
3. Revokes EXECUTE from PUBLIC and anon on 16 definer functions: `complete_checkpoint` (guarded), `enforce_output_before_progress`, `evaluate_badges`, `get_ai_eval_cache`, `handle_new_user`, `import_curriculum_preference`, `is_teacher`, `record_activity`, `reveal_error_card_hint`, `review_vocab_card`, the five `reward_*` triggers, `set_ai_eval_cache`, `teacher_get_roster`, and `teacher_submit_review`.
4. Keeps anon EXECUTE on `is_staff()` (used by the dormant anon policy on `placement_questions`).
5. Sets the postgres default ACL so that new tables in `public` grant anon nothing.
6. Post-checks that no definer function except `is_staff` is anon-executable, no relation outside the allowlist has any anon privilege, and no allowlisted relation is writable by anon.

Signed-out reads and why each one is kept or dropped:

| Relation | Reader | Anon SELECT after 0104 |
|---|---|---|
| placement_questions_safe, placement_texts_safe | `lib/b1b2/data.ts` (/onboarding/placement) | kept |
| syllabus_week_details_safe | `lib/curriculum/learner-week.ts:120` (no user guard) | kept |
| syllabus_checkpoints, syllabus_weeks | `lib/curriculum/syllabus.ts` | kept |
| listening_audio_trials | `lib/curriculum/load-listening-audio.ts` | kept |
| syllabus_input_items_safe | `/api/week/reading/gloss` (returns 401 without a user) | dropped |
| syllabus_assessments_safe, syllabus_grammar_items_safe, syllabus_checkpoint_items_safe | no reader in src, lib, components, or scripts | dropped |
| learner tables (profiles, enrollments, attempts, ...) | user-guarded readers only; `proxy.ts` profile read handles errors | dropped |

## Compatibility

Recorded in `tests/migration-compatibility.json`. Both directions are executable:

- **New app on old schema**: `tests/database/anon-signed-out-reads.sql` runs in CI immediately before 0104 applies.
- **Old app on new schema**: the same file runs immediately after 0104 applies. `tests/database/anon-grants-0104.sql` proves the denials, the signup trigger, and the default ACL.
- Unit evidence for the CI compatibility check: `tests/unit/anon-privilege-reduction-0104.test.mjs` and `tests/unit/search-path-pin-0103.test.mjs`.

Overlap risk, recorded in the registry: during a rolling deploy, an old signed-out page that reads a learner table with the anon key gets a permission error where it used to get an empty result. The code audit found no such read on a signed-out path.

## Verified on the disposable Postgres (embedded-postgres 17.9, Supabase stub)

- Full replay 0001→0104 exits 0 (`lab/stub.sql` first).
- Two-direction test: `anon-signed-out-reads.sql` passes before 0104 and after 0104.
- Denial test `anon-grants-0104.sql` passes after 0104 and **fails** on the 0103 state (negative control).
- Pin test `search-path-0103.sql` passes after 0103 and **fails** on the pre-0103 state (negative control).

Not yet verified: the full CI job on a `supabase start` stack (not runnable in this sandbox), the 0100 unit tests after 0103 (run in CI), and `scripts/check-migration-compatibility.mjs` against the base commit (needs a commit).

## Live apply runbook (owner approval required; do not run before approval)

1. Owner approves the PR and this apply.
2. Apply 0103, then 0104, each through `.github/workflows/apply-live-migration.yml`. No typed SQL, `supabase db push`, SQL editor, or ad hoc psql.
3. After each apply: `tests/database/search-path-0103.sql` (0103) and `tests/database/anon-grants-0104.sql` (0104) against live through the read-only checks, plus the signed-out read check from `anon-signed-out-reads.sql` (read-only).
4. Do **not** write `supabase_migrations.schema_migrations` without owner approval.
5. Rollback path: 0103 is reversible by `ALTER FUNCTION ... RESET search_path`. 0104 is reversible by re-granting the revoked privileges. Both need an owner-approved change; neither is automatic.

## Follow-ups (not in this PR)

- Non-definer public functions that anon can still execute (`get_lesson`, `get_curriculum_outline`, `get_checkpoint`, `get_due_cards`, `get_learner_dashboard`, `build_weekly_report`, `get_ai_observability_summary`, and others). They run with anon's RLS. Several look like signed-out content reads, so each needs review before any change.
- Live-only and body drift between live and the repo (see Evidence). Needs a reconciliation migration plan agreed with the owner; no body is rewritten here.
- Sequence privileges for anon (`nextval`), and the default ACL of `supabase_admin` (which also grants anon).
- Whether `evaluate_badges()` and `review_vocab_card()` should be SECURITY INVOKER (the repo's intent) or stay DEFINER (live). Not changed here.
