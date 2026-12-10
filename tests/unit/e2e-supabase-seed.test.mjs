import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanupE2ESupabase } from '../../scripts/cleanup-e2e-supabase.mjs';
import { seedE2ESupabase, seedLocalListeningFixture } from '../../scripts/seed-e2e-supabase.mjs';
import { createTestUser, deleteTestUser } from '../../scripts/lib/test-user.mjs';
import { E2E_LOCAL_PROJECT_REF, E2E_LOCAL_PROJECT_URL, LIVE_PROJECT_REF } from '../../scripts/assert-e2e-supabase-target.mjs';

const jwt = (ref) => `header.${Buffer.from(JSON.stringify({ ref })).toString('base64url')}.signature`;
const env = () => ({
  E2E_SUPABASE_PROJECT_REF: E2E_LOCAL_PROJECT_REF,
  E2E_SUPABASE_URL: E2E_LOCAL_PROJECT_URL,
  E2E_SUPABASE_ANON_KEY: jwt(E2E_LOCAL_PROJECT_REF),
  E2E_SUPABASE_SERVICE_ROLE_KEY: jwt(E2E_LOCAL_PROJECT_REF),
  E2E_SUPABASE_DB_URL: 'postgresql://postgres:not-a-real-password@127.0.0.1:54322/postgres',
  E2E_RUN_ID: 'seed-run-456',
  E2E_RUN_ATTEMPT: '1',
  E2E_USER_EMAIL: 'e2e-seed-run-456-1@example.invalid',
  E2E_USER_PASSWORD: 'not-a-real-password',
});

const localEnv = () => ({
  ...env(),
  E2E_SUPABASE_PROJECT_REF: E2E_LOCAL_PROJECT_REF,
  E2E_SUPABASE_URL: E2E_LOCAL_PROJECT_URL,
  E2E_SUPABASE_ANON_KEY: jwt(E2E_LOCAL_PROJECT_REF),
  E2E_SUPABASE_SERVICE_ROLE_KEY: jwt(E2E_LOCAL_PROJECT_REF),
  E2E_SUPABASE_DB_URL: 'postgresql://postgres:not-a-real-password@127.0.0.1:54322/postgres',
});

function fakeAudioAdmin({ uploadError = null, rowError = null, publicUrl = `${E2E_LOCAL_PROJECT_URL}/storage/v1/object/public/course-audio/e2e-fixtures/week-1-silence.wav` } = {}) {
  const calls = [];
  return {
    calls,
    supabaseUrl: E2E_LOCAL_PROJECT_URL,
    storage: { from(bucket) {
      assert.equal(bucket, 'course-audio');
      return {
        async upload(key, body, options) { calls.push(['upload', key, body, options]); return { error: uploadError }; },
        getPublicUrl(key) { calls.push(['publicUrl', key]); return { data: { publicUrl } }; },
      };
    } },
    from(table) {
      return { async upsert(row, options) { calls.push(['upsert', table, row, options]); return { error: rowError }; } };
    },
  };
}

function fakeAdmin({ hasProfile = true, hasTask = false, pages } = {}) {
  const calls = [];
  return {
    calls,
    supabaseUrl: E2E_LOCAL_PROJECT_URL,
    storage: {
      from(bucket) {
        return {
          async upload(key, body, options) {
            calls.push(['storage.upload', bucket, key, body, options]);
            return { error: null };
          },
          getPublicUrl(key) {
            calls.push(['storage.publicUrl', bucket, key]);
            return { data: { publicUrl: `${E2E_LOCAL_PROJECT_URL}/storage/v1/object/public/${bucket}/${key}` } };
          },
          async list(prefix) {
            calls.push(['storage.list', bucket, prefix]);
            return { data: [], error: null };
          },
          async remove(paths) {
            calls.push(['storage.remove', bucket, paths]);
            return { data: paths.map((name) => ({ name })), error: null };
          },
        };
      },
    },
    auth: {
      admin: {
        async listUsers({ page }) {
          calls.push(['listUsers', page]);
          return { data: { users: pages ? (pages[page - 1] ?? []) : [
            { id: 'other-run-user', email: 'e2e-other-run-2@example.invalid' },
            { id: 'current-run-user', email: 'E2E-seed-run-456-1@example.invalid', email_confirmed_at: '2026-01-01T00:00:00Z' },
          ] }, error: null };
        },
        async deleteUser(id) {
          calls.push(['deleteUser', id]);
          return { error: null };
        },
        async createUser(user) {
          calls.push(['createUser', user]);
          const created = { id: `new-user-${calls.filter(([name]) => name === 'createUser').length}`, email: user.email, email_confirmed_at: 'now', app_metadata: user.app_metadata ?? {} };
          return { data: { user: created }, error: null };
        },
        async getUserByEmail(email) {
          calls.push(['getUserByEmail', email]);
          const listed = pages ? pages.flat() : [
            { id: 'other-run-user', email: 'e2e-other-run-2@example.invalid' },
            { id: 'current-run-user', email: 'E2E-seed-run-456-1@example.invalid', email_confirmed_at: '2026-01-01T00:00:00Z' },
          ];
          const user = listed.find((entry) => entry.email?.toLowerCase() === String(email).toLowerCase()) ?? null;
          return { data: { user }, error: null };
        },
        async getUserById(id) {
          calls.push(['getUserById', id]);
          return { data: { user: { id, email_confirmed_at: '2026-01-01T00:00:00Z' } }, error: null };
        },
      },
    },
    from(table) {
      return {
        delete() {
          return { eq: async (column, value) => {
            calls.push(['delete', table, column, value]);
            return { error: null };
          } };
        },
        select() {
          return {
            eq() {
              return { maybeSingle: async () => ({ data: hasProfile ? { id: 'new-user' } : null, error: null }) };
            },
            limit() {
              return { maybeSingle: async () => ({ data: hasTask ? { id: 'existing-task' } : null, error: null }) };
            },
            order() {
              return {
                limit() {
                  return { maybeSingle: async () => ({ data: { id: 'module-1' }, error: null }) };
                },
              };
            },
          };
        },
        async insert(row) {
          calls.push(['insert', table, row]);
          return { error: null };
        },
        async upsert(rows, options) {
          calls.push(['upsert', table, rows, options]);
          return { error: null };
        },
      };
    },
  };
}

test('silent listening fixture is local-only and rejects any hosted client before storage or database access', async () => {
  const hosted = fakeAudioAdmin();
  hosted.supabaseUrl = 'https://another-project.supabase.co';
  await assert.rejects(seedLocalListeningFixture({ admin: hosted, env: env() }), /outside the isolated local E2E stack/);
  assert.deepEqual(hosted.calls, []);
  const wrongClient = fakeAudioAdmin();
  wrongClient.supabaseUrl = `https://${LIVE_PROJECT_REF}.supabase.co`;
  await assert.rejects(seedLocalListeningFixture({ admin: wrongClient, env: localEnv() }), /outside the isolated local E2E stack/);
  assert.deepEqual(wrongClient.calls, []);

  const admin = fakeAudioAdmin();
  await seedLocalListeningFixture({ admin, env: localEnv() });
  const [, key, wav, options] = admin.calls.find(([name]) => name === 'upload');
  assert.equal(key, 'e2e-fixtures/week-1-silence.wav');
  assert.deepEqual(options, { contentType: 'audio/wav', upsert: true });
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wav.toString('ascii', 8, 12), 'WAVE');
  assert.equal(wav.readUInt32LE(24), 8000);
  assert.equal(wav.readUInt32LE(40), 16000);
  assert.deepEqual(admin.calls.find(([name]) => name === 'upsert'), [
    'upsert', 'listening_audio_trials', {
      week: 1, source: 'ai-trial', released: true,
      audio_url: `${E2E_LOCAL_PROJECT_URL}/storage/v1/object/public/course-audio/e2e-fixtures/week-1-silence.wav`,
      captions_url: null,
    }, { onConflict: 'week' },
  ]);
});

test('local listening fixture does not publish an invalid URL or hide setup failures', async () => {
  const uploadFailure = fakeAudioAdmin({ uploadError: { message: 'storage unavailable' } });
  await assert.rejects(seedLocalListeningFixture({ admin: uploadFailure, env: localEnv() }), /storage unavailable/);
  assert.equal(uploadFailure.calls.some(([name]) => name === 'upsert'), false);
  const badUrl = fakeAudioAdmin({ publicUrl: `https://${LIVE_PROJECT_REF}.supabase.co/audio.wav` });
  await assert.rejects(seedLocalListeningFixture({ admin: badUrl, env: localEnv() }), /outside the isolated local E2E stack/);
  assert.equal(badUrl.calls.some(([name]) => name === 'upsert'), false);
  const rowFailure = fakeAudioAdmin({ rowError: { message: 'database unavailable' } });
  await assert.rejects(seedLocalListeningFixture({ admin: rowFailure, env: localEnv() }), /database unavailable/);
});

test('seed adopts the run learner left by an earlier attempt instead of failing', async () => {
  const admin = fakeAdmin();
  const realCreate = admin.auth.admin.createUser.bind(admin.auth.admin);
  admin.auth.admin.createUser = async (user) => {
    if (user.email === 'e2e-seed-run-456-1@example.invalid') {
      return { data: null, error: { message: 'A user with this email address has already been registered' } };
    }
    return realCreate(user);
  };
  // The fake getUserByEmail lookup already contains 'current-run-user' with
  // this email; seed must adopt it instead of listing every auth user.
  await seedE2ESupabase({ admin, env: env() });
  const upserts = admin.calls.filter(([name]) => name === 'upsert');
  assert.ok(upserts.some(([, , rows]) => rows.some((row) => row.user_id === 'current-run-user')));
});

test('creates a unique per-run learner and ensures the reusable pool without deleting any account', async () => {
  const admin = fakeAdmin();
  await seedE2ESupabase({ admin, env: env() });

  // The learner is created first, from its unique run-scoped address, without
  // any lookup or deletion of another run's account. Pool ensure looks up
  // reserved pool emails afterwards, and seed still never deletes an auth account.
  assert.equal(admin.calls.some(([name]) => name === 'deleteUser'), false);
  const created = admin.calls.find(([name]) => name === 'createUser');
  const poolCreates = admin.calls.filter(([name]) => name === 'createUser').slice(1);
  assert.equal(poolCreates.length, 20);
  assert.deepEqual(poolCreates.map(([, payload]) => payload.email), Array.from({ length: 20 }, (_, slot) => `e2e-pool-${slot}@example.invalid`));
  assert.ok(poolCreates.every(([, payload]) => payload.email_confirm === true
    && payload.password === 'not-a-real-password'
    && payload.app_metadata.arena_e2e_pool === true
    && payload.app_metadata.arena_e2e_pool_slot === Number(payload.email.match(/e2e-pool-(\d+)@/)[1])));
  assert.equal(created[1].email, 'e2e-seed-run-456-1@example.invalid');
  assert.equal(created[1].password, 'not-a-real-password');
  assert.equal(created[1].email_confirm, true);
  const outputs = admin.calls.find(([name, table]) => name === 'upsert' && table === 'week_output_submissions');
  assert.equal(outputs[2].length, 6);
  assert.deepEqual([...new Set(outputs[2].map((row) => row.week_number))], [1, 2, 3]);
  const inputs = admin.calls.find(([name, table]) => name === 'upsert' && table === 'week_input_submissions');
  assert.equal(inputs[2].length, 3);
  const listeningFixture = admin.calls.find(([name, table]) => name === 'upsert' && table === 'listening_audio_trials');
  assert.deepEqual(listeningFixture, ['upsert', 'listening_audio_trials', {
    week: 1,
    source: 'ai-trial',
    released: true,
    audio_url: `${E2E_LOCAL_PROJECT_URL}/storage/v1/object/public/course-audio/e2e-fixtures/week-1-silence.wav`,
    captions_url: null,
  }, { onConflict: 'week' }], 'the only release fixture is pinned to this disposable local stack');
  const task = admin.calls.find(([name, table]) => name === 'insert' && table === 'writing_tasks');
  assert.deepEqual(task[2], {
    module_id: 'module-1',
    title: 'E2E issue-report fixture',
    prompt: 'Write one short sentence for this isolated E2E fixture.',
    format: 'paragraph',
    word_min: 1,
    word_max: 100,
  });
});

test('cleanup deletes only this run attempt user, never another account', async () => {
  const admin = fakeAdmin();
  const cleaned = [];
  await cleanupE2ESupabase({ admin, env: env(), cleanupUser: async (_admin, id, options) => cleaned.push([id, options]) });
  assert.deepEqual(cleaned, [['current-run-user', { strict: true }]]);
  assert.deepEqual(admin.calls.filter(([name]) => name === 'delete'), [
    ['delete', 'week_speaking_deletion_locks', 'user_id', 'current-run-user'],
  ]);
});

test('tagged test users require the pinned E2E client and carry a run-scoped address and metadata', async () => {
  const admin = fakeAdmin();
  const tagged = { ...env(), E2E_TAG_TEST_USERS: 'true' };
  const user = await createTestUser(admin, 'speaking', tagged);
  const payload = admin.calls.find(([name]) => name === 'createUser')[1];
  assert.equal(payload.email, user.email);
  assert.match(payload.email, /^e2e-fixture-seed-run-456-1-[0-9]{13}-[0-9a-f]{8}@example\.test$/);
  assert.deepEqual(payload.app_metadata, {
    arena_e2e_fixture: true, arena_e2e_run_id: 'seed-run-456', arena_e2e_run_attempt: '1', arena_e2e_fixture_kind: 'speaking',
  });
  const wrongClient = fakeAdmin();
  wrongClient.supabaseUrl = `https://${LIVE_PROJECT_REF}.supabase.co`;
  await assert.rejects(createTestUser(wrongClient, 'speaking', tagged), /different Supabase client/);
  assert.deepEqual(wrongClient.calls, []);
});

test('cleanup enumerates pages and selects only fixtures with both this run address and server metadata', async () => {
  const address = (run, attempt, unique) => `e2e-fixture-${run}-${attempt}-1795780000000-${unique}@example.test`;
  const metadata = (run, attempt) => ({ arena_e2e_fixture: true, arena_e2e_run_id: run, arena_e2e_run_attempt: attempt });
  const unrelated = Array.from({ length: 1000 }, (_, index) => ({ id: `other-${index}`, email: `learner-${index}@example.test` }));
  const admin = fakeAdmin({ pages: [unrelated, [
    { id: 'seed', email: 'e2e-seed-run-456-1@example.invalid' },
    { id: 'fixture', email: address('seed-run-456', 1, '12345678'), app_metadata: metadata('seed-run-456', '1') },
    { id: 'wrong-metadata', email: address('seed-run-456', 1, '12345679'), app_metadata: metadata('other-run', '1') },
    { id: 'wrong-email', email: address('other-run', 1, '12345680'), app_metadata: metadata('seed-run-456', '1') },
    { id: 'untagged', email: address('seed-run-456', 1, '12345681') },
  ]] });
  const cleaned = [];
  await cleanupE2ESupabase({ admin, env: env(), cleanupUser: async (_admin, id, options) => cleaned.push([id, options]) });
  assert.deepEqual(admin.calls.filter(([name]) => name === 'listUsers'), [['listUsers', 1], ['listUsers', 2]]);
  assert.deepEqual(cleaned, [['seed', { strict: true }], ['fixture', { strict: true }]]);
  assert.deepEqual(admin.calls.filter(([name]) => name === 'delete'), [
    ['delete', 'week_speaking_deletion_locks', 'user_id', 'seed'],
    ['delete', 'week_speaking_deletion_locks', 'user_id', 'fixture'],
  ]);
});

test('an unexpected barrier cleanup failure leaves the fixture discoverable', async () => {
  const admin = fakeAdmin();
  admin.from = () => ({ delete: () => ({ eq: async () => ({ error: { code: 'XX001', message: 'database unavailable' } }) }) });
  let cleaned = false;
  await assert.rejects(cleanupE2ESupabase({ admin, env: env(), cleanupUser: async () => { cleaned = true; } }), /database unavailable/);
  assert.equal(cleaned, false);
  assert.equal(admin.calls.some(([name]) => name === 'deleteUser'), false);
});

test('cleanup tolerates a deletion-lock table missing after an incomplete schema rebuild', async () => {
  const admin = fakeAdmin();
  admin.from = () => ({ delete: () => ({ eq: async () => ({ error: { code: 'PGRST205', message: 'table missing' } }) }) });
  const cleaned = [];
  await cleanupE2ESupabase({ admin, env: env(), cleanupUser: async (_admin, id) => cleaned.push(id) });
  assert.deepEqual(cleaned, ['current-run-user']);
});

test('strict fixture cleanup retains auth if private Storage cleanup fails', async () => {
  const admin = fakeAdmin();
  admin.storage = { from: () => ({ list: async () => ({ data: null, error: new Error('storage offline') }) }) };
  admin.from = () => ({ delete: () => ({ eq: async () => ({ error: null }) }) });
  await assert.rejects(deleteTestUser(admin, 'fixture', { strict: true }), /storage offline/);
  assert.equal(admin.calls.some(([name]) => name === 'deleteUser'), false);
});

test('cleanup fails before listing users when the client does not match the isolated target', async () => {
  const admin = fakeAdmin();
  admin.supabaseUrl = `https://${LIVE_PROJECT_REF}.supabase.co`;
  await assert.rejects(cleanupE2ESupabase({ admin, env: env() }), /different Supabase client/);
  assert.deepEqual(admin.calls, []);
});

test('does not touch Supabase when the project ref is not the dedicated E2E ref', async () => {
  const admin = fakeAdmin();
  const unsafe = env();
  unsafe.E2E_SUPABASE_PROJECT_REF = LIVE_PROJECT_REF;
  await assert.rejects(seedE2ESupabase({ admin, env: unsafe }), /Refusing E2E API access: only local-e2e is allowed/);
  assert.deepEqual(admin.calls, []);
});
