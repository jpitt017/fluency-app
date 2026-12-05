// Runs the exact connection-check and apply psql invocations against the
// disposable local Postgres 17 replay database only. It never connects live.
// It also exercises generated guards, exact migration bytes and rollback.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import pg from 'pg';
import {
  CA_PATH, buildGuardedSql, connectionCheckInvocation, psqlInvocation, validateConnectionCheckResult,
} from '../../.github/scripts/apply-live-migration.mjs';

const rawUrl = process.env.TEST_DATABASE_URL;
if (!rawUrl) throw new Error('TEST_DATABASE_URL is required for the disposable local database.');
const parsed = new URL(rawUrl);
if (!['postgres:', 'postgresql:'].includes(parsed.protocol)
  || !['127.0.0.1', '[::1]', 'localhost'].includes(parsed.hostname)
  || parsed.pathname !== '/postgres' || parsed.search || parsed.hash) {
  throw new Error('Refusing to test the live-migration workflow against a non-local database.');
}

const target = {
  host: parsed.hostname.replace(/^\[|\]$/g, ''),
  port: parsed.port || '5432',
  user: decodeURIComponent(parsed.username),
  password: decodeURIComponent(parsed.password),
};
const workflowEnv = {
  PATH: process.env.PATH || '/usr/bin:/bin',
  HOME: process.env.HOME || '/tmp',
  PGSSLROOTCERT: resolve(CA_PATH),
  GITHUB_RUN_ID: '999999999',
};
const client = new pg.Client({ connectionString: rawUrl });
const directory = mkdtempSync(join(tmpdir(), 'fluency-migration-workflow-'));
const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const versions = ['9996', '9997', '9998', '9999'];
const names = ['workflow_probe_0071', 'workflow_probe', 'workflow_probe_fail', 'workflow_probe_end'];

function localChildEnvironment(childEnv) {
  const env = { ...childEnv, PGSSLMODE: 'disable' };
  delete env.PGSSLROOTCERT;
  return env;
}

function runPsql(args, childEnv, timeout = 60000) {
  return spawnSync('psql', args, {
    env: localChildEnvironment(childEnv),
    stdio: ['ignore', 'pipe', 'pipe'],
    encoding: 'utf8', timeout, maxBuffer: 65536,
  });
}

async function cleanup() {
  await client.query('delete from supabase_migrations.schema_migrations where version = any($1) or name = any($2)', [versions, names]).catch(() => {});
  await client.query('drop table if exists public.workflow_probe_9999, public.workflow_probe_9998, public.workflow_probe_9997').catch(() => {});
}

function checkConnection(identity) {
  const { args, childEnv } = connectionCheckInvocation(target, workflowEnv, identity);
  return runPsql(args, childEnv, 30000);
}

function apply(identity, sql) {
  const digest = sha256(sql);
  const { precondition, migration, history } = buildGuardedSql(identity, sql, digest);
  const files = {
    precondition: join(directory, `${identity.version}-precondition.sql`),
    migration: join(directory, `${identity.version}-migration.sql`),
    history: join(directory, `${identity.version}-history.sql`),
  };
  writeFileSync(files.precondition, precondition);
  writeFileSync(files.migration, migration);
  writeFileSync(files.history, history);
  const { args, childEnv } = psqlInvocation(target, workflowEnv, identity, files);
  return runPsql(args, childEnv);
}

await client.connect();
try {
  await client.query('create schema if not exists supabase_migrations');
  await client.query('create table if not exists supabase_migrations.schema_migrations(version text primary key, name text, statements text[])');
  await cleanup();
  const identity = { version: '9999', name: 'workflow_probe' };
  const connectionCheck = checkConnection(identity);
  assert.equal(connectionCheck.status, 0, connectionCheck.stderr);
  validateConnectionCheckResult(connectionCheck, identity);

  // Run the exact production psql argv for the connection check, including
  // -X, --set flags, explicit BEGIN READ ONLY, SELECT 1, the state query and
  // ROLLBACK, against the disposable Postgres 17 replay database. Only the
  // TLS environment is overridden because this local service has no live CA.
  // The apply() helper uses the production --single-transaction/--file argv;
  // exercise it with the exact 0071 bytes under a disposable history identity.
  const migration0071 = readFileSync('supabase-b1-b2/migrations/0071_restrict_verify_app_schema.sql', 'utf8');
  const migration0071Identity = { version: '9996', name: 'workflow_probe_0071' };
  const migration0071Applied = apply(migration0071Identity, migration0071);
  assert.equal(migration0071Applied.status, 0, migration0071Applied.stderr);
  const migration0071Row = (await client.query(
    "select name, statements from supabase_migrations.schema_migrations where version = '9996'")).rows[0];
  assert.equal(migration0071Row.name, migration0071Identity.name);
  assert.deepEqual(migration0071Row.statements, [migration0071], 'apply must execute and record the exact 0071 bytes');

  const sql = 'create table public.workflow_probe_9999 (id integer);\ninsert into public.workflow_probe_9999 values (1);\n';
  const applied = apply(identity, sql);
  assert.equal(applied.status, 0, applied.stderr);
  const row = (await client.query(
    "select name, statements from supabase_migrations.schema_migrations where version = '9999'")).rows[0];
  assert.equal(row.name, 'workflow_probe');
  assert.deepEqual(row.statements, [sql], 'history must store the exact reviewed file');
  assert.equal((await client.query('select id from public.workflow_probe_9999')).rows[0].id, 1);

  // The same version and the same name are both refused before any SQL runs.
  const duplicate = apply(identity, sql);
  assert.notEqual(duplicate.status, 0);
  assert.match(duplicate.stderr, /9999 is already recorded/);
  assert.equal((await client.query(
    "select count(*)::int as n from supabase_migrations.schema_migrations where version = '9999'")).rows[0].n, 1);
  const sameName = apply({ version: '9997', name: 'workflow_probe' }, 'select 1;\n');
  assert.notEqual(sameName.status, 0);
  assert.match(sameName.stderr, /workflow_probe is already recorded/);
  assert.equal((await client.query(
    "select count(*)::int as n from supabase_migrations.schema_migrations where version = '9997'")).rows[0].n, 0);

  // A failure after DDL rolls back both the objects and the history row.
  const failing = apply({ version: '9998', name: 'workflow_probe_fail' },
    'create table public.workflow_probe_9998 (id integer);\nselect 1 / 0;\n');
  assert.notEqual(failing.status, 0);
  assert.equal((await client.query("select to_regclass('public.workflow_probe_9998') as name")).rows[0].name, null);
  assert.equal((await client.query(
    "select count(*)::int as n from supabase_migrations.schema_migrations where version = '9998'")).rows[0].n, 0);

  // END; is PostgreSQL's commit alias and is legal inside a PL/pgSQL body, so
  // the byte check cannot reject it. The runtime transaction-identity guard
  // must still refuse to write history after the migration escapes.
  const escaped = apply({ version: '9997', name: 'workflow_probe_end' },
    'create table public.workflow_probe_9997 (id integer);\nend;\n');
  assert.notEqual(escaped.status, 0);
  assert.match(escaped.stderr, /ended the workflow transaction/);
  assert.equal((await client.query(
    "select to_regclass('public.workflow_probe_9997') as name")).rows[0].name, 'workflow_probe_9997');
  assert.equal((await client.query(
    "select count(*)::int as n from supabase_migrations.schema_migrations where version = '9997'")).rows[0].n, 0);

  console.log('PASS: exact read-only/apply psql invocations work on disposable Postgres 17; guards apply exact bytes and refuse re-application.');
} finally {
  await cleanup();
  await client.end().catch(() => {});
  rmSync(directory, { recursive: true, force: true });
}
