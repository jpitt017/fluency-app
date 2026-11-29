import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash, X509Certificate } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import YAML from 'yaml';
import {
  CA_PATH, CA_SHA256, CONFIRMATION, MIGRATION_SHA256, OWNER_ID, PAYLOAD_COMMIT, PROJECT_REF, REPOSITORY, WRAPPER_SHA256,
  connectionCheckInvocation, psqlInvocation, runConnectionCheck, selectSuccessfulCI, validateApproval, validateCIJobs,
  validateConnectionCheckResult, validateContext, validateDatabaseUrl, validatePayloadContent, validatePRContainsMain,
  validateProtection, validatePullRequest, validateRun,
} from '../../.github/scripts/apply-live-migration-0081.mjs';

const sha = '1'.repeat(40);
const context = {
  GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY: REPOSITORY, GITHUB_EVENT_NAME: 'workflow_dispatch',
  GITHUB_REF: 'refs/heads/main', GITHUB_WORKFLOW_REF: `${REPOSITORY}/.github/workflows/apply-live-migration.yml@refs/heads/main`,
  GITHUB_SHA: sha, REVIEWED_COMMIT: sha, GITHUB_RUN_ID: '12345', GITHUB_RUN_ATTEMPT: '1',
  CONFIRM_APPLY: CONFIRMATION, EXPECTED_CACHE_ROWS: '24', PGSSLROOTCERT: resolve(CA_PATH),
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
  assert.equal(workflow.jobs.apply.env.PGSSLROOTCERT, '${{ github.workspace }}/.github/certs/supabase-prod-ca-2021.crt');
  const review = JSON.stringify(workflow.jobs.review);
  const apply = JSON.stringify(workflow.jobs.apply);
  assert.ok(!review.includes('secrets.'));
  assert.match(apply, /secrets\.LIVE_DATABASE_URL/);
  const checkStep = workflow.jobs.apply.steps.find((step) => step.run === 'node .github/scripts/apply-live-migration-0081.mjs check-connection');
  const applyStep = workflow.jobs.apply.steps.find((step) => step.run === 'node .github/scripts/apply-live-migration-0081.mjs apply');
  assert.ok(checkStep && applyStep);
  assert.ok(workflow.jobs.apply.steps.indexOf(checkStep) < workflow.jobs.apply.steps.indexOf(applyStep));
  assert.equal(checkStep.env.LIVE_DATABASE_URL, '${{ secrets.LIVE_DATABASE_URL }}');
  assert.equal(applyStep.env.LIVE_DATABASE_URL, '${{ secrets.LIVE_DATABASE_URL }}');
  // The default success condition must stop the apply step if the check fails.
  assert.equal(checkStep.if, undefined);
  assert.equal(applyStep.if, undefined);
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

test('the supplied public Supabase root certificate is byte-pinned and self-signed', () => {
  const pem = readFileSync(CA_PATH);
  assert.equal(createHash('sha256').update(pem).digest('hex'), CA_SHA256);
  assert.equal(CA_SHA256, '700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7');
  assert.equal((pem.toString('utf8').match(/-----BEGIN CERTIFICATE-----/g) ?? []).length, 1);
  assert.doesNotMatch(pem.toString('utf8'), /PRIVATE KEY/);
  const cert = new X509Certificate(pem);
  assert.equal(cert.ca, true);
  assert.equal(cert.subject, cert.issuer);
  assert.match(cert.subject, /CN=Supabase Root 2021 CA/);
  assert.equal(cert.fingerprint256, '80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA');
  assert.equal(cert.verify(cert.publicKey), true);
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
    LIVE_DATABASE_URL: 'not-forwarded', PGOPTIONS: 'not-forwarded', PGSERVICE: 'not-forwarded',
    PGSSLMODE: 'disable', PGHOSTADDR: 'not-forwarded' });
  assert.deepEqual(args, ['-X', '--no-password', '--set=ON_ERROR_STOP=1', '--set=approved_cache_rows=24',
    '--single-transaction', '--file=.github/rollouts/retryable-deletion-0081-preflight.sql',
    '--file=reviewed-0081/docs/rollouts/retryable-data-deletion-0081-apply.sql',
    '--file=.github/rollouts/retryable-deletion-0081-postflight.sql']);
  assert.ok(!args.some((arg) => arg.includes('synthetic')));
  assert.equal(childEnv.PGPASSWORD, 'synthetic');
  assert.equal(childEnv.PGHOST, target.host);
  assert.equal(childEnv.PGSSLMODE, 'verify-full');
  assert.equal(childEnv.PGSSLROOTCERT, resolve(CA_PATH));
  assert.equal(childEnv.PGGSSENCMODE, 'disable');
  assert.equal(childEnv.PGPASSFILE, '/dev/null');
  for (const key of ['GH_TOKEN', 'LIVE_DATABASE_URL', 'PGOPTIONS', 'PGSERVICE', 'PGHOSTADDR']) {
    assert.equal(childEnv[key], undefined);
  }
  assert.throws(() => psqlInvocation(target, { ...context, PGSSLROOTCERT: '/tmp/unreviewed-ca.crt' }), /reviewed Supabase root CA/);
  assert.throws(() => psqlInvocation(target, { ...context, PGSSLROOTCERT: '' }), /reviewed Supabase root CA/);
});

test('connection check uses a read-only transaction, pinned TLS and only the two fixed queries', () => {
  const target = validateDatabaseUrl(`postgres://postgres.${PROJECT_REF}:synthetic@aws-0-eu-west-1.pooler.supabase.com:5432/postgres`);
  const { args, childEnv } = connectionCheckInvocation(target, { ...context, GH_TOKEN: 'not-forwarded',
    LIVE_DATABASE_URL: 'not-forwarded', PGSSLMODE: 'require', PGOPTIONS: 'not-forwarded' });
  assert.deepEqual(args, ['-X', '--no-password', '--set=ON_ERROR_STOP=1', '--quiet', '--tuples-only', '--no-align',
    '--command=BEGIN TRANSACTION READ ONLY', '--command=SELECT 1',
    "--command=SELECT max(version) FROM supabase_migrations.schema_migrations WHERE version ~ '^[0-9]{4}$'",
    '--command=ROLLBACK']);
  assert.equal(childEnv.PGSSLMODE, 'verify-full');
  assert.equal(childEnv.PGSSLROOTCERT, resolve(CA_PATH));
  assert.equal(childEnv.PGGSSENCMODE, 'disable');
  assert.equal(childEnv.GH_TOKEN, undefined);
  assert.equal(childEnv.LIVE_DATABASE_URL, undefined);
  assert.equal(childEnv.PGOPTIONS, undefined);
  assert.ok(!args.some((arg) => arg.includes('synthetic')));
  assert.throws(() => connectionCheckInvocation(target, { ...context, PGSSLROOTCERT: '/tmp/untrusted.crt' }));
});

test('read-only connection check fails closed on errors or unexpected history without exposing secrets', () => {
  const good = { status: 0, stdout: '1\n0080\n', stderr: '', signal: null };
  assert.equal(validateConnectionCheckResult(good), '0080');
  for (const invalid of [{ ...good, stdout: '1\n0081\n' }, { ...good, stdout: '1\n' },
    { ...good, stdout: '0\n0080\n' }, { ...good, stdout: '1\n0080\nextra\n' },
    { ...good, status: 1 }, { ...good, signal: 'SIGTERM' }, { ...good, error: new Error('timeout') }]) {
    assert.throws(() => validateConnectionCheckResult(invalid));
  }
  assert.throws(() => validateConnectionCheckResult({ ...good, status: 1,
    stderr: 'certificate verify failed synthetic-private-value' }), (error) => {
    assert.match(error.message, /TLS certificate verification failed/);
    assert.doesNotMatch(error.message, /synthetic-private-value/);
    return true;
  });
});

test('the check invokes psql with sanitized environment and stops before apply on failure', () => {
  const dir = mkdtempSync(join(tmpdir(), '0081-connection-check-'));
  const fake = join(dir, 'psql');
  const observed = join(dir, 'observed.json');
  const target = validateDatabaseUrl(`postgres://postgres.${PROJECT_REF}:synthetic@aws-0-eu-west-1.pooler.supabase.com:5432/postgres`);
  const env = { ...context, PATH: `${dir}:${process.env.PATH}`, GH_TOKEN: 'must-not-leak', LIVE_DATABASE_URL: 'must-not-leak' };
  const writeFake = (stdout, stderr = '', exit = 0) => {
    writeFileSync(fake, `#!${process.execPath}\nconst fs = require('node:fs');\n`
      + `fs.writeFileSync(${JSON.stringify(observed)}, JSON.stringify({args: process.argv.slice(2), mode: process.env.PGSSLMODE, `
      + `ca: process.env.PGSSLROOTCERT, gh: process.env.GH_TOKEN || null, url: process.env.LIVE_DATABASE_URL || null}));\n`
      + `process.stdout.write(${JSON.stringify(stdout)}); process.stderr.write(${JSON.stringify(stderr)}); process.exit(${exit});\n`);
    chmodSync(fake, 0o700);
  };
  try {
    writeFake('1\n0080\n');
    runConnectionCheck(target, env);
    const result = JSON.parse(readFileSync(observed, 'utf8'));
    assert.deepEqual(result.args, connectionCheckInvocation(target, env).args);
    assert.equal(result.mode, 'verify-full');
    assert.equal(result.ca, resolve(CA_PATH));
    assert.equal(result.gh, null);
    assert.equal(result.url, null);
    writeFake('', 'certificate verify failed synthetic-private-value', 1);
    assert.throws(() => runConnectionCheck(target, env), (error) => {
      assert.match(error.message, /TLS certificate verification failed/);
      assert.doesNotMatch(error.message, /synthetic-private-value/);
      return true;
    });
    writeFake('1\n0081\n');
    assert.throws(() => runConnectionCheck(target, env), /not 0080/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('invalid execution fails before accessing or printing a connection secret', () => {
  const secret = 'postgresql://postgres:synthetic-private-value@db.example.invalid/postgres';
  for (const mode of ['check-connection', 'apply']) {
    const result = spawnSync(process.execPath, ['.github/scripts/apply-live-migration-0081.mjs', mode], {
      env: { ...process.env, GITHUB_ACTIONS: 'false', LIVE_DATABASE_URL: secret }, encoding: 'utf8',
    });
    assert.equal(result.status, 1);
    assert.doesNotMatch(result.stdout + result.stderr, /synthetic-private-value/);
  }
  const source = readFileSync('.github/scripts/apply-live-migration-0081.mjs', 'utf8');
  assert.ok(source.includes(WRAPPER_SHA256) && source.includes(MIGRATION_SHA256));
  assert.match(source, /githubEvidence\(env, mode !== 'preflight'\)/);
  assert.ok(source.indexOf('await githubEvidence(env, mode !== \'preflight\')') < source.indexOf('validateDatabaseUrl(env.LIVE_DATABASE_URL)'));
  assert.match(source, /checkedFile\(CA_PATH, CA_SHA256\)/);
  assert.match(source, /validateDatabaseUrl\(env\.LIVE_DATABASE_URL\)/);
  assert.match(source, /PGSSLMODE: 'verify-full'/);
  assert.match(source, /PGGSSENCMODE: 'disable'/);
  assert.match(source, /'--single-transaction'/);
});
