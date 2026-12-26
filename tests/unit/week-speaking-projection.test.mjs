import { modelTalkUrl } from '../../lib/curriculum/word-clips.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { publicSpeakingSupport } from '../../lib/curriculum/speaking-support.mjs';
import * as weekRecordings from '../../lib/b1b2/week-speaking-recordings.mjs';
import * as weekSpeakingChecks from '../../lib/b1b2/week-speaking-checks.mjs';
import * as speakingFeedback from '../../lib/b1b2/speaking-feedback.mjs';

const support = JSON.parse(readFileSync('supabase-b1-b2/content/curriculum/speaking-support-weeks-01-04.json'));
const details = JSON.parse(readFileSync('supabase-b1-b2/content/curriculum/weeks-01-04-details.json'));
const USER = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const ATTEMPT = '33333333-3333-4333-8333-333333333333';
const FIRST = '44444444-4444-4444-8444-444444444444';
const RETRY = '55555555-5555-4555-8555-555555555555';
const key = (id) => `${USER}/week-speaking/1/${ATTEMPT}/recording-${id}.webm`;

function load(rows, { cap = Infinity, flowError = false, publishedAudioUrl = null } = {}) {
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: USER } } }) },
    from(table) {
      const filters = [];
      const chain = {
        select() { return chain; }, eq(key, value) { filters.push([key, value]); return chain; },
        in(key, values) { filters.push([key, new Set(values)]); return chain; }, order() { return chain; },
        maybeSingle: async () => flowError && table === 'week_speaking_flows'
          ? { data: null, error: { message: 'weekly flow table is unavailable' } }
          : { data: get()[0] ?? null, error: null },
        then(resolve, reject) { return Promise.resolve({ data: get(), error: null }).then(resolve, reject); },
      };
      function get() { return (rows[table] ?? []).filter((row) => filters.every(([key, value]) => value instanceof Set ? value.has(row[key]) : row[key] === value)).slice(0, cap); }
      return chain;
    },
  };
  const modules = {
    'server-only': {},
    '../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json': details,
    '../../supabase-b1-b2/content/curriculum/speaking-support-weeks-01-04.json': support,
    '@/utils/supabase/server': { createServerSupabase: async () => client },
    './speaking-support.mjs': { publicSpeakingSupport },
    './pronunciation-support.mjs': {},
    // The published week row is where the recorded model URL lives; the bundled
    // curriculum JSON has no audio URLs at all.
    './syllabus-cache': {
      getCachedWeekAudio: async () => ({ modelAudioUrl: publishedAudioUrl ?? null, sentenceAudio: {} }),
    },
    './word-clips.mjs': { modelTalkUrl },
    '@/lib/b1b2/week-speaking-checks.mjs': weekSpeakingChecks,
    '@/lib/b1b2/week-speaking-recordings.mjs': weekRecordings,
    '@/lib/b1b2/speaking-feedback.mjs': speakingFeedback,
  };
  const compiled = ts.transpileModule(readFileSync('lib/curriculum/week-speaking-support.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const exports = {};
  runInNewContext(compiled, { exports, Date, Set, console, require: (name) => { if (!(name in modules)) throw new Error(name); return modules[name]; } });
  return exports.loadWeekSpeakingSupport(1);
}
const attempt = { id: ATTEMPT, user_id: USER, week_number: 1, notes: [], first_recording_path: null, first_transcript: null, first_feedback: null, second_recording_path: null, second_transcript: null, second_feedback: null };
const flow = { user_id: USER, week_number: 1, attempt_id: ATTEMPT, first_take_id: FIRST, first_versions: 1, retry_count: 0, checks_used: 0, model_unlocked: false, active_upload_id: null, active_check_id: null, active_since: null };
const first = { id: FIRST, user_id: USER, week_number: 1, attempt_id: ATTEMPT, kind: 'first', sequence: 1, source_take_id: null, recording_path: key(FIRST), status: 'ready', transcript: null, feedback: null, selected_phrases: [] };

test('a saved, unchecked preview never exposes the model or its phrases', async () => {
  const result = await load({ week_speaking_flows: [flow], week_speaking_attempts: [attempt], week_speaking_takes: [first] });
  assert.equal(result.model, null);
  assert.equal(result.usefulPhrases.length, 0);
  assert.equal(result.first.id, FIRST);
  assert.equal(result.weekRecorded, false);
  assert.equal(JSON.stringify(result).includes(key(FIRST)), false);
});

test('before migration 0080, weekly speaking is unavailable and the model stays hidden', async () => {
  const legacyPath = `${USER}/week-speaking/1/${ATTEMPT}/take-1.webm`;
  const result = await load({
    week_speaking_attempts: [{ ...attempt, first_recording_path: legacyPath, first_transcript: 'An older answer.' }],
  }, { flowError: true });
  assert.equal(result.available, false);
  assert.equal(result.model, null);
  assert.equal(result.first, null);
  assert.equal(result.recordings.length, 0);
});

test('a checked kept take unlocks labelled content, reports actual completion and shows failed-try recovery', async () => {
  const checked = { ...first, status: 'checked', transcript: 'I moved to a new city.', feedback: {} };
  const retry = { ...first, id: RETRY, kind: 'retry', sequence: 1, recording_path: key(RETRY), status: 'ready' };
  const result = await load({
    week_speaking_flows: [{ ...flow, model_unlocked: true, checks_used: 2, retry_count: 1 }],
    week_speaking_attempts: [{ ...attempt, first_recording_path: key(FIRST), first_transcript: checked.transcript }],
    week_speaking_takes: [checked, retry, { ...retry, id: 'foreign', user_id: OTHER }],
    week_speaking_checks: [{ user_id: USER, week_number: 1, take_id: RETRY, status: 'failed' }],
    week_output_submissions: [{ user_id: USER, week_number: 1, skill: 'speaking' }],
  });
  assert.equal(result.weekRecorded, true);
  assert.ok(result.model.parts.length);
  assert.ok(result.usefulPhrases.length);
  assert.equal(result.tries[0].canMoveOn, true);
  assert.equal(result.recordings.length, 2);
  assert.equal(JSON.stringify(result).includes('/week-speaking/'), false);
});

test('the model player gets the recorded clip from the published week, not a browser voice', async () => {
  const checked = { ...first, status: 'checked', transcript: 'I moved to a new city.', feedback: {} };
  const rows = {
    week_speaking_flows: [{ ...flow, model_unlocked: true, checks_used: 1 }],
    week_speaking_attempts: [{ ...attempt, first_recording_path: key(FIRST), first_transcript: checked.transcript }],
    week_speaking_takes: [checked],
  };
  const withClip = await load(rows, { publishedAudioUrl: 'https://example.test/speaking-week-1-model.mp3' });
  assert.equal(withClip.model.audioUrl, 'https://example.test/speaking-week-1-model.mp3');

  // Nothing published and nothing bundled: the player shows "Audio coming soon."
  const withoutClip = await load(rows);
  assert.equal(withoutClip.model.audioUrl, null);
});

test('a checked first take remains accessible if completion is missing, without claiming credit', async () => {
  const transcript = 'I moved to a new city.';
  const result = await load({
    week_speaking_flows: [{ ...flow, model_unlocked: true, checks_used: 1 }],
    week_speaking_attempts: [{ ...attempt, first_recording_path: key(FIRST), first_transcript: transcript }],
    week_speaking_takes: [{ ...first, status: 'checked', transcript, feedback: {} }],
  });
  assert.ok(result.model);
  assert.equal(result.weekRecorded, false);
  assert.equal(result.first?.status, 'checked');
});

test('failed upload rows cannot fill a PostgREST page and hide a saved take', async () => {
  const failed = Array.from({ length: 1001 }, (_, index) => ({ ...first, id: `failed-${index}`, status: 'upload_failed' }));
  const result = await load({
    week_speaking_flows: [flow], week_speaking_attempts: [attempt], week_speaking_takes: [...failed, first],
  }, { cap: 1000 });
  assert.equal(result.first?.id, FIRST);
  assert.equal(result.recordings.length, 1);
});

test('a late legacy attempt remains visible without falsely claiming credit or relabelling old scores', async () => {
  const path = `${USER}/week-speaking/1/${ATTEMPT}/take-1.webm`;
  const oldFeedback = { score: 45, fluency: { wordsPerMinute: 99 }, rubric: { pronunciation: 1 } };
  const result = await load({ week_speaking_attempts: [{ ...attempt, first_recording_path: path, first_transcript: 'I moved to a city.', first_feedback: oldFeedback }] });
  assert.ok(result.model);
  assert.equal(result.weekRecorded, false);
  assert.equal(result.first.id, null);
  assert.equal(result.first.feedback.score, undefined);
  assert.equal(result.first.feedback.fluency, undefined);
  assert.equal(result.first.feedback.rubric, undefined);
  assert.equal(result.recordings.length, 1);
  assert.equal(JSON.stringify(result).includes(path), false);
});

test('a recording we did not hear is not one of the tries, and a try left after a failed check still is', async () => {
  const checked = { ...first, status: 'checked', transcript: 'I moved to a new city.', feedback: {} };
  const aside = (id, extra) => ({ ...first, id, kind: 'retry', status: 'abandoned', recording_path: key(id), ...extra });
  const base = {
    week_speaking_flows: [{ ...flow, model_unlocked: true, checks_used: 1 }],
    week_speaking_attempts: [{ ...attempt, first_recording_path: key(FIRST), first_transcript: checked.transcript }],
  };
  const unheard = await load({ ...base, week_speaking_takes: [checked, aside(RETRY, { feedback: { notHeard: true } })] });
  assert.equal(unheard.tries.length, 0);
  assert.equal(unheard.recordings.some((item) => item.id === RETRY), false);
  const left = await load({ ...base, week_speaking_takes: [checked, aside(RETRY, {})] });
  assert.equal(left.tries.length, 1);
  // A first recording we did not hear leaves "Record try 1" as the only button.
  const none = await load({ week_speaking_flows: [{ ...flow, first_versions: 0 }], week_speaking_attempts: [attempt],
    week_speaking_takes: [{ ...first, status: 'abandoned', feedback: { notHeard: true } }] });
  assert.equal(none.first, null);
});

test('the page counts only the checks that gave feedback', async () => {
  const check = (id, status) => ({ id, user_id: USER, week_number: 1, take_id: FIRST, status });
  const failed = ['a', 'b', 'c', 'd'].map((id) => check(id, 'failed'));
  const page = async (checks, more = {}) => (await load({
    week_speaking_flows: [{ ...flow, checks_used: 5, ...more }], week_speaking_attempts: [attempt],
    week_speaking_takes: [first], week_speaking_checks: checks,
  })).checksUsed;
  assert.equal(await page([...failed, check('e', 'failed')]), 0, 'only AI failures: nothing is used');
  assert.equal(await page([...failed, check('e', 'succeeded')]), 1);
  const running = { active_check_id: 'e', active_since: new Date().toISOString() };
  assert.equal(await page([...failed, check('e', 'reserved')], running), 1, 'a running check counts');
});
