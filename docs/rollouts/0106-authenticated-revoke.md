# 0106 authenticated revoke, placement-policy narrowing, course-audio listing drop

Security advisor follow-up (Task 24). Migration: `0106_authenticated_revoke_and_audio_listing.sql`.
Live project ebzmkhrssgnzmixfsuso was captured read-only beforehand
(see `docs/rollouts/0106-live-capture.md`). **The migration is applied to live
only by the owner through `apply-live-migration.yml`, never by this session.**

Status 2026-12-08: migration written and rehearsed; **not applied to live**.

## What 0106 does

1. **REVOKE EXECUTE from authenticated and PUBLIC** on the eight SECURITY DEFINER
   functions that are only reached by triggers or from inside other definer
   functions (service_role keeps its explicit grant):
   `enforce_output_before_progress()`, `handle_new_user()`,
   `import_curriculum_preference()`, `record_activity(uuid, date)`,
   `reward_checkpoint()`, `reward_lesson_completion()`,
   `reward_speaking_attempt()`, `reward_writing_submission()`.
   Trigger EXECUTE checks happen at CREATE TRIGGER time, not at fire time
   (proven by `tests/database/authenticated-revoke-0106.sql`: the signup trigger
   still creates profiles and the lesson-completion trigger still awards XP).
   1b. **REVOKE authenticated EXECUTE on `get_ai_eval_cache(text)` and
   `set_ai_eval_cache(text,text,text,jsonb)`** (service_role keeps its grant;
   PUBLIC and anon were already revoked by 0104). The live bodies are already
   owner-scoped — `v_owner`-prefixed keys and a `cache_owner_id = auth.uid()`
   filter (captured 2026-12-08) — so cross-learner planting/reading via these
   functions was never possible. Nothing in the app calls them anyway: every
   call site uses the owner-scoped 0081 pair `get_owned_ai_eval_cache` /
   `set_owned_ai_eval_cache` (`lib/b1b2/eval-cache.ts`, user JWT). Only the
   privileged rollout/CI tooling references the raw pair. The owned pair is
   unchanged and keeps authenticated EXECUTE.
2. **REVOKE anon EXECUTE on `is_staff()`** (owner-approved 2026-12-08). Authenticated
   keeps EXECUTE; the staff-read RLS policies depend on it.
3. **Narrow `"public read placement questions"`** on `public.placement_questions`
   from `{anon,authenticated}` to `{authenticated}`. Only the roles change; the
   USING expression stays exactly `is_staff()` and the policy name is unchanged.
   Owner approval condition (verified): anon has **no SELECT privilege** on the
   base table (live, 2026-12-08).
4. **Pin `search_path = pg_catalog, public, pg_temp`** on the eight non-definer
   functions that had none. `get_due_cards(integer, text)` is live-only drift and
   is pinned only when it exists. `pg_trgm` stays in `public`, untouched.
5. **DROP `"public read course audio"`** on `storage.objects` (the `{anon,authenticated}`
   SELECT policy that let anyone list/read every object in the public
   `course-audio` bucket through the Storage API). The bucket stays
   `public = true`; the app plays audio by public URL only
   (`lib/b1b2/audio.ts`), which needs no storage policy; the scripts that list
   the bucket run with the service role, which bypasses RLS.
   5b. **Replace `verify_app_schema()`** with the 0101 definition minus exactly
   one expected policy entry (`storage|objects|public read course audio`);
   the proconfig is re-pinned as 0103 left it. Without this the declared-object
   guard fails every fresh replay and every live call after 0106. No other list
   entry or behaviour changes. This is the only function body in 0106.
6. **Post-check** inside the file: aborts unless the revokes hold, service_role
   keeps its grant, the app-RPC keep-list stays executable, no definer is
   anon-executable, the pins hold, the placement policy matches the expected
   authenticated-only shape, no anon-role policy references `is_staff()`, the
   course-audio policy is gone, and the seven trigger bindings are intact.

## What 0106 deliberately does NOT do (owner decisions, 2026-12-08)

- `record_activity(own_id, future_date)` — **not** given a `p_day > current_date`
  guard. Revoke-only treatment (and record_activity itself is now revoked from
  authenticated).
- `log_ai_request()` — **not** given an `estimated_cost_usd` clamp / `status_code`
  sanity check. Unchanged; keeps authenticated EXECUTE.
- `consume_ai_usage()` — **not** rewritten: the latest live body already raises
  `22023` on `p_units` null, `< 1` (i.e. `<= 0`, units are integer) or `> 20`.
  2026-12-08: the owner asked for the `p_units <= 0` guard "starting from the
  latest live body, keeping SET search_path"; the guard already exists
  (`p_units < 1` ≡ `p_units <= 0` for integer units), so 0106 does not rewrite a
  working body. The behaviour is pinned by regression tests in
  `authenticated-revoke-0106.sql` section C2 (`0`, `-3` → `22023`; the normal
  path with 1 unit counts `ai_usage_events`).
- `consume_ai_usage`, `review_vocab_card`, `mark_error_card_mastered`,
  `evaluate_badges`, `is_teacher` — all keep authenticated EXECUTE (see audit
  table). `evaluate_badges()` is called by the speaking and writing routes with
  the user's JWT.
- `is_teacher()` keeps both authenticated and (pre-existing) anon denial — it was
  already revoked from anon by 0104.

## Audit table (29 authenticated-executable definers on live, 2026-12-08)

29 because the advisor's 30 was written before 0105 dropped `complete_checkpoint`.

### Revoked (10)

| function | class | callers (verified by grep) | decision |
|---|---|---|---|
| `enforce_output_before_progress()` | definer trigger fn, `lesson_progress_output_gate` | trigger only (public.lesson_progress) | REVOKE authenticated+PUBLIC |
| `handle_new_user()` | definer trigger fn, `on_auth_user_created` | trigger only (auth.users) | REVOKE |
| `import_curriculum_preference()` | definer trigger fn, `profiles_default_prefs` | trigger only (public.profiles) | REVOKE |
| `record_activity(uuid,date)` | definer | only from inside other definer functions (`reward_lesson_completion`, `touch_skill`) | REVOKE (body NOT rewritten — owner) |
| `reward_checkpoint()` | definer trigger fn, `checkpoint_reward` | trigger only (public.checkpoint_attempts) | REVOKE |
| `reward_lesson_completion()` | definer trigger fn, `lesson_progress_reward` | trigger only (public.lesson_progress) | REVOKE |
| `reward_speaking_attempt()` | definer trigger fn, `speaking_attempt_reward` | trigger only (public.speaking_attempts) | REVOKE |
| `reward_writing_submission()` | definer trigger fn, `writing_submission_reward` | trigger only (public.writing_submissions) | REVOKE |
| `get_ai_eval_cache(text)` | raw eval-cache reader (owner-scoped body on live) | none in app; `lib/b1b2/eval-cache.ts` uses `get_owned_ai_eval_cache` | REVOKE (owner decision 2026-12-08) |
| `set_ai_eval_cache(text,text,text,jsonb)` | raw eval-cache writer (owner-scoped body on live) | none in app; `lib/b1b2/eval-cache.ts` uses `set_owned_ai_eval_cache` | REVOKE (owner decision 2026-12-08) |

All eight trigger/owner-internal functions were `authenticated EXECUTE = true`,
`anon EXECUTE = false`, `service_role EXECUTE = true` on live (kept). The two
raw eval-cache functions were `authenticated EXECUTE = true` (granted 0081),
`service_role EXECUTE = true` on live (kept).

### Kept (19) — authenticated EXECUTE retained

| function | callers |
|---|---|
| `apply_fsrs_review(...)` | `app/api/srs/review/route.ts`, `lib/b1b2/data.ts`, `lib/b1b2/week-vocab-review.ts` (user-JWT RPC) |
| `apply_review_grade(...)` | `app/api/srs/review/route.ts`, `lib/b1b2/data.ts`, `lib/b1b2/week-vocab-review.ts` |
| `consume_ai_usage(text,integer)` | `lib/b1b2/ai-guard.ts` (user-JWT RPC). Body NOT rewritten (owner) |
| `evaluate_badges()` | `app/api/speaking/evaluate/route.ts`, `app/api/writing/correct/route.ts` |
| `get_ai_usage_status()` | `app/api/ai/usage/route.ts` |
| `is_staff()` | RLS staff-read policies (`placement_questions_staff_read`, …); CALLER-scoped boolean |
| `is_teacher()` | tests; caller-scoped boolean (anon already denied by 0104) |
| `log_ai_request(...)` | `lib/b1b2/observability.ts` — body NOT rewritten (owner) |
| `mark_error_card_mastered(uuid,text)` | `app/api/review/check-rewrite/route.ts` |
| `mark_teacher_feedback_seen()` | `components/b1b2/TeacherFeedbackCard.tsx` |
| `refresh_current_week()` | `app/api/week/refresh/route.ts`, `app/dashboard/page.tsx` |
| `reserve_issue_report()` | `app/api/issues/route.ts` |
| `reveal_error_card_hint(uuid)` | `app/api/review/check-rewrite/route.ts` |
| `review_vocab_card(uuid,review_grade)` | no app caller by design; pinned by `tests/database/live-drift-0105.sql` (0105) |
| `teacher_add_feedback(text,uuid,text,jsonb)` | `app/api/teacher/feedback/route.ts` (staff RPC) |
| `teacher_get_data_deletion_generations()` | `lib/b1b2/data.ts` |
| `teacher_get_roster()` | `lib/b1b2/data.ts` |
| `teacher_set_pilot(uuid,boolean)` | `app/api/teacher/pilot/route.ts` |
| `teacher_submit_review(text,uuid,text,text,text,text)` | `app/api/teacher/review/route.ts` |

Every one of the 21 is scoped to `auth.uid()` or is a staff-only boolean, and
every one is needed by the deployed app or pinned by an existing proof.

### Non-definer pins (9)

`touch_updated_at()`, `level_for_xp(integer)`, `get_learner_dashboard()`,
`strip_answer_fields(jsonb)`, `import_course(jsonb)`, `import_assessments(jsonb)`,
`get_due_cards(integer)`, `get_due_cards(integer, text)` (live-only, conditional),
`get_ai_observability_summary(integer)` — all had `proconfig = NULL` on live.

## Owner decision record (2026-12-08)

- **Eval-cache answer (Q1, 2026-12-08):** the raw `get_ai_eval_cache` /
  `set_ai_eval_cache` functions are NOT called by the app — every call site
  uses the owner-scoped 0081 pair (`lib/b1b2/eval-cache.ts`,
  `get_owned_ai_eval_cache` / `set_owned_ai_eval_cache`, user JWT). The live
  bodies of the raw pair are already owner-scoped (`v_owner::text || ':' ||
  p_cache_key`, `cache_owner_id = auth.uid()` filter; confirmed 2026-12-08),
  so the cross-learner planting / reading path the brief worried about does
  not exist on live. 0106 revokes authenticated EXECUTE on the raw pair
  anyway (service_role keeps its grant for the privileged rollout/CI tooling).
  No app call sites changed.
- **consume_ai_usage answer (Q2, 2026-12-08):** `p_units <= 0` is already
  rejected on live (`p_units < 1` raises `22023`, and units are integer, so
  this is exactly `p_units <= 0`). 0106 does NOT rewrite the body; the
  regression tests were added instead (`authenticated-revoke-0106.sql` C2:
  `0` and `-3` fail with `22023`; one unit is counted for the learner).
- **Follow-ups kept (Q3):** the `log_ai_request` `estimated_cost_usd` clamp /
  `status_code` sanity check, and the `record_activity` future-date guard,
  stay out of 0106 and remain owner-gated follow-ups.
- **Course-audio public URL (2026-12-08):** `tests/e2e/course-audio-public-url.spec.mjs`
  fetches the CI-seeded silent-WAV fixture by the exact public URL pattern
  `lib/b1b2/audio.ts` builds (`/storage/v1/object/public/course-audio/...`)
  with no auth headers and expects 200 audio bytes. It runs in CI after the
  local stack is up.
- **0106 also carries the `verify_app_schema()` allowlist correction** (0101
  body minus exactly the expected course-audio policy entry; proconfig
  re-pinned as 0103 left it) — owner-approved 2026-12-08.

- **Approved**: revoke anon EXECUTE on `is_staff()` and narrow
  `"public read placement questions"` to `{authenticated}` (USING kept byte-for-byte).
  Conditions: (1) confirm live that anon has no SELECT grant on the base table —
  done, false; (2) change only the roles; (3) rewrite the (E) assertion in
  `anon-grants-0104.sql` and add signed-out placement proofs — done
  (`tests/database/anon-grants-0104.sql` sections E and E2); (4) signed-out home
  and placement E2E must stay green — enforced in CI.
- **Carry-on approved**: the remaining 0106 scope (8 revokes, the search_path pins,
  the course-audio policy drop, and the `verify_app_schema()` allowlist update
  needed to keep the guard honest after the drop).
- **Not approved**: the `record_activity` future-date guard and the
  `log_ai_request` cost clamp. Neither is in 0106.

## Verification

- Disposable rehearsal (embedded PG 16.2 with a Supabase stub built for this):
  full 0001→0106 replay from scratch, then `verify-replay-schema.sql`,
  `search-path-0103.sql`, `anon-signed-out-reads.sql` (pre-0104 and post),
  `anon-grants-0104.sql`, `live-drift-0105.sql`,
  `authenticated-revoke-0106.sql`, `delete-learning-data.sql`, plus a re-apply
  of 0106 (idempotent) and its proof again. All green (2026-12-08), including
  the C2 `consume_ai_usage` regression assertions and the ten-function denial.
- `tests/database/authenticated-revoke-0106.sql` proves the denials (42501) for a
  signed-in learner on all ten functions, that the signup and reward triggers
  still fire, the app RPC keep-list still executes, `consume_ai_usage` rejects
  `p_units` 0 and -3 (`22023`) and counts the normal path, a signed-out visitor
  reads `placement_questions_safe` (with rows) and cannot read the base table, no
  anon-role policy references `is_staff()`, the placement policy matches the
  narrowed shape, a planted `course-audio` object is invisible to anon, the
  pins hold, and the triggers are all bound.
- `anon-grants-0104.sql` (E) now asserts anon is denied `is_staff()` too, and
  (E2) asserts the signed-out placement read still works.
- CI (`.github/workflows/ci.yml`): the 0106 proof runs right after
  `live-drift-0105.sql`, and the idempotent re-apply + proof run in the
  re-apply block. The compatibility unit test
  (`tests/unit/authenticated-revoke-0106.test.mjs`) runs in the
  migration-compatibility job. `tests/migration-compatibility.json` records
  0106 with both directions.
- Not run here: the full E2E suite (no Docker/Supabase stack in this sandbox) —
  it runs in CI on this PR, including the signed-out home and placement specs.

## Apply runbook (owner approval required)

1. Owner merges the PR; the owner applies 0106 through
   `.github/workflows/apply-live-migration.yml` (no typed SQL, no `supabase db
   push`, no SQL editor).
2. After the apply: run `tests/database/authenticated-revoke-0106.sql` and
   `anon-grants-0104.sql` against live (same proofs used on the replay), plus
   `anon-signed-out-reads.sql` as read-only, and call `public.verify_app_schema()`
   (it must report `covered = true`).
3. The course-audio drop does not affect public-URL playback (bucket stays
   public); the service-role bucket scripts are unaffected.

## Rollback

Each piece is reversible by a new owner-approved migration: re-grant EXECUTE to
the eight functions; re-create `"public read placement questions"` with anon in
`roles` (name and USING unchanged); re-create `"public read course audio"`
(definition in `0008_feedback_srs_cache_audio.sql`); `ALTER FUNCTION ... RESET
search_path` on the pinned functions (including `get_due_cards(integer, text)`);
and restore the 0101 `verify_app_schema()` body. Live migration history is
never edited.

## Follow-ups (not in this PR)

- `record_activity` future-date guard and `log_ai_request` cost clamp: optional
  hardening, **owner approval required**; currently rejected/skipped.
- Live-only drift: `get_due_cards(integer, text)` exists on live and nowhere in
  the repo. 0106 pins it but does not reconcile its body or origin; a future
  reconciliation migration should either adopt or drop it.
- Sequence privileges for anon and the `supabase_admin` default ACL (carried
  from 0104's follow-ups).
