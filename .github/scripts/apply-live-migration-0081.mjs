#!/usr/bin/env node
// One-purpose, manual 0081 workflow. No production connection occurs before
// the protected environment has been approved and GitHub evidence rechecked.
// This file deliberately accepts no arbitrary SQL, target, ref, or API URL.
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, lstatSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const REPOSITORY = 'jpitt017/fluency-app';
export const OWNER_ID = 356572118;
export const PAYLOAD_COMMIT = '971f5e06bd270a957b597315127e435576abfa99';
export const WRAPPER_SHA256 = '27841dc084ee957a02118beaab0921c8780622eaa5055270d18e1ee1617b9f5d';
export const MIGRATION_SHA256 = 'e58e84dee0fd7b7375040f7626cfc53c319664cf8066fad27d66b84ad61c1cfe';
export const CA_PATH = '.github/certs/supabase-prod-ca-2021.crt';
export const CA_SHA256 = '700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7';
export const PROJECT_REF = 'ebzmkhrssgnzmixfsuso';
export const CONFIRMATION = 'APPLY 0081 AND PURGE CACHE';
const WORKFLOW_PATH = '.github/workflows/apply-live-migration.yml';
const WRAPPER = 'reviewed-0081/docs/rollouts/retryable-data-deletion-0081-apply.sql';
const MIGRATION = 'reviewed-0081/supabase-b1-b2/migrations/0081_retryable_learning_data_deletion.sql';
const PREFLIGHT = '.github/rollouts/retryable-deletion-0081-preflight.sql';
const POSTFLIGHT = '.github/rollouts/retryable-deletion-0081-postflight.sql';
const REQUIRED_CI_JOBS = ['build-and-offline-evals', 'playwright-e2e', 'rls-isolation', 'Isolated migration and learner-data deletion'];

function requireThat(condition, message) {
  if (!condition) throw new Error(message);
}

export function validateContext(env) {
  requireThat(env.GITHUB_ACTIONS === 'true' && env.GITHUB_REPOSITORY === REPOSITORY
    && env.GITHUB_EVENT_NAME === 'workflow_dispatch' && env.GITHUB_REF === 'refs/heads/main'
    && env.GITHUB_WORKFLOW_REF === `${REPOSITORY}/${WORKFLOW_PATH}@refs/heads/main`,
  'Only a manual dispatch of this workflow on main in the intended repository is allowed');
  requireThat(/^[0-9a-f]{40}$/.test(env.GITHUB_SHA ?? '') && env.REVIEWED_COMMIT === env.GITHUB_SHA,
    'Enter the exact full current main commit that was reviewed');
  // The review-history endpoint is per run, not per attempt. A new dispatch
  // is required for every attempt so an older approval cannot authorize a rerun.
  requireThat(env.GITHUB_RUN_ATTEMPT === '1' && /^[1-9][0-9]*$/.test(env.GITHUB_RUN_ID ?? ''),
    'Reruns are refused; create a new dispatch and obtain a new approval');
  requireThat(env.CONFIRM_APPLY === CONFIRMATION, 'The explicit cache-purge acknowledgement is missing');
  requireThat(/^(0|[1-9][0-9]{0,11})$/.test(env.EXPECTED_CACHE_ROWS ?? ''),
    'Enter the exact nonnegative cache count from the fresh read-only preflight');
}

export function validateProtection(environment, policies, branch, mainRef, expectedSha) {
  requireThat(environment?.name === 'production' && Number.isSafeInteger(environment.id) && environment.id > 0,
    'The production environment must already exist');
  requireThat(environment.can_admins_bypass === false,
    'Disable administrator bypass on the production environment');
  const required = environment.protection_rules?.filter((rule) => rule.type === 'required_reviewers');
  requireThat(required?.length === 1 && required[0].reviewers?.length === 1
    && required[0].reviewers[0].type === 'User'
    && required[0].reviewers[0].reviewer?.id === OWNER_ID
    && required[0].reviewers[0].reviewer?.login === 'jpitt017',
  'Configure the repository owner as the sole required production reviewer');
  requireThat(environment.deployment_branch_policy?.protected_branches === false
    && environment.deployment_branch_policy?.custom_branch_policies === true
    && policies?.total_count === 1 && policies.branch_policies?.length === 1
    && policies.branch_policies[0].name === 'main' && policies.branch_policies[0].type === 'branch',
  'Configure production to allow only the main branch');
  requireThat(branch?.name === 'main' && branch.protected === true
    && mainRef?.ref === 'refs/heads/main' && mainRef.object?.sha === expectedSha,
  'Main is unprotected or has advanced since the reviewed dispatch');
}

export function validateRun(run, env) {
  requireThat(run?.id === Number(env.GITHUB_RUN_ID) && run.run_attempt === 1
    && run.path === WORKFLOW_PATH && run.event === 'workflow_dispatch'
    && run.head_branch === 'main' && run.head_sha === env.GITHUB_SHA
    && run.head_repository?.full_name === REPOSITORY,
  'The workflow run does not match the reviewed main dispatch');
}

export function validateApproval(approvals, environment) {
  requireThat(Array.isArray(approvals), 'Could not verify production approval history');
  const reviews = approvals.filter((entry) => Array.isArray(entry.environments)
    && entry.environments.some((item) => item.id === environment.id && item.name === 'production'));
  requireThat(reviews.length === 1 && reviews[0].state === 'approved'
    && reviews[0].user?.id === OWNER_ID && reviews[0].user?.login === 'jpitt017',
  'This run needs its own explicit production approval by the repository owner');
}

export function validatePullRequest(pr) {
  requireThat(pr?.number === 113 && pr.state === 'open' && pr.base?.ref === 'main'
    && pr.base?.repo?.full_name === REPOSITORY && pr.head?.repo?.full_name === REPOSITORY
    && pr.head?.ref === 'arena/97601329-fluency-app' && /^[0-9a-f]{40}$/.test(pr.head?.sha ?? ''),
  'PR #113 is not the expected open pull request into main');
  return pr.head.sha;
}

export function validatePayloadContent(file, expectedPath, expectedSha) {
  requireThat(file?.path === expectedPath && file.encoding === 'base64' && typeof file.content === 'string'
    && Number.isSafeInteger(file.size), 'Could not verify the current PR payload');
  const bytes = Buffer.from(file.content.replace(/\s/g, ''), 'base64');
  requireThat(bytes.length === file.size && createHash('sha256').update(bytes).digest('hex') === expectedSha,
    'The current PR payload differs from the approved 0081 bytes');
}

export function selectSuccessfulCI(result, sha, event, branch) {
  requireThat(Number.isSafeInteger(result?.total_count) && result.total_count > 0 && result.total_count <= 100
    && Array.isArray(result.workflow_runs) && result.workflow_runs.length === result.total_count,
  'Could not establish the latest CI result for a reviewed commit');
  const runs = result.workflow_runs.filter((run) => run.head_sha === sha && run.event === event
    && run.head_branch === branch && run.path === '.github/workflows/ci.yml');
  requireThat(runs.length === result.total_count, 'GitHub returned an unexpected CI run');
  runs.sort((a, b) => b.id - a.id);
  const latest = runs[0];
  requireThat(Number.isSafeInteger(latest.id) && Number.isSafeInteger(latest.run_attempt)
    && latest.run_attempt > 0 && latest.status === 'completed' && latest.conclusion === 'success',
  'The latest CI run for a reviewed commit has not passed');
  return latest;
}

// A run's pull_requests field reflects current PR refs, not necessarily the
// refs present when that run executed. Require the reviewed main commit to be
// an ancestor of the immutable CI head instead of trusting that mutable field.
export function validatePRContainsMain(comparison, headSha, baseSha) {
  requireThat(comparison?.status === 'ahead' && comparison.behind_by === 0
    && Number.isSafeInteger(comparison.ahead_by) && comparison.ahead_by > 0 && comparison.ahead_by <= 250
    && comparison.total_commits === comparison.ahead_by
    && comparison.base_commit?.sha === baseSha && comparison.merge_base_commit?.sha === baseSha
    && Array.isArray(comparison.commits) && comparison.commits.length === comparison.ahead_by
    && comparison.commits.some((commit) => commit.sha === headSha),
  'PR #113 must include the reviewed current main commit; update the PR and rerun CI');
}

export function validateCIJobs(result, requireLiveSchema) {
  requireThat(Number.isSafeInteger(result?.total_count) && result.total_count <= 100
    && Array.isArray(result.jobs) && result.jobs.length === result.total_count,
  'Could not verify every CI job');
  const names = [...REQUIRED_CI_JOBS, ...(requireLiveSchema ? ['live-schema-check'] : [])];
  for (const name of names) {
    const matches = result.jobs.filter((job) => job.name === name);
    requireThat(matches.length === 1 && matches[0].conclusion === 'success', `Required CI job did not pass: ${name}`);
  }
}

// Accept only this project's direct connection or its eu-west-1 *session*
// pooler on 5432. TLS verification and all libpq options are set by this code,
// not taken from a secret URL or inherited PG variables. Never print the URL.
export function validateDatabaseUrl(raw) {
  let url;
  try { url = new URL(raw); } catch { throw new Error('The production database secret is not a valid connection URL'); }
  let username;
  let password;
  try { username = decodeURIComponent(url.username); password = decodeURIComponent(url.password); }
  catch { throw new Error('The production database secret has invalid URL encoding'); }
  const direct = url.hostname === `db.${PROJECT_REF}.supabase.co` && username === 'postgres';
  const pooler = /^aws-[0-9]+-eu-west-1\.pooler\.supabase\.com$/.test(url.hostname)
    && username === `postgres.${PROJECT_REF}`;
  requireThat(['postgres:', 'postgresql:'].includes(url.protocol) && (direct || pooler)
    && ['', '5432'].includes(url.port) && url.pathname === '/postgres' && !url.search && !url.hash
    && password.length > 0 && !/[\u0000-\u001f\u007f]/.test(password),
  'The database secret must be the pinned production project direct or session-pooler URL on port 5432, without URL options');
  return { host: url.hostname, port: '5432', user: username, password };
}

function gitHead(path) {
  try { return execFileSync('git', ['-C', path, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(); }
  catch { throw new Error('Could not verify checked-out commit'); }
}

function checkedFile(path, expected) {
  requireThat(lstatSync(path).isFile(), `Reviewed file is not a regular file: ${path}`);
  const digest = createHash('sha256').update(readFileSync(path)).digest('hex');
  requireThat(digest === expected, `Reviewed file SHA-256 differs: ${path}`);
}

function validateCheckout(env) {
  requireThat(gitHead('.') === env.GITHUB_SHA && gitHead('reviewed-0081') === PAYLOAD_COMMIT,
    'The workflow or payload checkout is not the reviewed commit');
  checkedFile(WRAPPER, WRAPPER_SHA256);
  checkedFile(MIGRATION, MIGRATION_SHA256);
  checkedFile(CA_PATH, CA_SHA256);
  for (const path of [PREFLIGHT, POSTFLIGHT]) requireThat(lstatSync(path).isFile(), `Missing SQL guard: ${path}`);
}

async function getApi(path, token) {
  let response;
  try {
    response = await fetch(`https://api.github.com/repos/${REPOSITORY}${path}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
      signal: AbortSignal.timeout(15000),
    });
  } catch { throw new Error('Could not reach the GitHub API to verify protections'); }
  requireThat(response.ok, `GitHub evidence request failed (HTTP ${response.status})`);
  try { return await response.json(); } catch { throw new Error('GitHub returned invalid evidence'); }
}

async function githubEvidence(env, needsApproval) {
  requireThat(Boolean(env.GH_TOKEN), 'A read-only GitHub Actions token is required');
  const get = (path) => getApi(path, env.GH_TOKEN);
  const [environment, policies, branch, mainRef, run, pr, mainRuns, payloadRuns] = await Promise.all([
    get('/environments/production'),
    get('/environments/production/deployment-branch-policies?per_page=100'),
    get('/branches/main'),
    get('/git/ref/heads/main'),
    get(`/actions/runs/${env.GITHUB_RUN_ID}`),
    get('/pulls/113'),
    get(`/actions/workflows/ci.yml/runs?head_sha=${env.GITHUB_SHA}&event=push&branch=main&per_page=100`),
    get(`/actions/workflows/ci.yml/runs?head_sha=${PAYLOAD_COMMIT}&event=pull_request&per_page=100`),
  ]);
  validateProtection(environment, policies, branch, mainRef, env.GITHUB_SHA);
  validateRun(run, env);
  const prHead = validatePullRequest(pr);
  requireThat(pr.base.sha === env.GITHUB_SHA, 'PR #113 does not target the reviewed current main commit');
  const mainCI = selectSuccessfulCI(mainRuns, env.GITHUB_SHA, 'push', 'main');
  const payloadCI = selectSuccessfulCI(payloadRuns, PAYLOAD_COMMIT, 'pull_request', 'arena/97601329-fluency-app');
  const wrapperPath = 'docs/rollouts/retryable-data-deletion-0081-apply.sql';
  const migrationPath = 'supabase-b1-b2/migrations/0081_retryable_learning_data_deletion.sql';
  const [mainJobs, payloadJobs, approvals, wrapper, migration, currentRuns, comparison] = await Promise.all([
    get(`/actions/runs/${mainCI.id}/attempts/${mainCI.run_attempt}/jobs?per_page=100`),
    get(`/actions/runs/${payloadCI.id}/attempts/${payloadCI.run_attempt}/jobs?per_page=100`),
    needsApproval ? get(`/actions/runs/${env.GITHUB_RUN_ID}/approvals`) : Promise.resolve(null),
    get(`/contents/${wrapperPath}?ref=${prHead}`),
    get(`/contents/${migrationPath}?ref=${prHead}`),
    prHead === PAYLOAD_COMMIT ? Promise.resolve(payloadRuns)
      : get(`/actions/workflows/ci.yml/runs?head_sha=${prHead}&event=pull_request&per_page=100`),
    get(`/compare/${env.GITHUB_SHA}...${prHead}`),
  ]);
  validateCIJobs(mainJobs, true);
  validateCIJobs(payloadJobs, false);
  validatePayloadContent(wrapper, wrapperPath, WRAPPER_SHA256);
  validatePayloadContent(migration, migrationPath, MIGRATION_SHA256);
  const currentCI = selectSuccessfulCI(currentRuns, prHead, 'pull_request', 'arena/97601329-fluency-app');
  validatePRContainsMain(comparison, prHead, env.GITHUB_SHA);
  if (currentCI.id !== payloadCI.id || currentCI.run_attempt !== payloadCI.run_attempt) {
    validateCIJobs(await get(`/actions/runs/${currentCI.id}/attempts/${currentCI.run_attempt}/jobs?per_page=100`), false);
  }
  if (needsApproval) validateApproval(approvals, environment);
  // Review may have taken time; fail rather than apply if either ref or the
  // environment changed while evidence was being gathered.
  const [latestEnvironment, latestPolicies, latestMain, latestPr] = await Promise.all([
    get('/environments/production'), get('/environments/production/deployment-branch-policies?per_page=100'),
    get('/git/ref/heads/main'), get('/pulls/113'),
  ]);
  validateProtection(latestEnvironment, latestPolicies, branch, latestMain, env.GITHUB_SHA);
  requireThat(latestEnvironment.id === environment.id && validatePullRequest(latestPr) === prHead
    && latestPr.base.sha === env.GITHUB_SHA,
  'Production environment or PR #113 changed during the review');
  if (needsApproval) validateApproval(approvals, latestEnvironment);
  return { mainCI: mainCI.id, payloadCI: payloadCI.id, prHead, currentCI: currentCI.id };
}

function report(env, ci) {
  const lines = [
    '## Review before approving production 0081',
    `- Main workflow commit: \`${env.GITHUB_SHA}\` (CI run ${ci.mainCI})`,
    `- Immutable reviewed payload: \`${PAYLOAD_COMMIT}\` (CI run ${ci.payloadCI})`,
    `- Current PR #113 head: \`${ci.prHead}\` (CI run ${ci.currentCI}); includes reviewed main and matches payload bytes`,
    `- Wrapper SHA-256: \`${WRAPPER_SHA256}\``,
    `- Migration SHA-256: \`${MIGRATION_SHA256}\``,
    `- Supabase root CA PEM SHA-256: \`${CA_SHA256}\``,
    `- Approved shared-cache rows to discard: **${env.EXPECTED_CACHE_ROWS}**`,
    '- After approval, a read-only connection and numeric-history check runs before the apply step.',
    '- This is a real production migration, not a dry run. Both safety flags remain off.',
    '- Fresh separately authorized read-only preflight and owner approval are required. Do not bypass protection.',
    '- If the result is ambiguous, stop and inspect history/state read-only before any new dispatch.',
  ];
  const summary = `${lines.join('\n')}\n`;
  console.log(summary);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, summary);
}

function psqlEnvironment(target, env) {
  const caPath = resolve(CA_PATH);
  requireThat(env.PGSSLROOTCERT === caPath, 'PGSSLROOTCERT must name the reviewed Supabase root CA');
  return {
    PATH: env.PATH || '/usr/bin:/bin', HOME: env.HOME || '/tmp', LANG: 'C.UTF-8',
    PGHOST: target.host, PGPORT: target.port, PGUSER: target.user, PGPASSWORD: target.password,
    PGDATABASE: 'postgres', PGSSLMODE: 'verify-full', PGSSLROOTCERT: caPath,
    PGGSSENCMODE: 'disable', PGPASSFILE: '/dev/null', PGCONNECT_TIMEOUT: '15',
    PGAPPNAME: `fluency-0081-run-${env.GITHUB_RUN_ID}`,
  };
}

export function psqlInvocation(target, env) {
  const childEnv = psqlEnvironment(target, env);
  const args = ['-X', '--no-password', '--set=ON_ERROR_STOP=1',
    `--set=approved_cache_rows=${env.EXPECTED_CACHE_ROWS}`, '--single-transaction',
    `--file=${PREFLIGHT}`, `--file=${WRAPPER}`, `--file=${POSTFLIGHT}`];
  return { args, childEnv };
}

export function connectionCheckInvocation(target, env) {
  const childEnv = psqlEnvironment(target, env);
  const args = ['-X', '--no-password', '--set=ON_ERROR_STOP=1', '--quiet', '--tuples-only', '--no-align',
    '--command=BEGIN TRANSACTION READ ONLY', '--command=SELECT 1',
    "--command=SELECT max(version) FROM supabase_migrations.schema_migrations WHERE version ~ '^[0-9]{4}$'",
    '--command=ROLLBACK'];
  return { args, childEnv };
}

export function validateConnectionCheckResult(result) {
  if (result.status !== 0 || result.error || result.signal) {
    const stderr = typeof result.stderr === 'string' ? result.stderr : '';
    const detail = /certificate verify failed/i.test(stderr) ? 'TLS certificate verification failed'
      : /password authentication failed/i.test(stderr) ? 'database authentication failed'
        : /timeout|timed out/i.test(stderr) ? 'the database connection timed out' : 'the connection or read-only query failed';
    throw new Error(`Read-only connection check failed: ${detail}. The apply step was not attempted`);
  }
  const lines = typeof result.stdout === 'string' ? result.stdout.trim().split(/\r?\n/) : [];
  requireThat(lines.length === 2 && lines[0] === '1' && /^[0-9]{4}$/.test(lines[1]),
    'Read-only connection check returned unexpected output; the apply step was not attempted');
  requireThat(lines[1] === '0080',
    `Read-only connection check found numeric migration ${lines[1]}, not 0080; the apply step was not attempted`);
  return lines[1];
}

export function runConnectionCheck(target, env) {
  checkedFile(CA_PATH, CA_SHA256);
  const { args, childEnv } = connectionCheckInvocation(target, env);
  const result = spawnSync('psql', args, { env: childEnv, stdio: ['ignore', 'pipe', 'pipe'],
    encoding: 'utf8', timeout: 30000, maxBuffer: 65536 });
  const version = validateConnectionCheckResult(result);
  console.log(`Read-only connection succeeded; current numeric migration version: ${version}.`);
}

function runPsql(target, env) {
  checkedFile(CA_PATH, CA_SHA256);
  const { args, childEnv } = psqlInvocation(target, env);
  console.log('Applying the verified repo wrapper through psql with TLS verify-full and one transaction.');
  const result = spawnSync('psql', args, { env: childEnv, stdio: ['ignore', 'inherit', 'inherit'], timeout: 360000 });
  requireThat(result.status === 0 && !result.error && !result.signal,
    'psql did not report success. The outcome may be ambiguous: stop and inspect production read-only before any retry');
  console.log('psql reported a committed 0081 transaction. Perform separately approved read-only verification.');
}

async function main(mode, env) {
  requireThat(['preflight', 'check-connection', 'apply'].includes(mode), 'Expected preflight, check-connection or apply mode');
  validateContext(env);
  validateCheckout(env);
  const ci = await githubEvidence(env, mode !== 'preflight');
  if (mode === 'preflight') return report(env, ci);
  // Do not read, parse or pass the secret to a subprocess until AFTER all
  // protection, review, commit, CI and exact-byte checks above have passed.
  const target = validateDatabaseUrl(env.LIVE_DATABASE_URL);
  if (mode === 'check-connection') return runConnectionCheck(target, env);
  runPsql(target, env);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv[2], process.env).catch((error) => {
    // Neither the connection string nor a raw GitHub response is ever logged.
    console.error(`Refused or failed: ${error.message}`);
    process.exitCode = 1;
  });
}
