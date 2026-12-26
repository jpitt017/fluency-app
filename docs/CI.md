# CI: what runs when, and what blocks a merge

`.github/workflows/ci.yml` runs on every pull request to `main`, every push to
`main` (which is what deploys), the nightly schedule at 03:00 UTC, and manual
dispatch. The schedule still exists because it is what proves the deployable
state is healthy when nobody has pushed; the one job it no longer runs is
`live-prompt-evals` — see [below](#live-prompt-evals-is-manual-dispatch-only).

## Which jobs run (Task 45)

The `changes` job (`.github/scripts/ci-changes.mjs`, self-tested on every run;
rules also pinned by `tests/unit/ci-changes.test.mjs`) decides whether a
**pull request** needs the heavy jobs:

| Change | `build-and-offline-evals` | `playwright-e2e` (browser + RLS/Storage) | `isolated-deletion` (migration replay) |
| --- | --- | --- | --- |
| Draft PR (anything) | runs | work steps skipped, says "E2E skipped" | skipped |
| Docs, unit tests, eval-fixture text only | runs | work steps skipped, says "E2E skipped" | skipped |
| App, UI, route, `lib/`, curriculum JSON, item banks, prompts, E2E files | runs | runs | skipped |
| Migrations, SQL, `tests/database`, RLS/deletion/migration files, `package*.json`, `ci.yml` | runs | runs | runs |
| Any path the rules do not recognise, an empty diff, or a diff that fails | runs | runs | runs |
| Push to `main`, schedule, manual dispatch | runs | runs | runs |

Marking a draft **Ready for review** starts a new run with the heavy jobs, and
every push after that runs them. Curriculum content is not docs: a change to
the curriculum JSON or item banks runs the validators, the week-content check,
the unit tests (all in `build-and-offline-evals`) and E2E.

`playwright-e2e` is never skipped on purpose. When it is not needed, its work
steps are skipped, the job succeeds, and its summary and an annotation say
"E2E skipped", so a green tick there is not a test result. If the `changes` job
itself fails, `playwright-e2e` is skipped and `rls-isolation` fails, so a broken
filter blocks the merge instead of waving it through. On `main` a newer push
never cancels an older run; on PR branches it does.

## Required checks

The required checks include both offline tests and integration tests against a
fresh, job-local Supabase stack; they never use the live service-role key.

| Check | What it proves |
| --- | --- |
| `build-and-offline-evals` | lint, syllabus/details validators, offline prompt evaluations, unit suites, migration compatibility evidence and a production build |
| `playwright-e2e` | starts its own local Supabase stack, replays every migration from the PR tree onto it, seeds the pool, runs browser tests and the AI, alert, RLS and real-Storage isolation fixtures, then cleans up this run's test users and resets the reusable user pool |
| `rls-isolation` | preserves the required check name and succeeds only after `playwright-e2e` has passed its RLS and Storage fixtures |

`playwright-e2e` uses no hosted E2E database: each run starts a fresh
`supabase start` stack on its own runner, so there is no cross-run lock or
queue wait.
Different branches never cancel each other; the workflow-level `concurrency`
group is scoped to `github.workflow + github.ref + github.event_name`, so
pushing a new commit only cancels superseded runs of that same branch. The
browser tests, the AI/alert fixtures and the RLS/Storage checks all read the
same job-level target environment, so they run against one stack with one
schema and there is no lock to release between phases.

Every migration in `supabase-b1-b2/migrations/*.sql` is replayed from this
tree in numeric order with `psql -v ON_ERROR_STOP=1` (the PR checkout is the
merge of the branch into its base, so the tree already is `main + this PR`),
plus `tests/database/speaking-part3-turns-0100.sql` when that file exists.
Nothing is pushed incrementally and nothing is shared: what the suite tests is
exactly what a fresh environment builds from this tree. The fail-closed target
guard (`scripts/assert-e2e-supabase-target.mjs`, local mode) runs before any
of it and refuses anything except this job's loopback API URL, its own
`supabase status` keys and a loopback `…/postgres` database URL.

The required `rls-isolation` gate runs even if its prerequisite fails, is
skipped or is cancelled, and explicitly fails unless that job succeeded. This
matters because GitHub can otherwise accept a skipped required check. An
entirely cancelled workflow is still cancelled, not proof that any fixture
passed. The critical deletion and weekly-recording browser cases run first; the
remaining invocation excludes those files but runs the rest of the selected
scope. (The old 0080/0081 rollout pair is gone: 0081 is on main, so every run
replays it with the rest of the tree.) All phases run on the job's own local
stack and use run-tagged fixtures. Before the replay, the target guard
requires the loopback API URL and a loopback `…/postgres` database URL and
rejects connection-parameter overrides; hosted project refs, keys and hosts
fail closed and must be reviewed, not bypassed. The live schema check is a
separate main/schedule/dispatch job, not a PR build check. It runs only on `main` for
pushes, the schedule, and manual dispatch. Store
`SUPABASE_LIVE_SCHEMA_CHECK_SERVICE_ROLE_KEY` as a secret in the dedicated
GitHub Actions environment `live-schema-check`, and restrict that environment's
deployment branches to `main`. The secret is passed to the `verify_app_schema()`
RPC only; placement safe-view row counts continue to use the read-only anon key.
Both settings accept the new key types (publishable and secret); see
[`SUPABASE_KEYS.md`](SUPABASE_KEYS.md). This environment secret is not available to pull-request or E2E jobs, and the
script fails closed if it is missing. Migration 0071 revokes `verify_app_schema()`
from `PUBLIC`, `anon` and `authenticated`, leaving `service_role` as the only
client role that can execute the operational RPC. Fresh migration replay tests
exercise denied calls under both client roles and a successful service-role
call; a dedicated browser regression checks the home and Week 1 pages signed
out and signed in, observing both browser requests and server-side fetches.
The live-schema URL is pinned in the
workflow to the live project's public URL; only the dedicated
`SUPABASE_LIVE_ANON_KEY` and schema-check service-role secrets are read. Neither
key falls back to a generic `NEXT_PUBLIC_SUPABASE_*` secret, which could belong
to a retired test project. The manual course-audio and approved-card workflows
also pin their Supabase URL to the live project instead of allowing a repository
URL secret to redirect privileged operations.

E2E API and database URLs and keys come from that run's `supabase status` output
and are validated as loopback targets before use. `E2E_USER_EMAIL` is generated
from the run ID and attempt; `E2E_USER_PASSWORD` is used only against the local
stack. No GitHub workflow routes E2E credentials to a hosted project.

## PR scope: affected specs, not parallel shards

Every run replays `main + this PR` onto its own fresh stack, and the deletion
fence and several fixtures mutate that stack's global state, so the phases must
stay on one stack in one job. PRs do not shard. Instead `scripts/select-e2e-specs.mjs` builds a dependency graph for each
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

## Caches and fixtures

Every job that installs npm dependencies keeps both the npm download cache
(`actions/setup-node` with `cache: npm`) and an exact `node_modules` cache keyed
by the lockfile and `package.json`. An exact hit skips `npm ci`; any manifest or
lockfile change misses and reinstalls. The E2E job also caches
`~/.cache/ms-playwright` and only downloads Chromium and WebKit on a miss.

Stale-fixture cleanup is obsolete on a fresh stack: every run starts with an
empty database, so a cancelled run leaves nothing behind for the next one to
sweep. `scripts/cleanup-stale-e2e-users.mjs`, its cross-run predicate in
`scripts/lib/stale-e2e-fixtures.mjs` and their tests remain on disk, but the
job no longer invokes them. The end-of-run cleanup still removes the current
run's fixtures and resets every pool slot.

Browser and fixture tests no longer create and delete an auth user per test.
They borrow from a fixed pool of 20 reusable accounts
(`e2e-pool-<slot>@example.invalid`, `scripts/lib/e2e-user-pool.mjs`): the seed
step creates any missing pool accounts once (looked up by those reserved
emails, never by listing every auth user), each test leases a slot that no
other test currently holds, and `acquireTestUser` wipes every learner-data
table (the same `user_id` list as `delete_my_learning_data` /
`verify_delete_my_learning_data_coverage()`, so a new table is covered
automatically; the seed step primes that list once per run into a file cache
under `runner.temp` — `primeLearnerTablesCache` — and every later pool acquire
reads the cache instead of re-running the verification RPC, which used to cost
1,762 calls and up to 5 s per run) plus that user's Storage objects (flat
known-prefix listing via `listV2`, paginate, delete in batches of 100, verify,
retry once, report remaining count and prefix; every Storage call has a
timeout), then restores
the profile. The acquire fails if any learner row remains. Delete, clean-state
and security tests lease from a reserved exclusive range so they never share a
slot with ordinary specs. `releaseTestUser` returns the slot without deleting
the auth account. Pool accounts belong to no run, so end-of-run cleanup
never deletes them — it deletes only the run's own seeded/tagged fixtures and
resets every pool slot's data. A pool
account is recreated only if a test's own account-deletion flow removed it.
Only CI can use the pool: it requires the verified isolated E2E target and
the shared CI password secret, both fail-closed.

`playwright-e2e` checks that the freshly replayed stack answers (Auth and
PostgREST) right after the replay, and the deletion CORS preflight right after
that. If either fails the job stops with a clear error and does not seed, run
Playwright, or clean up. The job itself is capped at 95 minutes (stack start
and image pulls, replay, seed, build, Playwright, post-suite verifications);
the Playwright step at 32 minutes and cleanup at 5, so a hang fails fast. The
sum is pinned by `tests/unit/e2e-project-health.test.mjs`.

`live-prompt-evals` only runs on manual dispatch with its input ticked. It is not a
merge gate. No workflow runs the production test scripts; only the owner starts them
by hand.

## Why `live-prompt-evals` is not required

It is the only job that spends real Groq tokens, and **it shares one
`GROQ_API_KEY` with the product**: the writing-feedback route calls
`openai/gpt-oss-120b` on the same key, with `openai/gpt-oss-20b` as backup. A full
pass costs roughly 220k tokens. While the key is on the free plan, with its cap of 200k
tokens a day, one run consumes the whole day's budget and learners get 429s until it
resets.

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
