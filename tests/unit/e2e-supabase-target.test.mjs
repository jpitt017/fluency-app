import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import {
  assertE2ESupabaseApiTarget,
  assertE2ESupabaseTarget,
  E2E_LOCAL_PROJECT_REF,
  E2E_LOCAL_PROJECT_URL,
  LIVE_PROJECT_REF,
} from '../../scripts/assert-e2e-supabase-target.mjs';

const jwt = (ref) => `header.${Buffer.from(JSON.stringify({ ref })).toString('base64url')}.signature`;
const localEnv = (overrides = {}) => ({
  E2E_SUPABASE_PROJECT_REF: E2E_LOCAL_PROJECT_REF,
  E2E_SUPABASE_URL: E2E_LOCAL_PROJECT_URL,
  E2E_SUPABASE_ANON_KEY: jwt('local-stack'),
  E2E_SUPABASE_SERVICE_ROLE_KEY: jwt('local-stack'),
  E2E_SUPABASE_DB_URL: 'postgresql://postgres:postgres@127.0.0.1:54322/postgres',
  E2E_RUN_ID: 'unit-run-123',
  E2E_RUN_ATTEMPT: '2',
  E2E_USER_EMAIL: 'e2e-unit-run-123-2@example.invalid',
  E2E_USER_PASSWORD: 'not-a-real-password',
  ...overrides,
});

test('accepts only the fresh local E2E Supabase stack', () => {
  const env = localEnv();
  assert.deepEqual(assertE2ESupabaseTarget(env), {
    projectRef: E2E_LOCAL_PROJECT_REF,
    projectUrl: E2E_LOCAL_PROJECT_URL,
  });
  assert.deepEqual(assertE2ESupabaseApiTarget(env), {
    projectRef: E2E_LOCAL_PROJECT_REF,
    projectUrl: E2E_LOCAL_PROJECT_URL,
    anonKey: env.E2E_SUPABASE_ANON_KEY,
    serviceRoleKey: env.E2E_SUPABASE_SERVICE_ROLE_KEY,
  });
});

test('fails closed when any local E2E credential or run identity is missing', () => {
  for (const name of [
    'E2E_SUPABASE_PROJECT_REF',
    'E2E_SUPABASE_URL',
    'E2E_SUPABASE_ANON_KEY',
    'E2E_SUPABASE_SERVICE_ROLE_KEY',
  ]) {
    const env = localEnv();
    delete env[name];
    assert.throws(() => assertE2ESupabaseApiTarget(env), new RegExp(`Missing required E2E configuration: ${name}`));
  }
  for (const name of ['E2E_SUPABASE_DB_URL', 'E2E_RUN_ID', 'E2E_RUN_ATTEMPT', 'E2E_USER_EMAIL', 'E2E_USER_PASSWORD']) {
    const env = localEnv();
    delete env[name];
    assert.throws(() => assertE2ESupabaseTarget(env), new RegExp(`Missing required E2E configuration: ${name}`));
  }
});

test('rejects hosted API targets, a foreign logical ref, and mismatched app config', () => {
  const hostedUrl = localEnv({ E2E_SUPABASE_URL: 'https://another-project.supabase.co' });
  assert.throws(() => assertE2ESupabaseApiTarget(hostedUrl), /local mode only accepts http:\/\/127\.0\.0\.1:54321/);

  const foreignRef = localEnv({ E2E_SUPABASE_PROJECT_REF: 'some-other-project' });
  assert.throws(() => assertE2ESupabaseApiTarget(foreignRef), /only local-e2e is allowed/);

  const wrongPublicUrl = localEnv({ NEXT_PUBLIC_SUPABASE_URL: 'https://another-project.supabase.co' });
  assert.throws(() => assertE2ESupabaseApiTarget(wrongPublicUrl), /NEXT_PUBLIC_SUPABASE_URL must target the local E2E stack/);

  const wrongPublicKey = localEnv({ NEXT_PUBLIC_SUPABASE_ANON_KEY: 'different-key' });
  assert.throws(() => assertE2ESupabaseApiTarget(wrongPublicKey), /public anon key must match E2E_SUPABASE_ANON_KEY/);
});

test('rejects live keys and legacy production credentials even with a local URL', () => {
  const liveApiKey = localEnv({ E2E_SUPABASE_SERVICE_ROLE_KEY: jwt(LIVE_PROJECT_REF) });
  assert.throws(() => assertE2ESupabaseApiTarget(liveApiKey), /belongs to the live Supabase project/);

  const liveAnonKey = localEnv({ E2E_SUPABASE_ANON_KEY: jwt(LIVE_PROJECT_REF) });
  assert.throws(() => assertE2ESupabaseApiTarget(liveAnonKey), /belongs to the live Supabase project/);

  for (const legacy of [
    { SUPABASE_SERVICE_ROLE_KEY: jwt(LIVE_PROJECT_REF) },
    { SUPABASE_LIVE_URL: 'https://production.example.invalid' },
    { SUPABASE_LIVE_ANON_KEY: 'legacy' },
  ]) {
    assert.throws(() => assertE2ESupabaseApiTarget(localEnv(legacy)), /legacy production Supabase credentials/);
  }
});

test('requires a unique learner identity for each workflow run and attempt', () => {
  const shared = localEnv({ E2E_USER_EMAIL: 'shared@example.invalid' });
  assert.throws(() => assertE2ESupabaseTarget(shared), /must be unique to this GitHub run and attempt/);
});

test('database migration access accepts only loopback Postgres with safe parameters', () => {
  for (const url of [
    'postgresql://postgres:postgres@127.0.0.1:54322/postgres',
    'postgresql://postgres:postgres@localhost:54322/postgres',
    'postgresql://postgres:postgres@[::1]:54322/postgres',
    'postgresql://postgres:postgres@127.0.0.1:54322/postgres?sslmode=disable',
    'postgresql://postgres:postgres@127.0.0.1:54322/postgres?sslmode=allow',
  ]) {
    assert.doesNotThrow(() => assertE2ESupabaseTarget(localEnv({ E2E_SUPABASE_DB_URL: url })), url);
  }

  for (const url of [
    'postgresql://postgres:pw@db.another-project.supabase.co:5432/postgres',
    'postgresql://postgres:pw@attacker.example:5432/postgres',
    'postgresql://evil:postgres@127.0.0.1:54322/postgres',
    'postgresql://postgres:postgres@127.0.0.1/postgres',
    'postgresql://postgres:postgres@127.0.0.1:54322/otherdb',
    'postgresql://postgres:postgres@127.0.0.1:54322/postgres?host=attacker.example',
    'postgresql://postgres:postgres@127.0.0.1:54322/postgres?sslmode=require',
    'https://postgres:postgres@127.0.0.1:54322/postgres',
    'postgresql://postgres:postgres@127.0.0.1:54322/postgres#fragment',
  ]) {
    assert.throws(
      () => assertE2ESupabaseTarget(localEnv({ E2E_SUPABASE_DB_URL: url })),
      /Refusing E2E migration access/,
      url,
    );
  }
});

test('the Playwright workflow starts a fresh local stack and has no hosted fallback', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8');
  const start = workflow.indexOf('  playwright-e2e:\n');
  const end = workflow.indexOf('  # Manual dispatch only', start);
  assert.ok(start >= 0 && end > start, 'Playwright E2E job exists and ends before manual dispatch jobs');
  const job = workflow.slice(start, end);
  assert.match(job, new RegExp(`E2E_SUPABASE_PROJECT_REF: ${E2E_LOCAL_PROJECT_REF}`));
  assert.match(job, new RegExp(`E2E_SUPABASE_URL: ${E2E_LOCAL_PROJECT_URL}`));
  assert.match(job, /NEXT_PUBLIC_SUPABASE_URL: http:\/\/127\.0\.0\.1:54321/);
  assert.doesNotMatch(job, /vars\.E2E_SUPABASE|secrets\.E2E_SUPABASE/);
  assert.doesNotMatch(job, /node scripts\/apply-e2e-migrations\.mjs|node scripts\/ci-e2e-lock\.mjs|node scripts\/cleanup-stale-e2e-users\.mjs/);
  assert.doesNotMatch(job, /drop schema/i);
  assert.match(job, /node scripts\/export-local-supabase-env\.mjs/);
  assert.match(job, /node scripts\/assert-e2e-supabase-target\.mjs/);
  assert.match(job, /node scripts\/seed-e2e-supabase\.mjs/);
  assert.match(job, /node scripts\/cleanup-e2e-supabase\.mjs/);
  assert.match(job, /node scripts\/check-e2e-project-health\.mjs/);
  assert.match(job, /E2E_USER_EMAIL: e2e-\$\{\{ github\.run_id \}\}-\$\{\{ github\.run_attempt \}\}@example\.invalid/);
  assert.doesNotMatch(job, /secrets\.E2E_USER_EMAIL|secrets\.NEXT_PUBLIC_SUPABASE_URL|secrets\.SUPABASE_SERVICE_ROLE_KEY/);
  assert.doesNotMatch(job, /^\s+SUPABASE_SERVICE_ROLE_KEY:/m);

  const jobEnv = job.slice(job.indexOf('    env:\n'), job.indexOf('\n    steps:'));
  assert.match(jobEnv, new RegExp(`E2E_SUPABASE_PROJECT_REF: ${E2E_LOCAL_PROJECT_REF}`));
  assert.match(jobEnv, new RegExp(`E2E_SUPABASE_URL: ${E2E_LOCAL_PROJECT_URL}`));
  assert.match(jobEnv, /E2E_TAG_TEST_USERS: 'true'/);
  assert.match(jobEnv, /E2E_RUN_ID: \$\{\{ github\.run_id \}\}/);
  assert.match(jobEnv, /E2E_RUN_ATTEMPT: \$\{\{ github\.run_attempt \}\}/);
  assert.match(jobEnv, /E2E_USER_PASSWORD: \$\{\{ secrets\.E2E_USER_PASSWORD \}\}/);
  const testStepStart = job.indexOf('      - name: Run Playwright E2E tests\n');
  const testStepEnd = job.indexOf('\n      - name: Report AI logging', testStepStart);
  assert.ok(testStepStart >= 0 && testStepEnd > testStepStart);
  assert.doesNotMatch(job.slice(testStepStart, testStepEnd), /vars\.E2E_SUPABASE|secrets\.E2E_SUPABASE|E2E_SUPABASE_ANON_KEY:/);
});

test('live schema CI is not a PR check and scopes service-role verification to the RPC', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8');
  const buildStart = workflow.indexOf('  build-and-offline-evals:\n');
  const liveStart = workflow.indexOf('  live-schema-check:\n');
  const e2eStart = workflow.indexOf('  playwright-e2e:\n');
  assert.ok(buildStart >= 0 && liveStart > buildStart && e2eStart > liveStart);
  const build = workflow.slice(buildStart, liveStart);
  const live = workflow.slice(liveStart, e2eStart);
  assert.doesNotMatch(build, /check:live-schema/);
  assert.match(live, /github\.ref == 'refs\/heads\/main'/);
  assert.match(live, /github\.event_name == 'push'/);
  assert.match(live, /github\.event_name == 'schedule'/);
  assert.match(live, /github\.event_name == 'workflow_dispatch'/);
  assert.equal((workflow.match(/npm run check:live-schema/g) ?? []).length, 1);
  assert.doesNotMatch(workflow, /production-(?:ai|placement|issue)-test:/);
  assert.doesNotMatch(workflow, /secrets\.NEXT_PUBLIC_SUPABASE_URL|secrets\.NEXT_PUBLIC_SUPABASE_ANON_KEY/);
  assert.equal((workflow.match(/secrets\.SUPABASE_SERVICE_ROLE_KEY/g) ?? []).length, 0);
  assert.match(live, /SUPABASE_LIVE_ANON_KEY/);
  assert.match(live, /SUPABASE_LIVE_SCHEMA_CHECK_SERVICE_ROLE_KEY/);
  assert.equal((live.match(/secrets\.SUPABASE_LIVE_SCHEMA_CHECK_SERVICE_ROLE_KEY/g) ?? []).length, 1);
  assert.doesNotMatch(live, /SUPABASE_SERVICE_ROLE_KEY/);

  for (const script of ['test-ai-limits.mjs', 'test-issue-alert-grouping.mjs', 'test-rls.mjs']) {
    const content = readFileSync(new URL(`../../scripts/${script}`, import.meta.url), 'utf8');
    assert.match(content, /assertE2ESupabaseApiTarget\(\)/, `${script} validates the local target`);
    assert.doesNotMatch(content, /ebzmkhrssgnzmixfsuso|process\.env\.SUPABASE_SERVICE_ROLE_KEY|process\.env\.NEXT_PUBLIC_SUPABASE_URL/);
  }
});

test('RLS and real Storage checks run against the same local replayed stack', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8');
  const e2eStart = workflow.indexOf('  playwright-e2e:\n');
  const e2eEnd = workflow.indexOf('  # Manual dispatch only', e2eStart);
  const rlsStart = workflow.indexOf('  rls-isolation:\n');
  assert.ok(e2eStart >= 0 && e2eEnd > e2eStart && rlsStart > e2eEnd);
  const e2e = workflow.slice(e2eStart, e2eEnd);
  const rls = workflow.slice(rlsStart);
  assert.doesNotMatch(e2e, /group: e2e-isolated|ci-e2e-lock/);

  const replay = e2e.indexOf('Replay every migration from this tree into the local stack');
  const browser = e2e.indexOf('Run Playwright E2E tests');
  const cleanup = e2e.indexOf("Delete this run's isolated E2E learner");
  assert.ok(replay >= 0 && browser > replay && cleanup > browser);
  assert.match(e2e, /for file in supabase-b1-b2\/migrations\/\*\.sql/);
  assert.match(e2e, /if: always\(\) && steps\.verify_e2e_target\.outcome == 'success' && steps\.replay_e2e_migrations\.outcome == 'success'/);

  const jobEnv = e2e.slice(e2e.indexOf('    env:\n'), e2e.indexOf('\n    steps:'));
  assert.match(jobEnv, new RegExp(`E2E_SUPABASE_PROJECT_REF: ${E2E_LOCAL_PROJECT_REF}`));
  assert.match(jobEnv, new RegExp(`E2E_SUPABASE_URL: ${E2E_LOCAL_PROJECT_URL}`));
  assert.doesNotMatch(jobEnv, /E2E_SUPABASE_ANON_KEY:|E2E_SUPABASE_SERVICE_ROLE_KEY:/);
  assert.match(jobEnv, new RegExp(`NEXT_PUBLIC_SUPABASE_URL: ${E2E_LOCAL_PROJECT_URL}`));
  assert.match(jobEnv, /E2E_TAG_TEST_USERS: 'true'/);
  assert.match(jobEnv, /E2E_RUN_ID: \$\{\{ github\.run_id \}\}/);
  assert.match(jobEnv, /E2E_RUN_ATTEMPT: \$\{\{ github\.run_attempt \}\}/);

  for (const script of ['test-ai-limits.mjs', 'test-issue-alert-grouping.mjs', 'test-rls.mjs']) {
    const position = e2e.indexOf(`run: node scripts/${script}`);
    assert.ok(position > browser && position < cleanup, `${script} must run between Playwright and cleanup`);
    const stepStart = e2e.lastIndexOf('      - name:', position);
    assert.doesNotMatch(e2e.slice(stepStart, position), /vars\.E2E_SUPABASE|secrets\.E2E_SUPABASE|E2E_SUPABASE_PROJECT_REF:/);
  }

  assert.match(rls, /^    if: always\(\)$/m);
  assert.match(rls, /^    needs: playwright-e2e$/m);
  assert.match(rls, /E2E_RESULT: \$\{\{ needs\.playwright-e2e\.result \}\}/);
  assert.doesNotMatch(rls, /node scripts\/test-|SUPABASE_|group: e2e-isolated|continue-on-error/);

  const command = rls.match(/        run: \|\n((?: {10}[^\n]*\n?)+)/)?.[1]?.replace(/^ {10}/gm, '');
  assert.ok(command, 'required-check gate has a shell command');
  for (const result of ['success', 'failure', 'cancelled', 'skipped', '', 'unknown']) {
    const gate = spawnSync('bash', ['-eo', 'pipefail', '-c', command], { env: { ...process.env, E2E_RESULT: result }, encoding: 'utf8' });
    assert.equal(gate.status === 0, result === 'success', `required-check result ${JSON.stringify(result)}: ${gate.stdout} ${gate.stderr}`);
  }
});

test('the live-schema script uses a dedicated service-role client only for the verifier', () => {
  const script = readFileSync(new URL('../../scripts/check-live-schema.mjs', import.meta.url), 'utf8');
  assert.match(script, /const url = env\.SUPABASE_LIVE_URL;/);
  assert.match(script, /const anonKey = env\.SUPABASE_LIVE_ANON_KEY;/);
  assert.match(script, /const schemaCheckServiceRoleKey = env\.SUPABASE_LIVE_SCHEMA_CHECK_SERVICE_ROLE_KEY;/);
  assert.match(script, /const schemaClient = createClient\(url, schemaCheckServiceRoleKey\);/);
  assert.match(script, /const anonClient = createClient\(url, anonKey\);/);
  assert.match(script, /await schemaClient\.rpc\('verify_app_schema'\)/);
  assert.doesNotMatch(script, /NEXT_PUBLIC_SUPABASE_URL|process\.env\.SUPABASE_SERVICE_ROLE_KEY/);
});

test('Supabase CLI action uses the Node 24-compatible composite v3 release', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8');
  assert.match(workflow, /uses: supabase\/setup-cli@v3/);
  assert.doesNotMatch(workflow, /uses: supabase\/setup-cli@v[12]/);
  assert.match(workflow, /version: 3\.2\.0/);
});
