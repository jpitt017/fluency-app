import assert from 'node:assert/strict';
import * as adultConfirmation from '../../lib/auth/adult-confirmation.mjs';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as epoch from '../../lib/b1b2/deletion-epoch.mjs';
import * as transcriptionBackup from '../../lib/b1b2/transcription-backup.mjs';
import { weekSpeakingTakeRecording } from '../../lib/b1b2/week-speaking-recordings.mjs';
import * as speakingPart3 from '../../lib/b1b2/speaking-part3.mjs';
import * as teacherPart3 from '../../lib/b1b2/teacher-part3.mjs';
import * as ttsConfig from '../../lib/b1b2/improved-tts-config.mjs';

const STAFF = '11111111-1111-4111-8111-111111111111';
const LEARNER = '22222222-2222-4222-8222-222222222222';
const GENERATION = '33333333-3333-4333-8333-333333333333';

function loadTs(file, modules) {
  const compiled = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  runInNewContext(compiled, { exports, console: { error() {} }, require(name) {
    if (!(name in modules)) throw new Error(`Unexpected module ${name}`);
    return modules[name];
  } });
  return exports;
}

function rosterFixture(generationResult, takes = [], { recentSpeaking, tables = {} } = {}) {
  const events = [];
  const query = (table) => {
    const result = table === 'profiles' ? { data: { role: 'teacher' }, error: null }
      : { data: tables[table] ?? (table === 'week_speaking_takes' ? takes : []), error: null };
    const builder = {
      select: () => builder, eq: () => builder, order: () => builder,
      limit: () => builder, in: () => builder,
      // The roster also counts due and finished cards, which filter on dates.
      lte: () => builder, gte: () => builder, lt: () => builder, gt: () => builder,
      is: () => builder, not: () => builder,
      maybeSingle: async () => result,
      then: (resolve, reject) => Promise.resolve(result).then(resolve, reject),
    };
    return builder;
  };
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: STAFF } } }) },
    from: (table) => { events.push(`from:${table}`); return query(table); },
    rpc(name) {
      events.push(`rpc:${name}`);
      if (name === 'teacher_get_data_deletion_generations') return generationResult;
      if (name === 'teacher_get_roster') return Promise.resolve({ data: [{ user_id: LEARNER, ...(recentSpeaking ? { recent_speaking: recentSpeaking } : {}) }], error: null });
      if (name === 'teacher_get_extra_practice') return Promise.resolve({ data: null, error: { code: 'PGRST202' } });
      throw new Error(`Unexpected RPC ${name}`);
    },
  };
  const { loadTeacherRoster } = loadTs('lib/b1b2/data.ts', {
    '@/utils/supabase/server': { createServerSupabase: async () => client },
    '@/utils/supabase/admin': { createAdminSupabase: () => null },
    // Task 47: the header reads the 18+ confirmation from auth metadata.
    '@/lib/auth/adult-confirmation.mjs': { isAdultConfirmed: () => true },
    // The header reads the level test result; the roster does not.
    '@/lib/curriculum/placement-progress.mjs': { savedLevelTestResult: () => null },
    // The roster reads no learner's words.
    '@/lib/curriculum/extra-words.mjs': {
      loadExtraReviewCards() { throw new Error('Unexpected extra words in teacher roster'); },
      countExtraCardsDue() { throw new Error('Unexpected extra words in teacher roster'); },
    },
    './feedback-schema': { ERROR_CATEGORY_LABELS: {} },
    './week-speaking-recordings.mjs': { weekSpeakingAttemptRecordings: () => [], weekSpeakingTakeRecording, deletedWeekRecordings: async () => new Set() },
    './improved-tts-config.mjs': ttsConfig,
    './transcription-backup.mjs': transcriptionBackup,
    './teacher-part3.mjs': teacherPart3,
    './speaking-part3.mjs': speakingPart3,
    './review-queue.mjs': { orderQueue() {}, planQueue() {} },
    './diff': { normalizeSentenceForCompare: (text) => String(text ?? '').trim().toLowerCase() },
    // The roster asks whether 0070's columns exist. This fixture is the schema
    // without them, which is exactly the overlap case it is testing.
    './schema-compat.mjs': { reviewSchemaSupports0070: async () => false },
    // The roster does not use the participle security label, but data.ts
    // imports it for the learner dashboard. Fail if it is ever called here.
    '@/lib/curriculum/participle-practice.mjs': {
      participleSecurityLabel() { throw new Error('Unexpected participle label in teacher roster'); },
    },
    // The roster does not use review-card enrichment, but data.ts imports it.
    // Fail if this unrelated dependency is ever called in this fixture.
    '@/lib/curriculum/review-enrichment': {
      enrichErrorReviewCard() { throw new Error('Unexpected review enrichment in teacher roster'); },
      enrichVocabReviewCard() { throw new Error('Unexpected review enrichment in teacher roster'); },
    },
  });
  return { loadTeacherRoster, events };
}

test('staff pins each target generation before reading the roster, and 0080 remains usable', async () => {
  let release;
  const pending = new Promise((resolve) => { release = resolve; });
  const fixture = rosterFixture(pending);
  const loading = fixture.loadTeacherRoster();
  await new Promise((resolve) => setImmediate(resolve));
  assert.ok(fixture.events.includes('rpc:teacher_get_data_deletion_generations'));
  assert.equal(fixture.events.includes('rpc:teacher_get_roster'), false, 'roster must wait for its generation snapshot');
  release({ data: { [LEARNER]: GENERATION }, error: null });
  const result = await loading;
  assert.equal(result.learners[0].deletion_generation, GENERATION);
  assert.ok(fixture.events.indexOf('rpc:teacher_get_data_deletion_generations') < fixture.events.indexOf('rpc:teacher_get_roster'));

  const old = rosterFixture(Promise.resolve({ data: null, error: { code: 'PGRST202', message: 'not installed' } }));
  const legacy = await old.loadTeacherRoster();
  assert.equal(legacy.authorized, true);
  assert.equal(legacy.learners[0].deletion_generation, null);
  assert.match(readFileSync('components/b1b2/TeacherConsoleClient.tsx', 'utf8'), /deletionGeneration: selected\?\.deletion_generation/);
});

test('a recording we did not hear is never a try on the teacher page', async () => {
  const attempt = '44444444-4444-4444-8444-444444444444';
  const take = (digit, extra) => {
    const id = `${digit.repeat(8)}-5555-4555-8555-555555555555`;
    return { id, user_id: LEARNER, week_number: 1, attempt_id: attempt, kind: 'retry', sequence: 1, transcript: null, feedback: null,
      recording_path: `${LEARNER}/week-speaking/1/${attempt}/recording-${id}.webm`, created_at: '2026-12-24T10:00:00Z', ...extra };
  };
  const heard = take('a', { status: 'checked', transcript: 'I moved to a new city.', feedback: { summary: 'Good.' } });
  const unheard = take('b', { status: 'abandoned', feedback: { notHeard: true } });
  // Left behind after a failed check: a real try, so the teacher can still play it.
  const leftBehind = take('c', { status: 'abandoned', sequence: 2 });
  const { loadTeacherRoster } = rosterFixture(Promise.resolve({ data: {}, error: null }), [leftBehind, heard, unheard]);
  const [learner] = (await loadTeacherRoster()).learners;
  assert.deepEqual(Array.from(learner.weekly_recordings, (item) => [item.id, item.label]),
    [[heard.id, 'Week 1 · Try 1'], [leftBehind.id, 'Week 1 · Try 2']]);
  assert.deepEqual(Array.from(learner.weekly_takes, (item) => item.id), [heard.id]);

  // Only an unheard recording: the page says there are none, with no empty feedback.
  const only = rosterFixture(Promise.resolve({ data: {}, error: null }), [unheard]);
  const [alone] = (await only.loadTeacherRoster()).learners;
  assert.equal(alone.weekly_recordings?.length ?? 0, 0);
  assert.equal(alone.weekly_takes?.length ?? 0, 0);
});

test('a Part 3 submission shows its week and a player for each turn, with no Storage key', async () => {
  const turn = (digit, index, extra = {}) => {
    const id = `${digit.repeat(8)}-6666-4666-8666-666666666666`;
    return { id, user_id: LEARNER, week_number: 12, turn_index: index, status: 'ready',
      recording_path: `${LEARNER}/part3/12/${id}.webm`, created_at: '2026-12-24T10:00:00Z', ...extra };
  };
  const [one, two, later] = [turn('a', 1), turn('b', 2), turn('c', 3)];
  const recentSpeaking = [{ id: 'p3', task_title: null }, { id: 'talk', task_title: null }];
  const speaking_attempts = [
    { id: 'p3', user_id: LEARNER, week_number: 12, audio_path: two.recording_path, feedback: { partType: 'discuss_and_decide' } },
    { id: 'talk', user_id: LEARNER, week_number: 9, audio_path: null, feedback: { partType: 'long_turn' } },
  ];
  const { loadTeacherRoster } = rosterFixture(Promise.resolve({ data: {}, error: null }), [],
    { recentSpeaking, tables: { speaking_attempts, speaking_part3_turns: [later, two, one] } });
  const [learner] = (await loadTeacherRoster()).learners;
  const [part3, talk] = JSON.parse(JSON.stringify(learner.recent_speaking));
  assert.deepEqual([part3.week_number, part3.part3, talk.week_number, talk.part3], [12, true, 9, false]);
  assert.deepEqual(part3.recordings.map((item) => [item.label, item.href]), [
    ['Week 12 · Discussion turn 1', `/api/speaking/part3/recording/${one.id}`],
    ['Week 12 · Discussion turn 2', `/api/speaking/part3/recording/${two.id}`],
  ]);
  assert.deepEqual(talk.recordings, []);
  assert.doesNotMatch(JSON.stringify(learner), /\.webm|token=/);

  const { part3AttemptRecordings, teacherPart3Recordings } = teacherPart3;
  const recordings = await teacherPart3Recordings({}, [one, two, { ...later, status: 'failed' }]);
  assert.equal(recordings.size, 2);
  // No saved recording, or another learner's key: no player, never a guess.
  assert.deepEqual(part3AttemptRecordings({ ...speaking_attempts[0], audio_path: null }, [one, two], recordings), []);
  assert.deepEqual(part3AttemptRecordings({ ...speaking_attempts[0], user_id: STAFF }, [one, two], recordings), []);
  // Audio over 12 months old whose file is gone says so.
  const old = { ...one, created_at: '2020-01-01T00:00:00Z' };
  const storage = { from: () => ({ createSignedUrls: async (paths) => ({ data: paths.map((path) => ({ path, error: 'Object not found', signedUrl: null })), error: null }) }) };
  assert.equal((await teacherPart3Recordings({ storage }, [old])).get(old.id).deleted, true);
});

function pilotRoute(rpcError = null, signedIn = true, { role = 'teacher', admin = true, confirmError = null } = {}) {
  const calls = [];
  const confirmations = [];
  const client = {
    auth: { getUser: async () => ({ data: { user: signedIn ? { id: STAFF } : null } }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { role } }) }) }) }),
    rpc(name, args) {
      const call = { name, args, headers: {} };
      calls.push(call);
      const query = {
        setHeader(key, value) { call.headers[key] = value; return query; },
        then(resolve, reject) { return Promise.resolve({ error: rpcError }).then(resolve, reject); },
      };
      return query;
    },
  };
  const { POST } = loadTs('src/app/api/teacher/pilot/route.ts', {
    'next/server': { NextResponse: { json: (body, options = {}) => ({ body, status: options.status ?? 200 }) } },
    '@/utils/supabase/server': { createServerSupabase: async () => client },
    '@/lib/b1b2/deletion-epoch.mjs': epoch,
    '@/lib/auth/adult-confirmation.mjs': adultConfirmation,
    '@/utils/supabase/admin': {
      createAdminSupabase: () => admin ? { auth: { admin: {
        updateUserById: async (id, attributes) => { confirmations.push({ id, ...attributes, rpcCalls: calls.length }); return { error: confirmError }; },
      } } } : null,
    },
  });
  return { POST, calls, confirmations };
}
const request = (body) => ({ json: async () => body });

test('teacher pilot route sends the target generation and accepts old-schema clients', async () => {
  const f = pilotRoute();
  assert.equal((await f.POST(request({ userId: LEARNER, enabled: true, adultConfirmed: true, deletionGeneration: GENERATION }))).status, 200);
  assert.equal(f.calls[0].name, 'teacher_set_pilot');
  assert.equal(f.calls[0].args.p_user_id, LEARNER);
  assert.equal(f.calls[0].headers[epoch.DELETION_TARGET_EPOCH_HEADER], GENERATION);
  assert.equal((await f.POST(request({ userId: LEARNER, enabled: false }))).status, 200);
  assert.equal(Object.keys(f.calls[1].headers).length, 0);
  assert.equal((await f.POST(request({ userId: LEARNER, enabled: true, deletionGeneration: 'bad' }))).status, 400);
  assert.equal(f.calls.length, 2, 'invalid generation must never reach the RPC');
  assert.equal((await pilotRoute(null, false).POST(request({ userId: LEARNER, enabled: true, adultConfirmed: true }))).status, 401);
});

test('Task 49 · 7.3: pilot access needs the teacher’s 18+ tick, saved with who and when', async () => {
  const f = pilotRoute();
  const refused = await f.POST(request({ userId: LEARNER, enabled: true }));
  assert.equal(refused.status, 400);
  assert.match(refused.body.error, /18 or over/);
  assert.equal(f.calls.length + f.confirmations.length, 0, 'nothing is written without the tick');
  assert.equal((await f.POST(request({ userId: LEARNER, enabled: true, adultConfirmed: true }))).status, 200);
  const [saved] = f.confirmations;
  assert.equal(saved.id, LEARNER);
  assert.equal(saved.app_metadata.adult_confirmed_by, STAFF);
  assert.equal(adultConfirmation.isAdultConfirmed(saved.app_metadata), true);
  assert.equal(saved.rpcCalls, 0, 'the record is saved before the access is given');
  // Removing access needs no tick, and never touches the confirmation.
  assert.equal((await f.POST(request({ userId: LEARNER, enabled: false }))).status, 200);
  assert.equal(f.confirmations.length, 1);
  for (const [options, status] of [[{ role: 'learner' }, 403], [{ admin: false }, 503], [{ confirmError: { message: 'x' } }, 502]]) {
    const failing = pilotRoute(null, true, options);
    assert.equal((await failing.POST(request({ userId: LEARNER, enabled: true, adultConfirmed: true }))).status, status);
    assert.equal(failing.calls.length, 0, 'no access without a saved confirmation');
  }
  assert.match(readFileSync('components/b1b2/TeacherConsoleClient.tsx', 'utf8'), /disabled=\{savingKey !== null \|\| \(!selected\.pilot && adultTickFor !== selected\.user_id\)\}/);
});

test('stale staff work reports a refresh conflict without silently retrying', async () => {
  const f = pilotRoute({ code: 'P0001', message: 'stale' });
  const result = await f.POST(request({ userId: LEARNER, enabled: true, adultConfirmed: true, deletionGeneration: GENERATION }));
  assert.equal(result.status, 409);
  assert.match(result.body.error, /Refresh the roster/);
  assert.equal(f.calls.length, 1);
  assert.equal((await pilotRoute({ code: '42501' }).POST(request({ userId: LEARNER, enabled: true, adultConfirmed: true }))).status, 403);
});
