import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import YAML from 'yaml';

const workflowText = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8');
const workflow = YAML.parse(workflowText);
const jobs = workflow.jobs;

const stepNamed = (job, name) => job.steps.find((step) => step.name === name);
const stepIndex = (job, name) => job.steps.findIndex((step) => step.name === name);

test('same-branch runs cancel superseded commits, but the group is not the shared E2E lock', () => {
  assert.ok(workflow.concurrency, 'workflow-level concurrency exists');
  assert.match(workflow.concurrency.group, /github\.workflow/);
  assert.match(workflow.concurrency.group, /github\.ref/);
  assert.match(workflow.concurrency.group, /github\.event_name/);
  assert.equal(workflow.concurrency['cancel-in-progress'], true);
  assert.doesNotMatch(workflowText, /group: e2e-isolated/);
  assert.doesNotMatch(workflowText, /cancel-in-progress: false/);
});

test('the E2E job starts its own local stack and waits for no other branch', () => {
  const e2e = jobs['playwright-e2e'];
  assert.ok(e2e, 'playwright-e2e job exists');
  assert.equal(e2e.concurrency, undefined, 'the job must not use the old global concurrency group');
  assert.equal(e2e.permissions.actions, undefined, 'without a cross-branch lock the job reads no other runs');
  assert.equal(e2e.permissions.contents, 'read');

  const start = stepIndex(e2e, 'Start the local Supabase stack for this job');
  const verify = stepIndex(e2e, 'Verify isolated E2E Supabase configuration');
  const health = stepIndex(e2e, 'Check isolated E2E project health');
  const replay = stepIndex(e2e, 'Replay every migration from this tree into the local stack');
  const seed = stepIndex(e2e, 'Seed isolated E2E learner and minimal fixture');
  const browser = stepIndex(e2e, 'Run Playwright E2E tests');
  const cleanup = stepIndex(e2e, "Delete this run's isolated E2E learner and reset the user pool");
  assert.ok(start >= 0, 'the stack starts before anything touches it');
  assert.ok(verify > start, 'the fail-closed target guard runs after the stack exports its keys');
  assert.ok(replay > verify, 'the schema is replayed only behind the fail-closed guard');
  assert.ok(health > replay, 'health inspects the replayed schema, so it runs after the replay');
  assert.ok(seed > health, 'seed runs after the health gate so fixtures see the final schema');
  assert.ok(browser > seed, 'browser tests run after the seed');
  assert.ok(cleanup > browser, 'the pool reset runs after the browser tests');

  // No hosted E2E project or shared-project machinery is configured for the job: no lock, no stale
  // fixture sweep (the stack is fresh every run), no incremental push.
  const names = e2e.steps.map((step) => step.name ?? '');
  assert.ok(!names.includes('Wait for hosted E2E'), 'no lock step');
  assert.ok(!names.includes('Delete stale isolated E2E fixture users'), 'no stale sweep on a fresh stack');
  const jobText = JSON.stringify(e2e);
  assert.doesNotMatch(jobText, /ci-e2e-lock|cleanup-stale-e2e-users|apply-e2e-migrations|staged_0081/);
  assert.doesNotMatch(jobText, /vars\.E2E_SUPABASE|secrets\.E2E_SUPABASE|https:\/\/[a-z0-9]{20}\.supabase\.co/);
  assert.doesNotMatch(jobText, /ebzmkhrssgnzmixfsuso|SUPABASE_LIVE|secrets\.SUPABASE_SERVICE_ROLE_KEY/);

  // The target is this job's own loopback stack; the dynamic keys come from
  // `supabase status` via the exporter, which fails closed on any surprise.
  assert.equal(e2e.env.E2E_SUPABASE_PROJECT_REF, 'local-e2e');
  assert.equal(e2e.env.E2E_SUPABASE_URL, 'http://127.0.0.1:54321');
  assert.equal(e2e.env.NEXT_PUBLIC_SUPABASE_URL, 'http://127.0.0.1:54321');
  // The `runner` context is not allowed in job-level env, so the pool lease
  // dir and the coverage cache path are appended to $GITHUB_ENV by the start
  // step, before any consumer runs.
  assert.doesNotMatch(JSON.stringify(e2e.env), /runner\.temp/,
    'job-level env cannot use the runner context');
  const startStep = e2e.steps[start];
  assert.match(startStep.run, /supabase init/);
  // Task 45b: started through the port-clash retry wrapper.
  assert.match(startStep.run, /bash \.github\/scripts\/supabase-start-with-retry\.sh/);
  // A reused runner can hold a stale stack on the fixed ports (54322 was
  // reported in use). The start step must free them first.
  assert.match(startStep.run, /supabase stop --no-backup \|\| true[\s\S]*supabase init/);
  assert.match(startStep.run, /supabase status -o json/);
  assert.match(startStep.run, /node scripts\/export-local-supabase-env\.mjs/);
  assert.match(startStep.run, /E2E_POOL_LEASE_DIR=\$RUNNER_TEMP\/e2e-pool-leases/);
  assert.match(startStep.run, /E2E_LEARNER_TABLES_CACHE=\$RUNNER_TEMP\/e2e-learner-tables\.json/);
  const verifyStep = e2e.steps[verify];
  assert.match(verifyStep.run, /node scripts\/assert-e2e-supabase-target\.mjs/);
  const healthStep = e2e.steps[health];
  assert.match(healthStep.run, /node scripts\/check-e2e-project-health\.mjs/);
  assert.equal(healthStep['timeout-minutes'], 1);
  const replayStep = e2e.steps[replay];
  assert.match(replayStep.run, /for file in supabase-b1-b2\/migrations\/\*\.sql/);
  assert.doesNotMatch(replayStep.run, /drop schema/i);
  const stop = stepNamed(e2e, 'Stop local Supabase');
  assert.ok(stop, 'the stack is stopped even when the job fails');
  assert.equal(stop.if, 'always()');
});

test('PRs select affected specs and main/schedule/dispatch run the full suite', () => {
  const e2e = jobs['playwright-e2e'];
  const select = stepNamed(e2e, 'Select Playwright scope');
  assert.ok(select, 'scope selection step exists');
  assert.match(select.run, /node scripts\/select-e2e-specs\.mjs/);
  assert.equal(select.env.E2E_EVENT_NAME, '${{ github.event_name }}');
  assert.equal(select.env.E2E_BASE_SHA, '${{ github.event.pull_request.base.sha }}');
  assert.ok(stepIndex(e2e, 'Select Playwright scope') < stepIndex(e2e, 'Run Playwright E2E tests'));

  const run = stepNamed(e2e, 'Run Playwright E2E tests');
  assert.equal(run.env.E2E_FULL, '${{ steps.e2e_scope.outputs.full }}');
  assert.equal(run.env.E2E_SPECS, '${{ steps.e2e_scope.outputs.specs }}');
  assert.match(run.run, /E2E_FULL/);
  assert.match(run.run, /E2E_SPECS/);
  assert.match(run.run, /--grep-invert/);
  assert.match(run.run, /--timeout=45000/, 'the regular suite has a per-test timeout');
  assert.match(run.run, /--max-failures=10/, 'the regular suite stops after ten failures');
  assert.match(run.run, /--reporter=line,github/, 'CI annotations use Playwright’s GitHub reporter');

  const stepShots = stepNamed(e2e, 'Upload the 375 px step screenshots');
  assert.ok(stepShots, 'the Task 27 phone-step captures are uploaded');
  assert.equal(stepShots.with.name, 'learner-steps-375');
  assert.equal(stepShots.with.path, 'phone-step-shots/learner-steps-375');
  const fence = stepNamed(e2e, 'Verify post-overlap upload fence on the local E2E stack');
  assert.match(fence.if, /steps\.e2e_scope\.outputs\.run_deletion_fence == 'true'/);
});

// 54322 was once reported in use before `supabase start`; both jobs must
// stop any stale stack before starting their own, and both must stop at the
// end no matter the outcome. Task 45b: 54322 is inside the ephemeral port
// range, so both jobs also reserve 54320-54329 first and start through the
// wrapper that retries only a port clash (tests/unit/supabase-start-retry).
test('both Supabase-starting jobs stop a stale stack before starting', () => {
  for (const name of ['playwright-e2e', 'isolated-deletion']) {
    const job = jobs[name];
    assert.ok(job, `${name} job exists`);
    const start = job.steps.find((step) => typeof step.run === 'string' && /supabase-start-with-retry\.sh/.test(step.run));
    assert.ok(start, `${name} starts its own stack`);
    assert.doesNotMatch(start.run, /^\s*supabase start\s*$/m, `${name} never calls a bare supabase start`);
    assert.match(start.run,
      /sudo sysctl -w net\.ipv4\.ip_local_reserved_ports=54320-54329[\s\S]*supabase stop --no-backup \|\| true[\s\S]*supabase init[\s\S]*bash \.github\/scripts\/supabase-start-with-retry\.sh/,
      `${name} reserves the ports, stops a stale stack, then starts with the retry wrapper`);
    // The existing error report stays: the tee'd log and the ERR trap that prints its tail.
    assert.match(start.run, /set -euo pipefail/);
    assert.match(start.run, /exec > >\(tee \/tmp\/supabase-start\.log\) 2>&1/);
    assert.match(start.run, /report_failure\(\) \{[^\n]*::error::[^\n]*tail -n \d+ \/tmp\/supabase-start\.log/);
    assert.match(start.run, /trap report_failure ERR[\s\S]*sudo sysctl/, `${name} sets the trap before anything can fail`);
    const stop = job.steps.find((step) => step.name === 'Stop local Supabase');
    assert.ok(stop, `${name} stops the stack afterwards`);
    assert.equal(stop.if, 'always()');
    assert.match(stop.run, /supabase stop --no-backup \|\| true/);
  }
});

test('every job that installs npm dependencies caches node_modules and the npm download cache', () => {
  for (const [name, job] of Object.entries(jobs)) {
    const installs = job.steps?.some((step) => typeof step.run === 'string' && /(?:^|\s)npm ci(?:\s|$)/.test(step.run));
    if (!installs) continue;
    const setupNode = job.steps.find((step) => typeof step.uses === 'string' && step.uses.startsWith('actions/setup-node@'));
    assert.ok(setupNode, `${name} uses setup-node`);
    assert.equal(setupNode.with.cache, 'npm', `${name} keeps the npm download cache`);
    const cache = job.steps.find((step) => typeof step.uses === 'string' && step.uses.startsWith('actions/cache@') && step.with?.path === 'node_modules');
    assert.ok(cache, `${name} caches node_modules`);
    assert.match(cache.with.key, /package-lock\.json/);
    assert.match(cache.with.key, /package\.json/);
    const install = job.steps.find((step) => typeof step.run === 'string' && /(?:^|\s)npm ci(?:\s|$)/.test(step.run));
    assert.match(install.if ?? '', /steps\.[^. ]+\.cache-hit != 'true'/, `${name} skips npm ci on an exact cache hit`);
  }
});

test('Playwright browsers are cached and the required RLS gate is preserved', () => {
  const e2e = jobs['playwright-e2e'];
  const browserCache = e2e.steps.find((step) => typeof step.uses === 'string' && step.uses.startsWith('actions/cache@') && step.with?.path === '~/.cache/ms-playwright');
  assert.ok(browserCache, 'Playwright browser cache exists');
  const rls = jobs['rls-isolation'];
  assert.equal(rls.if, 'always()');
  assert.equal(rls.needs, 'playwright-e2e');
  assert.equal(rls.steps[0].env.E2E_RESULT, '${{ needs.playwright-e2e.result }}');
});