# Agent instructions

## Never release a week on production, not even briefly

**A week may never be marked `released` on the production project — not for a
test, not for a moment, not "just to check the guard".** `released = true` is
what makes a real learner hear a track and what changes `/week/[n]` from "Audio
coming soon." There is no safe window: the page is live, and a browser can load
it between two statements.

**Scope:** This prohibition applies only to production audio release state
(`listening_audio_trials` and speaking-clip release flags); it does not prohibit
merging or deploying application features and learner content through the usual
PR process. Only the owner changes audio release flags, using the two-key
workflow.

This applies to every route into that flag:

- `update public.listening_audio_trials set released = true …` via the Supabase
  connector or the SQL editor;
- `node scripts/generate-course-audio.mjs --release <n>`;
- the **Course audio — AI trial tracks** workflow with `mode: release`.

To verify approval behaviour, use one of these instead:

1. **Unit tests** — `resolveTrialAudio()`, `releaseTrial()`, `assertNotReleased()`
   and the delete guards are all pure or client-injected, so they can be
   exercised with a fake client. This is the default.
2. **A preview / branch database** — release the fake row there and point the
   pipeline at it.
3. **A fake week number learners cannot open** — e.g. week 31. It is safe for two
   reasons: it is `draft`, so learners cannot open its page, and it has no
   listening script, so `resolveTrialAudio()` returns null even for a released
   row. Before you use a week, check that both are still true.

**Do not count on the week number to keep a track silent.** `resolveTrialAudio()`
is not limited to Weeks 1–4: any course week (1–32) with a listening script plays
as soon as its row is `released`. Week 5 has a script, so its released track plays
for teachers while the week is `draft`, and for learners once the week is published.

If a guard can only be demonstrated by writing to production, the guard is not
tested enough — write the fake-client test. See
[`docs/CONTENT_PIPELINE.md`](docs/CONTENT_PIPELINE.md) §6, "Approval rules".

The scripts enforce part of this themselves: `release` and `revoke` refuse a
production target unless `ALLOW_PRODUCTION_RELEASE=1` is set, so an ad-hoc local
command cannot flip a live week by accident. The workflow additionally needs the
`allow_production_release` checkbox **and** the phrase `release to learners` in
`production_ack`; do not set either one to "see if it works".

Because the variable *grants* the bypass, never give it job-wide scope in a
workflow that also runs tests: export it on the one release/revoke step that
needs it. A job-wide `ALLOW_PRODUCTION_RELEASE` is inherited by the test step,
where it turns "production must be refused" into a pass-through and the suite
fails with *Missing expected rejection* — that is exactly how course-audio run
45258656177 broke. `tests/unit/listening-audio-approval.test.mjs` now pins the
answer with an explicit `allowProductionRelease: false` and checks the rule holds
for every value of the variable, so it cannot come back silently.

## Never send trial SQL to the live project

**SQL sent through the Supabase connector commits immediately. It does not roll
back, and an explicit `begin;` … `rollback;` around it does not roll it back
either.** The connector does not run your script as one interactive
transaction: `rollback;` is accepted, returns success, and changes nothing.
Whatever the statements before it did is already live.

So the rule is not "be careful with transactions". It is: **never send trial,
probe or exploratory SQL to the live project at all.** Not a `select` that
creates something, not a constraint swap "to see if the pattern matches", not an
insert to check a limit — if the statement can change anything, it does not go
to production unless it is the reviewed migration itself.

This has already gone wrong. A migration was about to be written to widen a
`CHECK` constraint, and the pattern matching the existing constraint was probed
on live first, wrapped in `begin;`/`rollback;`. It committed. Live ended up with
a schema change its migration history did not record, and it took a manual
revert to put back — safe only because the table happened to be empty.

To check what SQL will do, use one of these instead:

1. **A unit test or the replay in CI** — the `Isolated migration and
   learner-data deletion` job replays every migration against a fresh
   `supabase start` database, so a migration that does not apply cleanly fails
   there, not on production. A pattern that has to match an existing constraint
   name can be proven against the replayed schema.
2. **A preview / branch database** — probe freely; nothing is live.
3. **Read-only inspection of live** — `information_schema`, `pg_constraint`,
   `pg_get_constraintdef()` and the `list_migrations` tool are safe, because they
   only read. This is how to discover the real constraint name *without*
   changing it.

Then apply the reviewed migration file itself through the **Apply reviewed
migration** workflow, once, after telling the owner the plan. The workflow
records it in `supabase_migrations.schema_migrations` so a fresh replay and live
agree.

If you are unsure whether a statement is read-only, it is not.

## Live migrations go through the workflow, never typed SQL

The only way to change the live schema is the manual **Apply reviewed migration**
workflow ([`.github/workflows/apply-live-migration.yml`](.github/workflows/apply-live-migration.yml)).
Its inputs are the migration file path on `main`, the file's SHA-256, the
reviewed `main` commit and a confirmation phrase. It checks the protected
`production` environment, the owner's approval, main CI and the exact bytes; runs
a read-only connection and precondition check; then applies the file and its
numeric history row in one `psql --single-transaction` with
`sslmode=verify-full` and the pinned Supabase root CA. See
[`docs/CONTENT_PIPELINE.md`](docs/CONTENT_PIPELINE.md) §3.1.

**Never apply a live migration by typed or pasted SQL.** That means no
Supabase connector `execute_query` or `create_migration`, no SQL editor paste,
no `supabase db push`, and no ad-hoc local `psql` against the live project. The
migration is reviewed in a PR, merged to `main`, and applied from that exact
`main` commit by the workflow. Typed SQL is how `0061` acquired a timestamp
version and how a `begin;`/`rollback;` probe committed by accident; the workflow
removes both the hand-typed payload and the hand-written history row.

## Backwards-compatible database migrations

From now on, every migration and its application changes must support both
sides of a rolling deployment: the old app must keep working with the new
schema, and the new app must keep working with the old schema. This includes
reads, writes, permissions/RLS, Storage and data deletion—not just startup or
a schema-check RPC. Design and test the overlap so deployment needs neither a
maintenance gate nor downtime.

Use additive expand/contract changes, compatibility shims and staged
backfills as needed. Do not remove or rename objects, tighten constraints or
revoke privileges while an old deployment may still need them. A later
contract step is allowed only after the old consumers have retired and its
own compatibility and rollback plan is reviewed. Test both app/schema pairs,
including failure and retry paths. If compatibility cannot be demonstrated,
stop and agree a safe plan with the owner rather than assuming a fast rollout
is safe.

A migration that rewrites an existing function in full (as 0090, 0100 and their
predecessors do) cannot be re-applied *after* a later migration has appended to
that function: the re-apply would drop the newer branch, and its own coverage
postcondition is right to fail. Do not put such a migration in CI's
"re-apply the additive migrations" block, and do not weaken its postcondition to
make that order pass. Prove replay-safety on the newest additive migration
instead, and cover every re-application order that can actually occur in the
full replay. (0100-after-0101 is the worked example; 0041-after-0044 is the same
shape and is already excluded, with a comment saying so.)

For each new or changed migration, register executable tests for both app/schema
pairs and describe any overlap risk in `tests/migration-compatibility.json`.
The PR CI check runs those tests; it verifies evidence exists, not that the
chosen tests cover every relevant behavior. Review the migration, permissions,
Storage, deletion and operational rollback explicitly as well.

## Choice answers are final on the first check; typed answers get two tries

**Fixed-choice items are final on their first Check: show the answer, the
authored reason and `whyNot` straight away (as one line when both teach the same
rule, see `lib/curriculum/feedback-lines.mjs`), and count the item as answered even
when it is wrong. Typed items keep two tries.** This applies to grammar and
vocabulary choices and gaps, reading/listening choices, and the gloss checks.

**The one exception is the word-box gap text** (the vocabulary step "Complete
the text", where each gap opens a box of words): its gaps keep two tries, like
typed items. No other choice item does.

For any other choice item there is no retry-only state and no second-check gate in the
browser, saved-answer restoration, progress counts, task completion, adaptive
branches or Review. For a typed item, the first wrong Check returns only the
retry instruction and hint; the second Check reveals the answer and teaching.
A typed item is final when it is correct or has had that second Check.

**Some typed answers use no try.** An answer is not a mistake when it is correct
English in another form or in other words than the question asks for, or when
nobody could check it. It gets no cross and uses no try. See
`lib/curriculum/open-answer.mjs` and `lib/curriculum/open-answer-check.ts`.

Keep the client, marking routes, saved-answer gates and finish/progress logic on
the same rule, and test both paths: a wrong choice is final immediately, while
a wrong typed first try is not. Do not reintroduce a generic two-try rule for
all questions.

## Open weeks, AI calls and content files

- **Open weeks:** every API route that takes a week or returns a week's content
  calls `checkWeekOpen()` (`lib/curriculum/week-access.ts`) before any content
  lookup, AI check or save. Pages use `canViewWeek()`. A route without the check
  needs a written reason in `tests/unit/week-access-routes.test.mjs`.
- **One Groq client:** app code calls Groq only through `createGroqClient()`
  (`lib/b1b2/groq-client.ts`), which keeps the time limits. Make a new client for
  each request. `tests/unit/groq-client.test.mjs` checks this.
- **Content loaders:** app code reads course files through
  `lib/curriculum/content/`, never by file name. Browser code must not import the
  loaders: they hold answers and draft weeks. See
  [`docs/CONTENT_PIPELINE.md`](docs/CONTENT_PIPELINE.md) §4.1a.

## This repo's other standing rules

- Follow [`docs/WEEK_CONTENT_CHECKLIST.md`](docs/WEEK_CONTENT_CHECKLIST.md) for
  course-content completeness and learner visibility. No week may be marked
  `ready` unless `node scripts/check-week-content.mjs` passes for it; pilot
  weeks are learner-visible and report gaps as warnings; draft
  weeks stay hidden from learner routes.
- Read the Next.js guidance block below before writing app code; this Next.js
  version differs from most training data.
- One branch per task, from `main`; open a small PR and let CI run.
- Each new behaviour gets a test. `course-audio` is a **public** bucket, so
  `released` is the only learner-side gate and nothing untested ships there.
- **Before adding a migration, check the newest number on `main`, in
  `supabase_migrations.schema_migrations` on live, and in every open PR that
  touches `supabase-b1-b2/migrations/`** — a version number must be unique
  across all three. Two migrations once claimed `0040` (`ai_failure_alerts`
  and `vocabulary_attempts`): live could record only one, so a fresh replay
  could never reproduce it. `ai_failure_alerts` is now `0045`.
- **For every new migration, use numeric `NNNN_name` and record it in live `supabase_migrations.schema_migrations` under the same numeric version (e.g. `0050`), never a timestamp; leave existing history rows unchanged.** Apply it only through the **Apply reviewed migration** workflow, following [`docs/CONTENT_PIPELINE.md`](docs/CONTENT_PIPELINE.md) §3.1: the workflow runs the reviewed file and its numeric history row in one psql transaction, so no apply tool writes a timestamp that needs a hand correction. Never edit an applied migration file (`0020` is the frozen example).
- **Any future change to live migration history — a version/name correction, a backfill, a deletion or a rename — requires the owner's explicit approval first.** Read-only checks (`list_migrations`, `information_schema`) are fine; a write to `supabase_migrations.schema_migrations` is not fine without approval. Migration 0061's apply tool wrote a timestamp and the row was corrected by hand to `0061`; that incident is recorded in [`docs/MIGRATION_HISTORY.md`](docs/MIGRATION_HISTORY.md) §"0061 apply record" and must not be repeated.
- **Before applying a migration that replaces a function, save the live
  `pg_get_functiondef(...)` output for comparison.** Capture it before the
  migration runs and keep it with the rollout notes or PR context so the new
  definition can be diffed against what production actually had, not against
  memory or an older repo copy.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
