# Live drift report (read-only)

- Date: 2026-12-08
- Live project: `ebzmkhrssgnzmixfsuso` (English Fluency B1-B2)
- Repo state: `main` at `9d54a1a` (PR #154 merged 0103 and 0104; PR #156 merged the Prisma removal). Live has 0103 and 0104 applied (`list_migrations`, 2026-12-08). Migration **0105** resolves owner decisions 1 to 5 in the repo. It is not applied to live yet.
- Scope: function bodies, security mode and anon/authenticated execute on live, compared with the latest repo definition of each function. Owner decisions for Session D, Task 23; decisions 1 to 5 are in migration 0105 (see **Status after 0105** below).
- This report changes nothing on live. The read-only findings below were made with SELECTs on `pg_proc`, `pg_policies` and `has_function_privilege`. Migration 0105 is the repo change that resolves five of them; its live starting point is in `docs/rollouts/0105-live-capture.md`.

## How this was checked

1. **Live side:** `pg_proc` (`prosecdef`, `prosrc`, `proconfig`) and `has_function_privilege('anon' | 'authenticated', oid, 'EXECUTE')`, read-only.
2. **Repo side:** the last `CREATE [OR REPLACE] FUNCTION` for each name in `supabase-b1-b2/migrations/`, in file order. This is a static reading, not a replay. A replay on a disposable database would confirm it, but would not change the findings.
3. **Comparison:** an exact md5 of the body, and an md5 after removing `--` comments and all whitespace. Where the normalised md5 matches, the two bodies have the same tokens and differ only in formatting or comments.
4. The 7 functions whose normalised body differs were read in full on both sides.

Live has 65 SECURITY DEFINER functions in `public`. 19 of them have a repo definition, and `complete_checkpoint` has none.

## Summary

| Group | Functions |
|---|---|
| Same body, same security mode, formatting or comments only (10) | `award_xp`, `handle_new_user`, `is_staff`, `record_activity`, `reward_checkpoint`, `reward_speaking_attempt`, `reward_writing_submission`, `teacher_set_pilot`, `touch_skill`, `claim_ai_failure_alert` |
| Byte-identical (3) | `is_teacher`, `reserve_issue_report`, `enforce_output_before_progress` |
| **Body differs on live (6 + 1 live-only)** | `consume_ai_usage`, `get_ai_usage_status`, `reward_lesson_completion`, `evaluate_badges`, `review_vocab_card`, `import_modules`, and the live-only `complete_checkpoint` |

Security mode differs for three functions: `evaluate_badges` and `review_vocab_card` are DEFINER on live and INVOKER in the repo, and `import_modules` is INVOKER on live and DEFINER in the repo.

Neither 0103 nor 0104 repairs any of these bodies. 0103 pins `search_path` and 0104 changes EXECUTE grants. CI's replay therefore does not reflect live for these functions.

## Status after 0105

Item numbers below are the section numbers of this report. Owner decision numbers are those of Session D, Task 23.

| Item | Function | Owner decision | Status in the repo after 0105 | Live |
|---|---|---|---|---|
| 1 | `complete_checkpoint` | 1: drop | **Resolved.** 0105 drops it. | Not yet dropped. The drop needs owner approval through the apply workflow. |
| 2 | `evaluate_badges` | 2: repo matches live | **Resolved.** 0105 writes the live body: DEFINER, auth guard, pinned `search_path`. | No change. Live behaviour is the same. |
| 3 | `review_vocab_card` | 4: live definition into the repo | **Resolved.** 0105 writes the live body: fixed ladder, DEFINER, pinned `search_path`. | No change. No behaviour change. |
| 6 | `reward_lesson_completion` | 3: restore the output gate on live | **Resolved.** 0105 writes the repo body (output gate) with the pinned `search_path`. | Changes when applied: streak credit needs `output_submitted`. |
| 7 | `import_modules` | 5: keep live, record the note | **Documented, not changed.** 0105 does not touch it. | No change. Live stays INVOKER with no anon or authenticated EXECUTE. |
| 4 | `consume_ai_usage` | Not in 0105 | **Open.** Clock ordering, Low. | No change. |
| 5 | `get_ai_usage_status` | Not in 0105 | **Open.** Clock ordering, Low. | No change. |

Items 4 and 5 were not in the owner's 0105 scope, so nothing changes for them. Anon-executable non-definer functions (below) also stay open, as the note on `get_due_cards` says.

## The differing functions

Risk ratings are for the current live database. "Correct" is my reading of the evidence, not a decision. Changing live needs owner approval.

### 1. `complete_checkpoint`: live only, no repo source

- **Live:** SECURITY DEFINER. Any signed-in user can call it. It writes an `evaluated` checkpoint attempt and awards 150 XP. The overall score and quiz numbers come from the caller. It does not check that `p_speaking_attempt_id` or `p_writing_submission_id` belong to the caller. It has no check for an already-completed checkpoint, so repeat calls award repeat XP. Anon execute is true, but the function raises for a null `auth.uid()`.
- **Repo:** no definition in any migration.
- **Callers:** none in `src`, `lib`, `components`, `scripts` or `tests`.
- **Correct version:** neither. There is no source to compare, and the live version trusts client-supplied results.
- **Risk: High.** A signed-in learner can forge checkpoint records and inflate XP by calling the RPC directly.
- **Owner decision:** drop it, or rebuild it from source with ownership checks, a once-per-checkpoint guard and server-side scoring. Do not change live without approval.
- **Resolved in 0105 (owner decision 1: drop).** The repo has no source to rebuild and no app caller in any version, so 0105 drops it. Live is not dropped until the owner approves the apply.

### 2. `evaluate_badges`: security mode and an auth guard differ

- **Live:** SECURITY DEFINER, with `if auth.uid() is null then raise` at the top. Badge insert and `award_xp` run with owner rights.
- **Repo** (`0003_rls.sql`): SECURITY INVOKER, no guard. The only grant on `user_badges` for `authenticated` is SELECT, and the only policy is SELECT. A learner therefore cannot insert a badge row under the repo version.
- **Callers:** `src/app/api/speaking/evaluate/route.ts` and `src/app/api/writing/correct/route.ts`. Both ignore the RPC error (`const { data: badgeCodes } = …`).
- **Correct version:** live. The repo version would fail silently for any learner who earns a badge, which means badges would stop being awarded without any visible error.
- **Risk:** Medium for anyone who rebuilds from the repo: badges silently stop being awarded. Low on live, because the function is guarded.
- **Action:** a later migration should bring the repo in line with live: DEFINER, the auth guard, and a pinned `search_path` (0103 already pins it on live). Owner review is needed first, because this raises privilege inside the function.
- **Resolved in 0105 (owner decision 2).** The repo now has the live body: DEFINER, the auth guard, and the pinned `search_path`. Live behaviour does not change.

### 3. `review_vocab_card`: different scheduler

- **Live:** SECURITY DEFINER with an auth guard. It schedules on a fixed ladder of 1, 3, 7, 14, 30 and 60 days, and "hard" halves the ladder interval. It does not update `last_review_at`.
- **Repo** (`0008_feedback_srs_cache_audio.sql`): SECURITY INVOKER. It schedules with SM-2-style ease and repetition counts, and updates `last_review_at`.
- **Callers:** none in `src`, `lib` or `components`. The app grades vocabulary through `apply_review_grade` (`lib/b1b2/week-vocab-review.ts`) and `apply_fsrs_review` (`lib/b1b2/data.ts`).
- **Correct version:** neither matters to learners today. Two scheduling algorithms exist, and the live one is not documented anywhere.
- **Risk: Low.** Dead code with an anon-executable surface that raises for anon.
- **Owner decision:** drop it, or align it with the FSRS path.
- **Resolved in 0105 (owner decision 4: write the live definition into the repo).** The repo now has the live fixed-ladder body, DEFINER with the pinned `search_path`. No behaviour change. The app does not call it.

### 4. `consume_ai_usage`: clock is read after the lock on live

- **Live:** reads `clock_timestamp()` after `pg_advisory_xact_lock`.
- **Repo** (`0035_ai_pilot_limits.sql`): reads the clock in the DECLARE block, before the lock. Everything else is the same.
- **Correct version:** live. A request that waited on the lock keeps a timestamp taken before the lock in the repo version, which can misorder the one-minute window.
- **Risk: Low.** The window can be off by the lock wait time.
- **Action:** align the repo to live in a later migration.
- **Not in 0105.** Still open. The owner did not include this in the 0105 decisions.

### 5. `get_ai_usage_status`: `clock_timestamp()` vs `now()`

- **Live:** `clock_timestamp()`. This matches live `consume_ai_usage`, which reads the clock after the lock.
- **Repo** (`0035`): `now()`, which is transaction start and therefore before the lock.
- **Correct version:** live, for the same reason as item 4. The two functions are consistent with each other on live.
- **Risk: Low.** Same as item 4.
- **Action:** align the repo to live with item 4.
- **Not in 0105.** Still open, with item 4.

### 6. `reward_lesson_completion`: streak credit without output

- **Live:** calls `record_activity` on every completion. A learner can build a streak on a lesson completed without output.
- **Repo** (`0015_sixteen_week_syllabus.sql`): calls `record_activity` only when `new.output_submitted` is true. The comment reads "streak advances only when output is submitted."
- **Correct version:** repo. It matches the output-before-progress rule. `enforce_output_before_progress` is byte-identical on both sides and already blocks completion of output-required lessons without output. The repo version closes the gap for lessons that do not require output.
- **Risk: Medium-low.** Streak inflation on lessons with `output_required = false`.
- **Owner decision:** restore the output gate on live, or record that live is intended.
- **Resolved in 0105 (owner decision 3: restore the output gate on live).** The repo body from 0015 is the target, with the pinned `search_path`. **Behaviour change when applied:** a completed lesson with no speaking or writing attempt (`output_submitted` false) no longer advances the streak. XP, skill and enrollment updates are unchanged.

### 7. `import_modules`: security mode and body differ

- **Live:** SECURITY INVOKER. Anon and authenticated execute are both false. Only service role or owner can run it.
- **Repo** (`0018_revised_grammar_plan.sql`): SECURITY DEFINER, with EXECUTE revoked from public, anon and authenticated (`0004`).
- **Callers:** none in `src` or `scripts`.
- **Correct version:** live's security mode is the safer default for a seeding function. The body differs and I did not review it line by line.
- **Risk: Low.** Nothing outside service role can reach it on live.
- **Action:** review the body line by line before anyone re-seeds from the repo. 0103 pins `search_path` on it, which is harmless for an INVOKER function.
- **Owner decision 5: keep live as it is, note only.** Not changed by 0105, and nothing is changed on live. The repo's `0018` definition is still DEFINER, so a replay differs from live for this function. That is accepted and recorded here.

## Anon-executable non-definer functions on live

All 46 rows have `has_function_privilege('anon', …, 'EXECUTE') = true`. None is SECURITY DEFINER. Non-definer functions run with the caller's RLS, so anon sees only what RLS allows.

| Group | Functions | Signed-out page needs it? |
|---|---|---|
| App-called, learner data | `get_due_cards` (2 overloads) | **The signed-out home page does call it**, via `loadReviewQueue()` in `src/app/page.tsx`. The home page renders for signed-out visitors (`signedIn` flag). The body filters by `auth.uid()`, so anon gets no rows. The page does not need the result. **Before any revoke, `loadReviewQueue` must handle a failed call.** |
| App-called, staff | `get_ai_observability_summary` | No. Staff dashboard only, through `loadObservabilitySummary`. The body scopes to `auth.uid()`, and the only SELECT policy on `ai_request_logs` is for authenticated (own rows or staff). Anon gets zeros. |
| Not referenced by app code | `build_weekly_report`, `ensure_vocab_cards`, `get_checkpoint`, `get_curriculum_outline`, `get_learner_dashboard`, `get_lesson` | No. No callers in `src`, `lib` or `components`. `get_lesson` appears only in `lib/b1b2/types.ts`. `get_checkpoint` and `get_curriculum_outline` return curriculum content that anon can already read through the table allowlist in 0104. |
| Helpers and trigger functions | `level_for_xp`, `strip_answer_fields`, `limit_direct_issue_insert`, `protect_current_week`, `protect_profile_role`, `touch_updated_at` | No. Trigger functions raise or no-op when called directly. |
| Extension (pg_trgm) | 31 functions: `gin_*`, `gtrgm_*`, `similarity*`, `word_similarity*`, `strict_word_similarity*`, `set_limit`, `show_limit`, `show_trgm` | No. Not app-facing. EXECUTE is the extension default. Out of scope here. |

Caveat: the "not referenced" column comes from grep over `src`, `lib` and `components`. A call built from a variable name would not show up.

## Corrections to earlier notes

- `is_teacher` is byte-identical on both sides. The earlier note saying it differs was wrong.
- `reserve_issue_report` is byte-identical too. It was listed as differing.
- `evaluate_badges` and `review_vocab_card` are not live-only. Both exist in the repo, as SECURITY INVOKER.
- `complete_checkpoint` is the only live-only definer with no repo source.
- `import_modules` was not on the earlier list. Live is INVOKER, the repo is DEFINER, and the bodies differ.
- Many earlier md5 mismatches were formatting or comments only: the 10 functions in the first group of the summary table.

## Relation to 0103, 0104 and 0105

- 0105 writes the live bodies of `evaluate_badges` and `review_vocab_card`, and the repo body of `reward_lesson_completion` (output gate). It drops `complete_checkpoint`. After 0105 is applied, a replay builds those three functions as live will be, apart from `import_modules`.

- 0103 pins `search_path` on live definers and does not change bodies. None of the 7 differing functions is repaired.
- 0104 removes anon EXECUTE from definers and does not change bodies either.
- CI's replay builds `evaluate_badges` and `review_vocab_card` as INVOKER, and `import_modules` as DEFINER. The replay therefore does not match live for those three.
- `get_due_cards` stays anon-executable after 0104, because 0104 touches only definers. Any future revoke of it must first handle the failed-call path in `loadReviewQueue`.

## Owner decisions and status

1. `complete_checkpoint`: **drop.** Done in 0105 (repo). Live drop waits for owner approval through the apply workflow.
2. `evaluate_badges`: **repo matches live** (DEFINER, auth guard, pinned `search_path`). Done in 0105. Live unchanged.
3. `reward_lesson_completion`: **restore the output gate on live.** Done in 0105 (repo). Live change waits for owner approval. It changes streak credit for lessons completed without output.
4. `review_vocab_card`: **write the live definition into the repo.** Done in 0105. No behaviour change.
5. `import_modules`: **keep live as is**, with a note. Recorded here. Nothing changed on live.
6. `consume_ai_usage` and `get_ai_usage_status`: align the repo to live's clock ordering (Low). **Not in 0105. Still open.**
7. `get_due_cards`: before any anon revoke, confirm `loadReviewQueue` handles a failed call on the signed-out home page. **Still open.**
