# CI: what runs when, and what blocks a merge

`.github/workflows/ci.yml` runs on every pull request to `main`, every push to
`main` (which is what deploys), the nightly schedule at 03:00 UTC, and manual
dispatch. The schedule still exists because it is what proves the deployable
state is healthy when nobody has pushed; the one job it no longer runs is
`live-prompt-evals` — see [below](#live-prompt-evals-is-manual-dispatch-only).

## Required checks

The required checks include both offline tests and integration tests against the
pinned, isolated E2E Supabase project; they never use the live service-role key.

| Check | What it proves |
| --- | --- |
| `build-and-offline-evals` | lint, syllabus/details validators, offline prompt evaluations, unit suites, migration compatibility evidence and a production build |
| `playwright-e2e` | incrementally applies new migrations to the isolated schema, runs browser tests and the AI, alert, RLS and real-Storage isolation fixtures, then cleans up this run's test users and resets the reusable user pool |
| `rls-isolation` | preserves the required check name and succeeds only after `playwright-e2e` has passed its RLS and Storage fixtures |

The incremental schema apply and all tests using it share one in-job lock on the
isolated E2E project. It is a lock *step*, not a workflow-level `concurrency`
group: GitHub keeps only one pending run per concurrency group, so a third
branch used to cancel the branch that was already waiting.
`scripts/ci-e2e-lock.mjs` now waits for older running `playwright-e2e` jobs
instead. Different branches never cancel each other; the workflow-level group
is scoped to `github.workflow + github.ref + github.event_name`, so pushing a
new commit only cancels superseded runs of that same branch. The lock step runs
before the schema apply, stale-fixture cleanup, seed, browser tests, deletion
fence and RLS/Storage phases, and the job holds it until those phases finish.
Splitting RLS into a later independently locked job would allow another run to
apply different migrations between the browser and isolation phases.

Migrations are applied to the shared E2E project **incrementally only**
(`scripts/apply-e2e-migrations.mjs` runs `supabase db push`, which applies
versions missing from the remote history, and records each applied file's
SHA-256 in a CI-only bookkeeping table so editing an already-applied migration
fails loudly instead of silently testing a stale schema). The E2E schema is
never dropped or rebuilt: full schema replays belong to the disposable local
Postgres in the `isolated-deletion` job, which is also where exact
main-plus-PR schema evidence comes from. A version applied to the shared
project by another branch stays applied; migrations are additive and
backwards-compatible by rule.

The required `rls-isolation` gate runs even if its prerequisite fails, is
skipped or is cancelled, and explicitly fails unless that job succeeded. This
matters because GitHub can otherwise accept a skipped required check. An
entirely cancelled workflow is still cancelled, not proof that any fixture
passed. The critical deletion and weekly-recording browser cases run first; the
remaining invocation excludes those files but runs the rest of the selected
scope. While 0081 is still absent from main, CI first runs the new production
build against hosted 0080, applies 0081, and runs the archived pre-0081
production build against it. These two isolated browser tests use the real
Supabase API and Storage, but the app servers run on the CI runner; they are not
Vercel or production-deployment evidence. All phases hold the same lock and use
run-tagged fixtures. Before the apply, the target guard requires the pinned
project's exact direct host or Supabase session-pooler tenant and rejects
connection-parameter overrides. An unfamiliar connection string fails closed
and must be reviewed, not bypassed. The live schema check is a separate
main/schedule/dispatch job, not a PR build check. It runs only on `main` for
pushes, the schedule, and manual dispatch. Store
`SUPABASE_LIVE_SCHEMA_CHECK_SERVICE_ROLE_KEY` as a secret in the dedicated
GitHub Actions environment `live-schema-check`, and restrict that environment's
deployment branches to `main`. The secret is passed to the `verify_app_schema()`
RPC only; placement safe-view row counts continue to use the read-only anon key.
This environment secret is not available to pull-request or E2E jobs, and the
script fails closed if it is missing.

## PR scope: affected specs, not parallel shards

The shared E2E project is migrated incrementally from `main + this PR` on
every run, and the deletion fence and several fixtures mutate global state.
Parallel Playwright shards would therefore race the schema apply and each
other, so PRs do not shard. Instead `scripts/select-e2e-specs.mjs` builds a dependency graph for each
spec (its imports, then the App Router entries for every URL it visits) and runs
only the specs whose graph contains a changed file. A change to migrations,
curriculum content, `public/`, Playwright helpers/configuration, or an
application file that cannot be attributed to any spec falls back to the full
suite. Workflow, documentation and standalone CI scripts are not app code: they
run no browser specs unless a spec imports the changed script, in which case
the graph selects it normally. Pushes to `main`, the nightly schedule and manual
dispatches always run all specs. The deletion-fence contract is also selected
by dependency, but always runs for a full suite; the AI-limit, issue-alert and
RLS/Storage scripts remain unconditional because they are not Playwright specs.

## Caches and stale fixtures

Every job that installs npm dependencies keeps both the npm download cache
(`actions/setup-node` with `cache: npm`) and an exact `node_modules` cache keyed
by the lockfile and `package.json`. An exact hit skips `npm ci`; any manifest or
lockfile change misses and reinstalls. The E2E job also caches
`~/.cache/ms-playwright` and only downloads Chromium on a miss.

After taking the lock, each E2E run deletes fixture users older than two hours
from the isolated project only. `scripts/cleanup-stale-e2e-users.mjs` requires
the same pinned-project guard as the rest of E2E and only selects the reserved
`e2e-<run>-<attempt>@example.invalid` seed accounts or
`e2e-fixture-…@example.test` accounts carrying the server-controlled fixture
metadata. The cross-run predicate lives in
`scripts/lib/stale-e2e-fixtures.mjs`, separate from the current-run scope used
by the seed and final cleanup. It can never select a normal learner, and it runs
after the lock so it cannot see another active run's users. The existing
end-of-run cleanup still removes the current run's fixtures. Stale deletion is
batched across all stale accounts (one `.in()` delete per table, one
known-prefix Storage listing per owner per bucket, shared remove batches), so
a backlog from cancelled runs costs a handful of queries, not one sweep per
account.

Browser and fixture tests no longer create and delete an auth user per test.
They borrow from a fixed pool of 20 reusable accounts
(`e2e-pool-<slot>@example.invalid`, `scripts/lib/e2e-user-pool.mjs`): the seed
step creates any missing pool accounts once (looked up by those reserved
emails, never by listing every auth user), each test leases a slot that no
other test currently holds, and `acquireTestUser` wipes every learner-data
table (the same `user_id` list as `delete_my_learning_data` /
`verify_delete_my_learning_data_coverage()`, so a new table is covered
automatically) plus that user's Storage objects (list every prefix including
subfolders, paginate, delete in batches of 100, verify, retry once, report
remaining count and prefix; every Storage call has a timeout), then restores
the profile. The acquire fails if any learner row remains. Delete, clean-state
and security tests lease from a reserved exclusive range so they never share a
slot with ordinary specs. `releaseTestUser` returns the slot without deleting
the auth account. Pool accounts belong to no run, so neither stale nor
end-of-run cleanup ever deletes them — end-of-run cleanup deletes only the
run's own seeded/tagged fixtures and resets every pool slot's data. A pool
account is recreated only if a test's own account-deletion flow removed it.
Only CI can use the pool: it requires the verified isolated E2E target and
the shared CI password secret, both fail-closed.

`playwright-e2e` first checks that the isolated project answers (Auth and
PostgREST). If it is unhealthy the job stops with a clear error and does not
take the lock, apply migrations, run Playwright, or clean up. The job itself
is capped at 30 minutes; the Playwright step at 20 minutes and cleanup at 5,
so a hang fails fast instead of sitting on the shared project.

`production-*` jobs only run on manual dispatch with their input ticked, and
`live-prompt-evals` only runs on manual dispatch with its input ticked. They are
not merge gates.

## Why `live-prompt-evals` is not required

It is the only job that spends real Groq tokens, and **it shares one
`GROQ_API_KEY` with the product**: the writing-feedback route calls
`openai/gpt-oss-20b` on the same key. A full pass costs roughly 220k tokens
against a 200k token-per-day organisation cap, so one run consumes the whole
day's budget and learners get 429s until it resets.

Because of that:

- it runs **only on manual dispatch with `live_prompt_evals` ticked**, never on a
  pull request and no longer on a schedule;
- it is **not a required check**, so a quota error or a red model result cannot
  block a merge;
- prompt changes still get a fast, deterministic gate on every PR through
  `npm run eval:prompts -- --offline` inside `build-and-offline-evals`.

The job reports itself: failures list the case ids with the categories the model
actually returned, and a run that cannot start prints its HTTP status (with any
bearer token redacted). Both go to the step summary and to a check annotation,
so the verdict is readable without downloading the job log.

## `live-prompt-evals` is manual dispatch only

**The nightly run is disabled.** The job's condition is

```yaml
if: github.event_name == 'workflow_dispatch' && inputs.live_prompt_evals == true
```

so it never starts on the `schedule` event, and a routine dispatch of the
workflow for some other reason (a production smoke test, say) does not start it
either. To run it, dispatch the workflow and tick **Run the live Groq prompt
gate (spends the day's Groq quota for the app)**.

> **Do not run `live-prompt-evals` while `GROQ_API_KEY` is on the free Groq plan.** One full run uses roughly **220k tokens** — more than the free Groq daily token limit (~200k tokens/day) — and will exhaust the whole day's learner budget before finishing. Keep it un-run until the paid Groq plan is active.

### Why it was turned off

A scheduled run goes off at 03:00 UTC and spends the whole day's Groq budget
before learners wake up, which breaks writing feedback for that day — including
for a manual dispatch of the same job later on. That is a high price for an
unattended canary, and the run it produces has to be read by a person anyway.

In its last three nights the job passed twice and failed once.
[Run 45107954616](https://github.com/jpitt017/fluency-app/actions/runs/45107954616)
(23 Nov 2026) ended in `exit code 1` — the only detail its annotation exposes —
while `build-and-offline-evals`, `playwright-e2e` and `rls-isolation` all passed
on the same commit. That 03:46 run also exhausted the day's Groq budget: the
repo records it as the reason "every writing submission after it failed" (see
the commit that first scoped this job to the schedule). So the canary failed
unattended, spent the budget it shares with the product to do it, and gated
nothing — none of which is worth leaving switched on while the key is metered.

### Re-enabling it

Once `GROQ_API_KEY` is on a paid plan with headroom — enough that one full pass
(roughly 220k tokens) does not eat the day's organisation allowance — bring the
schedule back:

1. In `.github/workflows/ci.yml`, add back to the job's `if:`:

   ```yaml
   if: github.event_name == 'schedule' || (github.event_name == 'workflow_dispatch' && inputs.live_prompt_evals == true)
   ```

2. Keep the dispatch input. It costs nothing and keeps routine dispatches cheap.
3. Update this page and the comment above the job, so the next reader does not
   have to work out which of the two states is current.

Do not re-enable the schedule while the key is still metered to a 200k
token-per-day cap: the first nightly of the month would be indistinguishable
from the outage that turned it off.
