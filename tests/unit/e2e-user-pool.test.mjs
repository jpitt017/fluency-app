import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { mkdtemp, readdir, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  E2E_EXCLUSIVE_POOL_SIZE,
  E2E_USER_POOL_SIZE,
  acquireTestUser,
  ensureE2EUserPool,
  isExclusivePoolPrefix,
  isPoolUser,
  poolEmail,
  poolIdentity,
  poolSlotsFor,
  releaseTestUser,
} from '../../scripts/lib/e2e-user-pool.mjs';
import { COVERAGE_EXCLUDED_TABLES, USER_TABLES, deleteTestUser, isTransientInfraError, listAllAuthUsers, resetTestUsersData } from '../../scripts/lib/test-user.mjs';
import { E2E_LOCAL_PROJECT_REF, E2E_LOCAL_PROJECT_URL, LIVE_PROJECT_REF } from '../../scripts/assert-e2e-supabase-target.mjs';

const jwt = (ref) => `header.${Buffer.from(JSON.stringify({ ref })).toString('base64url')}.signature`;

/**
 * Behavioural fake Supabase admin client: auth users, table rows and storage
 * objects are real in-memory state, and the chainable query builder applies
 * select/insert/update/upsert/delete for real, so reset correctness is
 * proven by the state afterwards rather than by call-shape assertions.
 */
function fakeAdmin() {
  const calls = [];
  const users = [];
  const tables = new Map();
  const objects = new Set();
  let userCounter = 0;

  const rowsOf = (table) => {
    if (!tables.has(table)) tables.set(table, []);
    return tables.get(table);
  };

  class Builder {
    constructor(table) {
      this.table = table;
      this.op = 'select';
      this.filters = [];
      this.limitN = null;
    }

    select() { return this; }

    eq(column, value) { this.filters.push((row) => row[column] === value); return this; }

    in(column, values) { this.filters.push((row) => values.includes(row[column])); return this; }

    order() { return this; }

    limit(n) { this.limitN = n; return this; }

    delete() { this.op = 'delete'; return this; }

    update(payload) { this.op = 'update'; this.payload = payload; return this; }

    insert(rows) {
      this.op = 'insert';
      this.payload = rows;
      return Promise.resolve(this.exec());
    }

    upsert(rows, options) {
      this.op = 'upsert';
      this.payload = rows;
      this.upsertOptions = options;
      return Promise.resolve(this.exec());
    }

    maybeSingle() {
      const { data } = this.exec();
      return Promise.resolve({ data: data?.[0] ?? null, error: null });
    }

    then(resolve, reject) { return Promise.resolve(this.exec()).then(resolve, reject); }

    exec() {
      calls.push(['table', this.table, this.op]);
      const rows = rowsOf(this.table);
      if (this.op === 'insert') {
        for (const row of [].concat(this.payload)) rows.push({ ...row });
        return { data: null, error: null };
      }
      if (this.op === 'upsert') {
        const keys = (this.upsertOptions?.onConflict ?? '').split(',').map((k) => k.trim()).filter(Boolean);
        for (const row of [].concat(this.payload)) {
          const exists = rows.some((existing) => keys.every((key) => existing[key] === row[key]));
          if (!exists) rows.push({ ...row });
        }
        return { data: null, error: null };
      }
      const matched = rows.filter((row) => this.filters.every((f) => f(row)));
      if (this.op === 'delete') {
        const kept = rows.filter((row) => !matched.includes(row));
        tables.set(this.table, kept);
        return { data: null, error: null };
      }
      if (this.op === 'update') {
        for (const row of matched) Object.assign(row, this.payload);
        return { data: null, error: null };
      }
      return { data: this.limitN ? matched.slice(0, this.limitN) : matched, error: null };
    }
  }

  const storageClient = {
    async list(prefix, { limit, offset = 0 }) {
      calls.push(['storage.list', prefix]);
      const names = new Map();
      for (const p of objects) {
        if (!p.startsWith(`${prefix}/`)) continue;
        const rest = p.slice(prefix.length + 1);
        const [name, ...parts] = rest.split('/');
        names.set(name, { name, id: parts.length ? null : name });
      }
      return { data: [...names.values()].sort((a, b) => a.name.localeCompare(b.name)).slice(offset, offset + limit), error: null };
    },
    async remove(paths) {
      calls.push(['storage.remove', paths]);
      for (const p of paths) objects.delete(p);
      return { data: paths.map((name) => ({ name })), error: null };
    },
  };

  return {
    calls,
    users,
    tables,
    objects,
    supabaseUrl: E2E_LOCAL_PROJECT_URL,
    storage: { from: () => storageClient },
    from: (table) => new Builder(table),
    auth: {
      admin: {
        async listUsers({ page, perPage }) {
          calls.push(['listUsers', page]);
          const start = (page - 1) * perPage;
          return { data: { users: users.slice(start, start + perPage) }, error: null };
        },
        async createUser(payload) {
          calls.push(['createUser', payload]);
          userCounter += 1;
          const user = {
            id: `user-${userCounter}`,
            email: payload.email,
            email_confirmed_at: '2026-12-01T00:00:00Z',
            confirmation_sent_at: null,
            app_metadata: payload.app_metadata ?? {},
            created_at: '2026-12-01T00:00:00Z',
          };
          users.push(user);
          return { data: { user }, error: null };
        },
        async deleteUser(id) {
          calls.push(['deleteUser', id]);
          const index = users.findIndex((u) => u.id === id);
          if (index >= 0) users.splice(index, 1);
          return { error: null };
        },
        async getUserByEmail(email) {
          calls.push(['getUserByEmail', email]);
          const user = users.find((entry) => entry.email?.toLowerCase() === String(email).toLowerCase()) ?? null;
          return { data: { user }, error: null };
        },
        async getUserById(id) {
          calls.push(['getUserById', id]);
          const user = users.find((entry) => entry.id === id);
          if (!user) return { data: { user: null }, error: { message: 'User not found' } };
          return { data: { user }, error: null };
        },
      },
    },
  };
}

async function poolEnv(overrides = {}) {
  const leaseDir = await mkdtemp(path.join(tmpdir(), 'e2e-pool-test-'));
  return {
    E2E_SUPABASE_PROJECT_REF: E2E_LOCAL_PROJECT_REF,
    E2E_SUPABASE_URL: E2E_LOCAL_PROJECT_URL,
    E2E_SUPABASE_ANON_KEY: jwt(E2E_LOCAL_PROJECT_REF),
    E2E_SUPABASE_SERVICE_ROLE_KEY: jwt(E2E_LOCAL_PROJECT_REF),
    E2E_SUPABASE_DB_URL: 'postgresql://postgres:pw@127.0.0.1:54322/postgres',
    E2E_RUN_ID: 'pool-run-1',
    E2E_RUN_ATTEMPT: '1',
    E2E_USER_EMAIL: 'e2e-pool-run-1-1@example.invalid',
    E2E_USER_PASSWORD: 'pool-password',
    E2E_TAG_TEST_USERS: 'true',
    E2E_POOL_LEASE_DIR: leaseDir,
    ...overrides,
  };
}

const createCalls = (admin) => admin.calls.filter(([name]) => name === 'createUser');
const deleteCalls = (admin) => admin.calls.filter(([name]) => name === 'deleteUser');

test('pool identity requires both the reserved address and server-controlled metadata', () => {
  assert.deepEqual(poolIdentity({
    email: 'e2e-pool-7@example.invalid',
    app_metadata: { arena_e2e_pool: true, arena_e2e_pool_slot: 7 },
  }), { slot: 7 });
  assert.equal(poolIdentity({ email: 'e2e-pool-7@example.invalid' }), null);
  assert.equal(poolIdentity({
    email: 'e2e-pool-7@example.invalid',
    app_metadata: { arena_e2e_pool: true, arena_e2e_pool_slot: 8 },
  }), null);
  assert.equal(poolIdentity({
    email: 'person@example.com',
    app_metadata: { arena_e2e_pool: true, arena_e2e_pool_slot: 7 },
  }), null);
  assert.equal(isPoolUser({ email: poolEmail(0), app_metadata: { arena_e2e_pool: true, arena_e2e_pool_slot: 0 } }), true);
});

test('ensureE2EUserPool creates the fixed pool once, then reuses it', async () => {
  const admin = fakeAdmin();
  const env = await poolEnv();
  const first = await ensureE2EUserPool(admin, env);
  assert.equal(first.created, E2E_USER_POOL_SIZE);
  assert.equal(first.reused, 0);
  assert.equal(createCalls(admin).length, E2E_USER_POOL_SIZE);
  for (const [, payload] of createCalls(admin)) {
    assert.equal(payload.email_confirm, true);
    assert.equal(payload.password, 'pool-password');
    assert.equal(payload.app_metadata.arena_e2e_pool, true);
    assert.equal(payload.app_metadata.arena_e2e_pool_slot, Number(payload.email.match(/e2e-pool-(\d+)@/)[1]));
  }

  const second = await ensureE2EUserPool(admin, env);
  assert.equal(second.created, 0);
  assert.equal(second.reused, E2E_USER_POOL_SIZE);
  assert.equal(createCalls(admin).length, E2E_USER_POOL_SIZE, 'no further auth users created');
  assert.equal(deleteCalls(admin).length, 0);
  assert.equal(admin.calls.filter(([name]) => name === 'listUsers').length, 0, 'pool lookup never lists every auth user');
  assert.ok(admin.calls.some(([name]) => name === 'getUserByEmail'));
});

test('acquire resets a dirty slot to fresh-account state without touching auth', async () => {
  const admin = fakeAdmin();
  const env = await poolEnv();
  await ensureE2EUserPool(admin, env);

  // Dirty every pool account the way a previous test could.
  admin.tables.set('profiles', admin.users.map((user) => ({
    id: user.id, email: user.email, role: 'teacher', xp_total: 999, current_week: 9,
    learner_band: 'B2_solid', onboarding_completed: true, data_deletion_completed_at: '2026-01-01T00:00:00Z',
  })));
  admin.tables.set('learner_errors', admin.users.map((user) => ({ user_id: user.id, kind: 'dirty' })));
  admin.tables.set('writing_drafts', admin.users.map((user) => ({ user_id: user.id, body: 'dirty draft' })));
  admin.tables.set('skill_levels', admin.users.map((user) => ({ user_id: user.id, skill: 'grammar', score: 88 })));
  admin.tables.set('enrollments', admin.users.map((user) => ({
    user_id: user.id, course_id: 'course-1', current_lesson_number: 9, completed_at: '2026-01-01T00:00:00Z',
  })));
  admin.tables.set('week_speaking_takes', admin.users.map((user) => ({
    user_id: user.id, recording_path: `${user.id}/week-speaking/1/att/rec.webm`,
  })));
  for (const user of admin.users) admin.objects.add(`${user.id}/week-speaking/1/att/rec.webm`);

  const createsBefore = createCalls(admin).length;
  const borrower = await acquireTestUser(admin, 'dirty-slot', env);
  assert.equal(borrower.email, poolEmail(borrower.slot));
  assert.equal(borrower.password, 'pool-password');
  assert.equal(createCalls(admin).length, createsBefore, 'acquire created no auth user');
  assert.equal(deleteCalls(admin).length, 0, 'acquire deleted no auth user');

  const profile = admin.tables.get('profiles').find((row) => row.id === borrower.id);
  assert.equal(profile.role, 'learner');
  assert.equal(profile.xp_total, 0);
  assert.equal(profile.current_week, 1);
  assert.equal(profile.learner_band, 'B1_low');
  assert.equal(profile.onboarding_completed, false);
  assert.equal(profile.data_deletion_completed_at, null);
  assert.equal(admin.tables.get('learner_errors').some((row) => row.user_id === borrower.id), false);
  assert.equal(admin.tables.get('writing_drafts').some((row) => row.user_id === borrower.id), false);
  assert.equal([...admin.objects].some((p) => p.startsWith(`${borrower.id}/`)), false);
  // Trigger-created rows reset in place: skill scores back to zero and the
  // enrollment back to lesson 1 with no completion date.
  const skills = admin.tables.get('skill_levels').filter((row) => row.user_id === borrower.id);
  assert.ok(skills.length >= 1 && skills.every((row) => row.score === 0));
  const enrollment = admin.tables.get('enrollments').find((row) => row.user_id === borrower.id);
  assert.equal(enrollment.current_lesson_number, 1);
  assert.equal(enrollment.completed_at, null);
  assert.equal(admin.calls.some(([name]) => name === 'storage.list'), true, 'acquire lists known owner prefixes');
  assert.equal(admin.calls.some(([name]) => name === 'listUsers'), false, 'acquire never lists every auth user');

  await releaseTestUser(admin, borrower, { env });
});

test('concurrent acquires lease distinct slots and release frees them', async () => {
  const admin = fakeAdmin();
  const env = await poolEnv();
  await ensureE2EUserPool(admin, env);

  const [a, b, c] = await Promise.all([
    acquireTestUser(admin, 'concurrent-a', env),
    acquireTestUser(admin, 'concurrent-b', env),
    acquireTestUser(admin, 'concurrent-c', env),
  ]);
  assert.equal(new Set([a.id, b.id, c.id]).size, 3);
  assert.equal(new Set([a.slot, b.slot, c.slot]).size, 3);

  // Release by bare id (the test-rls / ai-request-logging pattern) frees the lease.
  assert.equal(await releaseTestUser(admin, a.id, { env }), true);
  assert.equal(await releaseTestUser(admin, b, { env }), true);
  // Releasing again is a no-op in non-strict mode and an error in strict mode.
  assert.equal(await releaseTestUser(admin, a.id, { env }), false);
  await assert.rejects(releaseTestUser(admin, a.id, { env, strict: true }), /No E2E pool lease found/);
  await releaseTestUser(admin, c, { env });
  assert.equal(deleteCalls(admin).length, 0, 'release never deletes the auth account');
});

test('steady-state acquire/release cycles create and delete zero auth users', async () => {
  const admin = fakeAdmin();
  const env = await poolEnv();
  await ensureE2EUserPool(admin, env);
  const creates = createCalls(admin).length;

  for (let i = 0; i < 3; i += 1) {
    const borrower = await acquireTestUser(admin, `cycle-${i}`, env);
    if (!admin.tables.has('learner_errors')) admin.tables.set('learner_errors', []);
    admin.tables.get('learner_errors').push({ user_id: borrower.id, kind: 'cycle' });
    await releaseTestUser(admin, borrower, { env });
  }
  assert.equal(createCalls(admin).length, creates);
  assert.equal(deleteCalls(admin).length, 0);
});

test('a slot whose auth user was deleted by account-deletion flow is recreated on acquire', async () => {
  const admin = fakeAdmin();
  const env = await poolEnv();
  await ensureE2EUserPool(admin, env);

  // Simulate a cancelled run whose account-deletion flow removed every pool
  // auth user. The next borrower must recreate its slot, not sign in to a ghost.
  for (const user of [...admin.users]) await admin.auth.admin.deleteUser(user.id);
  const createsBefore = createCalls(admin).length;

  const borrower = await acquireTestUser(admin, 'recreate', env);
  assert.equal(admin.users.some((u) => u.id === borrower.id && u.email === borrower.email), true);
  assert.equal(createCalls(admin).length, createsBefore + 1, 'exactly the borrowed slot was recreated');
  await releaseTestUser(admin, borrower, { env });
});

test('expired leases can be stolen by the next borrower', async () => {
  const admin = fakeAdmin();
  const env = await poolEnv();
  await ensureE2EUserPool(admin, env, { size: 1 });

  const first = await acquireTestUser(admin, 'holder', env, { size: 1 });
  const past = new Date(Date.now() - 60_000);
  await utimes(first.leaseDir, past, past);

  const second = await acquireTestUser(admin, 'thief', env, { size: 1, leaseMaxAgeMs: 1000 });
  assert.equal(second.slot, first.slot);
  assert.equal(second.id, first.id);
  await releaseTestUser(admin, second, { env });
});

test('releasing a stolen lease does not free the new borrower slot', async () => {
  const admin = fakeAdmin();
  const env = await poolEnv();
  await ensureE2EUserPool(admin, env, { size: 1 });

  const first = await acquireTestUser(admin, 'original-holder', env, { size: 1 });
  const past = new Date(Date.now() - 60_000);
  await utimes(first.leaseDir, past, past);
  const thief = await acquireTestUser(admin, 'new-holder', env, { size: 1, leaseMaxAgeMs: 1000 });
  assert.equal(thief.slot, first.slot);

  // The original holder's late release must not free the slot under the thief.
  assert.equal(await releaseTestUser(admin, first, { env }), false);
  assert.equal(await releaseTestUser(admin, thief, { env }), true);
});

test('pool refuses non-E2E targets and missing password before touching auth or leases', async () => {
  const admin = fakeAdmin();
  const env = await poolEnv();

  const wrongClient = fakeAdmin();
  wrongClient.supabaseUrl = `https://${LIVE_PROJECT_REF}.supabase.co`;
  await assert.rejects(acquireTestUser(wrongClient, 'nope', env), /different Supabase client/);
  assert.deepEqual(wrongClient.calls, []);

  const noPassword = { ...env };
  delete noPassword.E2E_USER_PASSWORD;
  await assert.rejects(acquireTestUser(admin, 'nope', noPassword), /E2E_USER_PASSWORD/);

  const liveEnv = { ...env, E2E_SUPABASE_PROJECT_REF: LIVE_PROJECT_REF };
  await assert.rejects(acquireTestUser(admin, 'nope', liveEnv), /only local-e2e is allowed/);

  assert.equal(createCalls(admin).length, 0);
  assert.equal(deleteCalls(admin).length, 0);
  assert.deepEqual(await readdir(env.E2E_POOL_LEASE_DIR), [], 'no lease was taken');
});

test('listAllAuthUsers retries transient gateway failures but still fails closed', async () => {
  const flaky = {
    auth: {
      admin: {
        calls: 0,
        async listUsers() {
          this.calls += 1;
          if (this.calls === 1) return { data: null, error: { message: 'Gateway Timeout' } };
          return { data: { users: [{ id: 'u1' }] }, error: null };
        },
      },
    },
  };
  assert.deepEqual(await listAllAuthUsers(flaky, { retryDelaysMs: [0, 0] }), [{ id: 'u1' }]);
  assert.equal(flaky.auth.admin.calls, 2);

  const down = {
    auth: {
      admin: {
        calls: 0,
        async listUsers() {
          this.calls += 1;
          return { data: null, error: { message: 'Gateway Timeout' } };
        },
      },
    },
  };
  await assert.rejects(listAllAuthUsers(down, { retryDelaysMs: [0, 0] }), /Could not enumerate auth users: Gateway Timeout/);
  assert.equal(down.auth.admin.calls, 3, 'initial attempt plus two retries, then fail closed');
});

test('resetTestUsersData retries statement timeouts and still fails closed when they persist', async () => {
  const makeAdmin = (failuresBeforeSuccess) => {
    let attempts = 0;
    return {
      attempts: () => attempts,
      storage: {
        from: () => ({
          list: async () => ({ data: [], error: null }),
          remove: async (paths) => ({ data: paths.map((name) => ({ name })), error: null }),
        }),
      },
      from: (table) => ({
        delete: () => ({
          in: async () => {
            if (table === 'curriculum_preferences') {
              attempts += 1;
              if (attempts <= failuresBeforeSuccess) {
                return { error: { message: 'canceling statement due to statement timeout' } };
              }
            }
            return { error: null };
          },
        }),
        select: () => ({
          in: () => ({
            limit: async () => ({ data: [], error: null }),
          }),
        }),
      }),
    };
  };

  const flaky = makeAdmin(2);
  await resetTestUsersData(flaky, ['user-1'], { strict: true, profileMode: 'delete', retryDelaysMs: [0, 0, 0] });
  assert.equal(flaky.attempts(), 3, 'two transient failures then success');

  const down = makeAdmin(Infinity);
  await assert.rejects(
    resetTestUsersData(down, ['user-1'], { strict: true, profileMode: 'delete', retryDelaysMs: [0, 0] }),
    /curriculum_preferences.*statement timeout/,
  );
  assert.equal(down.attempts(), 3, 'initial attempt plus two retries, then fail closed');
});

test('pool creation retries a transient gateway timeout instead of failing the seed', async () => {
  const admin = fakeAdmin();
  const env = await poolEnv();
  const realCreate = admin.auth.admin.createUser.bind(admin.auth.admin);
  let attempts = 0;
  admin.auth.admin.createUser = async (payload) => {
    attempts += 1;
    if (attempts === 1) return { data: null, error: { message: 'Gateway Timeout' } };
    return realCreate(payload);
  };
  const ensured = await ensureE2EUserPool(admin, env, { size: 2 });
  assert.equal(ensured.created, 2);
  assert.equal(attempts, 3, 'first create retried once, then both slots created');
});

test('transient predicate covers gateway, timeout, statement-timeout and schema-cache failures only', () => {
  for (const message of [
    'Gateway Timeout',
    'canceling statement due to statement timeout',
    'deadlock detected',
    'Could not query the database for the schema cache. Retrying.',
    'request timed out',
    '503 Service Unavailable',
  ]) {
    assert.equal(isTransientInfraError(message), true, message);
  }
  for (const message of [
    'duplicate key value violates unique constraint',
    'invalid input syntax for type uuid',
    'permission denied for table profiles',
  ]) {
    assert.equal(isTransientInfraError(message), false, message);
  }
});

test('deleteTestUser still removes the auth account after clearing data (non-pool path)', async () => {
  const admin = fakeAdmin();
  const { data } = await admin.auth.admin.createUser({ email: 'one-off@example.test', password: 'x'.repeat(12), email_confirm: true });
  admin.tables.set('profiles', [{ id: data.user.id, email: data.user.email }]);
  admin.tables.set('learner_errors', [{ user_id: data.user.id, kind: 'dirty' }]);
  admin.objects.add(`${data.user.id}/week-speaking/1/att/rec.webm`);

  await deleteTestUser(admin, data.user.id, { strict: true });
  assert.equal(admin.users.some((u) => u.id === data.user.id), false);
  assert.equal(admin.tables.get('learner_errors').length, 0);
  assert.equal(admin.tables.get('profiles').length, 0);
  assert.equal(admin.objects.size, 0);
});

test('pool reset always wipes every learner-data table and lists storage', async () => {
  const admin = fakeAdmin();
  const env = await poolEnv();
  await ensureE2EUserPool(admin, env, { size: 1 });
  const user = admin.users[0];
  admin.tables.set('profiles', [{
    id: user.id, email: user.email, role: 'teacher', xp_total: 9, current_week: 4,
    learner_band: 'B2_solid', onboarding_completed: true,
  }]);
  admin.tables.set('ai_request_logs', [{ user_id: user.id, endpoint: '/x' }]);
  admin.tables.set('curriculum_preferences', [{ user_id: user.id, target_hours_per_week: 9 }]);
  admin.tables.set('week_grammar_attempts', [{ user_id: user.id, item_id: 'G1-1' }]);
  admin.tables.set('week_skill_completions', [{ user_id: user.id, skill: 'grammar' }]);
  admin.tables.set('week_output_submissions', [{ user_id: user.id, week_number: 1 }]);
  admin.tables.set('week_speaking_takes', [{ user_id: user.id, recording_path: `${user.id}/week-speaking/1/att/rec.webm` }]);
  admin.objects.add(`${user.id}/week-speaking/1/att/rec.webm`);

  const borrower = await acquireTestUser(admin, 'ai-request-logging', env, { size: 1 });
  assert.equal(borrower.id, user.id);
  for (const table of ['ai_request_logs', 'curriculum_preferences', 'week_grammar_attempts', 'week_skill_completions', 'week_output_submissions', 'week_speaking_takes']) {
    assert.equal(admin.tables.get(table).some((row) => row.user_id === borrower.id), false, table);
  }
  assert.equal([...admin.objects].some((path) => path.startsWith(`${borrower.id}/`)), false);
  assert.equal(admin.calls.some(([name]) => name === 'storage.list'), true);
  assert.equal(admin.calls.some(([name]) => name === 'listUsers'), false);
  const profile = admin.tables.get('profiles').find((row) => row.id === borrower.id);
  assert.equal(profile.role, 'learner');
  await releaseTestUser(admin, borrower, { env });
});

test('USER_TABLES covers every completion table delete-my-data must clear', () => {
  for (const table of COVERAGE_EXCLUDED_TABLES) {
    assert.equal(USER_TABLES.includes(table), true, table);
  }
  for (const table of [
    'week_skill_completions',
    'week_grammar_attempts',
    'week_vocabulary_attempts',
    'week_output_submissions',
    'week_input_submissions',
    'week_input_answers',
    'week_sentence_practice',
    'week_speaking_attempts',
    'week_speaking_takes',
    'writing_drafts',
    'writing_submissions',
  ]) {
    assert.equal(USER_TABLES.includes(table), true, table);
  }
});

test('delete and clean-state prefixes lease exclusive slots, never a shared one', async () => {
  assert.equal(isExclusivePoolPrefix('week-finish-delete'), true);
  assert.equal(isExclusivePoolPrefix('week-finish-guard'), true);
  assert.equal(isExclusivePoolPrefix('sentence-api'), true);
  assert.equal(isExclusivePoolPrefix('sentence-support-ui'), true);
  assert.equal(isExclusivePoolPrefix('sentence-support-saved'), true);
  assert.equal(isExclusivePoolPrefix('week-rec-owner'), true);
  assert.equal(isExclusivePoolPrefix('ai-request-logging'), false);
  const exclusiveSlots = poolSlotsFor({ exclusive: true });
  const sharedSlots = poolSlotsFor({ exclusive: false });
  assert.equal(exclusiveSlots.length, E2E_EXCLUSIVE_POOL_SIZE);
  assert.equal(sharedSlots.length, E2E_USER_POOL_SIZE - E2E_EXCLUSIVE_POOL_SIZE);
  assert.equal(new Set([...exclusiveSlots, ...sharedSlots]).size, E2E_USER_POOL_SIZE);
  assert.equal(exclusiveSlots.some((slot) => sharedSlots.includes(slot)), false);

  const admin = fakeAdmin();
  const env = await poolEnv();
  await ensureE2EUserPool(admin, env);
  const shared = await acquireTestUser(admin, 'ai-request-logging', env);
  const exclusive = await acquireTestUser(admin, 'week-finish-delete', env);
  assert.equal(sharedSlots.includes(shared.slot), true);
  assert.equal(exclusiveSlots.includes(exclusive.slot), true);
  assert.equal(exclusive.exclusive, true);
  assert.equal(shared.exclusive, false);
  await releaseTestUser(admin, shared, { env });
  await releaseTestUser(admin, exclusive, { env });
});

function walk(dir) {
  return readdirSync(dir).flatMap((entry) => {
    const full = path.join(dir, entry);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

function callArgumentList(source, openParen) {
  let depth = 1;
  let i = openParen + 1;
  for (; i < source.length && depth > 0; i += 1) {
    if (source[i] === '(') depth += 1;
    else if (source[i] === ')') depth -= 1;
  }
  return source.slice(openParen + 1, i - 1);
}

function quotedPrefixes(argumentList) {
  const second = argumentList.slice(argumentList.indexOf(',') + 1);
  return [...second.matchAll(/['"`]([^'"`\n]+)['"`]/g)].map((match) => match[1]);
}

function exclusiveStem(prefix) {
  return prefix.includes('${') ? prefix.slice(0, prefix.indexOf('${')) : prefix;
}

test('every test that posts delete-data or starts a deletion lock leases an exclusive slot', () => {
  const roots = ['tests/e2e', 'tests/rollout', 'tests/deletion-contract', 'scripts/test-rls.mjs'];
  const files = roots.flatMap((root) => (statSync(root).isDirectory() ? walk(root) : [root]));
  const missed = [];
  for (const file of files) {
    if (!/\.(mjs|js)$/.test(file)) continue;
    const source = readFileSync(file, 'utf8');
    const acquires = [];
    const acquireRe = /(?:acquireTestUser|createReadingLearner)\(/g;
    const deletionRe = /\/api\/account\/delete-data|begin_week_speaking_deletion/g;
    let match;
    while ((match = acquireRe.exec(source))) {
      acquires.push({
        index: match.index,
        prefixes: quotedPrefixes(callArgumentList(source, match.index + match[0].length - 1)),
      });
    }
    while ((match = deletionRe.exec(source))) {
      const nearest = acquires.filter((acquire) => acquire.index < match.index).at(-1);
      const prefixes = nearest?.prefixes ?? [];
      if (prefixes.length === 0) missed.push(`${file}: (no acquire before deletion)`);
      for (const prefix of prefixes) {
        if (!isExclusivePoolPrefix(exclusiveStem(prefix)) && !isExclusivePoolPrefix(prefix)) {
          missed.push(`${file}: ${prefix}`);
        }
      }
    }
  }
  assert.deepEqual(missed, []);
  assert.equal(isExclusivePoolPrefix('retry-delete-owner'), true);
  assert.equal(isExclusivePoolPrefix('listening-e2e'), true);
  assert.equal(isExclusivePoolPrefix('data-deletion-retry'), true);
  assert.equal(isExclusivePoolPrefix('late-delete'), true);
  assert.equal(isExclusivePoolPrefix('rollout-old-app-new-schema-owner'), true);
  assert.equal(isExclusivePoolPrefix('fence-deleted'), true);
  assert.equal(isExclusivePoolPrefix('fence-never-deleted'), true);
  assert.equal(isExclusivePoolPrefix('week-practice-ux'), false);
  assert.equal(isExclusivePoolPrefix('rls-a'), false);
});

test('acquire fails closed when a learner row survives reset', async () => {
  const admin = fakeAdmin();
  const env = await poolEnv();
  await ensureE2EUserPool(admin, env, { size: 1 });
  const user = admin.users[0];
  admin.tables.set('week_grammar_attempts', [{ user_id: user.id, item_id: 'leftover' }]);
  const originalFrom = admin.from.bind(admin);
  admin.from = (table) => {
    const builder = originalFrom(table);
    if (table !== 'week_grammar_attempts') return builder;
    builder.delete = () => ({ in: async () => ({ error: null }) });
    return builder;
  };
  await assert.rejects(
    acquireTestUser(admin, 'week-finish-guard', env, { size: 1 }),
    /Reset left rows in week_grammar_attempts/,
  );
});
