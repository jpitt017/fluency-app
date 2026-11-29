import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import YAML from 'yaml';
import {
  CONFIRMATION, MIGRATION_SHA256, OWNER_ID, PAYLOAD_COMMIT, PROJECT_REF, REPOSITORY, WRAPPER_SHA256,
  psqlInvocation, selectSuccessfulCI, validateApproval, validateCIJobs, validateContext, validateDatabaseUrl,
  validatePayloadContent, validatePRContainsMain, validateProtection, validatePullRequest, validateRun,
} from '../../.github/scripts/apply-live-migration-0081.mjs';

const sha = '1'.repeat(40);
const context = {
  GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY: REPOSITORY, GITHUB_EVENT_NAME: 'workflow_dispatch',
  GITHUB_REF: 'refs/heads/main', GITHUB_WORKFLOW_REF: `${REPOSITORY}/.github/workflows/apply-live-migration.yml@refs/heads/main`,
  GITHUB_SHA: sha, REVIEWED_COMMIT: sha, GITHUB_RUN_ID: '12345', GITHUB_RUN_ATTEMPT: '1',
  CONFIRM_APPLY: CONFIRMATION, EXPECTED_CACHE_ROWS: '24',
};
const owner = { id: OWNER_ID, login: 'jpitt017' };
const environment = {
  id: 42, name: 'production', can_admins_bypass: false,
  protection_rules: [{ type: 'required_reviewers', reviewers: [{ type: 'User', reviewer: owner }] }],
  deployment_branch_policy: { protected_branches: false, custom_branch_policies: true },
};
const policies = { total_count: 1, branch_policies: [{ name: 'main', type: 'branch' }] };
const branch = { name: 'main', protected: true };
const mainRef = { ref: 'refs/heads/main', object: { sha } };
const run = { id: 12345, run_attempt: 1, path: '.github/workflows/apply-live-migration.yml',
  event: 'workflow_dispatch', head_branch: 'main', head_sha: sha, head_repository: { full_name: REPOSITORY } };
const approval = [{ state: 'approved', user: owner, environments: [{ id: 42, name: 'production' }] }];
const ciRun = { id: 500, run_attempt: 1, path: '.github/workflows/ci.yml', head_sha: sha,
  head_branch: 'main', event: 'push', status: 'completed', conclusion: 'success' };
const jobs = { total_count: 5, jobs: ['build-and-offline-evals', 'playwright-e2e', 'rls-isolation',
  'Isolated migration and learner-data deletion', 'live-schema-check'].map((name) => ({ name, conclusion: 'success' })) };

test('workflow is manual only, uses a protected environment and never passes a secret to preflight', () => {
  const workflow = YAML.parse(readFileSync('.github/workflows/apply-live-migration.yml', 'utf8'));
  assert.deepEqual(Object.keys(workflow.on), ['workflow_dispatch']);
  assert.deepEqual(Object.keys(workflow.on.workflow_dispatch.inputs).sort(), ['confirm_apply', 'expected_cache_rows', 'reviewed_commit']);
  assert.deepEqual(workflow.permissions, { actions: 'read', contents: 'read', 'pull-requests': 'read' });
  assert.equal(workflow.concurrency['cancel-in-progress'], false);
  assert.equal(workflow.jobs.review['runs-on'], 'ubuntu-26.04');
  assert.equal(workflow.jobs.apply['runs-on'], 'ubuntu-26.04');
  assert.equal(workflow.jobs.apply.needs, 'review');
  assert.equal(workflow.jobs.apply.environment.name, 'production');
  const review = JSON.stringify(workflow.jobs.review);
  const apply = JSON.stringify(workflow.jobs.apply);
  assert.ok(!review.includes('secrets.'));
  assert.match(apply, /secrets\.LIVE_DATABASE_URL/);
  const applyStep = workflow.jobs.apply.steps.find((step) => step.run === 'node .github/scripts/apply-live-migration-0081.mjs apply');
  assert.equal(applyStep.env.LIVE_DATABASE_URL, '${{ secrets.LIVE_DATABASE_URL }}');
  assert.match(review, /apply-live-migration-0081\.mjs preflight/);
  assert.match(apply, /apply-live-migration-0081\.mjs apply/);
  for (const job of [workflow.jobs.review, workflow.jobs.apply]) {
    assert.ok(job.steps.some((step) => step.name === 'Require psql'
      && step.run === 'command -v psql && psql --version'));
    const checkouts = job.steps.filter((step) => step.uses);
    assert.equal(checkouts.length, 2);
    assert.ok(checkouts.every((step) => step.uses === 'actions/checkout@08c6903cd8c0fde910a37f88322edcfb5dd907a8'));
    assert.ok(checkouts.every((step) => step.with['persist-credentials'] === false));
    assert.equal(checkouts[1].with.ref, PAYLOAD_COMMIT);
    assert.equal(checkouts[1].with.path, 'reviewed-0081');
  }
});

test('context refuses automatic events, wrong refs, ambiguous counts, unreviewed commits and reruns', () => {
  validateContext(context);
  for (const patch of [
    { GITHUB_ACTIONS: 'false' }, { GITHUB_REPOSITORY: 'example/other' }, { GITHUB_EVENT_NAME: 'push' },
    { GITHUB_REF: 'refs/heads/feature' }, { GITHUB_WORKFLOW_REF: 'other' }, { GITHUB_SHA: '123' },
    { REVIEWED_COMMIT: '2'.repeat(40) }, { GITHUB_RUN_ATTEMPT: '2' }, { GITHUB_RUN_ID: '0' },
    { CONFIRM_APPLY: 'yes' }, { EXPECTED_CACHE_ROWS: '-1' }, { EXPECTED_CACHE_ROWS: '01' },
    { EXPECTED_CACHE_ROWS: '24;select 1' }, { EXPECTED_CACHE_ROWS: '1000000000000' },
  ]) assert.throws(() => validateContext({ ...context, ...patch }));
  validateContext({ ...context, EXPECTED_CACHE_ROWS: '0' });
});

test('production must already have exactly the owner reviewer and only main, which must still be protected/current', () => {
  validateProtection(environment, policies, branch, mainRef, sha);
  const other = structuredClone(environment);
  other.protection_rules[0].reviewers[0].reviewer.id++;
  const additionalReviewer = structuredClone(environment);
  additionalReviewer.protection_rules[0].reviewers.push({ type: 'Team', reviewer: { id: 3 } });
  for (const invalid of [null, { ...environment, protection_rules: [] }, other, additionalReviewer,
    { ...environment, can_admins_bypass: true }, { ...environment, can_admins_bypass: undefined },
    { ...environment, deployment_branch_policy: null }]) {
    assert.throws(() => validateProtection(invalid, policies, branch, mainRef, sha));
  }
  for (const invalid of [null, { total_count: 0, branch_policies: [] },
    { total_count: 1, branch_policies: [{ name: '*' }] },
    { total_count: 1, branch_policies: [{ name: 'main' }] },
    { total_count: 1, branch_policies: [{ name: 'main', type: 'tag' }] },
    { total_count: 2, branch_policies: [{ name: 'main' }, { name: 'dev' }] }]) {
    assert.throws(() => validateProtection(environment, invalid, branch, mainRef, sha));
  }
  assert.throws(() => validateProtection(environment, policies, { ...branch, protected: false }, mainRef, sha));
  assert.throws(() => validateProtection(environment, policies, branch, { ...mainRef, object: { sha: '2'.repeat(40) } }, sha));
});

test('only the owner approval for this exact run and environment is accepted', () => {
  validateRun(run, context);
  validateApproval(approval, environment);
  for (const patch of [{ run_attempt: 2 }, { head_sha: '2'.repeat(40) }, { event: 'push' },
    { path: '.github/workflows/ci.yml' }, { head_repository: { full_name: 'other/repo' } }]) {
    assert.throws(() => validateRun({ ...run, ...patch }, context));
  }
  for (const invalid of [[], null, [{ ...approval[0], state: 'bypassed' }],
    [{ ...approval[0], user: { id: 99, login: 'someone' } }],
    [{ ...approval[0], environments: [{ id: 43, name: 'production' }] }],
    [approval[0], approval[0]]]) assert.throws(() => validateApproval(invalid, environment));
});

test('PR #113 remains open and its current payload matches the reviewed bytes', () => {
  const pr = { number: 113, state: 'open', head: { sha, ref: 'arena/97601329-fluency-app', repo: { full_name: REPOSITORY } },
    base: { ref: 'main', repo: { full_name: REPOSITORY } } };
  assert.equal(validatePullRequest(pr), sha);
  for (const invalid of [{ ...pr, state: 'closed' }, { ...pr, number: 114 },
    { ...pr, head: { ...pr.head, sha: 'bad' } }, { ...pr, base: { ...pr.base, ref: 'other' } }]) {
    assert.throws(() => validatePullRequest(invalid));
  }
  const bytes = Buffer.from('reviewed synthetic bytes\n');
  const expected = createHash('sha256').update(bytes).digest('hex');
  const file = { path: 'reviewed.sql', encoding: 'base64', size: bytes.length, content: bytes.toString('base64') };
  validatePayloadContent(file, 'reviewed.sql', expected);
  assert.throws(() => validatePayloadContent({ ...file, content: Buffer.from('altered').toString('base64') }, 'reviewed.sql', expected));
  assert.throws(() => validatePayloadContent({ ...file, path: 'other.sql' }, 'reviewed.sql', expected));
  assert.throws(() => validatePayloadContent({ ...file, encoding: 'none' }, 'reviewed.sql', expected));
});

test('latest CI and every required job must succeed for both reviewed commits', () => {
  assert.equal(selectSuccessfulCI({ total_count: 1, workflow_runs: [ciRun] }, sha, 'push', 'main').id, 500);
  const base = '2'.repeat(40);
  const comparison = { status: 'ahead', ahead_by: 2, behind_by: 0, total_commits: 2,
    base_commit: { sha: base }, merge_base_commit: { sha: base }, commits: [{ sha: '3'.repeat(40) }, { sha }] };
  validatePRContainsMain(comparison, sha, base);
  validatePRContainsMain({ ...comparison, commits: [...comparison.commits].reverse() }, sha, base);
  for (const invalid of [null, { ...comparison, status: 'diverged' }, { ...comparison, behind_by: 1 },
    { ...comparison, merge_base_commit: { sha: '4'.repeat(40) } }, { ...comparison, base_commit: { sha } },
    { ...comparison, ahead_by: 251 }, { ...comparison, total_commits: 3 },
    { ...comparison, commits: [{ sha: '3'.repeat(40) }] },
    { ...comparison, commits: [{ sha: '3'.repeat(40) }, { sha: base }] }]) {
    assert.throws(() => validatePRContainsMain(invalid, sha, base));
  }
  // GitHub's run.pull_requests refs can reflect today's PR, even on an old run.
  // They cannot make a successful run for a different immutable head acceptable.
  assert.throws(() => selectSuccessfulCI({ total_count: 1, workflow_runs: [{ ...ciRun,
    head_sha: '5'.repeat(40), pull_requests: [{ number: 113, head: { sha }, base: { sha: base } }] }] }, sha, 'push', 'main'));
  validateCIJobs(jobs, true);
  assert.throws(() => selectSuccessfulCI({ total_count: 0, workflow_runs: [] }, sha, 'push', 'main'));
  assert.throws(() => selectSuccessfulCI({ total_count: 1, workflow_runs: [{ ...ciRun, conclusion: 'failure' }] }, sha, 'push', 'main'));
  assert.throws(() => selectSuccessfulCI({ total_count: 2, workflow_runs: [ciRun,
    { ...ciRun, id: 501, conclusion: 'failure' }] }, sha, 'push', 'main'));
  assert.throws(() => selectSuccessfulCI({ total_count: 1, workflow_runs: [{ ...ciRun, head_sha: '2'.repeat(40) }] }, sha, 'push', 'main'));
  assert.throws(() => validateCIJobs({ ...jobs, jobs: jobs.jobs.map((job) =>
    job.name === 'playwright-e2e' ? { ...job, conclusion: 'skipped' } : job) }, true));
  assert.throws(() => validateCIJobs({ total_count: 4, jobs: jobs.jobs.slice(0, 4) }, true));
  validateCIJobs({ total_count: 4, jobs: jobs.jobs.slice(0, 4) }, false);
});

test('target parser pins the production project, session port and TLS options outside the URL', () => {
  const direct = `postgresql://postgres:synthetic%40pass@db.${PROJECT_REF}.supabase.co:5432/postgres`;
  const pooler = `postgres://postgres.${PROJECT_REF}:synthetic@aws-0-eu-west-1.pooler.supabase.com:5432/postgres`;
  assert.deepEqual(validateDatabaseUrl(direct), { host: `db.${PROJECT_REF}.supabase.co`, port: '5432', user: 'postgres', password: 'synthetic@pass' });
  assert.equal(validateDatabaseUrl(pooler).user, `postgres.${PROJECT_REF}`);
  for (const invalid of [undefined, '', 'not-a-url', direct.replace(PROJECT_REF, 'wrongproject'),
    direct.replace('.supabase.co:', '.supabase.co.evil.invalid:'), direct.replace('postgres:', 'attacker:'),
    direct.replace(':5432/', ':6543/'), `${direct}?sslmode=disable`, `${direct}#fragment`,
    direct.replace('/postgres', '/other'), direct.replace('synthetic%40pass', ''),
    direct.replace('synthetic%40pass', 'abc%0Adef'), pooler.replace('eu-west-1', 'us-east-1'),
    pooler.replace(`postgres.${PROJECT_REF}`, 'postgres.wrong')]) {
    assert.throws(() => validateDatabaseUrl(invalid));
  }
});

test('psql receives the exact files atomically and no URL, GitHub token or inherited PG options', () => {
  const target = validateDatabaseUrl(`postgres://postgres.${PROJECT_REF}:synthetic@aws-0-eu-west-1.pooler.supabase.com:5432/postgres`);
  const { args, childEnv } = psqlInvocation(target, { ...context, GH_TOKEN: 'not-forwarded',
    LIVE_DATABASE_URL: 'not-forwarded', PGOPTIONS: 'not-forwarded', PGSERVICE: 'not-forwarded' });
  assert.deepEqual(args, ['-X', '--no-password', '--set=ON_ERROR_STOP=1', '--set=approved_cache_rows=24',
    '--single-transaction', '--file=.github/rollouts/retryable-deletion-0081-preflight.sql',
    '--file=reviewed-0081/docs/rollouts/retryable-data-deletion-0081-apply.sql',
    '--file=.github/rollouts/retryable-deletion-0081-postflight.sql']);
  assert.ok(!args.some((arg) => arg.includes('synthetic')));
  assert.equal(childEnv.PGPASSWORD, 'synthetic');
  assert.equal(childEnv.PGHOST, target.host);
  assert.equal(childEnv.PGSSLMODE, 'verify-full');
  assert.equal(childEnv.PGGSSENCMODE, 'disable');
  assert.equal(childEnv.PGPASSFILE, '/dev/null');
  for (const key of ['GH_TOKEN', 'LIVE_DATABASE_URL', 'PGOPTIONS', 'PGSERVICE']) {
    assert.equal(childEnv[key], undefined);
  }
});

test('invalid execution fails before accessing or printing a connection secret', () => {
  const secret = 'postgresql://postgres:synthetic-private-value@db.example.invalid/postgres';
  const result = spawnSync(process.execPath, ['.github/scripts/apply-live-migration-0081.mjs', 'apply'], {
    env: { ...process.env, GITHUB_ACTIONS: 'false', LIVE_DATABASE_URL: secret }, encoding: 'utf8',
  });
  assert.equal(result.status, 1);
  assert.doesNotMatch(result.stdout + result.stderr, /synthetic-private-value/);
  const source = readFileSync('.github/scripts/apply-live-migration-0081.mjs', 'utf8');
  assert.ok(source.includes(WRAPPER_SHA256) && source.includes(MIGRATION_SHA256));
  assert.match(source, /validateDatabaseUrl\(env\.LIVE_DATABASE_URL\)/);
  assert.match(source, /PGSSLMODE: 'verify-full'/);
  assert.match(source, /PGGSSENCMODE: 'disable'/);
  assert.match(source, /'--single-transaction'/);
});
