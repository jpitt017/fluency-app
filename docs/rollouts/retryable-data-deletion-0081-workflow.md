# Manual 0081 migration workflow (historical record)

> **0081 is applied and this 0081-specific workflow has been retired.** Future
> live migrations use the general **Apply reviewed migration** workflow; see
> [`docs/CONTENT_PIPELINE.md`](../CONTENT_PIPELINE.md) §3.1. The 0081-only
> script, test and `.github/rollouts` guards were removed after the rollout;
> this document and the `retryable-data-deletion-0081-*` artifacts remain as
> the record of how 0081 was applied.

**Manual procedure; this document is not approval to apply.** This workflow
never runs on a push, PR, schedule or workflow call. It does not make the
migration live until the owner explicitly approves a particular
protected-environment run. Applying it purges the shared, ownerless AI evaluation
cache. Deployment, fence activation, the sweep and any production probes must
remain within the owner's explicitly approved scope.

The SQL Editor attempt was rejected by the wrapper's embedded checksum. The
exact cause of that rejection has not been established. Do not repeat the
paste or disable/normalize the checksum as a production experiment. The checked-in
wrapper has been exercised with `psql` on disposable PostgreSQL 17.12 using the
reviewed function snapshot; edited payload, late failure, postflight failure
and duplicate attempts rolled back. That local test is not a GitHub production
approval test.

## Important sequencing prerequisite

GitHub only enables a new `workflow_dispatch` workflow once its file exists on
the default branch. Until this workflow is independently installed on `main`,
it cannot be dispatched. **Do not merge #113 just to activate it**, because the
requested sequence applies 0081 before the #113 app deploy. Arrange a separately
reviewed workflow/CI-only change on `main` first, without merging #113 or its
application changes. The independently portable bundle is:

- `.github/workflows/apply-live-migration.yml`
- `.github/scripts/apply-live-migration-0081.mjs`
- `.github/rollouts/retryable-deletion-0081-preflight.sql` and
  `.github/rollouts/retryable-deletion-0081-postflight.sql`
- `tests/unit/apply-live-migration-0081.test.mjs`, and a CI line running it
  (port the line into **main's** CI; do not copy the entire #113 CI).
- The CI-only AI-provider guard for the bootstrap CI run:
  `tests/e2e/helpers/mock-ai-provider.cjs` and `isolated-test.mjs` from #113,
  `.github/scripts/report-e2e-ai-audit.mjs`,
  `tests/unit/e2e-ai-bootstrap-guard.test.mjs`, and the corresponding main-CI
  wiring. This keeps E2E provider traffic mocked/blocked even before #113 is
  merged; do not supply a real AI key. The guard blocks known AI hosts, not all
  network access.
- The workflow-only case in `tests/unit/vercel-ignore-build.test.mjs`, and these
  instructions, if useful for the review.

The workflow checks out its own reviewed `main` commit and separately checks out
immutable payload commit `971f5e06bd270a957b597315127e435576abfa99`, so the
workflow-only change does not need to introduce the 0081 app or migration onto
main. It also verifies that current open PR #113 still has the same wrapper and
migration bytes, that its exact CI-tested head contains the reviewed main
commit, and that CI for that head passed. It checks commit ancestry rather than
relying on a historical run's mutable `pull_requests` refs. The payload's
completed CI is run `46187980715`. After the workflow-only change advances
main, update PR #113 to include that commit and obtain a fresh passing CI run
before dispatch; an old CI run against the former base is not enough.

The manual workflow uses GitHub's `ubuntu-26.04` runner, whose published image
includes PostgreSQL 18, and checks that `psql` is available in both jobs. The
transaction tests were exercised locally with `psql` 18.4 against PostgreSQL
17.12; actual hosted-runner availability and behavior still need validation.

These workflow-only paths are normally skipped by the repository's Vercel
ignored-build step. That step deliberately **builds** if it cannot find the
last-deployed base or the diff is uncertain, and other changes in the same push
may also cause a build. Verify the actual deployment settings and obtain any
needed separate approval before merging a workflow-only PR; a GitHub merge is
not proof that no production deployment will occur. The PR and main CI also
use the shared isolated E2E project, so coordinate and authorize those runs
before starting them.

## Configure the environment and secret

A GitHub repository administrator must configure **Settings → Environments →
production** before dispatch. At the last check no GitHub environment existed;
naming `production` in YAML by itself would create an unprotected environment.

1. Create the exact environment name `production`. Make **jpitt017** the sole
   required reviewer. Disable administrator bypass of protection rules. Use a
   custom deployment branch policy allowing the **branch `main` only**, and
   confirm `main` itself is protected. A different reviewer, another allowed
   branch, an absent rule, enabled admin bypass or missing owner approval fails
   the workflow's checks. The workflow verifies the environment's reported
   `can_admins_bypass` setting, but only checks that main is marked protected;
   an administrator must review the detailed main branch rules in the UI.
2. If the owner both dispatches and approves, GitHub's **Prevent self-review**
   must be off. Alternatively leave it on and have another trusted collaborator
   dispatch while the owner separately approves. In either case the workflow
   verifies that the owner actually approved this run, not just that a reviewer
   was configured. Reruns of the same run ID are refused; a new dispatch and
   new approval are required.
3. Add one **environment secret**, named exactly **`LIVE_DATABASE_URL`**, under
   `production`. Do not add a repository/organization secret with the same name,
   and never paste its value into chat or logs. The owner supplies the live
   database connection string. No secret was created or inspected by this session.
   The generic secret name can be reused, but this workflow is pinned to 0081;
   any later migration requires separately reviewed workflow changes and approval.

The accepted value is the production project's Supabase **session pooler** URL
(port 5432, region eu-west-1, user `postgres.ebzmkhrssgnzmixfsuso`, database
`postgres`), or its direct database URL (port 5432, user `postgres`). Use the
actual pooler hostname from the Supabase dashboard; direct database access may
require IPv6. Percent-encode special password characters. Omit all URL query
parameters and fragments: the workflow independently enforces TLS
`verify-full`, the system CA bundle and GSS encryption off. Transaction pooler
port 6543, other projects, other regions and additional connection options are
rejected. If the platform's certificate is not verifiable using the runner's
system CA bundle, the connection fails; do not weaken TLS to make it pass.

## Dispatch and approval

Only after the workflow-only change is reviewed, present on `main`, and its
latest main CI and PR #113 CI have passed:

1. Obtain a fresh, separately authorized read-only production preflight as in
   the main rollout notes. Recheck history and the complete live function
   definitions, bucket/versioning and recovery assumptions, active operations,
   and the current count of shared cache rows. Never print learner data. The
   last observed count was 24, but it is not a future approval or guarantee.
2. In GitHub Actions choose **Apply reviewed migration 0081**, select `main`,
   and enter the full current, reviewed **main workflow commit** in
   `reviewed_commit`, the freshly checked cache count in `expected_cache_rows`,
   and `APPLY 0081 AND PURGE CACHE` in `confirm_apply`.
3. The secret-free review job checks the existing environment, its sole owner
   reviewer, main-only policy, protected/current main, PR #113, both relevant CI
   results and the two SHA-256 hashes. Inspect its run summary. The apply job
   then waits for the owner to explicitly approve **this run** in the protected
   environment. Approving it authorizes real DDL and loss of the counted cache.
   Do not bypass protection. If anything changes or is unclear, reject/stop.
   An abandoned pending approval can hold the concurrency group; reject or
   cancel an obsolete request before making another, never bypass the gate.
4. After approval, the job rechecks the evidence and approval history before
   using the environment secret. It runs `psql -X --no-password` with
   `ON_ERROR_STOP=1` and `--single-transaction`: preflight SQL, the exact
   repository wrapper with `-f`, then postflight SQL. No connection URL is put
   in command arguments. The wrapper's embedded checksum is retained.

The additional SQL guards pin the full reviewed migration-history fingerprint,
0080 statement hash, four function SHA-256 fingerprints, absence of all new
0081 objects, grants, verifiers, private buckets and no active weekly flows or
unexpired deletion locks. They lock the migration history, cache and weekly
coordination tables while running, enforce a 10-second lock timeout, and require
that the locked cache count equals the approved count. The migration's DDL also
locks other affected tables and may briefly block app requests; choose the
window accordingly. Unexpected drift or a changed count aborts and needs a
fresh review; it is not automatically fixed.
Postflight checks the exact embedded migration in numeric history `0081`, the
new objects, both verification functions, and both flags remaining off. The
migration, cache purge, `NOTIFY` and history insert commit together or roll back.
The history fingerprint also covers timestamped rows, not only four-digit
versions; legitimate intervening migrations require a reviewed guard update.

If `psql`, the runner or the network reports a failure or loses the response,
**do not rerun automatically**. A commit can be ambiguous even if the client
reports an error. Obtain separate approval for read-only inspection of history,
objects and any still-running transaction before deciding on another dispatch.

## After a successful run

After approval of the intended rollout, Session A should verify numeric history,
objects, flags and coverage; review and merge #113; deploy; inspect count-only
sweep candidates; enable the fence and then the sweep; verify and report; and
stop. Follow the prerequisite checks in the main rollout notes and stop on
unexpected state, missing authorization or a failed check rather than continuing.
The production browser CORS question remains open: after deployment, the owner
will record a speaking answer on a phone to check the actual path. A local psql
test does not prove production CORS, Storage behavior or GitHub environment
configuration.
