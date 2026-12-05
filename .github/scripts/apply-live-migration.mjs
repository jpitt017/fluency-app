#!/usr/bin/env node
// General manual live-migration workflow. No production connection occurs
// before the protected environment has been approved and GitHub evidence
// rechecked. It accepts only a reviewed migration path on main, its SHA-256,
// the reviewed main commit and a confirmation phrase; it never accepts
// arbitrary SQL, a target host, a ref or an API URL.
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, lstatSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const REPOSITORY = 'jpitt017/fluency-app';
export const OWNER_ID = 356572118;
export const CA_PATH = '.github/certs/supabase-prod-ca-2021.crt';
export const CA_SHA256 = '700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7';
export const PROJECT_REF = 'ebzmkhrssgnzmixfsuso';
export const CONFIRMATION = 'APPLY REVIEWED MIGRATION';
export const WORKFLOW_PATH = '.github/workflows/apply-live-migration.yml';
export const MIGRATION_DIRECTORY = 'supabase-b1-b2/migrations';
const REQUIRED_CI_JOBS = ['build-and-offline-evals', 'playwright-e2e', 'rls-isolation', 'Isolated migration and learner-data deletion', 'live-schema-check'];
const TRANSACTION_CONTROL = /^\s*(?:begin|commit|rollback|abort|start\s+transaction|prepare\s+transaction|commit\s+prepared|rollback\s+prepared)\s*;/im;
const PSQL_META_COMMAND = /^\s*\\/m;

function requireThat(condition, message) {
  if (!condition) throw new Error(message);
}

function isRegularFile(path) {
  try { return lstatSync(path).isFile(); } catch { return false; }
}

// Only a numeric migration directly inside the reviewed migrations directory.
// The version and name become the live history row, so neither can be chosen
// independently of the file name.
export function migrationIdentity(path) {
  const match = /^supabase-b1-b2\/migrations\/([0-9]{4})_([a-z0-9]+(?:_[a-z0-9]+)*)\.sql$/.exec(path ?? '');
  requireThat(match && match[1] !== '0000',
    'Enter a migration path like supabase-b1-b2/migrations/0071_example_name.sql');
  return { version: match[1], name: match[2] };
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
  requireThat(env.CONFIRM_APPLY === CONFIRMATION, `Type ${CONFIRMATION} to confirm the live apply`);
  requireThat(/^[0-9a-f]{64}$/.test(env.MIGRATION_SHA256 ?? ''),
    'Enter the lowercase SHA-256 of the exact reviewed migration file');
  return migrationIdentity(env.MIGRATION_PATH);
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

export function validateCIJobs(result) {
  requireThat(Number.isSafeInteger(result?.total_count) && result.total_count <= 100
    && Array.isArray(result.jobs) && result.jobs.length === result.total_count,
  'Could not verify every CI job');
  for (const name of REQUIRED_CI_JOBS) {
    const matches = result.jobs.filter((job) => job.name === name);
    requireThat(matches.length === 1 && matches[0].conclusion === 'success', `Required CI job did not pass: ${name}`);
  }
}

// Accept only this project's direct connection or its eu-west-1 *session*
// pooler on 5432. TLS verification and all libpq options are set by this code,
// not taken from a secret URL or inherited PG variables. Never print the URL.
export function validateDatabaseUrl(raw) {
  requireThat(typeof raw === 'string' && raw.trim().length > 0,
    'LIVE_DATABASE_URL is missing from the production environment (no secret was provided)');
  let url;
  try { url = new URL(raw); } catch { throw new Error('LIVE_DATABASE_URL is not a valid connection URL'); }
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
  requireThat(isRegularFile(path), `Reviewed file is not a regular file: ${path}`);
  const digest = createHash('sha256').update(readFileSync(path)).digest('hex');
  requireThat(digest === expected, `Reviewed file SHA-256 differs: ${path}`);
}

// Validate the exact bytes that psql will execute and history will store.
// Transaction control would break the workflow's single transaction, and psql
// meta-commands would make the file depend on the client rather than the DB.
export function validateMigrationBytes(bytes, expectedSha) {
  requireThat(Buffer.isBuffer(bytes) && bytes.length > 0, 'The reviewed migration file is empty or unreadable');
  requireThat(createHash('sha256').update(bytes).digest('hex') === expectedSha,
    'The migration file SHA-256 differs from the reviewed value');
  requireThat(!bytes.includes(0), 'The migration file contains a NUL byte');
  const sql = bytes.toString('utf8');
  requireThat(Buffer.from(sql, 'utf8').equals(bytes), 'The migration file is not valid UTF-8');
  requireThat(sql.trim().length > 0, 'The reviewed migration file is empty');
  requireThat(!PSQL_META_COMMAND.test(sql),
    'The migration contains a psql meta-command; use plain SQL so it can run in the workflow transaction');
  requireThat(!TRANSACTION_CONTROL.test(sql),
    'The migration contains transaction control; the workflow already wraps the file in one transaction');
  return sql;
}

export function validateCheckout(env, identity) {
  requireThat(gitHead('.') === env.GITHUB_SHA, 'The workflow checkout is not the reviewed commit');
  requireThat(isRegularFile(env.MIGRATION_PATH), `Reviewed migration is not a regular file: ${env.MIGRATION_PATH}`);
  const sql = validateMigrationBytes(readFileSync(env.MIGRATION_PATH), env.MIGRATION_SHA256);
  checkedFile(CA_PATH, CA_SHA256);
  return { ...identity, sql };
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
  const [environment, policies, branch, mainRef, run, mainRuns] = await Promise.all([
    get('/environments/production'),
    get('/environments/production/deployment-branch-policies?per_page=100'),
    get('/branches/main'),
    get('/git/ref/heads/main'),
    get(`/actions/runs/${env.GITHUB_RUN_ID}`),
    get(`/actions/workflows/ci.yml/runs?head_sha=${env.GITHUB_SHA}&event=push&branch=main&per_page=100`),
  ]);
  validateProtection(environment, policies, branch, mainRef, env.GITHUB_SHA);
  validateRun(run, env);
  const mainCI = selectSuccessfulCI(mainRuns, env.GITHUB_SHA, 'push', 'main');
  const [mainJobs, approvals] = await Promise.all([
    get(`/actions/runs/${mainCI.id}/attempts/${mainCI.run_attempt}/jobs?per_page=100`),
    needsApproval ? get(`/actions/runs/${env.GITHUB_RUN_ID}/approvals`) : Promise.resolve(null),
  ]);
  validateCIJobs(mainJobs);
  if (needsApproval) validateApproval(approvals, environment);
  // Review may have taken time; fail rather than apply if the environment,
  // main ref or run changed while evidence was being gathered.
  const [latestEnvironment, latestPolicies, latestMain, latestRun] = await Promise.all([
    get('/environments/production'),
    get('/environments/production/deployment-branch-policies?per_page=100'),
    get('/git/ref/heads/main'),
    get(`/actions/runs/${env.GITHUB_RUN_ID}`),
  ]);
  validateProtection(latestEnvironment, latestPolicies, branch, latestMain, env.GITHUB_SHA);
  validateRun(latestRun, env);
  requireThat(latestEnvironment.id === environment.id, 'The production environment changed during the review');
  if (needsApproval) validateApproval(approvals, latestEnvironment);
  return { mainCI: mainCI.id, mainCIAttempt: mainCI.run_attempt };
}

function report(env, identity, ci) {
  const lines = [
    '## Review before approving a live migration',
    `- Migration: \`${env.MIGRATION_PATH}\` (version \`${identity.version}\`, name \`${identity.name}\`)`,
    `- Reviewed main commit: \`${env.GITHUB_SHA}\` (CI run ${ci.mainCI})`,
    `- Migration SHA-256: \`${env.MIGRATION_SHA256}\``,
    `- Supabase root CA PEM SHA-256: \`${CA_SHA256}\``,
    '- The migration is applied as the exact reviewed file, with its numeric history row, in one psql transaction.',
    '- After approval, a read-only connection and precondition check runs before the apply step.',
    '- The precondition requires the version and name to be absent from live history; numeric order is not assumed.',
    '- This is a real production migration, not a dry run. Do not bypass protection.',
    '- If the result is ambiguous, stop and inspect history/state read-only before any new dispatch.',
  ];
  const summary = `${lines.join('\n')}\n`;
  console.log(summary);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, summary);
}

function psqlEnvironment(target, env, identity) {
  const caPath = resolve(CA_PATH);
  requireThat(env.PGSSLROOTCERT === caPath, 'PGSSLROOTCERT must name the reviewed Supabase root CA');
  return {
    PATH: env.PATH || '/usr/bin:/bin', HOME: env.HOME || '/tmp', LANG: 'C.UTF-8',
    PGHOST: target.host, PGPORT: target.port, PGUSER: target.user, PGPASSWORD: target.password,
    PGDATABASE: 'postgres', PGSSLMODE: 'verify-full', PGSSLROOTCERT: caPath,
    PGGSSENCMODE: 'disable', PGPASSFILE: '/dev/null', PGCONNECT_TIMEOUT: '15',
    PGAPPNAME: `fluency-migration-${identity.version}-run-${env.GITHUB_RUN_ID}`,
  };
}

function connectionStateQuery(identity) {
  // The identity originates in a validated numeric migration path. Embed these
  // restricted literals so the -c query is complete SQL and does not depend on
  // psql variable interpolation inside a command string.
  requireThat(/^[0-9]{4}$/.test(identity?.version ?? '') && identity.version !== '0000'
    && /^[a-z0-9]+(?:_[a-z0-9]+)*$/.test(identity?.name ?? ''), 'Invalid migration identity');
  return `SELECT json_build_object(
  'database', current_database(),
  'user', current_user,
  'server_version_num', current_setting('server_version_num')::integer,
  'max_numeric_version', (SELECT max(version) FROM supabase_migrations.schema_migrations WHERE version ~ '^[0-9]{4}$'),
  'target_version_rows', (SELECT count(*) FROM supabase_migrations.schema_migrations WHERE version = '${identity.version}'),
  'target_name_rows', (SELECT count(*) FROM supabase_migrations.schema_migrations WHERE name = '${identity.name}'))`;
}

export function connectionCheckInvocation(target, env, identity) {
  const childEnv = psqlEnvironment(target, env, identity);
  const args = ['-X', '--no-password', '--set=ON_ERROR_STOP=1', '--set=VERBOSITY=verbose', '--quiet', '--tuples-only', '--no-align',
    '--command=BEGIN TRANSACTION READ ONLY', '--command=SELECT 1',
    `--command=${connectionStateQuery(identity)}`, '--command=ROLLBACK'];
  return { args, childEnv };
}

function extractPostgresError(stderr) {
  if (typeof stderr !== 'string') return { severity: null, sqlState: null };
  // VERBOSITY=verbose produces, for example, "ERROR:  42P01: ...". Keep
  // only severity and protocol code; never include the server message in logs.
  const match = /\b(ERROR|FATAL|PANIC):\s+([0-9A-Z]{5})(?::|\s|$)/i.exec(stderr);
  return { severity: match?.[1]?.toUpperCase() ?? null, sqlState: match?.[2] ?? null };
}

function connectionProbeSucceeded(stdout) {
  if (typeof stdout !== 'string') return false;
  return stdout.trimStart().split(/\r?\n/, 1)[0]?.trim() === '1';
}

function isConnectionStartupSqlState(sqlState) {
  return sqlState?.startsWith('08') || sqlState?.startsWith('28')
    || ['3D000', '53300', '57P01', '57P02', '57P03'].includes(sqlState);
}

function connectionCheckFailureStage(result, severity, sqlState, diagnostics) {
  // The first result is SELECT 1. Its presence proves that psql connected and
  // completed its read-only probe before the migration-history query failed.
  if (connectionProbeSucceeded(result.stdout)) return 'read-only-query';
  if (severity === 'FATAL' || severity === 'PANIC') return 'connection';
  if (sqlState?.startsWith('28')
    || /password authentication failed|authentication failed|no password supplied|role .+ does not exist/i.test(diagnostics)) {
    return 'connection';
  }
  if (isConnectionStartupSqlState(sqlState)) return 'connection';
  if (/certificate verify failed|ssl|tls|certificate|root certificate|could not translate host name|could not resolve|name or service not known|temporary failure in name resolution|no address associated with hostname|getaddrinfo|enotfound|eai_again|econnrefused|connection refused|no route to host|network is unreachable|could not connect to server|connection timed out/i.test(diagnostics)) {
    return 'connection';
  }
  if (sqlState || /permission denied|insufficient privilege|relation .+ does not exist|undefined table|function .+ does not exist|undefined function|schema .+ does not exist|invalid schema name|statement timeout|canceling statement due to statement timeout/i.test(diagnostics)) {
    return 'read-only-query';
  }
  return 'unknown';
}

function connectionCheckFailureCategory(diagnostics, sqlState, stage) {
  if (sqlState?.startsWith('28')
    || /password authentication failed|authentication failed|no password supplied|role .+ does not exist/i.test(diagnostics)) {
    return 'authentication failed';
  }
  if (/certificate verify failed|ssl|tls|certificate|root certificate/i.test(diagnostics)) {
    return 'TLS/SSL verification failed';
  }
  if (/could not translate host name|could not resolve|name or service not known|temporary failure in name resolution|no address associated with hostname|getaddrinfo|enotfound|eai_again/i.test(diagnostics)) {
    return 'DNS resolution failed';
  }
  if (sqlState === '42501' || /permission denied|insufficient privilege/i.test(diagnostics)) {
    return stage === 'connection' ? 'database connection permission denied' : 'read-only query permission denied';
  }
  if (sqlState === '42P01' || /relation .+ does not exist|undefined table/i.test(diagnostics)) {
    return 'read-only query references a missing table';
  }
  if (sqlState === '42883' || /function .+ does not exist|undefined function/i.test(diagnostics)) {
    return 'read-only query references a missing function';
  }
  if (sqlState === '3F000' || /schema .+ does not exist|invalid schema name/i.test(diagnostics)) {
    return 'read-only query references a missing schema';
  }
  if (sqlState === '57014' || /canceling statement due to statement timeout|statement timeout/i.test(diagnostics)) {
    return 'read-only query timed out or was canceled';
  }
  if (/timeout|timed out|etimedout/i.test(diagnostics)) {
    if (stage === 'read-only-query') return 'read-only query timed out';
    if (stage === 'connection') return 'connection timed out';
    return 'connection or read-only query timed out';
  }
  if (/econnrefused|connection refused|no route to host|network is unreachable/i.test(diagnostics)) {
    return 'network connection failed';
  }
  if (/enoent/i.test(diagnostics)) return 'psql client is unavailable';
  if (sqlState?.startsWith('08')) {
    return stage === 'read-only-query' ? 'database connection lost during read-only query' : 'database connection failed';
  }
  if (stage === 'read-only-query') return 'read-only query failed';
  if (stage === 'connection') return 'database connection failed';
  return 'connection or read-only query failed';
}

export function validateConnectionCheckResult(result, identity) {
  if (result.status !== 0 || result.error || result.signal) {
    // Inspect diagnostics only to choose a safe stage, category and SQLSTATE.
    // Never echo libpq's raw stderr/error text, which can contain host details.
    const stderr = typeof result.stderr === 'string' ? result.stderr : '';
    const { severity, sqlState } = extractPostgresError(stderr);
    const diagnostics = [
      stderr,
      typeof result.error?.code === 'string' ? result.error.code : '',
      typeof result.error?.message === 'string' ? result.error.message : '',
      typeof result.signal === 'string' ? result.signal : '',
    ].join(' ');
    const stage = connectionCheckFailureStage(result, severity, sqlState, diagnostics);
    const category = connectionCheckFailureCategory(diagnostics, sqlState, stage);
    const exitCode = Number.isInteger(result.status) ? result.status : 'unavailable';
    throw new Error(`Read-only connection check failed: stage=${stage}; category=${category}; PostgreSQL SQLSTATE=${sqlState ?? 'unavailable'}; psql exit code=${exitCode}. The apply step was not attempted`);
  }
  const lines = typeof result.stdout === 'string' ? result.stdout.trim().split(/\r?\n/) : [];
  requireThat(lines.length === 2 && lines[0] === '1',
    'Read-only connection check returned unexpected output; the apply step was not attempted');
  let state;
  try { state = JSON.parse(lines[1]); } catch { throw new Error('Read-only connection check returned invalid state; the apply step was not attempted'); }
  requireThat(state?.database === 'postgres' && state?.user === 'postgres',
    'Read-only connection reached an unexpected database or user; the apply step was not attempted');
  requireThat(Number.isInteger(state.server_version_num) && state.server_version_num >= 170000 && state.server_version_num < 180000,
    'Read-only connection reached an unexpected PostgreSQL major version; the apply step was not attempted');
  requireThat(state.max_numeric_version === null || /^[0-9]{4}$/.test(state.max_numeric_version),
    'Read-only connection returned an invalid migration history; the apply step was not attempted');
  requireThat(state.target_version_rows === 0,
    `Migration version ${identity.version} is already recorded in live history; the apply step was not attempted`);
  requireThat(state.target_name_rows === 0,
    `Migration name ${identity.name} is already recorded in live history; the apply step was not attempted`);
  return state.max_numeric_version;
}

export function runConnectionCheck(target, env, identity) {
  checkedFile(CA_PATH, CA_SHA256);
  const { args, childEnv } = connectionCheckInvocation(target, env, identity);
  const result = spawnSync('psql', args, { env: childEnv, stdio: ['ignore', 'pipe', 'pipe'],
    encoding: 'utf8', timeout: 30000, maxBuffer: 65536 });
  const version = validateConnectionCheckResult(result, identity);
  console.log(`Read-only connection succeeded; current numeric migration version: ${version ?? 'none'}; `
    + `${identity.version} (${identity.name}) is not recorded.`);
  return version;
}

function dollarQuoteTag(sql) {
  let tag = '$fluency_migration$';
  let suffix = 0;
  while (sql.includes(tag)) {
    suffix += 1;
    tag = `$fluency_migration_${suffix}$`;
  }
  return tag;
}

// psql executes a temporary copy of the exact validated migration bytes. These
// two generated files run in the same --single-transaction before and after
// it: the first takes the locks and refuses an existing version/name, the
// second records the same bytes and verifies the row that was written.
export function buildGuardedSql(identity, sql, expectedSha) {
  requireThat(/^[0-9a-f]{4}$/.test(identity?.version ?? '') && identity.version !== '0000'
    && /^[a-z0-9]+(?:_[a-z0-9]+)*$/.test(identity?.name ?? ''), 'Invalid migration identity');
  requireThat(typeof sql === 'string' && sql.length > 0, 'Invalid migration SQL');
  requireThat(/^[0-9a-f]{64}$/.test(expectedSha ?? ''), 'Invalid migration SHA-256');
  // Re-validate the bytes here so a caller cannot embed SQL that differs from
  // the reviewed hash or that would escape the single transaction.
  const checkedSql = validateMigrationBytes(Buffer.from(sql, 'utf8'), expectedSha);
  const tag = dollarQuoteTag(checkedSql);
  const precondition = `-- Generated by apply-live-migration.mjs. Runs inside the same
-- psql --single-transaction as the reviewed migration and history row.
set local lock_timeout = '10s';
set local statement_timeout = '5min';
set local idle_in_transaction_session_timeout = '6min';
select pg_advisory_xact_lock(hashtext('fluency-live-migration'));
lock table supabase_migrations.schema_migrations in share row exclusive mode;
-- Session-scoped so the history guard can prove the migration did not commit
-- or roll back the transaction psql opened for it.
select set_config('fluency.live_migration_txid', txid_current()::text, false);
do $fluency_precondition$
begin
  if current_database() <> 'postgres' or current_user <> 'postgres'
     or current_setting('server_version_num')::integer < 170000
     or current_setting('server_version_num')::integer >= 180000 then
    raise exception 'Unexpected database, database user or PostgreSQL major version';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version = '${identity.version}') then
    raise exception 'Migration version % is already recorded in live history', '${identity.version}';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where name = '${identity.name}') then
    raise exception 'Migration name % is already recorded in live history', '${identity.name}';
  end if;
end $fluency_precondition$;
`;
  const history = `-- Generated by apply-live-migration.mjs. The exact reviewed file is
-- executed by psql between the precondition and this history row.
do $fluency_tx_guard$
begin
  if current_setting('fluency.live_migration_txid', true) is distinct from txid_current()::text then
    raise exception 'The migration ended the workflow transaction; refusing to record history';
  end if;
end $fluency_tx_guard$;
insert into supabase_migrations.schema_migrations (version, name, statements)
values ('${identity.version}', '${identity.name}', array[${tag}${checkedSql}${tag}]);
do $fluency_postcondition$
begin
  if (select count(*) from supabase_migrations.schema_migrations
      where version = '${identity.version}' and name = '${identity.name}'
        and cardinality(statements) = 1
        and encode(sha256(convert_to(statements[1], 'UTF8')), 'hex') = '${expectedSha}') <> 1 then
    raise exception 'The exact migration was not recorded in numeric history';
  end if;
end $fluency_postcondition$;
`;
  return { precondition, migration: checkedSql, history };
}

export function psqlInvocation(target, env, identity, files) {
  const childEnv = psqlEnvironment(target, env, identity);
  const args = ['-X', '--no-password', '--set=ON_ERROR_STOP=1', '--single-transaction',
    `--file=${files.precondition}`, `--file=${files.migration}`, `--file=${files.history}`];
  return { args, childEnv };
}

function runPsql(target, env, identity, guarded) {
  checkedFile(CA_PATH, CA_SHA256);
  const directory = mkdtempSync(join(tmpdir(), 'fluency-live-migration-'));
  try {
    const files = {
      precondition: join(directory, 'precondition.sql'),
      migration: join(directory, 'migration.sql'),
      history: join(directory, 'history.sql'),
    };
    writeFileSync(files.precondition, guarded.precondition, { mode: 0o600 });
    // Execute the exact validated bytes, not a path that could change between
    // the checksum check and psql. The history row embeds the same string.
    writeFileSync(files.migration, guarded.migration, { mode: 0o600 });
    writeFileSync(files.history, guarded.history, { mode: 0o600 });
    const { args, childEnv } = psqlInvocation(target, env, identity, files);
    console.log(`Applying ${env.MIGRATION_PATH} and numeric history ${identity.version} through psql with TLS verify-full and one transaction.`);
    const result = spawnSync('psql', args, { env: childEnv, stdio: ['ignore', 'inherit', 'inherit'], timeout: 360000 });
    requireThat(result.status === 0 && !result.error && !result.signal,
      'psql did not report success. The outcome may be ambiguous: stop and inspect production read-only before any retry');
    console.log(`psql reported a committed ${identity.version} transaction. Perform separately approved read-only verification.`);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

async function main(mode, env) {
  requireThat(['preflight', 'check-connection', 'apply'].includes(mode), 'Expected preflight, check-connection or apply mode');
  const identity = validateContext(env);
  const checkout = validateCheckout(env, identity);
  const ci = await githubEvidence(env, mode !== 'preflight');
  if (mode === 'preflight') return report(env, checkout, ci);
  // Do not read, parse or pass the secret to a subprocess until AFTER all
  // protection, review, commit, CI and exact-byte checks above have passed.
  const target = validateDatabaseUrl(env.LIVE_DATABASE_URL);
  // The apply step repeats the read-only check immediately before the
  // transaction; the workflow also runs it as its own gated step.
  runConnectionCheck(target, env, identity);
  if (mode === 'check-connection') return;
  const guarded = buildGuardedSql(identity, checkout.sql, env.MIGRATION_SHA256);
  runPsql(target, env, identity, guarded);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv[2], process.env).catch((error) => {
    // Neither the connection string nor a raw GitHub response is ever logged.
    console.error(`Refused or failed: ${error.message}`);
    process.exitCode = 1;
  });
}
