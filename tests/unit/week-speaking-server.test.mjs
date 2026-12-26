import { weekAccessFor } from '../helpers/week-access.mjs';
import * as recordingRetention from '../../lib/b1b2/recording-retention.mjs';
import { groqClientModules } from '../helpers/groq-client-modules.mjs';
import * as learnerMessages from '../../lib/curriculum/learner-messages.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { randomUUID } from 'node:crypto';
import ts from 'typescript';
import { validSupportNotes } from '../../lib/curriculum/speaking-support.mjs';
import { parseWeekSpeakingTakePath } from '../../lib/b1b2/week-speaking-recordings.mjs';
import * as modelMarks from '../../lib/b1b2/model-marks.mjs';
import * as weekSpeakingChecks from '../../lib/b1b2/week-speaking-checks.mjs';
import * as speakingFeedbackAll from '../../lib/b1b2/speaking-feedback.mjs';
import { hasExplicitUploadGeneration, readDeletionGeneration, requireCurrentDeletionGeneration } from '../../lib/b1b2/deletion-generation.mjs';
import * as deletedElsewhere from '../../lib/b1b2/data-deleted-elsewhere.mjs';
import { freshRecordingKeyId } from '../../lib/b1b2/recording-key.mjs';
import * as savedRecording from '../../lib/b1b2/saved-recording.mjs';
import { legacyRecordingKeyFixture } from '../helpers/legacy-recording-key-fixture.mjs';
import * as verbatimTranscription from '../../lib/b1b2/verbatim-transcription.mjs';
import * as learnerTranscription from '../../lib/b1b2/learner-transcription.mjs';
import * as talkLength from '../../lib/b1b2/talk-length.mjs';
import * as speakingCorrections from '../../lib/b1b2/speaking-corrections.mjs';
import * as pronunciationFlags from '../../lib/b1b2/pronunciation-flags.mjs';
import * as pronunciationSupport from '../../lib/curriculum/pronunciation-support.mjs';

const details = JSON.parse(readFileSync('supabase-b1-b2/content/curriculum/weeks-01-04-details.json'));
const support = JSON.parse(readFileSync('supabase-b1-b2/content/curriculum/speaking-support-weeks-01-04.json')).weeks[0];
const USER = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const ATTEMPT = '33333333-3333-4333-8333-333333333333';

function load(path, modules) {
  const source = readFileSync(path, 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  const exports = {};
  runInNewContext(compiled, {
    exports, require: (name) => { if (name === '@/lib/curriculum/learner-messages.mjs') return learnerMessages; if (!(name in modules)) throw new Error(`Unexpected dependency ${name}`); return modules[name]; },
    process: { env: { GROQ_API_KEY: 'fake-key' } }, crypto: { randomUUID }, File, Blob, Date,
    console: { error() {} },
  });
  return exports.POST;
}

/** Exercise real route handlers with an isolated in-memory provider/storage/RPC. */
function fixture(options = {}) {
  const takes = new Map(); const checks = new Map(); const objects = new Map();
  const legacyAllocator = legacyRecordingKeyFixture();
  legacyAllocator.state.insertError = Boolean(options.legacyKeyError);
  const events = []; let allocated = 0;
  const metadata = new Map();
  // The rows the server corrects itself after a check, beside the takes.
  const checkRows = []; const flow = { user_id: USER, week_number: 1, first_versions: 0, retry_count: 0, checks_used: options.checksUsed ?? 0,
    active_check_id: null, active_since: null };
  const tables = { week_speaking_attempts: () => options.attempts ?? [], week_speaking_checks: () => checkRows, week_speaking_flows: () => [flow], week_speaking_takes: () => [...takes.values()] };
  /** An update with filters, as PostgREST does it: only matching rows change, and only they come back. */
  const updateRows = (table, values) => {
    const filters = {};
    const run = () => {
      if (options.updateError === table) return { data: null, error: { message: 'update failed' } };
      if (options.moveCounterOnce && table === 'week_speaking_flows') { options.moveCounterOnce = false; flow.retry_count += 1; }
      const rows = tables[table]().filter((row) => Object.entries(filters).every(([key, value]) => row[key] === value));
      events.push(['update', table, values, rows.length]);
      for (const row of rows) Object.assign(row, values);
      return { data: rows, error: null };
    };
    const query = { eq(key, value) { filters[key] = value; return query; }, select: async () => run(), then: (ok, no) => Promise.resolve(run()).then(ok, no) };
    return query;
  };
  const auth = { auth: { getUser: async () => ({ data: { user: options.user === null ? null : { id: USER } }, error: null }) } };
  const admin = {
    async rpc(name, args) {
      events.push(name);
      if (name === 'allocate_recording_key') {
        if (options.keyError) return { data: null, error: { message: 'allocator offline' } };
        return { data: `f0000000-0000-8000-8000-${String(++allocated).padStart(12, '0')}`, error: null };
      }
      if (name === 'reserve_week_speaking_take') {
        if (flow.checks_used >= 5) return { data: null, error: { message: 'conflict' } };
        const path = `${args.p_user_id}/week-speaking/${args.p_week_number}/${ATTEMPT}/recording-${args.p_take_id}.${args.p_extension}`;
        takes.set(args.p_take_id, { id: args.p_take_id, user_id: args.p_user_id, week_number: args.p_week_number,
          kind: args.p_kind, source_take_id: args.p_source_take_id, selected_phrases: args.p_phrases, path, recording_path: path, sequence: 1, status: 'uploading' });
        return { data: { path, attemptId: ATTEMPT, sequence: 1 }, error: null };
      }
      if (name === 'finish_week_speaking_upload') {
        const row = takes.get(args.p_take_id); if (!row || row.status !== 'uploading') return { data: false, error: null };
        if (args.p_success && options.finaliseFalse) { row.status = 'upload_failed'; return { data: false, error: null }; }
        if (args.p_success && options.finaliseAmbiguous) { row.status = 'ready'; return { data: null, error: { message: 'lost acknowledgement' } }; }
        if (args.p_success && options.finaliseThrows) throw new Error('lost connection');
        if (!args.p_success && options.closeAmbiguous) return { data: null, error: { message: 'lost acknowledgement' } };
        if (args.p_success && row.kind !== 'structure') flow[row.kind === 'first' ? 'first_versions' : 'retry_count'] += 1;
        row.status = args.p_success ? 'ready' : 'upload_failed'; return { data: true, error: null };
      }
      if (name === 'reserve_week_speaking_check') {
        const row = takes.get(args.p_take_id);
        if (!row || row.user_id !== args.p_user_id || row.status !== 'ready' || flow.checks_used >= 5) return { data: null, error: { message: 'conflict' } };
        row.status = 'checking'; flow.checks_used++; flow.active_check_id = args.p_check_id; flow.active_since = new Date().toISOString(); checks.set(args.p_check_id, row);
        checkRows.push({ id: args.p_check_id, take_id: row.id, user_id: row.user_id, week_number: row.week_number, status: 'reserved' });
        return { data: { path: row.path, kind: row.kind, week: row.week_number, attemptId: ATTEMPT, sourceTakeId: row.source_take_id }, error: null };
      }
      if (name === 'finish_week_speaking_check') {
        const row = checks.get(args.p_check_id); if (!row) return { data: false, error: null };
        if (args.p_status === 'cancelled') flow.checks_used--;
        flow.active_check_id = null; flow.active_since = null;
        checkRows.find((item) => item.id === args.p_check_id).status = args.p_status;
        row.status = args.p_status === 'succeeded' ? 'checked' : 'ready';
        if (args.p_status === 'succeeded') { row.feedback = args.p_feedback; row.transcript = args.p_transcript; }
        checks.delete(args.p_check_id); return { data: true, error: null };
      }
      throw new Error(`Unexpected RPC ${name}`);
    },
    storage: { from(bucket) {
      assert.equal(bucket, 'speaking-recordings');
      return {
        async upload(path, file, opts) {
          events.push(['upload', path, opts]);
          if (options.conflictError) { objects.set(path, 'pre-existing recording'); return { error: options.conflictError }; }
          objects.set(path, file); metadata.set(path, opts.metadata);
          if (options.uploadError) return { error: { message: 'lost acknowledgement' } };
          return { error: null };
        },
        async remove(paths) { events.push(['remove', ...paths]); for (const path of paths) objects.delete(path); return { error: null }; },
        // Like the real library, info() gives camelCase names back.
        async info(path) { events.push('info'); return objects.has(path) ? { data: { metadata: Object.fromEntries(Object.entries(metadata.get(path) ?? {}).map(([key, value]) => [key.replace(/[-_][a-z]/gi, (part) => part[1].toUpperCase()), value])) }, error: null } : { data: null, error: { message: 'missing' } }; },
        async download(path) { events.push('download'); return { data: objects.get(path) ?? null, error: objects.has(path) ? null : { message: 'missing' } }; },
      };
    } },
    from(table) {
      if (table === 'ai_request_logs') return legacyAllocator.table;
      if (table === 'profiles') return { select: () => ({ eq: () => ({ maybeSingle: async () => options.oldSchema
        ? { data: null, error: { code: '42703' } }
        : { data: { data_deletion_generation: '44444444-4444-4444-8444-444444444444' }, error: null } }) }) };
      if (table === 'data_deletion_safety_config') return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { enforce_legacy_fence: Boolean(options.fence) }, error: null }) }) }) };
      if (['week_speaking_checks', 'week_speaking_flows', 'week_speaking_attempts'].includes(table)) {
        const filters = {};
        const rows = () => tables[table]().filter((row) => Object.entries(filters).every(([key, value]) => row[key] === value));
        const query = { select() { return query; }, eq(key, value) { filters[key] = value; return query; },
          update: (values) => updateRows(table, values),
          then: (ok, no) => Promise.resolve(options.checkHistoryError ? { data: null, error: { message: 'offline' } } : { data: rows(), error: null }).then(ok, no),
          maybeSingle: async () => ({ data: rows()[0] ? { ...rows()[0] } : null, error: null }) };
        return query;
      }
      assert.equal(table, 'week_speaking_takes');
      const filters = {}; let statuses = null;
      const matches = (row) => Object.entries(filters).every(([key, value]) => row[key] === value) && (!statuses || statuses.includes(row.status));
      const query = { update: (values) => updateRows(table, values), select() { return query; }, eq(key, value) { filters[key] = value; return query; },
        in(key, values) { assert.equal(key, 'status'); statuses = values; return query; }, order() { return query; },
        async limit(count) { return { data: [...takes.values()].filter(matches).reverse().slice(0, count), error: null }; },
        async maybeSingle() { const row = takes.get(filters.id); return { data: row && Object.entries(filters).every(([key, value]) => row[key] === value) ? row : null, error: null }; } };
      return query;
    },
  };
  class FakeGroq {
    audio = { transcriptions: { create: async (params) => {
      events.push(['whisper', params.response_format, params.timestamp_granularities]);
      if (options.providerError) throw options.providerError === true ? new Error('private provider detail') : options.providerError;
      return { text: options.transcript ?? 'I moved to a new city, which was exciting.', duration: options.duration ?? 12,
        segments: [{ start: 0, end: 2 }, { start: 3.5, end: 7 }] };
    } } };
  }
  const modules = {
    'next/server': { NextResponse: { json: (body, init = {}) => ({ body, status: init.status ?? 200, headers: init.headers ?? {} }) } },
    ...groqClientModules(FakeGroq),
    '../../../../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json': details,
    '@/utils/supabase/server': { createServerSupabase: async () => auth },
    '@/utils/supabase/admin': { createAdminSupabase: () => admin },
    '@/lib/b1b2/deletion-generation.mjs': { hasExplicitUploadGeneration, readDeletionGeneration, requireCurrentDeletionGeneration },
    '@/lib/b1b2/data-deleted-elsewhere.mjs': deletedElsewhere,
    '@/lib/b1b2/recording-key.mjs': { freshRecordingKeyId },
    '@/lib/b1b2/saved-recording.mjs': savedRecording,
    '@/lib/curriculum/speaking-support.mjs': { validSupportNotes },
    '@/lib/curriculum/week-speaking-support': { speakingSupportConfig: (week) => week === 1 ? support : null },
    '@/lib/b1b2/recording-retention.mjs': recordingRetention,
    '@/lib/b1b2/model-marks.mjs': modelMarks,
    '@/lib/b1b2/week-speaking-checks.mjs': weekSpeakingChecks,
    '@/lib/b1b2/week-speaking-recordings.mjs': { parseWeekSpeakingTakePath },
    '@/lib/curriculum/week-access': weekAccessFor(options.currentWeek ?? 1),
    '@/lib/b1b2/ai-guard': { enforceAiUsage: async (_client, endpoint, units) => {
      events.push(['guard', endpoint, units]);
      return options.denyQuota ? { allowed: false, response: { status: 429, body: { error: 'Daily limit' } } } : { allowed: true, userId: USER, headers: { 'X-AI-Units-Charged': String(units) } };
    } },
    '@/lib/b1b2/speaking-evaluation': { evaluateSpeakingTranscript: async (params) => {
      if (options.evaluationError) throw options.evaluationError;
      events.push(['evaluate', params.weekNumber, params.cueLabels]);
      return {
        validated: {
          feedback: 'Good ideas.',
          improvedResponse: 'I moved to a new city, which was exciting.',
          highlights: [{ text: "Since then, I've", label: 'Present perfect', explanation: 'Links past to now.' }],
          showExampleFirst: false,
          examplePromptMessage: null,
          areas: {
            grammar_and_vocabulary: { mark: 4, strength: 'Clear past verbs.', improvement: 'Add a time linker.' },
            discourse_management: { mark: 4, strength: 'Clear order.', improvement: 'Connect ideas.' },
            pronunciation: null,
            interactive_communication: null,
          },
          corrections: [],
          tips: [],
          errorPatterns: [],
          strengths: ['Clear past verbs.'],
          improvements: ['Add a time linker.'],
        },
        structure: { original: 'I moved to a new city, which was exciting.', upgraded: 'Although I was nervous, I moved.', explanation: 'Use although for a contrast.', structure: 'although' },
        cuePoints: [{ label: 'The change', quote: 'I moved' }],
        cacheHit: false,
        marked: !options.noMarks,
        promptTokens: 1,
        completionTokens: 2,
      };
    } },
    '@/lib/b1b2/speaking-feedback.mjs': speakingFeedbackAll,
    '@/lib/b1b2/prompt-guard': { sanitizeLearnerText: (value, max) => ({ text: String(value ?? '').trim().slice(0, max) }) },
    '@/lib/b1b2/provider-failure-response': { providerFailureResponse: async () => ({ status: 503, errorMessage: 'redacted', response: { status: 503, body: { error: 'Please try again.' } } }) },
    '@/lib/b1b2/observability': { logAiRequest: async () => {}, logTranscriptionBackup: async () => {} },
    '@/lib/curriculum/learner-week': { loadLearnerWeek: async () => ({ speakingPrompt: 'Tell me about a change.' }) },
    '@/lib/b1b2/verbatim-transcription.mjs': verbatimTranscription,
    '@/lib/b1b2/learner-transcription.mjs': learnerTranscription,
    '@/lib/b1b2/talk-length.mjs': talkLength,
    '@/lib/b1b2/speaking-corrections.mjs': speakingCorrections,
    '@/lib/b1b2/pronunciation-flags.mjs': pronunciationFlags,
    '@/lib/curriculum/pronunciation-support.mjs': pronunciationSupport,
    '@/lib/curriculum/learner-grammar': { learnerGrammar: () => null },
    '@/lib/curriculum/syllabus': { getWeek: () => undefined },
  };
  return { takes, objects, events, checkRows, flow, options, checksUsed: () => flow.checks_used,
    capture: load('src/app/api/week/speaking/capture/route.ts', modules),
    check: load('src/app/api/week/speaking/check/route.ts', modules),
  };
}
function captureRequest(kind = 'first', extras = {}) {
  const values = new Map([
    ['audio', new File(['not real audio'], 'audio.webm', { type: 'audio/webm' })], ['weekNumber', '1'], ['kind', kind],
    ['notes', JSON.stringify(kind === 'first' ? support.planNotes.map((label) => ({ label, note: '' })) : [])],
    ['phrases', JSON.stringify(extras.phrases || [])], ['sourceTakeId', extras.sourceTakeId || ''],
    ['saveKey', extras.saveKey ?? null], ['again', extras.again ? '1' : null],
  ]);
  return { headers: extras.headers ?? new Headers({ 'x-fluency-data-owner': USER,
    'x-fluency-data-generation': '44444444-4444-4444-8444-444444444444', 'x-fluency-upload-epoch-explicit': '1' }),
  formData: async () => ({ get: (key) => values.get(key) ?? null }) };
}
const checkRequest = (takeId) => ({ json: async () => ({ takeId }) });

test('first capture reserves an immutable private key, saves it, and spends no AI units', async () => {
  const f = fixture(); const response = await f.capture(captureRequest());
  assert.equal(response.status, 200);
  assert.equal(f.events[0], 'allocate_recording_key');
  assert.equal(f.events[1], 'reserve_week_speaking_take');
  assert.equal(f.events.at(-1), 'finish_week_speaking_upload');
  assert.equal(f.events.some((item) => Array.isArray(item) && item[0] === 'guard'), false);
  const row = f.takes.get(response.body.takeId);
  assert.equal(row.status, 'ready');
  assert.equal(parseWeekSpeakingTakePath(row.path).userId, USER);
  const options = f.events.find((item) => Array.isArray(item) && item[0] === 'upload')[2];
  assert.equal(options.upsert, false);
  assert.equal(options.metadata.data_deletion_generation, '44444444-4444-4444-8444-444444444444');
  assert.equal(options.metadata.data_deletion_client, 'v1');
  assert.equal(JSON.stringify(response.body).includes('week-speaking/'), false);
});

test('trying to save again finds a recording whose first answer was lost, and saves it only once', async () => {
  const f = fixture();
  const saveKey = randomUUID();
  const first = await f.capture(captureRequest('first', { saveKey }));
  const again = await f.capture(captureRequest('first', { saveKey, again: true }));
  assert.equal(again.status, 200);
  assert.equal(again.body.takeId, first.body.takeId);
  assert.equal(f.takes.size, 1);
  assert.equal(f.events.filter((item) => Array.isArray(item) && item[0] === 'upload').length, 1);
});

test('trying again after a failed upload saves the recording, and another recording is never taken for it', async () => {
  const f = fixture();
  await f.capture(captureRequest('first', { saveKey: randomUUID() }));
  const other = await f.capture(captureRequest('first', { saveKey: randomUUID(), again: true }));
  assert.equal(other.status, 200);
  assert.equal(f.takes.size, 2);
  const failing = fixture({ uploadError: true });
  const saveKey = randomUUID();
  assert.equal((await failing.capture(captureRequest('first', { saveKey }))).status, 503);
  assert.equal((await failing.capture(captureRequest('first', { saveKey, again: true }))).status, 503);
  assert.equal(failing.takes.size, 2, 'an upload_failed row is not a saved recording');
});

test('separate captures use fresh, non-overwriting recording keys', async () => {
  const f = fixture();
  const first = await f.capture(captureRequest());
  const second = await f.capture(captureRequest());
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  assert.notEqual(first.body.takeId, second.body.takeId);
  const uploads = f.events.filter((item) => Array.isArray(item) && item[0] === 'upload');
  assert.equal(uploads.length, 2);
  assert.notEqual(uploads[0][1], uploads[1][1]);
  assert.ok(uploads.every((item) => item[2].upsert === false));
});

test('an unavailable 0081 key allocator fails closed before reservation or upload', async () => {
  const f = fixture({ keyError: true });
  assert.equal((await f.capture(captureRequest())).status, 503);
  assert.deepEqual(f.events, ['allocate_recording_key']);
  assert.equal(f.objects.size, 0);
});

test('retrying a failed or uncertain capture generates a different non-overwriting key on both schemas', async () => {
  for (const oldSchema of [false, true]) {
    for (const failure of ['uploadError', 'finaliseAmbiguous']) {
      const options = { oldSchema, [failure]: true };
      const f = fixture(options);
      const first = await f.capture(captureRequest());
      assert.equal(first.status, 503);
      options[failure] = false;
      const second = await f.capture(captureRequest());
      assert.equal(second.status, 200);
      const uploads = f.events.filter((event) => Array.isArray(event) && event[0] === 'upload');
      assert.equal(uploads.length, 2);
      assert.notEqual(uploads[0][1], uploads[1][1]);
      assert.notEqual(parseWeekSpeakingTakePath(uploads[0][1]).takeId, parseWeekSpeakingTakePath(uploads[1][1]).takeId);
      assert.ok(uploads.every((event) => event[2].upsert === false));
      if (failure === 'finaliseAmbiguous') assert.ok(f.objects.has(uploads[0][1]), 'an uncertain first result must not be removed');
    }
  }
});

test('a rejected key collision never removes the pre-existing recording', async () => {
  for (const conflictError of [{ status: 409, statusCode: '409' }, { status: 400, code: 'Duplicate' }]) {
    const f = fixture({ conflictError });
    assert.equal((await f.capture(captureRequest())).status, 503);
    const upload = f.events.find((event) => Array.isArray(event) && event[0] === 'upload');
    assert.equal(upload[2].upsert, false);
    assert.equal(f.objects.get(upload[1]), 'pre-existing recording');
    assert.equal([...f.takes.values()][0].status, 'upload_failed');
    assert.ok(!f.events.some((event) => Array.isArray(event) && event[0] === 'remove'));
  }
});

test('a stale browser is tagged during overlap and rejected after the fence', async () => {
  const staleHeaders = new Headers({ 'x-fluency-data-owner': USER, 'x-fluency-data-generation': '44444444-4444-4444-8444-444444444444' });
  const overlap = fixture();
  assert.equal((await overlap.capture(captureRequest('first', { headers: staleHeaders }))).status, 200);
  const upload = overlap.events.find((event) => Array.isArray(event) && event[0] === 'upload');
  assert.equal(upload[2].metadata.data_deletion_client, 'legacy');
  const fenced = fixture({ fence: true });
  // Unchanged: the deletion-fence contract pins 503 for an old tab here.
  const refused = await fenced.capture(captureRequest('first', { headers: staleHeaders }));
  assert.equal(refused.status, 503);
  assert.equal(refused.body.code, undefined);
  assert.ok(!fenced.events.some((event) => Array.isArray(event) && event[0] === 'upload'));
  assert.ok(!fenced.events.includes('reserve_week_speaking_take'));
  const current = fixture({ fence: true });
  assert.equal((await current.capture(captureRequest())).status, 200);
});

test('a recording pinned to an epoch a deletion on another device replaced is refused before reserving', async () => {
  const f = fixture();
  const response = await f.capture(captureRequest('first', { headers: new Headers({ 'x-fluency-data-owner': USER,
    'x-fluency-data-generation': '33333333-3333-4333-8333-333333333333', 'x-fluency-upload-epoch-explicit': '1' }) }));
  assert.equal(response.status, 409);
  assert.equal(response.body.code, 'data_deleted_elsewhere');
  assert.match(response.body.error, /deleted on another device\. Please reload to start again\./);
  assert.deepEqual(f.events.filter((event) => typeof event === 'string'), [], 'no key, reservation or upload');
  assert.equal(f.takes.size, 0);
});

test('weekly capture remains usable with the old schema and legacy metadata', async () => {
  const f = fixture({ oldSchema: true });
  assert.equal((await f.capture(captureRequest())).status, 200);
  const upload = f.events.find((item) => Array.isArray(item) && item[0] === 'upload');
  assert.match(parseWeekSpeakingTakePath(upload[1]).takeId, /^00000000-0000-8000-8/);
  assert.equal(upload[2].upsert, false);
  assert.equal(upload[2].metadata, undefined);
});

test('an unavailable 0080 identity fails closed before reservation or upload', async () => {
  const f = fixture({ oldSchema: true, legacyKeyError: true });
  assert.equal((await f.capture(captureRequest())).status, 503);
  assert.equal(f.takes.size, 0);
  assert.ok(!f.events.some((event) => Array.isArray(event) && event[0] === 'upload'));
});

test('a checked weekly take requests Whisper word and segment timing and charges one unit after reserving', async () => {
  const f = fixture(); const capture = await f.capture(captureRequest());
  const response = await f.check(checkRequest(capture.body.takeId));
  assert.equal(response.status, 200);
  assert.equal(response.body.weekRecorded, true);
  assert.equal(response.body.fluency.seconds, 12);
  assert.equal(response.body.fluency.pauses, 1);
  assert.equal(response.body.soundTips.length <= 2, true);
  assert.equal(f.checksUsed(), 1);
  assert.ok(f.events.indexOf('reserve_week_speaking_check') < f.events.findIndex((event) => Array.isArray(event) && event[0] === 'guard'));
  // Task 34c · E2: a full audio check is one request, so one unit.
  assert.deepEqual(f.events.find((event) => Array.isArray(event) && event[0] === 'guard'), ['guard', '/api/speaking/evaluate', 1]);
  const whisper = f.events.find((event) => Array.isArray(event) && event[0] === 'whisper');
  // Task 30: the shared verbatim settings ask for word AND segment timing so
  // pronunciation flags can use word-level confidence.
  assert.equal(whisper[1], 'verbose_json'); assert.equal(JSON.stringify(whisper[2]), '["word","segment"]');
  assert.equal(JSON.stringify(response.body).includes('week-speaking/'), false);
  assert.equal(f.takes.get(capture.body.takeId).status, 'checked');
});

test('a quota denial and an AI failure both give the weekly check back, and keep the audio', async () => {
  for (const [options, expected] of [[{ denyQuota: true }, 0], [{ providerError: true }, 0]]) {
    const f = fixture(options); const capture = await f.capture(captureRequest());
    const response = await f.check(checkRequest(capture.body.takeId));
    assert.equal(response.status, options.denyQuota ? 429 : 503);
    assert.equal(f.checksUsed(), expected);
    assert.equal(f.takes.get(capture.body.takeId).status, 'ready');
    assert.equal(f.objects.size, 1);
    assert.doesNotMatch(JSON.stringify(response.body), /private provider detail/);
  }
});

test('say it again checks the saved target, charges one unit, and never asks AI to diagnose a sound', async () => {
  const f = fixture({ transcript: 'Although I was nervous, I moved.' });
  const sourceId = randomUUID();
  f.takes.set(sourceId, { id: sourceId, user_id: USER, status: 'checked', feedback: { structure: { structure: 'although' } } });
  const capture = await f.capture(captureRequest('structure', { sourceTakeId: sourceId }));
  const response = await f.check(checkRequest(capture.body.takeId));
  assert.equal(response.status, 200);
  assert.equal(response.body.used, true);
  assert.equal(response.body.structure, 'although');
  assert.deepEqual(f.events.find((event) => Array.isArray(event) && event[0] === 'guard'), ['guard', '/api/speaking/evaluate', 1]);
  assert.equal(f.events.some((event) => Array.isArray(event) && event[0] === 'evaluate'), false);
});

test('bad phrase selections, failed uploads and foreign checks fail closed', async () => {
  const bad = fixture();
  assert.equal((await bad.capture(captureRequest('retry', { phrases: ['made up'] }))).status, 400);
  assert.equal(bad.events.length, 0);
  const failed = fixture({ uploadError: true });
  assert.equal((await failed.capture(captureRequest())).status, 503);
  assert.equal([...failed.takes.values()][0].status, 'upload_failed');
  const closeIndex = failed.events.lastIndexOf('finish_week_speaking_upload');
  const removalIndex = failed.events.findIndex((event) => Array.isArray(event) && event[0] === 'remove');
  assert.ok(closeIndex < removalIndex, 'close the upload before removing any possibly committed object');
  assert.equal(failed.objects.size, 0);
  const foreign = fixture(); const id = randomUUID();
  foreign.takes.set(id, { id, user_id: OTHER, status: 'ready' });
  assert.equal((await foreign.check(checkRequest(id))).status, 409);
  assert.equal(foreign.checksUsed(), 0);
});

test('upload finalisation distinguishes a rejection from an uncertain acknowledgement', async () => {
  const rejected = fixture({ finaliseFalse: true });
  assert.equal((await rejected.capture(captureRequest())).status, 503);
  assert.equal([...rejected.takes.values()][0].status, 'upload_failed');
  assert.equal(rejected.objects.size, 0);
  assert.ok(rejected.events.some((event) => Array.isArray(event) && event[0] === 'remove'));

  for (const options of [{ finaliseAmbiguous: true }, { finaliseThrows: true }]) {
    const uncertain = fixture(options);
    const response = await uncertain.capture(captureRequest());
    assert.equal(response.status, 503);
    assert.match(response.body.error, /may have been saved/);
    assert.equal(uncertain.objects.size, 1);
    assert.equal(uncertain.events.filter((event) => event === 'finish_week_speaking_upload').length, 1);
    assert.ok(!uncertain.events.some((event) => Array.isArray(event) && event[0] === 'remove'), 'a potentially committed recording must survive a lost response');
  }
  const closeUncertain = fixture({ uploadError: true, closeAmbiguous: true });
  assert.equal((await closeUncertain.capture(captureRequest())).status, 503);
  assert.equal(closeUncertain.objects.size, 1);
  assert.ok(!closeUncertain.events.some((event) => Array.isArray(event) && event[0] === 'remove'), 'keep the ledger while closing is uncertain');
});

 test('retry permits only predefined phrases or highlights saved on the learner’s own checked first take', async () => {
  const f = fixture(); const first = await f.capture(captureRequest());
  const row = f.takes.get(first.body.takeId); row.status = 'checked';
  row.feedback = { highlights: [{ substring: 'a new beginning' }] };
  assert.equal((await f.capture(captureRequest('retry', { sourceTakeId: row.id, phrases: ['a new beginning'] }))).status, 200);
  assert.equal((await f.capture(captureRequest('retry', { sourceTakeId: row.id, phrases: ['made up'] }))).status, 400);
  row.user_id = OTHER;
  assert.equal((await f.capture(captureRequest('retry', { sourceTakeId: row.id, phrases: ['a new beginning'] }))).status, 400);
  assert.equal((await f.capture(captureRequest('retry', { phrases: [support.noticePhrases[0]] }))).status, 200);
});

test('an unchecked recording over 12 months old is not checked, and a retry lets the learner go on', async () => {
  const before = process.env.RECORDING_RETENTION_MODE;
  const old = new Date(Date.now() - 400 * 86_400_000).toISOString();
  try {
    for (const [mode, kind, status, checksUsed] of [
      ['delete', 'retry', 410, 0], // nothing is used, and the next try is open
      ['delete', 'first', 410, 0], // nothing is used: the learner records again
      ['count', 'first', 200, 1], // the file is still there, so it is checked as usual
    ]) {
      process.env.RECORDING_RETENTION_MODE = mode;
      const f = fixture();
      const captured = await f.capture(captureRequest());
      assert.equal(captured.status, 200);
      const take = [...f.takes.values()][0];
      Object.assign(take, { created_at: old, kind });
      f.events.length = 0;
      const response = await f.check(checkRequest(take.id));
      assert.equal(response.status, status, `${mode} ${kind}`);
      assert.equal(f.checksUsed(), checksUsed, `${mode} ${kind}`);
      if (status === 410) {
        assert.equal(response.body.error, 'Recording deleted after 12 months');
        assert.equal(f.events.some((event) => ['guard', 'whisper'].includes(event[0]) || event === 'download'), false, 'no AI use, no download');
      }
    }
  } finally {
    if (before === undefined) delete process.env.RECORDING_RETENTION_MODE; else process.env.RECORDING_RETENTION_MODE = before;
  }
});

const apiError = (status, body) => Object.assign(new Error(`${status} provider`), { status, error: body });
async function savedTake(options, kind = 'first') {
  const f = fixture(options);
  const captured = await f.capture(captureRequest(kind));
  assert.equal(captured.status, 200);
  return { f, takeId: captured.body.takeId };
}

const AI_FAILURES = {
  'provider down': { providerError: apiError(503) },
  'rate limit': { providerError: apiError(429) },
  timeout: { providerError: Object.assign(new Error('Request timed out.'), { name: 'APIConnectionTimeoutError' }) },
  'model switched off': { providerError: apiError(400, { error: { code: 'model_decommissioned' } }) },
  'broken answer': { evaluationError: apiError(400, { error: { code: 'json_validate_failed' } }) },
  'request refused': { evaluationError: apiError(413) },
  'answer without marks': { noMarks: true },
};

test('an AI failure never uses a weekly check, however often it happens', async () => {
  for (const [name, options] of Object.entries(AI_FAILURES)) {
    for (const kind of ['first', 'retry']) {
      const live = { ...options };
      const { f, takeId } = await savedTake(live, kind);
      for (let failure = 1; failure <= 7; failure += 1) {
        assert.equal((await f.check(checkRequest(takeId))).status >= 429, true, `${name}: failure ${failure}`);
        assert.equal(f.checksUsed(), 0, `${name}: failure ${failure} is given back`);
        assert.equal(f.takes.get(takeId).status, 'ready', 'the recording can be checked again');
      }
      // These rows let the database accept the next try.
      assert.deepEqual([...new Set(f.checkRows.map((row) => row.status))], ['failed'], name);
      // The daily allowance is still charged each time: that is what limits the cost.
      assert.equal(f.events.filter((event) => event[0] === 'guard').length, 7, name);
      // The AI is back: the same recording is checked, and the week is finished.
      for (const key of Object.keys(live)) delete live[key];
      assert.equal((await f.check(checkRequest(takeId))).status, 200, name);
      assert.deepEqual([f.checksUsed(), f.takes.get(takeId).status], [1, 'checked'], name);
    }
  }
});

test('a recording that cannot be opened uses no check and is not a try: the learner records again', async () => {
  for (const providerError of [apiError(415), apiError(413),
    apiError(400, { error: { message: 'could not process file - is it a valid media file?' } }),
    apiError(400, { error: { message: 'Audio file is too short. Minimum audio length is 0.01 seconds.' } })]) {
    for (const [kind, counter] of [['first', 'first_versions'], ['retry', 'retry_count']]) {
      const { f, takeId } = await savedTake({ providerError }, kind);
      const response = await f.check(checkRequest(takeId));
      assert.equal(response.status, 400);
      assert.equal(response.body.error, "We didn't hear enough. Please record again.");
      assert.deepEqual([f.checksUsed(), f.flow[counter], f.takes.get(takeId).status], [0, 0, 'abandoned']);
      assert.equal(f.objects.size, 1, 'the audio is kept');
    }
  }
});

test('a learner whose checks were used up by earlier AI failures can go on', async () => {
  const spent = (f, takeId, failed, succeeded = 0) => {
    f.flow.checks_used = failed + succeeded;
    for (let index = 0; index < failed + succeeded; index += 1) {
      f.checkRows.push({ id: randomUUID(), take_id: takeId, user_id: USER, week_number: 1, status: index < failed ? 'failed' : 'succeeded' });
    }
  };
  // Five old failures: check the saved recording, or save a new one.
  let { f, takeId } = await savedTake({});
  spent(f, takeId, 5);
  assert.equal((await f.check(checkRequest(takeId))).status, 200);
  assert.equal(f.checksUsed(), 1);
  ({ f, takeId } = await savedTake({}));
  spent(f, takeId, 5);
  assert.equal((await f.capture(captureRequest())).status, 200);

  // Checks that gave feedback still count, and so do recordings from before 0080.
  ({ f, takeId } = await savedTake({}));
  spent(f, takeId, 0, 5);
  assert.equal((await f.check(checkRequest(takeId))).status, 409);
  assert.equal(f.checksUsed(), 5);
  const attempts = [{ user_id: USER, week_number: 1, first_recording_path: `${USER}/week-speaking/1/a-1.webm`, second_recording_path: `${USER}/week-speaking/1/a-2.webm` }];
  ({ f, takeId } = await savedTake({ attempts }));
  spent(f, takeId, 2, 3);
  assert.equal((await f.check(checkRequest(takeId))).status, 409);
  assert.equal(f.checksUsed(), 5, 'three checks and two older recordings');

  // The history cannot be read: nothing changes, and the database still decides.
  ({ f, takeId } = await savedTake({ checkHistoryError: true }));
  spent(f, takeId, 5);
  assert.equal((await f.check(checkRequest(takeId))).status, 409);
  assert.equal(f.checksUsed(), 5);
});

test('a check that stopped half-way is given back once it is old, never while it may still be running', async () => {
  for (const [minutes, status] of [[5, 409], [45, 200]]) {
    const { f, takeId } = await savedTake({});
    const active = randomUUID();
    for (let index = 0; index < 4; index += 1) f.checkRows.push({ id: randomUUID(), take_id: takeId, user_id: USER, week_number: 1, status: 'succeeded' });
    f.checkRows.push({ id: active, take_id: takeId, user_id: USER, week_number: 1, status: 'reserved' });
    Object.assign(f.flow, { checks_used: 5, active_check_id: active, active_since: new Date(Date.now() - minutes * 60_000).toISOString() });
    assert.equal((await f.check(checkRequest(takeId))).status, status, `${minutes} minutes`);
    assert.equal(f.checksUsed(), 5);
  }
});

test('a try with no speech, or a very short one, uses no check, is not a try and does not block the next one', async () => {
  for (const [name, sound] of Object.entries({ silent: { transcript: '' }, short: { transcript: 'Hello.', duration: 1.2 } })) {
    for (const [kind, counter] of [['first', 'first_versions'], ['retry', 'retry_count']]) {
      const { f, takeId } = await savedTake({ ...sound }, kind);
      assert.equal(f.flow[counter], 1);
      const response = await f.check(checkRequest(takeId));
      assert.equal(response.status, 400);
      assert.equal(response.body.error, "We didn't hear enough. Please record again.");
      assert.equal(f.checksUsed(), 0, `${name} ${kind}`);
      assert.equal(f.flow[counter], 0, `${name} ${kind} does not count`);
      // The database refuses a new try only while one is ready or checking.
      assert.equal(f.takes.get(takeId).status, 'abandoned');
      assert.equal(f.objects.size, 1, 'the audio is kept');
      // A second tab that still shows this recording cannot take off another try.
      assert.equal((await f.check(checkRequest(takeId))).status, 409);
      assert.equal(f.flow[counter], 0);
    }
  }
});

test('a short try never leaves the learner blocked, even if a step is lost or another tab saves', async () => {
  // The number could not be changed: the try counts, but the way is open.
  let { f, takeId } = await savedTake({ transcript: '', updateError: 'week_speaking_flows' }, 'retry');
  await f.check(checkRequest(takeId));
  assert.equal(f.takes.get(takeId).status, 'abandoned');
  assert.deepEqual([f.flow.retry_count, f.checksUsed()], [1, 0]);
  // The recording was not set aside: no try is taken off, so nobody gains one.
  ({ f, takeId } = await savedTake({ transcript: '', updateError: 'week_speaking_takes' }, 'retry'));
  await f.check(checkRequest(takeId));
  assert.deepEqual([f.takes.get(takeId).status, f.flow.retry_count, f.checksUsed()], ['ready', 1, 0]);
  // Another tab saved a try between the read and the change: read again.
  ({ f, takeId } = await savedTake({ transcript: '', moveCounterOnce: true }, 'retry'));
  await f.check(checkRequest(takeId));
  assert.equal(f.flow.retry_count, 1, 'two saved, one not heard');
});
