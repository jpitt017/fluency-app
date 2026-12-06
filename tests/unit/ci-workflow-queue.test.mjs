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

test('the E2E job takes an in-job lock before touching the shared project', () => {
  const e2e = jobs['playwright-e2e'];
  assert.ok(e2e, 'playwright-e2e job exists');
  assert.equal(e2e.concurrency, undefined, 'the job must not use the old global concurrency group');
  assert.equal(e2e.permissions.actions, 'read', 'the lock can read other runs/jobs');
  assert.equal(e2e.permissions.contents, 'read');

  const health = stepIndex(e2e, 'Check isolated E2E project health');
  const lock = stepIndex(e2e, 'Wait for the shared E2E project');
  const stale = stepIndex(e2e, 'Delete stale isolated E2E fixture users');
  const rebuild = stepIndex(e2e, 'Apply repository migrations to the isolated E2E project');
  const seed = stepIndex(e2e, 'Seed isolated E2E learner and minimal fixture');
  assert.ok(health >= 0, 'health preflight exists');
  assert.ok(lock > health, 'health preflight runs before the lock so an unhealthy project is not waited on');
  assert.ok(lock >= 0, 'lock step exists');
  assert.ok(stale > lock, 'stale cleanup runs after the lock, never against an active run');
  assert.ok(rebuild > stale, 'schema rebuild is inside the lock');
  assert.ok(seed > stale, 'seed is inside the lock');

  const healthStep = e2e.steps[health];
  assert.match(healthStep.run, /node scripts\/check-e2e-project-health\.mjs/);
  assert.equal(healthStep.env.E2E_SUPABASE_PROJECT_REF, 'frkciyjvjlnqpaifkwtz');
  assert.doesNotMatch(JSON.stringify(healthStep), /ebzmkhrssgnzmixfsuso|SUPABASE_LIVE|secrets\\.SUPABASE_SERVICE_ROLE_KEY/);

  const lockStep = e2e.steps[lock];
  assert.match(lockStep.run, /node scripts\/ci-e2e-lock\.mjs/);
  assert.equal(lockStep.env.GITHUB_TOKEN, '${{ github.token }}');
  assert.equal(lockStep.env.E2E_LOCK_JOB_NAME, 'playwright-e2e');
  assert.equal(lockStep.env.E2E_LOCK_WORKFLOW_FILE, 'ci.yml');
  assert.equal(lockStep.env.E2E_LOCK_TIMEOUT_SECONDS, '1500');

  const staleStep = e2e.steps[stale];
  assert.match(staleStep.run, /node scripts\/cleanup-stale-e2e-users\.mjs/);
  assert.equal(staleStep.env.E2E_SUPABASE_PROJECT_REF, 'frkciyjvjlnqpaifkwtz');
  assert.equal(staleStep.env.E2E_SUPABASE_URL, '${{ vars.E2E_SUPABASE_URL }}');
  assert.equal(staleStep.env.E2E_SUPABASE_SERVICE_ROLE_KEY, '${{ secrets.E2E_SUPABASE_SERVICE_ROLE_KEY }}');
  assert.doesNotMatch(JSON.stringify(staleStep), /ebzmkhrssgnzmixfsuso|SUPABASE_LIVE|secrets\.SUPABASE_SERVICE_ROLE_KEY/);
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

  const fence = stepNamed(e2e, 'Verify post-overlap upload fence on isolated E2E project');
  assert.match(fence.if, /steps\.e2e_scope\.outputs\.run_deletion_fence == 'true'/);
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