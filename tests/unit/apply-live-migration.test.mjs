import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, X509Certificate } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import YAML from 'yaml';
import {
  CA_PATH, CA_SHA256, CONFIRMATION, MIGRATION_DIRECTORY, OWNER_ID, PROJECT_REF, REPOSITORY, WORKFLOW_PATH,
  buildGuardedSql, connectionCheckInvocation, migrationIdentity, psqlInvocation, runConnectionCheck,
  selectSuccessfulCI, validateApproval, validateCheckout, validateCIJobs, validateConnectionCheckResult,
  validateContext, validateDatabaseUrl, validateMigrationBytes, validateProtection, validateRun,
} from '../../.github/scripts/apply-live-migration.mjs';

const sha = '1'.repeat(40);
const migrationPath = `${MIGRATION_DIRECTORY}/0071_example_name.sql`;
const context = {
  GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY: REPOSITORY, GITHUB_EVENT_NAME: 'workflow_dispatch',
  GITHUB_REF: 'refs/heads/main', GITHUB_WORKFLOW_REF: `${REPOSITORY}/${WORKFLOW_PATH}@refs/heads/main`,
  GITHUB_SHA: sha, REVIEWED_COMMIT: sha, GITHUB_RUN_ID: '12345', GITHUB_RUN_ATTEMPT: '1',
  CONFIRM_APPLY: CONFIRMATION, MIGRATION_PATH: migrationPath, MIGRATION_SHA256: 'a'.repeat(64),
  PGSSLROOTCERT: resolve(CA_PATH),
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
const run = { id: 12345, run_attempt: 1, path: WORKFLOW_PATH,
  event: 'workflow_dispatch', head_branch: 'main', head_sha: sha, head_repository: { full_name: REPOSITORY } };
const approval = [{ state: 'approved', user: owner, environments: [{ id: 42, name: 'production' }] }];
const ciRun = { id: 500, run_attempt: 1, path: '.github/workflows/ci.yml', head_sha: sha,
  head_branch: 'main', event: 'push', status: 'completed', conclusion: 'success' };
const jobs = { total_count: 5, jobs: ['build-and-offline-evals', 'playwright-e2e', 'rls-isolation',
  'Isolated migration and learner-data deletion', 'live-schema-check'].map((name) => ({ name, conclusion: 'success' })) };
const identity = { version: '0071', name: 'example_name' };
const sha256 = (value) => createHash('sha256').update(value).digest('hex');

test('workflow is manual only, takes the four reviewed inputs and uses a protected environment', () => {
  const workflow = YAML.parse(readFileSync(WORKFLOW_PATH, 'utf8'));
  assert.deepEqual(Object.keys(workflow.on), ['workflow_dispatch']);
  assert.deepEqual(Object.keys(workflow.on.workflow_dispatch.inputs).sort(),
    ['confirm_apply', 'migration_path', 'migration_sha256', 'reviewed_commit']);
  assert.deepEqual(workflow.permissions, { actions: 'read', contents: 'read', 'pull-requests': 'read' });
  assert.equal(workflow.concurrency.group, 'production-migration');
  assert.equal(workflow.concurrency['cancel-in-progress'], false);
  assert.equal(workflow.jobs.review['runs-on'], 'ubuntu-26.04');
  assert.equal(workflow.jobs.apply['runs-on'], 'ubuntu-26.04');
  assert.equal(workflow.jobs.apply.needs, 'review');
  assert.equal(workflow.jobs.apply.environment.name, 'production');
  assert.equal(workflow.jobs.apply.env.PGSSLROOTCERT, '${{ github.workspace }}/.github/certs/supabase-prod-ca-2021.crt');
  const review = JSON.stringify(workflow.jobs.review);
  const apply = JSON.stringify(workflow.jobs.apply);
  assert.ok(!review.includes('secrets.'), 'the review job must stay secret-free');
  assert.match(apply, /secrets\.LIVE_DATABASE_URL/);
  assert.doesNotMatch(review + apply, /0081|reviewed-0081/);
  const checkStep = workflow.jobs.apply.steps.find((step) => step.run === 'node .github/scripts/apply-live-migration.mjs check-connection');
  const applyStep = workflow.jobs.apply.steps.find((step) => step.run === 'node .github/scripts/apply-live-migration.mjs apply');
  assert.ok(checkStep && applyStep);
  assert.ok(workflow.jobs.apply.steps.indexOf(checkStep) < workflow.jobs.apply.steps.indexOf(applyStep));
  assert.equal(checkStep.env.LIVE_DATABASE_URL, '${{ secrets.LIVE_DATABASE_URL }}');
  assert.equal(applyStep.env.LIVE_DATABASE_URL, '${{ secrets.LIVE_DATABASE_URL }}');
  // The default success condition must stop the apply step if the check fails.
  assert.equal(checkStep.if, undefined);
  assert.equal(applyStep.if, undefined);
  assert.match(review, /apply-live-migration\.mjs preflight/);
  assert.match(apply, /apply-live-migration\.mjs apply/);
  for (const job of [workflow.jobs.review, workflow.jobs.apply]) {
    assert.ok(job.steps.some((step) => step.name === 'Require psql'
      && step.run === 'command -v psql && psql --version'));
    const checkouts = job.steps.filter((step) => step.uses);
    assert.equal(checkouts.length, 1);
    assert.equal(checkouts[0].uses, 'actions/checkout@08c6903cd8c0fde910a37f88322edcfb5dd907a8');
    assert.equal(checkouts[0].with.ref, '${{ github.sha }}');
    assert.equal(checkouts[0].with['persist-credentials'], false);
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

test('only a numeric migration directly in the reviewed directory is accepted', () => {
  assert.deepEqual(migrationIdentity(migrationPath), identity);
  assert.deepEqual(migrationIdentity(`${MIGRATION_DIRECTORY}/0081_retryable_learning_data_deletion.sql`),
    { version: '0081', name: 'retryable_learning_data_deletion' });
  for (const invalid of [
    undefined, '', '../0071_example.sql', '/0071_example.sql', 'supabase-b1-b2/migrations/../0071_example.sql',
    'supabase-b1-b2/migrations/0071_example.sql/extra', 'supabase-b1-b2/migrations/0071_example.SQL',
    'supabase-b1-b2/migrations/0071_example', 'supabase-b1-b2/migrations/071_example.sql',
    'supabase-b1-b2/migrations/0000_example.sql', 'supabase-b1-b2/migrations/0071__example.sql',
    'supabase-b1-b2/migrations/0071_example_.sql', 'supabase-b1-b2/migrations/0071_Example.sql',
    'supabase-b1-b2/migrations/0071_example.sql.bak', 'other/0071_example.sql',
  ]) assert.throws(() => migrationIdentity(invalid));
});

test('context refuses automatic events, wrong refs, bad paths/hashes, unreviewed commits and reruns', () => {
  assert.deepEqual(validateContext(context), identity);
  for (const patch of [
    { GITHUB_ACTIONS: 'false' }, { GITHUB_REPOSITORY: 'example/other' }, { GITHUB_EVENT_NAME: 'push' },
    { GITHUB_REF: 'refs/heads/feature' }, { GITHUB_WORKFLOW_REF: 'other' }, { GITHUB_SHA: '123' },
    { REVIEWED_COMMIT: '2'.repeat(40) }, { GITHUB_RUN_ATTEMPT: '2' }, { GITHUB_RUN_ID: '0' },
    { CONFIRM_APPLY: 'yes' }, { MIGRATION_SHA256: 'A'.repeat(64) }, { MIGRATION_SHA256: 'abc' },
    { MIGRATION_PATH: 'supabase-b1-b2/migrations/0071_other.sql;select 1' },
    { MIGRATION_PATH: 'supabase-b1-b2/migrations/0071_other.sql' },
  ]) {
    if (patch.MIGRATION_PATH === 'supabase-b1-b2/migrations/0071_other.sql') {
      // A different valid path is fine; the hash and identity simply change.
      assert.deepEqual(validateContext({ ...context, ...patch }), { version: '0071', name: 'other' });
    } else {
      assert.throws(() => validateContext({ ...context, ...patch }));
    }
  }
});

test('migration bytes must match the reviewed hash and be plain transactional SQL', () => {
  const sql = '-- synthetic\ncreate table public.example (id integer);\n';
  assert.equal(validateMigrationBytes(Buffer.from(sql), sha256(sql)), sql);
  const plpgsql = 'do $$\nbegin\n  perform 1;\nend $$;\n';
  assert.equal(validateMigrationBytes(Buffer.from(plpgsql), sha256(plpgsql)), plpgsql);
  // END; is PostgreSQL's commit alias but also valid inside PL/pgSQL, so the
  // byte check leaves it to the runtime transaction-identity guard.
  const endAlias = 'create table public.example (id integer);\nend;\n';
  assert.equal(validateMigrationBytes(Buffer.from(endAlias), sha256(endAlias)), endAlias);
  assert.throws(() => validateMigrationBytes(Buffer.from(sql), 'b'.repeat(64)), /SHA-256 differs/);
  assert.throws(() => validateMigrationBytes(Buffer.alloc(0), sha256('')), /empty or unreadable/);
  assert.throws(() => validateMigrationBytes(Buffer.from([0xff, 0xfe, 0x00]), sha256(Buffer.from([0xff, 0xfe, 0x00]))), /NUL/);
  assert.throws(() => validateMigrationBytes(Buffer.from([0xff, 0xfe]), sha256(Buffer.from([0xff, 0xfe]))), /UTF-8/);
  for (const invalid of ['\\set ON_ERROR_STOP on\nselect 1;\n', '  \\connect other\n', 'begin;\nselect 1;\n', 'COMMIT;\n',
    'abort;\n', 'start transaction;\n', 'prepare transaction;\n', 'commit prepared;\n', 'rollback prepared;\n']) {
    assert.throws(() => validateMigrationBytes(Buffer.from(invalid), sha256(invalid)), /meta-command|transaction control/);
  }
});

test('checkout binds the reviewed main commit, exact file bytes and pinned CA', () => {
  const head = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const path = `${MIGRATION_DIRECTORY}/0081_retryable_learning_data_deletion.sql`;
  const bytes = readFileSync(path);
  const checkout = validateCheckout({ ...context, GITHUB_SHA: head, MIGRATION_PATH: path,
    MIGRATION_SHA256: sha256(bytes) }, migrationIdentity(path));
  assert.equal(checkout.version, '0081');
  assert.equal(checkout.name, 'retryable_learning_data_deletion');
  assert.equal(checkout.sql, bytes.toString('utf8'));
  assert.throws(() => validateCheckout({ ...context, GITHUB_SHA: head, MIGRATION_PATH: path,
    MIGRATION_SHA256: 'b'.repeat(64) }, migrationIdentity(path)), /SHA-256 differs/);
  assert.throws(() => validateCheckout({ ...context, GITHUB_SHA: head,
    MIGRATION_PATH: `${MIGRATION_DIRECTORY}/9999_missing.sql`, MIGRATION_SHA256: sha256('x') },
  { version: '9999', name: 'missing' }), /not a regular file/);
  assert.throws(() => validateCheckout({ ...context, GITHUB_SHA: '2'.repeat(40), MIGRATION_PATH: path,
    MIGRATION_SHA256: sha256(bytes) }, migrationIdentity(path)), /not the reviewed commit/);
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

test('latest main CI and every required job must succeed', () => {
  assert.equal(selectSuccessfulCI({ total_count: 1, workflow_runs: [ciRun] }, sha, 'push', 'main').id, 500);
  assert.throws(() => selectSuccessfulCI({ total_count: 0, workflow_runs: [] }, sha, 'push', 'main'));
  assert.throws(() => selectSuccessfulCI({ total_count: 1, workflow_runs: [{ ...ciRun, conclusion: 'failure' }] }, sha, 'push', 'main'));
  assert.throws(() => selectSuccessfulCI({ total_count: 2, workflow_runs: [ciRun,
    { ...ciRun, id: 501, conclusion: 'failure' }] }, sha, 'push', 'main'));
  assert.throws(() => selectSuccessfulCI({ total_count: 1, workflow_runs: [{ ...ciRun, head_sha: '2'.repeat(40) }] }, sha, 'push', 'main'));
  validateCIJobs(jobs);
  assert.throws(() => validateCIJobs({ ...jobs, jobs: jobs.jobs.map((job) =>
    job.name === 'playwright-e2e' ? { ...job, conclusion: 'skipped' } : job) }));
  assert.throws(() => validateCIJobs({ total_count: 4, jobs: jobs.jobs.slice(0, 4) }));
});

test('target parser pins the production project, session port and TLS options outside the URL', () => {
  const direct = `postgresql://postgres:synthetic%40pass@db.${PROJECT_REF}.supabase.co:5432/postgres`;
  const pooler = `postgres://postgres.${PROJECT_REF}:synthetic@aws-0-eu-west-1.pooler.supabase.com:5432/postgres`;
  assert.deepEqual(validateDatabaseUrl(direct), { host: `db.${PROJECT_REF}.supabase.co`, port: '5432', user: 'postgres', password: 'synthetic@pass' });
  assert.equal(validateDatabaseUrl(pooler).user, `postgres.${PROJECT_REF}`);
  for (const missing of [undefined, '']) {
    assert.throws(() => validateDatabaseUrl(missing), (error) => {
      assert.match(error.message, /LIVE_DATABASE_URL is missing.*no secret/i);
      assert.doesNotMatch(error.message, /synthetic|postgresql:\/\//);
      return true;
    });
  }
  for (const invalid of [undefined, '', 'not-a-url', direct.replace(PROJECT_REF, 'wrongproject'),
    direct.replace('.supabase.co:', '.supabase.co.evil.invalid:'), direct.replace('postgres:', 'attacker:'),
    direct.replace(':5432/', ':6543/'), `${direct}?sslmode=disable`, `${direct}#fragment`,
    direct.replace('/postgres', '/other'), direct.replace('synthetic%40pass', ''),
    direct.replace('synthetic%40pass', 'abc%0Adef'), pooler.replace('eu-west-1', 'us-east-1'),
    pooler.replace(`postgres.${PROJECT_REF}`, 'postgres.wrong')]) {
    assert.throws(() => validateDatabaseUrl(invalid));
  }
});

test('guarded SQL locks history, refuses an existing version/name and records the exact file', () => {
  const sql = '-- synthetic\ncreate table public.example (id integer);\n';
  const digest = sha256(sql);
  const { precondition, migration, history } = buildGuardedSql(identity, sql, digest);
  assert.equal(migration, sql, 'psql must execute the exact reviewed bytes');
  assert.match(precondition, /pg_advisory_xact_lock/);
  assert.match(precondition, /lock table supabase_migrations\.schema_migrations in share row exclusive mode/);
  assert.match(precondition, /set_config\('fluency\.live_migration_txid', txid_current\(\)::text, false\)/);
  assert.match(precondition, /version = '0071'/);
  assert.match(precondition, /name = 'example_name'/);
  assert.match(precondition, /server_version_num/);
  assert.ok(history.includes(`values ('0071', 'example_name', array[$fluency_migration$${sql}$fluency_migration$])`));
  assert.ok(history.includes(`'${digest}'`));
  assert.match(history, /fluency_tx_guard/);
  assert.match(history, /txid_current\(\)::text/);
  assert.match(history, /cardinality\(statements\) = 1/);
  assert.doesNotMatch(history, /on conflict/i);
  const tricky = 'select $fluency_migration$x$fluency_migration$;\n';
  const trickyHistory = buildGuardedSql(identity, tricky, sha256(tricky)).history;
  assert.ok(trickyHistory.includes(`array[$fluency_migration_1$${tricky}$fluency_migration_1$]`));
  assert.throws(() => buildGuardedSql(identity, sql, 'b'.repeat(64)), /SHA-256 differs/);
  assert.throws(() => buildGuardedSql(identity, 'begin;\nselect 1;\n', sha256('begin;\nselect 1;\n')), /transaction control/);
  assert.throws(() => buildGuardedSql({ version: '0000', name: 'bad' }, sql, digest), /Invalid migration identity/);
});

test('psql receives the exact migration and guards atomically with no URL, token or inherited PG options', () => {
  const target = validateDatabaseUrl(`postgres://postgres.${PROJECT_REF}:synthetic@aws-0-eu-west-1.pooler.supabase.com:5432/postgres`);
  const files = { precondition: '/tmp/precondition.sql', migration: '/tmp/migration.sql', history: '/tmp/history.sql' };
  const { args, childEnv } = psqlInvocation(target, { ...context, GH_TOKEN: 'not-forwarded',
    LIVE_DATABASE_URL: 'not-forwarded', PGOPTIONS: 'not-forwarded', PGSERVICE: 'not-forwarded',
    PGSSLMODE: 'disable', PGHOSTADDR: 'not-forwarded' }, identity, files);
  assert.deepEqual(args, ['-X', '--no-password', '--set=ON_ERROR_STOP=1', '--single-transaction',
    '--file=/tmp/precondition.sql', '--file=/tmp/migration.sql', '--file=/tmp/history.sql']);
  assert.ok(!args.some((arg) => arg.includes('synthetic')));
  assert.equal(childEnv.PGPASSWORD, 'synthetic');
  assert.equal(childEnv.PGHOST, target.host);
  assert.equal(childEnv.PGSSLMODE, 'verify-full');
  assert.equal(childEnv.PGSSLROOTCERT, resolve(CA_PATH));
  assert.equal(childEnv.PGGSSENCMODE, 'disable');
  assert.equal(childEnv.PGPASSFILE, '/dev/null');
  assert.equal(childEnv.PGAPPNAME, 'fluency-migration-0071-run-12345');
  for (const key of ['GH_TOKEN', 'LIVE_DATABASE_URL', 'PGOPTIONS', 'PGSERVICE', 'PGHOSTADDR']) {
    assert.equal(childEnv[key], undefined);
  }
  assert.throws(() => psqlInvocation(target, { ...context, PGSSLROOTCERT: '/tmp/unreviewed-ca.crt' }, identity, files),
    /reviewed Supabase root CA/);
  assert.throws(() => psqlInvocation(target, { ...context, PGSSLROOTCERT: '' }, identity, files),
    /reviewed Supabase root CA/);
});

test('connection check uses a read-only transaction, pinned TLS and the target identity', () => {
  const target = validateDatabaseUrl(`postgres://postgres.${PROJECT_REF}:synthetic@aws-0-eu-west-1.pooler.supabase.com:5432/postgres`);
  const { args, childEnv } = connectionCheckInvocation(target, { ...context, GH_TOKEN: 'not-forwarded',
    LIVE_DATABASE_URL: 'not-forwarded', PGSSLMODE: 'require', PGOPTIONS: 'not-forwarded' }, identity);
  assert.deepEqual(args.slice(0, 8), ['-X', '--no-password', '--set=ON_ERROR_STOP=1', '--set=VERBOSITY=verbose',
    '--quiet', '--tuples-only', '--no-align', '--command=BEGIN TRANSACTION READ ONLY']);
  assert.equal(args[8], '--command=SELECT 1');
  assert.match(args[9], /target_version_rows/);
  assert.match(args[9], /target_name_rows/);
  assert.match(args[9], /WHERE version = '0071'/);
  assert.match(args[9], /WHERE name = 'example_name'\)\)$/);
  assert.doesNotMatch(args[9], /:'target_(?:version|name)'/);
  assert.equal(args[10], '--command=ROLLBACK');
  assert.equal(childEnv.PGSSLMODE, 'verify-full');
  assert.equal(childEnv.PGSSLROOTCERT, resolve(CA_PATH));
  assert.equal(childEnv.PGGSSENCMODE, 'disable');
  assert.equal(childEnv.GH_TOKEN, undefined);
  assert.equal(childEnv.LIVE_DATABASE_URL, undefined);
  assert.equal(childEnv.PGOPTIONS, undefined);
  assert.ok(!args.some((arg) => arg.includes('synthetic')));
  assert.throws(() => connectionCheckInvocation(target, { ...context, PGSSLROOTCERT: '/tmp/untrusted.crt' }, identity));
  assert.throws(() => connectionCheckInvocation(target, context, { version: '0071', name: "bad'; select 1; --" }),
    /Invalid migration identity/);
});

test('read-only connection check fails closed on errors, drift or an existing version/name without exposing secrets', () => {
  const state = {
    database: 'postgres', user: 'postgres', server_version_num: 170004,
    max_numeric_version: '0081', target_version_rows: 0, target_name_rows: 0,
  };
  const good = { status: 0, stdout: `1\n${JSON.stringify(state)}\n`, stderr: '', signal: null };
  assert.equal(validateConnectionCheckResult(good, identity), '0081');
  assert.equal(validateConnectionCheckResult({ ...good, stdout: `1\n${JSON.stringify({ ...state, max_numeric_version: null })}\n` }, identity), null);
  for (const invalid of [
    { ...good, stdout: `1\n${JSON.stringify({ ...state, target_version_rows: 1 })}\n` },
    { ...good, stdout: `1\n${JSON.stringify({ ...state, target_name_rows: 1 })}\n` },
    { ...good, stdout: `1\n${JSON.stringify({ ...state, database: 'other' })}\n` },
    { ...good, stdout: `1\n${JSON.stringify({ ...state, user: 'anon' })}\n` },
    { ...good, stdout: `1\n${JSON.stringify({ ...state, server_version_num: 160000 })}\n` },
    { ...good, stdout: `1\n${JSON.stringify({ ...state, server_version_num: 180000 })}\n` },
    { ...good, stdout: `1\n${JSON.stringify({ ...state, max_numeric_version: '0081;drop' })}\n` },
    { ...good, stdout: '1\nnot-json\n' }, { ...good, stdout: '1\n' }, { ...good, stdout: '0\n{}\n' },
    { ...good, stdout: '1\n{}\nextra\n' }, { ...good, status: 1 }, { ...good, signal: 'SIGTERM' },
    { ...good, error: new Error('timeout') },
  ]) assert.throws(() => validateConnectionCheckResult(invalid, identity));
  assert.throws(() => validateConnectionCheckResult({ ...good, stdout: `1\n${JSON.stringify({ ...state, target_version_rows: 1 })}\n` }, identity),
    /0071 is already recorded/);
  assert.throws(() => validateConnectionCheckResult({ ...good, stdout: `1\n${JSON.stringify({ ...state, target_name_rows: 1 })}\n` }, identity),
    /example_name is already recorded/);
  const safeCategories = [
    {
      stderr: 'FATAL:  28P01: password authentication failed; postgres://db.example.invalid:5432/postgres password=private-value',
      stdout: '', status: 2,
      expected: ['stage=connection', 'category=authentication failed', 'PostgreSQL SQLSTATE=28P01', 'psql exit code=2'],
    },
    {
      stderr: 'FATAL:  42501: permission denied for database postgres; private-value',
      stdout: '', status: 2,
      expected: ['stage=connection', 'category=database connection permission denied', 'PostgreSQL SQLSTATE=42501', 'psql exit code=2'],
    },
    {
      stderr: 'certificate verify failed; root certificate private-value; host=db.example.invalid',
      stdout: '', status: 2,
      expected: ['stage=connection', 'category=TLS/SSL verification failed', 'PostgreSQL SQLSTATE=unavailable', 'psql exit code=2'],
    },
    {
      stderr: 'could not translate host name "db.example.invalid" to address: Name or service not known',
      stdout: '', status: 2,
      expected: ['stage=connection', 'category=DNS resolution failed', 'PostgreSQL SQLSTATE=unavailable', 'psql exit code=2'],
    },
    {
      stderr: 'connection timed out; host=db.example.invalid password=private-value',
      stdout: '', status: 2,
      expected: ['stage=connection', 'category=connection timed out', 'PostgreSQL SQLSTATE=unavailable', 'psql exit code=2'],
    },
    {
      stderr: '', stdout: '', status: null, error: Object.assign(new Error('spawnSync psql ETIMEDOUT'), { code: 'ETIMEDOUT' }),
      signal: 'SIGTERM',
      expected: ['stage=unknown', 'category=connection or read-only query timed out', 'PostgreSQL SQLSTATE=unavailable', 'psql exit code=unavailable'],
    },
    {
      stderr: 'ERROR:  42501: permission denied for table supabase_migrations.schema_migrations; password=private-value',
      stdout: '1\n', status: 3,
      expected: ['stage=read-only-query', 'category=read-only query permission denied', 'PostgreSQL SQLSTATE=42501', 'psql exit code=3'],
    },
    {
      stderr: 'ERROR:  42P01: relation "supabase_migrations.schema_migrations" does not exist; postgres://db.example.invalid',
      stdout: '1\n', status: 3,
      expected: ['stage=read-only-query', 'category=read-only query references a missing table', 'PostgreSQL SQLSTATE=42P01', 'psql exit code=3'],
    },
    {
      stderr: 'ERROR:  57014: canceling statement due to statement timeout; private-value',
      stdout: '1\n', status: 3,
      expected: ['stage=read-only-query', 'category=read-only query timed out or was canceled', 'PostgreSQL SQLSTATE=57014', 'psql exit code=3'],
    },
    {
      stderr: 'unclassified error; postgres://db.example.invalid password=private-value',
      stdout: '', status: 1,
      expected: ['stage=unknown', 'category=connection or read-only query failed', 'PostgreSQL SQLSTATE=unavailable', 'psql exit code=1'],
    },
  ];
  for (const failure of safeCategories) {
    assert.throws(() => validateConnectionCheckResult({ ...good, ...failure }, identity), (error) => {
      for (const expected of failure.expected) assert.ok(error.message.includes(expected), error.message);
      assert.doesNotMatch(error.message, /db\.example\.invalid|private-value|postgres:\/\//);
      return true;
    });
  }
});

test('the check invokes psql with sanitized environment and stops before apply on failure', () => {
  const dir = mkdtempSync(join(tmpdir(), 'migration-connection-check-'));
  const fake = join(dir, 'psql');
  const observed = join(dir, 'observed.json');
  const target = validateDatabaseUrl(`postgres://postgres.${PROJECT_REF}:synthetic@aws-0-eu-west-1.pooler.supabase.com:5432/postgres`);
  const env = { ...context, PATH: `${dir}:${process.env.PATH}`, GH_TOKEN: 'must-not-leak', LIVE_DATABASE_URL: 'must-not-leak' };
  const state = { database: 'postgres', user: 'postgres', server_version_num: 170004,
    max_numeric_version: '0081', target_version_rows: 0, target_name_rows: 0 };
  const writeFake = (stdout, stderr = '', exit = 0) => {
    writeFileSync(fake, `#!${process.execPath}\nconst fs = require('node:fs');\n`
      + `fs.writeFileSync(${JSON.stringify(observed)}, JSON.stringify({args: process.argv.slice(2), mode: process.env.PGSSLMODE, `
      + `ca: process.env.PGSSLROOTCERT, gh: process.env.GH_TOKEN || null, url: process.env.LIVE_DATABASE_URL || null}));\n`
      + `process.stdout.write(${JSON.stringify(stdout)}); process.stderr.write(${JSON.stringify(stderr)}); process.exit(${exit});\n`);
    chmodSync(fake, 0o700);
  };
  try {
    writeFake(`1\n${JSON.stringify(state)}\n`);
    assert.equal(runConnectionCheck(target, env, identity), '0081');
    const result = JSON.parse(readFileSync(observed, 'utf8'));
    assert.deepEqual(result.args, connectionCheckInvocation(target, env, identity).args);
    assert.equal(result.mode, 'verify-full');
    assert.equal(result.ca, resolve(CA_PATH));
    assert.equal(result.gh, null);
    assert.equal(result.url, null);
    writeFake('', 'certificate verify failed synthetic-private-value', 1);
    assert.throws(() => runConnectionCheck(target, env, identity), (error) => {
      assert.match(error.message, /TLS\/SSL verification failed/);
      assert.doesNotMatch(error.message, /synthetic-private-value/);
      return true;
    });
    writeFake('1\n', 'ERROR:  42501: permission denied for supabase_migrations.schema_migrations; synthetic-private-value', 3);
    assert.throws(() => runConnectionCheck(target, env, identity), (error) => {
      assert.match(error.message, /stage=read-only-query/);
      assert.match(error.message, /category=read-only query permission denied/);
      assert.match(error.message, /PostgreSQL SQLSTATE=42501/);
      assert.match(error.message, /psql exit code=3/);
      assert.doesNotMatch(error.message, /synthetic-private-value/);
      return true;
    });
    writeFake(`1\n${JSON.stringify({ ...state, target_version_rows: 1 })}\n`);
    assert.throws(() => runConnectionCheck(target, env, identity), /0071 is already recorded/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('invalid execution fails before accessing or printing a connection secret', () => {
  const secret = 'postgresql://postgres:synthetic-private-value@db.example.invalid/postgres';
  for (const mode of ['check-connection', 'apply']) {
    const result = spawnSync(process.execPath, ['.github/scripts/apply-live-migration.mjs', mode], {
      env: { ...process.env, GITHUB_ACTIONS: 'false', LIVE_DATABASE_URL: secret }, encoding: 'utf8',
    });
    assert.equal(result.status, 1);
    assert.doesNotMatch(result.stdout + result.stderr, /synthetic-private-value/);
  }
  const source = readFileSync('.github/scripts/apply-live-migration.mjs', 'utf8');
  assert.ok(source.includes('await githubEvidence(env, mode !== \'preflight\')'));
  assert.ok(source.indexOf('await githubEvidence(env, mode !== \'preflight\')') < source.indexOf('validateDatabaseUrl(env.LIVE_DATABASE_URL)'));
  assert.match(source, /checkedFile\(CA_PATH, CA_SHA256\)/);
  assert.match(source, /validateDatabaseUrl\(env\.LIVE_DATABASE_URL\)/);
  assert.match(source, /PGSSLMODE: 'verify-full'/);
  assert.match(source, /PGGSSENCMODE: 'disable'/);
  assert.match(source, /'--single-transaction'/);
});
