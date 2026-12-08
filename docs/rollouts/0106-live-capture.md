# 0106 live capture (read-only, 2026-12-08, project ebzmkhrssgnzmixfsuso)

Read-only `pg_proc` / `pg_policies` / `storage.buckets` queries, captured before
0106 is written. Nothing here was changed on live. `md5` is `md5(pg_get_functiondef(oid))`.

## Functions 0106 revokes (authenticated + public EXECUTE)

| sig | md5 | rettype |
|---|---|---|
| enforce_output_before_progress() | 9dce34f4085220d70b5f4c220a6c9bb4 | trigger |
| handle_new_user() | 7227b12a32eab1ee3314e90fe6e0794b | trigger |
| import_curriculum_preference() | 0ac31934950fefafa33983e787bbb795 | trigger |
| record_activity(uuid,date) | d2fcebc50221034b3480761798b6f023 | integer |
| reward_checkpoint() | f63c2965bb3e48d0f043bc5c8fa186ea | trigger |
| reward_lesson_completion() | e6d6dae4e1fb33a6f394193eb22e89e2 | trigger |
| reward_speaking_attempt() | 4c67636159e852f3d6d60e08193ed492 | trigger |
| reward_writing_submission() | ca63b910a4cfb453c252d6c58aca7f8c | trigger |

All eight were `auth_exec=true, anon_exec=false, public_exec=false, sr_exec=true` on live.

## Non-definer functions 0106 pins (`ALTER FUNCTION ... SET search_path`)

| sig | md5 | rettype |
|---|---|---|
| touch_updated_at() | b82e3973d4e542c0f887238c74bad51d | trigger |
| level_for_xp(integer) | 1959817bfd9ad51315f992a8dfe1fa7c | learner_band |
| get_learner_dashboard() | 3f961de4b7eb09a9b637dfb02ac02ec5 | jsonb |
| strip_answer_fields(jsonb) | 9e267d4e6bafe44af773c5de8cafa5b8 | jsonb |
| import_course(jsonb) | 9fc93524fe1e004981e2a560aaf19700 | uuid |
| import_assessments(jsonb) | cc0b8130d1a1dee9ab706730586b3d7d | jsonb |
| get_due_cards(integer) | 6486a3f5713a12fd7947900066d98a9f | record |
| get_due_cards(integer,text) | af3752d620d82145740a901dc2ce4ade | record |
| get_ai_observability_summary(integer) | da560c51cda0fea99645c71fb4397164 | jsonb |

All nine had `proconfig = NULL` on live.

## Policy and bucket state

`is_staff()` (md5 8429a35897e3b8a895528a3d23ca6742, boolean, STABLE, definer):
anon EXECUTE `true`, authenticated EXECUTE `true` — revoked from anon by 0106.

`placement_questions` policies on live:
- `placement_questions_staff_read` — {authenticated}, SELECT, `is_staff()` (stays untouched)
- `public read placement questions` — {anon,authenticated}, SELECT, `is_staff()`
  → 0106 narrows the roles to {authenticated}; the USING expression is kept
  byte-for-byte (`is_staff()`), and only the roles change.
- anon has **no SELECT privilege** on the base table (`has_table_privilege` = false, live).
- authenticated HAS SELECT (`true`, live).

`storage.objects` policies on live touching course-audio:
- `public read course audio` — {anon,authenticated}, SELECT, `(bucket_id = 'course-audio'::text)`
  → dropped by 0106 (the app plays audio by public URL only; scripts that list
  the bucket use the service role, which bypasses RLS).
Other storage policies (issue-attachments staff read, recordings own *, week speaking recordings staff read) are untouched.

`storage.buckets`: `course-audio` is `public = true` — unchanged (public-bucket URL playback depends on it).

## Authenticated-executable definer count

29 on live (the Security Advisor's 30 was taken before 0105 dropped
`complete_checkpoint`). Eight of the 29 are revoked by 0106; the other 21 keep
authenticated EXECUTE (app RPCs, nested owner calls, or asserted by tests).

## Addendum (2026-12-08, disposable rehearsal replay, PG 16.2)

The migration was replayed from scratch (0001→0106) on a disposable PostgreSQL
with a Supabase stub (roles, auth.users, auth.uid()/auth.role(), storage tables,
foldername()). Trigger bindings assumed by the post-check were verified in the
replay via pg_trigger:

| trigger | function | table |
|---|---|---|
| lesson_progress_output_gate | enforce_output_before_progress | public.lesson_progress |
| on_auth_user_created | handle_new_user | auth.users |
| profiles_default_prefs | import_curriculum_preference | public.profiles |
| checkpoint_reward | reward_checkpoint | public.checkpoint_attempts |
| lesson_progress_reward | reward_lesson_completion | public.lesson_progress |
| speaking_attempt_reward | reward_speaking_attempt | public.speaking_attempts |
| writing_submission_reward | reward_writing_submission | public.writing_submissions |

Note: `get_due_cards(integer, text)` is **live-only drift** — no migration in
this repo creates it, and the source md5 is recorded above. A fresh replay does
not have it, so 0106 pins it only when it exists (and asserts the pin wherever
it is present). The seven other functions 0106 pins unconditionally exist in
every replay.

## Addendum (2026-12-08, owner follow-up Q1/Q2)

`consume_ai_usage(p_endpoint text, p_units integer)` — md5
ecaf161cf40667ff005c08979a3455a5, SECURITY DEFINER, proconfig already
`search_path=pg_catalog, public, pg_temp`. Live body already raises
`22023` when `p_units` is null, `< 1` or `> 20` (units are integer, so
`p_units < 1` is exactly `p_units <= 0`). 0106 does not rewrite it.

`get_ai_eval_cache(text)` — md5 eb728c020d490e3760d64aa6d5cdd96d.
`set_ai_eval_cache(text,text,text,jsonb)` — md5 0372e7e35f205f81fe945b967c008904.
Both DEFINER, proconfig `search_path=pg_catalog, public, pg_temp`, both owner-scoped
in their bodies: the cache key is stored as `v_owner::text || ':' || p_cache_key`
and every read/write filters `cache_owner_id = v_owner` (auth.uid()); a null uid
returns null/no-op. Cross-learner planting or reading is not possible. The app
never calls these raw functions (lib/b1b2/eval-cache.ts uses the owner-scoped
0081 pair). 0106 revokes authenticated EXECUTE on both; service_role keeps its grant.
