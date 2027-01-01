# Before Weeks 5+ go live

The pilot teaches **Weeks 1–4 only**. Nothing in this file blocks the pilot: every
cap below fails closed, so a week outside 1–4 is refused or simply has no stored
row rather than saving something wrong. But each one has to be dealt with
**before any week 5+ page, task, attempt or recording is opened to learners.**

> **Migration 0112 changes all twelve database sites below to Weeks 1–32.** It is
> written and tested, but §1 and §2 stay true for the live database until the
> owner applies it. See [`rollouts/week-limits-0112.md`](rollouts/week-limits-0112.md).
> The app limits in §3 are the next step, after that.

This list is exhaustive for the pilot-week cap as of 2026-12-07, audited
read-only against the live project (`pg_constraint`, `pg_proc`, `pg_trigger`)
rather than from the migrations alone. The cap appears in three shapes, and
**twelve database sites** carry it today:

| Shape | Sites | Where |
| --- | --- | --- |
| `check (week_number between 1 and 4)` | 9 | §1 |
| `p_week_number not between 1 and 4` in an RPC | 2 | §2 |
| a `week-speaking/[1-4]/` key pattern in a `storage.objects` trigger | 1 | §2 |

Checked on 2026-12-07: the live `pg_constraint` query returns exactly the nine
CHECKs in §1 and no other capped one; `pg_proc` finds the cap in
`claim_week_sentence_check` and `reserve_week_speaking_take` only; and the one
trigger whose body carries the pattern is `guard_week_speaking_storage_object`.
**0101 adds nothing to this list** — `public.teacher_feedback.week_number` is
already `null or between 1 and 32`, and the table is cleared by
`delete_my_learning_data()`.

`tests/unit/migration-history-docs.test.mjs` fails if a new migration adds a
tenth capped CHECK and this file is not updated. It scans the `week_number
smallint … check` shape only, so the RPC and Storage-pattern sites below are
held by a separate assertion naming them, not by the scan.

## 1. Database CHECK constraints that stop at 4

Widen each `week_number between 1 and 4` to `between 1 and 32`, the range
`syllabus_weeks.week_number` and the newer learner-work tables already use.

| Table (`public.`) | Constraint | Added by | What the rows hold |
| --- | --- | --- | --- |
| `week_grammar_attempts` | `week_grammar_attempts_week_number_check` | `0042` | Every weekly grammar answer, and every Participle-check answer (`pp-<verb>-<t>`). Read back to choose the next Participle check. |
| `week_vocabulary_attempts` | `week_vocabulary_attempts_week_number_check` | `0040` | Weekly vocabulary answers. |
| `week_input_answers` | `week_input_answers_week_number_check` | `0043` | Reading, listening and gloss-check answers. |
| `week_skill_completions` | `week_skill_completions_week_number_check` | `0049` | One completion row per learner, week and skill. |
| `week_sentence_practice` | `week_sentence_practice_week_number_check` | `0059` | "Use it" and vocabulary sentence checks and their two-try state. |
| `week_speaking_attempts` | `week_speaking_attempts_week_number_check` | `0060` | Weekly speaking attempts saved on the account. |
| `week_speaking_flows` | `week_speaking_flows_week_number_check` | `0080` | One durable speaking flow per learner and week. |
| `week_speaking_takes` | `week_speaking_takes_week_number_check` | `0080` | The take ledger (first, retry, structure) behind a flow. |
| `week_speaking_checks` | `week_speaking_checks_week_number_check` | `0080` | The AI check ledger for speaking takes. |

Nine live constraints, matching the live `pg_constraint` census on 2026-12-07.

Already wide, so do **not** widen them again:

- `writing_submissions.week_number`, `speaking_attempts.week_number` and
  `writing_drafts.week_number` (`0090`: `null or between 1 and 32`);
- `week_input_submissions.week_number` and `profiles.current_week` (`0031`);
- `mediation_attempts.week` (`0023`), `week_output_submissions.week_number`
  (`0029`), `listening_audio_trials.week` (`0038`), and the syllabus/content
  tables (`0019`, `0020`, `0022`).

Widening a CHECK is an **expand** step, so it is safe for the rolling deployment:
the old app keeps writing weeks 1–4 and stays valid, the new app may write 5+.
Apply the reviewed widen migration first, deploy the app change second. No
contract step is needed — a narrower "back to 1–4" CHECK would be the only
thing that could break an old deployment, and it is not planned.

## 2. RPC guards with the same cap

These are `security definer` functions whose bodies reject a week outside 1–4
before they touch the widened tables. Save the live `pg_get_functiondef(...)`
output first (AGENTS.md), then replace both in one reviewed migration:

- `public.claim_week_sentence_check` (`0059`): `p_week_number not between 1 and 4`
  raises `Invalid sentence check`. Its item-id patterns are also week-shaped
  (`^W<week>-U[12]$`, `^V<week>-S[12]$`).
- `public.reserve_week_speaking_take` (`0080`): `p_week_number not between 1 and 4`
  raises `Invalid weekly speaking recording`.
- `public.guard_week_speaking_storage_object` (`0080`) — a trigger on
  `storage.objects`, not an RPC, so a `pg_proc`-only audit misses it. Its
  `v_pattern` hard-codes `week-speaking/[1-4]/…`, and the body is a security
  barrier: anything that does not match the pattern is waved through without
  the deletion-lock check. Widening the tables without widening this pattern
  leaves week 5+ uploads unprotected rather than rejected, so change it in the
  same migration as the table CHECKs, not later. It is called by Storage's own
  insert, so it must stay `security definer` with the
  `revoke all … from public, anon, authenticated` that 0080 sets.

## 3. Application caps in the same release

These do not need a migration but must change with the same app deployment, or
weeks 5+ will quietly behave like an unscheduled week:

- `src/app/api/participle/mark/route.ts` — a Participle-check answer is only
  stored for weeks 1–4, so history (and therefore next-session verb choice)
  stops growing outside the pilot weeks.
- `src/app/api/week/sentence/example/route.ts` — done: the week may be 1–32, and
  the shared check `checkWeekOpen()` decides if it is open.
- `lib/curriculum/week-sentence-practice.ts` — returns no support for a week
  above 4.
- `lib/b1b2/week-speaking-recordings.mjs` — the Storage path pattern is
  `week-speaking/([1-4])/…` and `week > 4` throws `Weekly recordings cover
  weeks 1–4.` A widened table with an unchanged path rule would still refuse
  week 5+ recordings.
- `lib/curriculum/listening-audio.ts` — play counting and track paths require
  `1 <= week <= 4`.
- `lib/curriculum/part3-conversation.ts` — `week <= 4` decides which weeks load their
  Part 3 discussion.
- `lib/curriculum/learner-grammar.ts` — `weekNumber <= 4` decides whether "Use
  it" needs AI support; review it for 5+ rather than widening blindly.
- `src/app/curriculum/weeks/[week]/page.tsx` — `weekNumber <= 4` gates the
  listening/reading `inputContent` block, so a week 5+ teacher preview loses
  those panels silently rather than failing.
- `src/app/api/week/sentence/route.ts` and `.../sentence/example/route.ts` —
  both read the course content loaders, so a week 5+ sentence check has no item
  bank behind it until that week's content is added.
- `scripts/lib/course-audio/speaking-trial.mjs` (`[1, 2, 3, 4]`) and
  `scripts/lib/course-audio/delete-guard.mjs` (`speaking-week-[1-4]-…`) — the
  authoring and delete-guard scripts for speaking clips are pinned to the pilot
  weeks; extend them before generating audio for a new week.

This section is a convenience list, not the exhaustive one: its items were
found by grepping the current tree for `1 and 4`, `[1-4]`, `<= 4` and `> 4` near
week handling, and a new cap written in a different shape will not appear here.
The database sites in §1–§2 are the ones the CI test can hold; treat a green
run as proof about those, not about the app.

## 4. Content, readiness gate and prompts

- `supabase-b1-b2/content/curriculum/week-content-status.json` keeps weeks 5+
  as `draft`, and `canViewWeek()` (`lib/curriculum/week-content-status.mjs`)
  sends a learner to `notFound()`. That is the right gate to flip, but only
  after section 1–3 are done and the week's content exists: AGENTS.md requires
  `node scripts/check-week-content.mjs` to pass before a week is marked
  `ready`. Teachers and admins can already preview a draft week.
- Done: API routes refuse a closed week with `checkWeekOpen()`
  (`lib/curriculum/week-access.ts`). A new route that takes a week must call it.
- Done: the content loaders are in `lib/curriculum/content/`, and a new week
  group is added there (`docs/CONTENT_PIPELINE.md` §4.1a). Weeks 5+ still need
  authored, teacher-reviewed content and a syllabus row before the page stops
  saying "coming soon".
- The speaking plan card reads published weeks only
  (`lib/curriculum/speaking-routes.json`), because it runs in the browser. A
  teacher who previews a draft week sees the general plan lines there, until the
  page sends the week's own plan from the server.
- The AI level guards say "use only grammar from Weeks 1–4 or the current
  week"; extend that list as each new week is authored.
- `docs/CONTENT_PIPELINE.md` §4 covers authoring Weeks 1–4; add the Weeks 5+
  authoring and review steps there before content work starts.

## Pilot known issue: speaking and week unlocking

The speaking ✓ on the week overview requires both the Part 2 long turn and a
finished Part 3 discussion. Week unlocking still uses the older rule:
`refresh_current_week()` checks the speaking submission marker written when
Part 2 is checked, alongside writing and reading or listening. Therefore the
next week can open even if Part 3 is unfinished. Task 18a intentionally leaves
this database rule unchanged. If the pilot shows that the difference matters,
align `refresh_current_week()` with the speaking ✓ in a later reviewed
migration, following the normal live-migration workflow.
