import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  applyE2EMigrations,
  listMigrationFiles,
  planIncrementalApply,
  sha256Hex,
} from '../../scripts/apply-e2e-migrations.mjs';
import { E2E_PROJECT_REF, E2E_PROJECT_URL, LIVE_PROJECT_REF } from '../../scripts/assert-e2e-supabase-target.mjs';

const jwt = (ref) => `header.${Buffer.from(JSON.stringify({ ref })).toString('base64url')}.signature`;

const env = () => ({
  E2E_SUPABASE_PROJECT_REF: E2E_PROJECT_REF,
  E2E_SUPABASE_URL: E2E_PROJECT_URL,
  E2E_SUPABASE_ANON_KEY: jwt(E2E_PROJECT_REF),
  E2E_SUPABASE_SERVICE_ROLE_KEY: jwt(E2E_PROJECT_REF),
  E2E_SUPABASE_DB_URL: `postgresql://postgres.${E2E_PROJECT_REF}:pw@aws-0-eu-west-1.pooler.supabase.com:5432/postgres`,
  E2E_RUN_ID: 'mig-run-1',
  E2E_RUN_ATTEMPT: '1',
  E2E_USER_EMAIL: 'e2e-mig-run-1-1@example.invalid',
  E2E_USER_PASSWORD: 'pw',
});

function migrationDir(files) {
  const dir = mkdtempSync(path.join(tmpdir(), 'e2e-migrations-'));
  for (const [name, sql] of Object.entries(files)) writeFileSync(path.join(dir, name), sql);
  return dir;
}

/** Fake pg client over in-memory remote history + hash bookkeeping. */
function fakeDb({ remote = [], recorded = {}, missingHistorySchema = false } = {}) {
  const state = {
    remote: new Set(remote),
    recorded: new Map(Object.entries(recorded)),
    queries: [],
    ended: false,
  };
  const client = {
    async query(sql, params = []) {
      state.queries.push([sql, params]);
      if (sql.includes('create table if not exists public.e2e_ci_migration_hashes')) return { rows: [] };
      if (sql.startsWith('select version, sha256 from')) {
        return { rows: [...state.recorded].map(([version, sha256]) => ({ version, sha256 })) };
      }
      if (sql.startsWith('select version from supabase_migrations.schema_migrations')) {
        if (missingHistorySchema) {
          const error = new Error('relation "supabase_migrations.schema_migrations" does not exist');
          error.code = '42P01';
          throw error;
        }
        return { rows: [...state.remote].map((version) => ({ version })) };
      }
      if (sql.includes('insert into public.e2e_ci_migration_hashes')) {
        state.recorded.set(params[0], params[1]);
        return { rows: [] };
      }
      throw new Error(`unexpected query: ${sql}`);
    },
    async end() { state.ended = true; },
  };
  return { state, connect: async () => client };
}

const FILES = {
  '0001_first.sql': 'create table one (id int);',
  '0002_second.sql': 'create table two (id int);',
};

test('fresh E2E schema: pushes once and records hashes for both migrations', async () => {
  const dir = migrationDir(FILES);
  const db = fakeDb();
  const pushes = [];
  const result = await applyE2EMigrations({
    env: env(), migrationsDir: dir, workdir: '/work',
    connect: db.connect, runPush: async (args) => { pushes.push(args); },
    log: () => {},
  });
  assert.equal(pushes.length, 1);
  assert.equal(pushes[0].workdir, '/work');
  assert.deepEqual(result.applied, ['0001', '0002']);
  assert.equal(db.state.recorded.get('0001'), sha256Hex(FILES['0001_first.sql']));
  assert.equal(db.state.recorded.get('0002'), sha256Hex(FILES['0002_second.sql']));
  assert.equal(db.state.ended, true);
});

test('already-applied migrations with matching hashes are skipped without a push', async () => {
  const dir = migrationDir(FILES);
  const db = fakeDb({
    remote: ['0001', '0002'],
    recorded: { '0001': sha256Hex(FILES['0001_first.sql']), '0002': sha256Hex(FILES['0002_second.sql']) },
  });
  let pushCount = 0;
  const result = await applyE2EMigrations({
    env: env(), migrationsDir: dir, workdir: '/work',
    connect: db.connect, runPush: async () => { pushCount += 1; }, log: () => {},
  });
  assert.equal(pushCount, 0);
  assert.deepEqual(result.applied, []);
  assert.deepEqual(result.baseline, []);
});

test('only the new migration is applied incrementally', async () => {
  const dir = migrationDir(FILES);
  const db = fakeDb({
    remote: ['0001'],
    recorded: { '0001': sha256Hex(FILES['0001_first.sql']) },
  });
  const result = await applyE2EMigrations({
    env: env(), migrationsDir: dir, workdir: '/work',
    connect: db.connect, runPush: async () => {}, log: () => {},
  });
  assert.deepEqual(result.applied, ['0002']);
  assert.equal(db.state.recorded.size, 2);
});

test('editing an applied migration fails loudly and never pushes', async () => {
  const dir = migrationDir({ '0001_first.sql': 'create table one (id int, extra text);' });
  const db = fakeDb({
    remote: ['0001'],
    recorded: { '0001': sha256Hex(FILES['0001_first.sql']) },
  });
  let pushCount = 0;
  await assert.rejects(
    applyE2EMigrations({
      env: env(), migrationsDir: dir, workdir: '/work',
      connect: db.connect, runPush: async () => { pushCount += 1; }, log: () => {},
    }),
    /Migration drift on the shared E2E project: 0001_first/,
  );
  assert.equal(pushCount, 0);
  assert.equal(db.state.ended, true);
});

test('versions applied before hash tracking are baselined, not re-pushed', async () => {
  const dir = migrationDir(FILES);
  const db = fakeDb({ remote: ['0001', '0002'], recorded: {} });
  let pushCount = 0;
  const result = await applyE2EMigrations({
    env: env(), migrationsDir: dir, workdir: '/work',
    connect: db.connect, runPush: async () => { pushCount += 1; }, log: () => {},
  });
  assert.equal(pushCount, 0);
  assert.deepEqual(result.baseline, ['0001', '0002']);
  assert.equal(db.state.recorded.size, 2);
});

test('a version applied by another branch is reported and left in place', async () => {
  const dir = migrationDir(FILES);
  const db = fakeDb({ remote: ['0001', '0002', '0072'] });
  const logs = [];
  const result = await applyE2EMigrations({
    env: env(), migrationsDir: dir, workdir: '/work',
    connect: db.connect, runPush: async () => { throw new Error('must not push'); },
    log: (line) => logs.push(line),
  });
  assert.deepEqual(result.extraneous, ['0072']);
  assert.ok(logs.some((line) => line.includes('0072')));
});

test('a failed push records no hashes, so the next run retries the apply', async () => {
  const dir = migrationDir(FILES);
  const db = fakeDb();
  await assert.rejects(
    applyE2EMigrations({
      env: env(), migrationsDir: dir, workdir: '/work',
      connect: db.connect, runPush: async () => { throw new Error('push exploded'); }, log: () => {},
    }),
    /push exploded/,
  );
  assert.equal(db.state.recorded.size, 0);
  assert.equal(db.state.ended, true);
});

test('a missing migration-history schema is treated as a fresh project', async () => {
  const dir = migrationDir(FILES);
  const db = fakeDb({ missingHistorySchema: true });
  let pushCount = 0;
  const result = await applyE2EMigrations({
    env: env(), migrationsDir: dir, workdir: '/work',
    connect: db.connect, runPush: async () => { pushCount += 1; }, log: () => {},
  });
  assert.equal(pushCount, 1);
  assert.deepEqual(result.applied, ['0001', '0002']);
});

test('refuses a live database URL before connecting', async () => {
  const dir = migrationDir(FILES);
  let connected = false;
  const badEnv = { ...env(), E2E_SUPABASE_PROJECT_REF: LIVE_PROJECT_REF };
  await assert.rejects(
    applyE2EMigrations({
      env: badEnv, migrationsDir: dir, workdir: '/work',
      connect: async () => { connected = true; throw new Error('must not connect'); },
      runPush: async () => {}, log: () => {},
    }),
    /dedicated project/,
  );
  assert.equal(connected, false);
});

test('planIncrementalApply partitions local files by remote state', () => {
  const local = [
    { version: '0001', name: 'a', sha256: 'h1' },
    { version: '0002', name: 'b', sha256: 'h2' },
    { version: '0003', name: 'c', sha256: 'h3' },
    { version: '0004', name: 'd', sha256: 'h4' },
  ];
  const plan = planIncrementalApply({
    local,
    remoteVersions: ['0001', '0002', '0003', '0099'],
    recordedHashes: new Map([['0001', 'h1'], ['0002', 'stale']]),
  });
  assert.deepEqual(plan.apply.map((f) => f.version), ['0004']);
  assert.deepEqual(plan.baseline.map((f) => f.version), ['0003']);
  assert.deepEqual(plan.drift.map((f) => f.version), ['0002']);
  assert.deepEqual(plan.extraneous, ['0099']);
});

test('listMigrationFiles sorts numerically and hashes file bytes', () => {
  const dir = migrationDir({ '0010_later.sql': 'x', '0002_earlier.sql': 'y', 'notes.txt': 'ignore me' });
  const files = listMigrationFiles(dir);
  assert.deepEqual(files.map((f) => f.version), ['0002', '0010']);
  assert.equal(files[0].sha256, sha256Hex('y'));
});
