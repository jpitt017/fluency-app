// Task 45: which changes run the heavy CI jobs, and the wiring that keeps a
// skip honest. Rules live in .github/scripts/ci-changes.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import YAML from 'yaml';
import { decide } from '../../.github/scripts/ci-changes.mjs';

const pr = (files, draft = false) => decide({ event: 'pull_request', draft, files });
const workflow = YAML.parse(readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8'));
const jobs = workflow.jobs;

// The value GitHub would give a job/step `if:` gate on a `changes` output.
// Only the leading "needs.changes.outputs.<name> <op> '<literal>'" term is
// evaluated: what follows it (&& other conditions) is not about the filter.
function gateOpen(condition, output, value) {
  const m = condition.match(new RegExp(`^needs\\.changes\\.outputs\\.${output} (==|!=) '([^']*)'`));
  assert.ok(m, `${JSON.stringify(condition)} starts with a gate on outputs.${output}`);
  return m[1] === '==' ? value === m[2] : value !== m[2];
}
const ODD_VALUES = ['', 'unexpected', 'True', ' true'];

test('a docs-only PR skips E2E, RLS and the migration/deletion replay', () => {
  const scope = pr(['docs/CI.md', 'README.md', 'supabase-b1-b2/README.md']);
  assert.equal(scope.e2e, false);
  assert.equal(scope.db, false);
});

test('a curriculum JSON change is not docs: it runs E2E', () => {
  for (const file of [
    'supabase-b1-b2/content/curriculum/weeks-01-04-details.json',
    'supabase-b1-b2/content/curriculum/vocabulary-exercises-weeks-01-04-v2.json',
    'supabase-b1-b2/content/curriculum/two-stage-syllabus.json',
  ]) {
    assert.equal(pr([file]).e2e, true, file);
    // Even next to docs.
    assert.equal(pr(['docs/CI.md', file]).e2e, true, `${file} + docs`);
  }
});

test('a supabase/migration change runs E2E (RLS) and the migration/deletion replay', () => {
  for (const file of [
    'supabase-b1-b2/migrations/0108_example.sql',
    'supabase/migrations/0001_example.sql',
    'supabase/config.toml',
    'tests/database/delete-learning-data.sql',
    'scripts/test-rls.mjs',
  ]) {
    const scope = pr([file]);
    assert.equal(scope.e2e, true, file);
    assert.equal(scope.db, true, file);
  }
});

test('a lib/ change runs E2E', () => {
  for (const file of ['lib/curriculum/details.ts', 'lib/b1b2/british-english.mjs', 'lib/auth/session.ts']) {
    assert.equal(pr([file]).e2e, true, file);
  }
});

test('a change to ci.yml itself runs every heavy job (once the PR is not a draft)', () => {
  for (const file of ['.github/workflows/ci.yml', '.github/scripts/ci-changes.mjs']) {
    const scope = pr([file]);
    assert.equal(scope.e2e, true, file);
    assert.equal(scope.db, true, file);
    // Drafts defer it like any other change; "Ready for review" runs it before merge.
    assert.equal(pr([file], true).e2e, false, `${file} on a draft`);
  }
});

test('doubt runs everything; only pull requests are ever filtered', () => {
  const all = (scope, label) => { assert.equal(scope.e2e, true, label); assert.equal(scope.db, true, label); };
  all(pr([]), 'empty diff');
  all(decide({ event: 'pull_request', files: [], diffError: 'bad object' }), 'diff failed');
  all(pr(['something/new.xyz']), 'unrecognised path');
  for (const event of ['push', 'schedule', 'workflow_dispatch', '', undefined]) {
    all(decide({ event, files: ['docs/CI.md'] }), `event ${event}`);
  }
});

test('the changes job runs the self-test and feeds both heavy jobs', () => {
  const changes = jobs.changes;
  assert.ok(changes, 'changes job exists');
  assert.ok(changes.steps.some((s) => /ci-changes\.mjs --self-test/.test(s.run ?? '')));
  assert.equal(jobs['playwright-e2e'].needs, 'changes');
  assert.equal(jobs['isolated-deletion'].needs, 'changes');
  assert.equal(jobs['isolated-deletion'].if, "needs.changes.outputs.db != 'false'");
  // build-and-offline-evals never waits for, or depends on, the filter.
  assert.equal(jobs['build-and-offline-evals'].needs, undefined);
  assert.equal(jobs['build-and-offline-evals'].if, undefined);
});

test('playwright-e2e is never skipped on purpose, so the rls-isolation gate stays strict', () => {
  const e2e = jobs['playwright-e2e'];
  // No job-level if: a failed `changes` job skips this job, and rls-isolation
  // then fails because the result is not success.
  assert.equal(e2e.if, undefined);
  for (const step of e2e.steps.slice(1)) {
    const cond = step.if ?? '';
    const gated = cond.startsWith("needs.changes.outputs.e2e != 'false'");
    const followsGatedStep = /^always\(\)/.test(cond);
    assert.ok(gated || followsGatedStep, `${step.name ?? step.uses ?? step.run} is gated on the changes output`);
  }
  // The steps that do the testing are all gated directly.
  for (const name of ['Start the local Supabase stack for this job', 'Run Playwright E2E tests',
    'Verify Postgres RLS isolation and deletion coverage on isolated E2E project']) {
    const step = e2e.steps.find((s) => s.name === name);
    assert.match(step.if, /^needs\.changes\.outputs\.e2e != 'false'/, name);
  }
});

test('an empty or unexpected changes output runs E2E and the migration replay; only "false" skips', () => {
  const e2eGates = jobs['playwright-e2e'].steps.map((s) => s.if ?? '').filter((c) => c.includes('needs.changes.outputs.e2e'));
  assert.ok(e2eGates.length >= 20, 'every work step is gated');
  for (const cond of e2eGates) {
    assert.equal(gateOpen(cond, 'e2e', 'false'), false, `${cond} closes on "false"`);
    assert.equal(gateOpen(cond, 'e2e', 'true'), true, `${cond} opens on "true"`);
    for (const value of ODD_VALUES) assert.equal(gateOpen(cond, 'e2e', value), true, `${cond} opens on ${JSON.stringify(value)}`);
  }
  const db = jobs['isolated-deletion'].if;
  assert.equal(gateOpen(db, 'db', 'false'), false);
  assert.equal(gateOpen(db, 'db', 'true'), true);
  for (const value of ODD_VALUES) assert.equal(gateOpen(db, 'db', value), true, `isolated-deletion opens on ${JSON.stringify(value)}`);
  // If `changes` fails, isolated-deletion stays skipped: no status function
  // (always()/failure()/!cancelled()) overrides the implicit success() on needs.
  assert.doesNotMatch(db, /always\(\)|failure\(\)|cancelled\(\)|success\(\)/);
  // Nothing anywhere in the workflow still opens a gate only on an exact "true".
  const text = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8');
  assert.doesNotMatch(text, /needs\.changes\.outputs\.(?:e2e|db) == 'true'/);
});

test('a skipped E2E says so in the job summary, not just a green tick', () => {
  const report = jobs['playwright-e2e'].steps[0];
  assert.equal(report.if, undefined, 'the report step always runs');
  assert.equal(report.env.E2E_NEEDED, '${{ needs.changes.outputs.e2e }}');
  assert.match(report.run, /E2E skipped: no app, test or curriculum files changed/);
  assert.match(report.run, /GITHUB_STEP_SUMMARY/);
  const dir = mkdtempSync(path.join(tmpdir(), 'ci-summary-'));
  for (const [i, needed] of ['true', 'false', '', 'unexpected'].entries()) {
    const summary = path.join(dir, `summary-${i}.md`);
    const run = spawnSync('bash', ['-eo', 'pipefail', '-c', report.run], {
      env: { ...process.env, E2E_NEEDED: needed, GITHUB_STEP_SUMMARY: summary },
      encoding: 'utf8',
    });
    if (run.error) continue; // no bash on this machine; the CI runner has it
    assert.equal(run.status, 0, run.stderr);
    const written = readFileSync(summary, 'utf8');
    if (needed === 'false') {
      assert.match(run.stdout, /E2E skipped/);
      assert.match(written, /E2E skipped: no app, test or curriculum files changed/);
    } else {
      // An empty or unexpected value must report "running", never "skipped".
      assert.doesNotMatch(run.stdout + written, /E2E skipped/, `E2E_NEEDED=${JSON.stringify(needed)}`);
      assert.match(written, /running/);
    }
  }
  rmSync(dir, { recursive: true, force: true });
});

test('main never cancels its own runs; drafts run heavy jobs once marked ready', () => {
  assert.match(workflow.concurrency.group, /github\.ref == 'refs\/heads\/main' && format\('-\{0\}', github\.run_id\)/);
  assert.ok(workflow.on.pull_request.types.includes('ready_for_review'));
  const scope = jobs.changes.steps.find((s) => s.id === 'scope');
  assert.equal(scope.env.CI_PR_DRAFT, '${{ github.event.pull_request.draft }}');
  const draft = pr(['src/app/page.tsx', 'supabase-b1-b2/migrations/0108_example.sql'], true);
  assert.equal(draft.e2e, false);
  assert.equal(draft.db, false);
  const ready = pr(['src/app/page.tsx', 'supabase-b1-b2/migrations/0108_example.sql'], false);
  assert.equal(ready.e2e, true);
  assert.equal(ready.db, true);
});

test('every job has a timeout', () => {
  for (const [name, job] of Object.entries(jobs)) {
    assert.ok(Number.isInteger(job['timeout-minutes']), `${name} has timeout-minutes`);
  }
});
