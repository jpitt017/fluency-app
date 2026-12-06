import test from 'node:test';
import assert from 'node:assert/strict';
import {
  e2eFixtureIdentity,
  isStaleE2EFixture,
  selectStaleE2EFixtures,
} from '../../scripts/lib/stale-e2e-fixtures.mjs';
import { cleanupStaleE2EUsers } from '../../scripts/cleanup-stale-e2e-users.mjs';

const NOW = Date.parse('2026-12-03T12:00:00Z');
const hoursAgo = (hours) => new Date(NOW - hours * 60 * 60 * 1000).toISOString();

const seedUser = (overrides = {}) => ({
  id: 'seed-id',
  email: 'e2e-46971580343-1@example.invalid',
  created_at: hoursAgo(3),
  ...overrides,
});

const taggedUser = (overrides = {}) => ({
  id: 'tagged-id',
  email: 'e2e-fixture-46971580343-1-1764760000000-deadbeef@example.test',
  created_at: hoursAgo(3),
  app_metadata: {
    arena_e2e_fixture: true,
    arena_e2e_run_id: '46971580343',
    arena_e2e_run_attempt: '1',
  },
  ...overrides,
});

test('identifies the seeded learner and tagged fixtures from any run', () => {
  assert.deepEqual(e2eFixtureIdentity(seedUser()), { kind: 'seed', runId: '46971580343', runAttempt: '1' });
  assert.deepEqual(e2eFixtureIdentity(taggedUser()), { kind: 'tagged', runId: '46971580343', runAttempt: '1' });
});

test('a normal learner is never a cleanup candidate, even on an example domain', () => {
  for (const user of [
    { id: '1', email: 'learner@example.test', created_at: hoursAgo(10) },
    { id: '2', email: 'e2e-fixture-46971580343-1-1764760000000-deadbeef@example.test', created_at: hoursAgo(10) },
    { id: '3', email: 'e2e-fixture-46971580343-1-1764760000000-deadbeef@example.test', created_at: hoursAgo(10), app_metadata: { arena_e2e_fixture: true, arena_e2e_run_id: 'other', arena_e2e_run_attempt: '1' } },
    { id: '4', email: 'e2e-46971580343-1@example.com', created_at: hoursAgo(10) },
    { id: '5', email: 'e2e-46971580343-1@example.invalid.evil.test', created_at: hoursAgo(10) },
  ]) {
    assert.equal(e2eFixtureIdentity(user), null, user.email);
    assert.equal(isStaleE2EFixture(user, { now: NOW }), false, user.email);
  }
});

test('only fixtures older than two hours are stale', () => {
  assert.equal(isStaleE2EFixture(seedUser({ created_at: hoursAgo(3) }), { now: NOW }), true);
  assert.equal(isStaleE2EFixture(seedUser({ created_at: hoursAgo(1) }), { now: NOW }), false);
  assert.equal(isStaleE2EFixture(taggedUser({ created_at: hoursAgo(2) }), { now: NOW }), false, 'exactly two hours is not older');
  assert.equal(isStaleE2EFixture(seedUser({ created_at: 'not-a-date' }), { now: NOW }), false);
  assert.deepEqual(selectStaleE2EFixtures([seedUser(), taggedUser(), seedUser({ id: 'fresh', created_at: hoursAgo(1) })], { now: NOW }).map((user) => user.id), ['seed-id', 'tagged-id']);
});

test('stale cleanup refuses a client that is not the verified isolated project', async () => {
  const env = {
    E2E_SUPABASE_PROJECT_REF: 'frkciyjvjlnqpaifkwtz',
    E2E_SUPABASE_URL: 'https://frkciyjvjlnqpaifkwtz.supabase.co',
    E2E_SUPABASE_ANON_KEY: `header.${Buffer.from(JSON.stringify({ ref: 'frkciyjvjlnqpaifkwtz' })).toString('base64url')}.signature`,
    E2E_SUPABASE_SERVICE_ROLE_KEY: `header.${Buffer.from(JSON.stringify({ ref: 'frkciyjvjlnqpaifkwtz' })).toString('base64url')}.signature`,
    E2E_SUPABASE_DB_URL: 'postgresql://postgres.frkciyjvjlnqpaifkwtz:pw@aws-0-eu-west-1.pooler.supabase.com:5432/postgres',
    E2E_RUN_ID: '123',
    E2E_RUN_ATTEMPT: '1',
    E2E_USER_EMAIL: 'e2e-123-1@example.invalid',
    E2E_USER_PASSWORD: 'pw',
  };
  await assert.rejects(
    cleanupStaleE2EUsers({ admin: { supabaseUrl: 'https://ebzmkhrssgnzmixfsuso.supabase.co' }, env, now: NOW }),
    /Refusing stale cleanup on a different Supabase client/,
  );
});

test('stale cleanup deletes only old fixture users and clears their deletion barriers', async () => {
  const env = {
    E2E_SUPABASE_PROJECT_REF: 'frkciyjvjlnqpaifkwtz',
    E2E_SUPABASE_URL: 'https://frkciyjvjlnqpaifkwtz.supabase.co',
    E2E_SUPABASE_ANON_KEY: `header.${Buffer.from(JSON.stringify({ ref: 'frkciyjvjlnqpaifkwtz' })).toString('base64url')}.signature`,
    E2E_SUPABASE_SERVICE_ROLE_KEY: `header.${Buffer.from(JSON.stringify({ ref: 'frkciyjvjlnqpaifkwtz' })).toString('base64url')}.signature`,
    E2E_SUPABASE_DB_URL: 'postgresql://postgres.frkciyjvjlnqpaifkwtz:pw@aws-0-eu-west-1.pooler.supabase.com:5432/postgres',
    E2E_RUN_ID: '123',
    E2E_RUN_ATTEMPT: '1',
    E2E_USER_EMAIL: 'e2e-123-1@example.invalid',
    E2E_USER_PASSWORD: 'pw',
  };
  const poolUser = {
    id: 'pool-id',
    email: 'e2e-pool-3@example.invalid',
    created_at: hoursAgo(72),
    app_metadata: { arena_e2e_pool: true, arena_e2e_pool_slot: 3 },
  };
  const users = [
    seedUser(),
    taggedUser(),
    seedUser({ id: 'fresh', email: 'e2e-999-1@example.invalid', created_at: hoursAgo(1) }),
    { id: 'real', email: 'person@example.com', created_at: hoursAgo(24) },
    poolUser,
  ];
  const deleted = [];
  const barrierChunks = [];
  const tableDeletes = [];
  const storageLists = [];
  const admin = {
    supabaseUrl: env.E2E_SUPABASE_URL,
    auth: {
      admin: {
        listUsers: async () => ({ data: { users }, error: null }),
        deleteUser: async (id) => {
          deleted.push(id);
          // One fixture's auth row was already removed by an earlier partial
          // cleanup; the batch must treat that as done, not failure.
          if (id === 'tagged-id') return { error: { message: 'User not found' } };
          return { error: null };
        },
      },
    },
    storage: {
      from: () => ({
        list: async (prefix) => { storageLists.push(prefix); return { data: [], error: null }; },
        remove: async (paths) => ({ data: paths.map((name) => ({ name })), error: null }),
      }),
    },
    from: (table) => ({
      delete: () => ({
        in: async (column, values) => {
          if (table === 'week_speaking_deletion_locks') barrierChunks.push([column, [...values]]);
          else tableDeletes.push([table, column, [...values]]);
          return { error: null };
        },
        eq: async () => { throw new Error('batched cleanup must use .in(), not per-user .eq()'); },
      }),
      select: () => ({
        in: () => ({
          limit: async () => ({ data: [], error: null }),
        }),
      }),
    }),
  };
  const result = await cleanupStaleE2EUsers({ admin, env, now: NOW });
  // Only the two legacy per-run fixtures are deleted; the fresh seed, the
  // real learner and the (old but reusable) pool account are untouched.
  assert.deepEqual(deleted.sort(), ['seed-id', 'tagged-id']);
  // Barriers cleared in one batched .in() delete for all stale accounts
  // (the table sweep in the batched reset clears the same table again).
  assert.deepEqual(barrierChunks[0], ['user_id', ['seed-id', 'tagged-id']]);
  assert.ok(barrierChunks.every(([, values]) => values.every((id) => ['seed-id', 'tagged-id'].includes(id))));
  // Every user table cleared with a single batched .in() delete, profiles too.
  assert.equal(tableDeletes.filter(([table]) => table === 'profiles').length, 1);
  assert.ok(tableDeletes.some(([table, column, values]) => table === 'learner_errors' && column === 'user_id' && values.length === 2));
  // Storage listed once per known owner prefix per bucket (two buckets).
  assert.deepEqual(storageLists.sort(), ['seed-id', 'seed-id', 'tagged-id', 'tagged-id']);
  assert.deepEqual(result, { scanned: 5, deleted: 2 });
});
