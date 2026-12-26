import { weekAccess } from '../helpers/week-access.mjs';
import * as modelMarks from '../../lib/b1b2/model-marks.mjs';
import { groqClientModules } from '../helpers/groq-client-modules.mjs';
import * as placementWriting from '../../lib/b1b2/placement-writing.mjs';
import * as writingEdits from '../../lib/b1b2/writing-edits.mjs';
import * as writingLabTasks from '../../lib/curriculum/writing-lab-tasks.mjs';
import * as deletedElsewhere from '../../lib/b1b2/data-deleted-elsewhere.mjs';
import * as weekWritingSupport from '../../lib/curriculum/week-writing-support.mjs';
import * as learnerMessages from '../../lib/curriculum/learner-messages.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { validSupportNotes } from '../../lib/curriculum/speaking-support.mjs';
import * as talkLength from '../../lib/b1b2/talk-length.mjs';
import { cueChecklistFromEvidence, fluencyFromWhisper, soundTips } from '../../lib/b1b2/speaking-feedback.mjs';
import * as speakingPart3 from '../../lib/b1b2/speaking-part3.mjs';
import * as part3Feedback from '../../lib/b1b2/part3-feedback.mjs';
import { submissionSaveTarget } from '../../lib/b1b2/writing-save-target.mjs';
import * as verbatimTranscription from '../../lib/b1b2/verbatim-transcription.mjs';
import * as learnerTranscription from '../../lib/b1b2/learner-transcription.mjs';
import * as pronunciationFlags from '../../lib/b1b2/pronunciation-flags.mjs';
import * as weekDone from '../../lib/curriculum/week-done.mjs';
import * as pronunciationSupport from '../../lib/curriculum/pronunciation-support.mjs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const details = JSON.parse(read('supabase-b1-b2/content/curriculum/weeks-01-04-details.json'));
const week1 = details.weeks.find((week) => week.number === 1);
// A future published week without the dedicated Weeks 1–4 support must keep
// the original lab flow. The production bundle currently has only four weeks.
const laterWeek = { number: 5, speaking: { prompt: 'Describe a later weekly task.', model: 'A later weekly model.' } };
const testDetails = { ...details, weeks: [...details.weeks, laterWeek] };
const supportLabels = ['Before', 'The change', 'What was hard', 'What helped', 'Now'];

/** Execute the real routes and recording helper against in-memory fakes only. */
function load(path, modules, logs) {
  const compiled = ts.transpileModule(read(path), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const exports = {};
  runInNewContext(compiled, {
    exports,
    require: (name) => {
      if (name === '@/lib/b1b2/placement-writing.mjs') return placementWriting;
      if (name === '@/lib/curriculum/learner-messages.mjs' || name === './learner-messages.mjs') return learnerMessages;
      if (name === './week-done.mjs') return weekDone;
      if (!(name in modules)) throw new Error(`Unexpected dependency: ${name}`);
      return modules[name];
    },
    process: { env: { GROQ_API_KEY: 'fake-test-key' } },
    console: { error: (...args) => logs.push(args.map(String).join(' ')) },
  });
  return exports;
}

function setup({ noAdmin = false, failWrite = false, throwWrite = false, failRefresh = false, duration = null,
  failSave = false, failSpeakingSave = false, part3Turn = null, part3User = 'learner-1',
  writingModelAnswer = 'A fresh Labs model with clear paragraphs and linking words.', role = 'learner', marked = false, failRead = false, currentWeek = 32, signedIn = true } = {}) {
  const charges = [];
  const rows = [];
  const supportRows = [];
  // 0090: weekly writing and Labs speaking are saved to the account now. This
  // list records those writes; the storage layer itself is covered by
  // tests/unit/week-work-storage.test.mjs.
  const saved = [];
  const attempts = [];
  const part3Queries = [];
  const uploads = [];
  const logs = [];
  let refreshes = 0;
  const client = {
    auth: { getUser: async () => ({ data: { user: signedIn ? { id: part3User } : null } }) },
    from(table) {
      if (table === 'writing_submissions') {
        return { insert(row) {
          saved.push({ table, row });
          return { select: () => ({ single: async () => failSave
            ? { data: null, error: { message: 'private save failure' } }
            : { data: { id: 'saved-writing' }, error: null } }) };
        } };
      }
      if (table === 'speaking_part3_turns') {
        const query = { filters: {}, order: null };
        part3Queries.push(query);
        const chain = {
          select: () => chain,
          eq: (key, value) => { query.filters[key] = value; return chain; },
          order: (column, options) => { query.order = { column, ...options }; return chain; },
          limit: () => chain,
          maybeSingle: async () => part3Turn ? { data: part3Turn, error: null } : { data: null, error: { code: '42P01' } },
        };
        return chain;
      }
      assert.equal(table, 'speaking_attempts');
      return { insert(row) {
        attempts.push(row);
        return { select: () => ({ single: async () => failSpeakingSave
          ? { data: null, error: { message: 'private save failure' } }
          : { data: { id: 'saved-attempt' }, error: null } }) };
      } };
    },
    rpc: async (name) => {
      if (name === 'evaluate_badges') return { data: [], error: null };
      assert.equal(name, 'refresh_current_week');
      refreshes += 1;
      if (failRefresh) throw new Error('private refresh failure');
      return { data: 1, error: null };
    },
  };
  const admin = noAdmin ? null : {
    storage: { from(bucket) {
      assert.equal(bucket, 'speaking-recordings');
      return {
        async upload(path, _file, options) { uploads.push({ path, options }); return { error: null }; },
        async remove(paths) { uploads.push({ removed: paths }); return { error: null }; },
      };
    } },
    from(table) {
      // The server reads the saved texts and the marker back before it counts.
      const reads = (data) => {
        const query = {};
        for (const step of ['select', 'eq', 'order']) query[step] = () => query;
        query.limit = async () => (failRead ? { data: null, error: { message: 'private read failure' } } : { data: data(), error: null });
        return query;
      };
      if (table === 'writing_submissions') return reads(() => saved.filter((entry) => entry.table === table).map((entry) => entry.row));
      if (table === 'week_output_submissions') return { ...reads(() => (marked || rows.length ? [{ skill: 'writing' }] : [])), async upsert(row, options) {
        assert.equal(options.onConflict, 'user_id,week_number,skill');
        if (throwWrite) throw new Error('private write exception');
        if (failWrite) return { error: { message: 'private write failure' } };
        rows.push(row);
        return { error: null };
      } };
      assert.equal(table, 'week_speaking_attempts');
      return {
        async insert(row) { supportRows.push(row); return { error: null }; },
        update(values) {
          const chain = {
            eq() { return chain; }, not() { return chain; }, select() { return chain; },
            maybeSingle() { Object.assign(supportRows[0] ?? {}, values); return { data: supportRows[0] ?? null, error: null }; },
          };
          return chain;
        },
      };
    },
  };
  const server = { createServerSupabase: async () => client };
  const recording = load('lib/curriculum/week-models.ts', {
    'server-only': {},
    './content/week-details.mjs': { weekDetails: testDetails },
    '@/utils/supabase/server': server,
    '@/utils/supabase/admin': { createAdminSupabase: () => admin },
  }, logs);

  class FakeGroq {
    audio = { transcriptions: { create: async () => ({ text: 'I spoke about a change in my life.', duration }) } };
  }
  const validated = {
    corrections: [],
    repairedWords: [],
    wordCount: 7,
    areas: {
      content: { mark: 4, strength: 'Good content.', improvement: 'Add a detail.' },
      communicative_achievement: { mark: 4, strength: 'Friendly tone.', improvement: 'Keep it natural.' },
      organisation: { mark: 4, strength: 'Clear order.', improvement: 'Add a linker.' },
      language: { mark: 4, strength: 'Good grammar.', improvement: 'Check past verbs.' },
      grammar_and_vocabulary: { mark: 4, strength: 'Good words.', improvement: 'Try a new phrase.' },
      discourse_management: { mark: 4, strength: 'Clear flow.', improvement: 'Connect ideas.' },
      pronunciation: null,
      interactive_communication: null,
    },
    corrected: 'A clearer sentence.',
    b2Text: 'A clearer B2 sentence.',
    modelAnswer: writingModelAnswer,
    improvedResponse: 'A clearer response.',
    highlights: [],
    showExampleFirst: false,
    examplePromptMessage: null,
    contentCappedUnder100: false,
    wordCountTip: null,
    feedback: 'Good work.',
    notes: [],
    errorPatterns: [],
    tips: [],
    strengths: [],
    improvements: [],
  };
  const modules = {
    'next/server': { NextResponse: { json: (body, init = {}) => ({ body, status: init.status ?? 200 }) } },
    ...groqClientModules(FakeGroq),
    '@/lib/curriculum/content/week-details.mjs': { weekDetails: testDetails },
    '@/utils/supabase/server': server,
    '@/utils/supabase/admin': { createAdminSupabase: () => admin },
    '@/lib/b1b2/deletion-generation.mjs': { requireUploadEpochForFencedRequest: async () => {} },
    '@/lib/b1b2/data-deleted-elsewhere.mjs': deletedElsewhere,
    '@/lib/curriculum/speaking-support.mjs': { validSupportNotes },
    '@/lib/curriculum/week-speaking-support': { speakingSupportLabels: (week) => week === 1 ? supportLabels : null, speakingSupportConfig: (week) => week >= 1 && week <= 4 ? {} : null },
    '@/lib/b1b2/week-speaking-recordings.mjs': {
      weekSpeakingRecordingPath: ({ userId, weekNumber, attemptId, takeNumber }) =>
        `${userId}/week-speaking/${weekNumber}/${attemptId}/take-${takeNumber}.webm`,
      recordingContentTypeFromPath: () => 'audio/webm',
    },
    '@/lib/b1b2/ai-guard': { enforceAiUsage: async () => {
      if (!signedIn) return { allowed: false, headers: {}, response: { body: { error: 'Sign in to use AI learning features.' }, status: 401 } };
      charges.push(1);
      return { allowed: true, headers: {}, userId: part3User };
    } },
    '@/lib/curriculum/week-access': weekAccess((_client, id) => {
      assert.equal(id, part3User);
      return currentWeek === null ? null : { currentWeek, role };
    }),
    '@/lib/b1b2/eval-cache': { buildEvalCacheKey: () => 'fake', readEvalCache: async () => validated, writeEvalCache: async () => {} },
    '@/lib/b1b2/feedback-schema': {
      buildWritingSystemPrompt: () => '', buildSpeakingSystemPrompt: () => '',
      writingTargetLevelForWeek: (week) => week >= 17 ? 'B2' : 'B1',
      persistLearnerErrors: async () => {},
      validateWritingFeedback: () => validated, validateSpeakingFeedback: () => validated,
    },
    '@/lib/b1b2/verify-writing-feedback': { verifiedWritingFeedback: async () => ({ validated, verification: { promptTokens: 0, completionTokens: 0 } }) },
    '@/lib/b1b2/writing-evaluation': { proposeWritingFeedback: async () => { throw new Error('The fake cached feedback must be used'); } },
    '@/lib/b1b2/model-marks.mjs': modelMarks,
    '@/lib/b1b2/writing-edits.mjs': writingEdits,
    '@/lib/b1b2/groq-json': { createGroqJsonCompletion: async () => { throw new Error('The fake cached feedback must be used'); } },
    '@/lib/b1b2/speaking-evaluation': { evaluateSpeakingTranscript: async () => ({ validated, structure: null, cuePoints: [], cacheHit: true, promptTokens: 0, completionTokens: 0 }) },
    '@/lib/b1b2/talk-length.mjs': talkLength,
    '@/lib/b1b2/speaking-feedback.mjs': { cueChecklistFromEvidence, fluencyFromWhisper, soundTips },
    '@/lib/b1b2/speaking-part3.mjs': speakingPart3,
    '@/lib/b1b2/part3-feedback.mjs': part3Feedback,
    '@/lib/b1b2/writing-save-target.mjs': { submissionSaveTarget },
    '@/lib/b1b2/observability': { logAiRequest: async () => {}, logTranscriptionBackup: async () => {} },
    '@/lib/b1b2/provider-failure-response': { providerFailureResponse: async ({ error }) => { throw error; } },
    // The routes read this week's grammar so a new Review card can lead with it;
    // no week is needed for the counting behaviour under test.
    '@/lib/curriculum/syllabus': { getWeek: () => null },
    '@/lib/curriculum/week-writing-support.mjs': weekWritingSupport,
    '@/lib/curriculum/learner-week': { loadLearnerWeek: async (number) => number === 1 ? {
      writingPrompt: week1.writing.prompt, speakingPrompt: week1.speaking.prompt,
      writingWords: week1.writing.words, writingUsefulLanguage: week1.writing.usefulLanguage,
    } : number === 5 ? { speakingPrompt: laterWeek.speaking.prompt, writingPrompt: 'A different weekly writing task.' } : null },
    '@/lib/curriculum/week-models': recording,
    '@/lib/curriculum/writing-lab-tasks.mjs': writingLabTasks,
    '@/lib/b1b2/data': { getViewer: async () => ({ role }) },
    '@/lib/curriculum/week-content-status.mjs': { canViewWeek: (viewerRole, week) => week <= 4 || viewerRole === 'teacher' },
    // 0090: the routes now keep every signed-in take/submission on the account.
    // A no-op save keeps this suite about counting; the storage itself is
    // covered by tests/unit/week-work-storage.test.mjs.
    '@/lib/curriculum/work-storage': {
      saveDraft: async () => ({ ok: true, updatedAt: '2026-12-05T12:00:00.000Z' }),
      loadDraft: async () => null,
      loadWritings: async () => [],
      loadRecordings: async () => [],
      workSupport: async () => ({ drafts: true, weekColumns: true }),
    },
    '@/lib/curriculum/week-done.mjs': weekDone,
    '@/lib/b1b2/verbatim-transcription.mjs': verbatimTranscription,
    '@/lib/b1b2/learner-transcription.mjs': learnerTranscription,
    '@/lib/b1b2/writing-feedback-quality.mjs': { targetWordFeedback: () => null },
    // Candidate-gated grammar is outside this counting suite; no candidate
    // means the route follows its normal no-extra-pass path.
    '@/lib/b1b2/week-grammar-candidates.mjs': {
      candidateChecklist: () => '', findWeekGrammarCandidates: () => [],
    },
    '@/lib/b1b2/week-grammar-pass.mjs': {
      mergeGrammarCorrections: (base) => base, weekGrammarCheckPrompt: () => '',
    },
    '@/lib/b1b2/grammar-correction-prompt.mjs': { numberCorrectionSentences: (text) => text },
    '@/lib/curriculum/week-grammar.mjs': { weekGrammarBrief: () => null },
    '@/lib/b1b2/pronunciation-flags.mjs': pronunciationFlags,
    '@/lib/curriculum/pronunciation-support.mjs': pronunciationSupport,
    '@/lib/curriculum/learner-grammar': { learnerGrammar: () => null },
    '@/lib/b1b2/prompt-guard': {
      sanitizeLearnerText: (value, limit) => ({ text: String(value ?? '').slice(0, limit).trim() }),
      wrapLearnerSubmission: (value) => value,
    },
  };
  const writing = load('src/app/api/writing/correct/route.ts', modules, logs).POST;
  const speaking = load('src/app/api/speaking/evaluate/route.ts', modules, logs).POST;
  return { charges, rows, supportRows, attempts, part3Queries, uploads, saved, logs, writing, speaking, refreshes: () => refreshes };
}

const words = (count) => Array.from({ length: count }, (_, index) => `word${index}`).join(' ');

function writingRequest(prompt = week1.writing.prompt, weekNumber = 1, text = words(60)) {
  return { json: async () => ({ text, prompt, weekNumber }) };
}

function speakingRequest(prompt = week1.speaking.prompt, weekNumber = 1, isAudio = true, support = null, taskId = '') {
  const values = new Map([
    ['audio', { size: 16000, type: 'audio/webm' }], ['prompt', prompt], ['weekNumber', String(weekNumber)],
  ]);
  if (taskId) values.set('taskId', taskId);
  if (support) {
    values.set('supportAttemptId', support.id);
    values.set('takeNumber', String(support.take));
    values.set('supportNotes', JSON.stringify(supportLabels.map((label) => ({ label, note: `note for ${label}` }))));
  }
  return {
    headers: { get: () => isAudio ? 'multipart/form-data; boundary=fake' : 'application/json' },
    formData: async () => ({ get: (key) => values.get(key) ?? null }),
    json: async () => ({ transcript: 'I spoke about a change in my life.', prompt, weekNumber }),
  };
}

test('weekly writing still counts, while direct weekly speaking must use the saved flow', async () => {
  const fixture = setup();
  const writing = await fixture.writing(writingRequest(`${week1.writing.prompt} Target grammar: past tense.`));
  const speaking = await fixture.speaking(speakingRequest());
  assert.equal(writing.status, 200);
  assert.equal(writing.body.weekRecorded, true);
  assert.equal(writing.body.modelAnswer, week1.writing.modelAnswer);
  assert.equal(speaking.status, 409);
  assert.match(speaking.body.error, /Week 1 page/);
  assert.equal(JSON.stringify(fixture.rows), JSON.stringify([{ user_id: 'learner-1', week_number: 1, skill: 'writing' }]));
  assert.equal(fixture.saved.length, 1, 'the submitted writing is stored on the account');
  assert.equal(fixture.saved[0].row.week_number, 1);
  assert.equal(fixture.saved[0].row.source, 'week');
  assert.equal(fixture.supportRows.length, 0);
  assert.equal(fixture.uploads.length, 0);
  assert.equal(fixture.refreshes(), 0);
});

test('a forged legacy first or second take cannot bypass the weekly ledger', async () => {
  const fixture = setup();
  const id = 'a12a4b34-46c2-4a49-8f72-123456789abc';
  for (const take of [1, 2]) {
    const response = await fixture.speaking(speakingRequest(week1.speaking.prompt, 1, true, { id, take }));
    assert.equal(response.status, 409);
  }
  assert.equal(fixture.rows.length, 0);
  assert.equal(fixture.uploads.length, 0);
});

test('a week without dedicated support keeps its lab completion and model', async () => {
  // Week 5 is a draft, so only staff can use it today.
  const fixture = setup({ role: 'teacher' });
  const result = await fixture.speaking(speakingRequest(laterWeek.speaking.prompt, 5));
  assert.equal(result.status, 200);
  assert.equal(result.body.weekRecorded, true);
  assert.equal(result.body.modelAnswer, laterWeek.speaking.model);
  assert.equal(JSON.stringify(fixture.rows), JSON.stringify([{ user_id: 'learner-1', week_number: 5, skill: 'speaking' }]));
  assert.equal(fixture.refreshes(), 0);
  for (const failure of [{ noAdmin: true }, { failWrite: true }, { throwWrite: true }]) {
    const failed = setup({ ...failure, role: 'teacher' });
    const response = await failed.speaking(speakingRequest(laterWeek.speaking.prompt, 5));
    assert.equal(response.status, 200);
    assert.equal(response.body.weekRecorded, false);
    assert.equal(response.body.modelAnswer, null);
    assert.equal(response.body.transcript, 'I spoke about a change in my life.');
    assert.equal(failed.rows.length, 0);
  }
});

test('speaking task storage rounds fractional Whisper duration for its integer column', async () => {
  const fixture = setup({ duration: 12.4 });
  const result = await fixture.speaking(speakingRequest('A free speaking task', 1, true, null, 'task-1'));
  assert.equal(result.status, 200);
  assert.equal(result.body.fluency.seconds, 12.4);
  assert.equal(fixture.attempts.length, 1);
  assert.equal(fixture.attempts[0].duration_seconds, 12);
  assert.equal(result.body.attemptId, 'saved-attempt');
});

test('free Labs writing returns its generated comparison model without recording a week', async () => {
  const fixture = setup();
  const response = await fixture.writing({
    json: async () => ({
      text: 'I wrote a short free-practice answer.',
      prompt: 'Write a review of a place you know.',
      source: 'labs',
    }),
  });
  assert.equal(response.status, 200);
  assert.equal(response.body.modelAnswer, 'A fresh Labs model with clear paragraphs and linking words.');
  assert.equal(response.body.weekRecorded, null);
  assert.equal(fixture.rows.length, 0);
  assert.equal(fixture.saved[0].row.source, 'labs');
  assert.equal(fixture.saved[0].row.week_number, undefined);
});

test('a lab task uses the week for feedback without counting for that week', async () => {
  const task = writingLabTasks.writingLabTasksForWeek(1)[0];
  const request = { json: async () => ({ text: 'A short response to the task.', prompt: task.prompt,
    weekNumber: 1, source: 'labs', labTaskId: task.id }) };
  const fixture = setup();
  const response = await fixture.writing(request);
  assert.equal(response.status, 200);
  assert.equal(response.body.modelAnswer, writingLabTasks.writingLabModel(task.id, 1));
  assert.equal(response.body.weekRecorded, null);
  assert.equal(fixture.rows.length, 0);
  assert.equal(fixture.saved[0].row.source, 'labs');
  assert.equal(fixture.saved[0].row.week_number, undefined);
  const failed = setup({ failSave: true });
  const rejected = await failed.writing(request);
  assert.equal(rejected.body.modelAnswer, null);
  assert.equal(rejected.body.savingFailed, true);
  assert.equal(failed.rows.length, 0);
});

test('a draft week is closed to a learner who has reached it, but are available to staff after a check', async () => {
  const task = writingLabTasks.writingLabTasksForWeek(5)[0];
  const request = { json: async () => ({ text: 'A short response to the task.', prompt: task.prompt,
    weekNumber: 5, source: 'labs', labTaskId: task.id }) };
  const closed = setup();
  const learner = await closed.writing(request);
  assert.equal(JSON.stringify([learner.status, learner.body]), '[403,{"error":"This week is not open yet."}]');
  assert.equal(closed.charges.length + closed.saved.length, 0);
  const teacher = await setup({ role: 'teacher' }).writing(request);
  assert.equal(teacher.status, 200);
  assert.equal(teacher.body.modelAnswer, writingLabTasks.writingLabModel(task.id, 5));
});

test('the current weekly prompt used as free practice does not count as a weekly submission', async () => {
  const fixture = setup();
  const response = await fixture.writing({ json: async () => ({ text: 'A short account of my life.',
    prompt: week1.writing.prompt, weekNumber: 1, source: 'labs' }) });
  assert.equal(response.status, 200);
  assert.equal(response.body.modelAnswer, week1.writing.modelAnswer);
  assert.equal(response.body.weekRecorded, null);
  assert.equal(fixture.rows.length, 0);
  assert.equal(fixture.saved[0].row.source, 'labs');
  assert.equal(fixture.saved[0].row.week_number, undefined);
});

test('free Labs falls back to the checked no-invention B2 text when its generated model is rejected', async () => {
  const fixture = setup({ writingModelAnswer: null });
  const response = await fixture.writing({
    json: async () => ({ text: 'I wrote a short free-practice answer.', prompt: 'Write a review.', source: 'labs' }),
  });
  assert.equal(response.status, 200);
  assert.equal(response.body.modelAnswer, 'A clearer B2 sentence.');
  assert.equal(response.body.weekRecorded, null);
});

test('other prompts, missing weeks and typed speaking do not count as a weekly task', async () => {
  const fixture = setup({ role: 'teacher' });
  for (const [result, expected] of [
    [await fixture.writing(writingRequest('An unrelated task')), false],
    [await fixture.writing(writingRequest('An unrelated task', 9)), null],
    [await fixture.speaking(speakingRequest('An unrelated task')), false],
    [await fixture.speaking(speakingRequest(week1.speaking.prompt, 1, false)), null],
  ]) {
    assert.equal(result.status, 200);
    assert.equal(result.body.weekRecorded, expected);
    assert.equal(result.body.modelAnswer, null);
  }
  assert.equal(fixture.rows.length, 0);
  assert.equal(fixture.refreshes(), 0);
});

test('a weekly text counts only from half of the minimum, and the server checks it', async () => {
  const fixture = setup();
  for (const text of ['I like my city.', words(59)]) {
    const short = await fixture.writing(writingRequest(undefined, 1, text));
    assert.equal(short.status, 200);
    assert.equal(short.body.corrected, 'A clearer sentence.', 'the learner still gets feedback');
    assert.equal(short.body.weekRecorded, false);
    assert.equal(short.body.modelAnswer, null, 'the example answer stays locked');
  }
  assert.equal(fixture.rows.length, 0);
  assert.equal(fixture.saved.length, 2, 'the short texts are kept');

  const enough = await fixture.writing(writingRequest(undefined, 1, words(60)));
  assert.equal(enough.body.weekRecorded, true);
  assert.equal(enough.body.modelAnswer, week1.writing.modelAnswer);
  assert.equal(fixture.rows.length, 1);

  const shortAgain = await fixture.writing(writingRequest(undefined, 1, 'I like my city.'));
  assert.equal(shortAgain.body.weekRecorded, true, 'done work stays done');
});

test('writing that was already done stays done, and a failed read never counts a text', async () => {
  const old = await setup({ marked: true }).writing(writingRequest(undefined, 1, 'I like my city.'));
  assert.equal(old.body.weekRecorded, true);
  const failed = setup({ failRead: true });
  const response = await failed.writing(writingRequest());
  assert.equal(response.status, 200);
  assert.equal(response.body.weekRecorded, false);
  assert.equal(failed.rows.length, 0);
});

test('a failed writing progress save preserves feedback and reports that the task did not count', async () => {
  for (const failure of [{ noAdmin: true }, { failWrite: true }, { throwWrite: true }]) {
    const fixture = setup(failure);
    const writing = await fixture.writing(writingRequest());
    assert.equal(writing.status, 200);
    assert.equal(writing.body.corrected, 'A clearer sentence.');
    assert.equal(writing.body.weekRecorded, false);
    assert.equal(fixture.rows.length, 0);
    assert.ok(fixture.logs.length >= 1);
  }
});

test('recording a weekly task does not invoke the progress RPC', async () => {
  const fixture = setup();
  const response = await fixture.writing(writingRequest());
  assert.equal(response.status, 200);
  assert.equal(response.body.weekRecorded, true);
  assert.equal(fixture.rows.length, 1);
  assert.equal(fixture.refreshes(), 0);
});

test('finished Part 3 feedback is confirmed only for the matching latest owner-scoped recording', async () => {
  const owner = '11111111-1111-4111-8111-111111111111';
  const latestId = 'f0000000-0000-8000-8000-00000000abce';
  const olderId = 'f0000000-0000-8000-8000-00000000abcd';
  const path = speakingPart3.part3TurnPath({ userId: owner, weekNumber: 1, turnId: latestId, extension: 'webm' });
  const turn = { id: latestId, recording_path: path };
  const request = (id = latestId) => ({
    headers: { get: () => 'application/json' },
    json: async () => ({ transcript: 'We considered the options together.', weekNumber: 1, partType: 'discuss_and_decide', ...(id ? { part3TurnId: id } : {}) }),
  });
  const valid = setup({ part3User: owner, part3Turn: turn });
  const result = await valid.speaking(request());
  assert.equal(result.status, 200);
  assert.equal(result.body.discussionSaved, true);
  assert.equal(result.body.attemptId, 'saved-attempt');
  assert.equal(valid.attempts[0].audio_path, path);
  assert.equal(valid.attempts[0].feedback.partType, 'discuss_and_decide');
  assert.deepEqual(valid.part3Queries[0].filters, { user_id: owner, week_number: 1, status: 'ready' });
  assert.deepEqual(valid.part3Queries[0].order, { column: 'turn_index', ascending: false });

  for (const [name, options, expectedTurn] of [
    ['a newer turn in another tab', { part3User: owner, part3Turn: turn }, olderId],
    ['no saved turn or old schema', { part3User: owner }, latestId],
    ['a foreign storage key', { part3User: owner, part3Turn: { ...turn, recording_path: path.replace(owner, '22222222-2222-4222-8222-222222222222') } }, latestId],
    ['a key from another week', { part3User: owner, part3Turn: { ...turn, recording_path: path.replace('/part3/1/', '/part3/2/') } }, latestId],
    ['a failed feedback save', { part3User: owner, part3Turn: turn, failSpeakingSave: true }, latestId],
  ]) {
    const fixture = setup(options);
    const response = await fixture.speaking(request(expectedTurn));
    assert.equal(response.status, 200, name);
    assert.equal(response.body.discussionSaved, false, name);
    if (name !== 'a failed feedback save') assert.equal(fixture.attempts[0].audio_path, null, name);
  }
  // An old client may omit the new turn id during a rolling deployment.
  const oldClient = setup({ part3User: owner, part3Turn: turn });
  assert.equal((await oldClient.speaking(request(null))).body.discussionSaved, true);
});

test('a writing save failure returns feedback but never records the week or unlocks the model', async () => {
  const fixture = setup({ failSave: true });
  const result = await fixture.writing(writingRequest());
  assert.equal(result.status, 200);
  assert.equal(result.body.corrected, 'A clearer sentence.');
  assert.equal(result.body.saved, false);
  assert.equal(result.body.savingFailed, true);
  assert.equal(result.body.submissionId, null);
  assert.equal(result.body.weekRecorded, false);
  assert.equal(result.body.modelAnswer, null);
  assert.equal(fixture.rows.length, 0, 'a failed save must not write a completion marker');
});


test('a copied writing draft is rejected before feedback, saving or model unlock', async () => {
  const fixture = setup();
  const result = await fixture.writing({ json: async () => ({
    text: week1.writing.usefulLanguage.map(({ example }) => example).join(' '),
    prompt: week1.writing.prompt,
    weekNumber: 1,
  }) });
  assert.equal(result.status, 422);
  assert.equal(result.body.error, learnerMessages.WRITING_OWN_WORDS);
  assert.equal(Object.hasOwn(result.body, 'modelAnswer'), false);
  assert.equal(fixture.saved.length, 0);
  assert.equal(fixture.rows.length, 0);
});

test('writing for a week that is not open is refused before any AI check, and nothing is saved or counted', async () => {
  const task = writingLabTasks.writingLabTasksForWeek(2)[0];
  const requests = [
    { prompt: week1.writing.prompt, weekNumber: 2 },
    { prompt: 'An unrelated task', weekNumber: 2, source: 'week' },
    { prompt: task.prompt, weekNumber: 2, source: 'labs', labTaskId: task.id },
    // Extra fields from the browser cannot open the week.
    { prompt: 'An unrelated task', weekNumber: 4, currentWeek: 4, taskId: 'a12a4b34-46c2-4a49-8f72-123456789abc' },
  ];
  for (const role of ['learner', 'teacher']) {
    for (const request of requests) {
      const fixture = setup({ currentWeek: 1, role });
      const reply = await fixture.writing({ json: async () => ({ text: words(60), ...request }) });
      assert.equal(JSON.stringify([reply.status, reply.body]), '[403,{"error":"This week is not open yet."}]');
      assert.deepEqual([fixture.charges.length, fixture.saved.length, fixture.rows.length], [0, 0, 0]);
    }
  }
});

test('writing for an open week, and free writing, are still checked and saved', async () => {
  const weekly = setup({ currentWeek: 1 });
  const counted = await weekly.writing(writingRequest());
  assert.deepEqual([counted.status, counted.body.weekRecorded, weekly.charges.length], [200, true, 1]);

  const task = writingLabTasks.writingLabTasksForWeek(1)[0];
  for (const request of [
    { prompt: task.prompt, weekNumber: 1, source: 'labs', labTaskId: task.id },
    { prompt: 'Write a review of a place you know.', source: 'labs' },
  ]) {
    const fixture = setup({ currentWeek: 1 });
    const reply = await fixture.writing({ json: async () => ({ text: words(60), ...request }) });
    assert.deepEqual([reply.status, reply.body.saved, fixture.saved.length, fixture.rows.length], [200, true, 1, 0]);
  }
});

test('writing is not checked when the week cannot be read, and free writing does not need the week', async () => {
  const fixture = setup({ currentWeek: null });
  const reply = await fixture.writing(writingRequest());
  assert.equal(JSON.stringify([reply.status, reply.body]), '[503,{"error":"Could not check your progress."}]');
  assert.deepEqual([fixture.charges.length, fixture.saved.length, fixture.rows.length], [0, 0, 0]);
  const free = await fixture.writing({ json: async () => ({ text: words(60), prompt: 'Write a review.', source: 'labs' }) });
  assert.equal(free.status, 200);
  const visitor = setup({ signedIn: false });
  assert.equal((await visitor.writing(writingRequest())).status, 401);
  assert.equal(visitor.saved.length, 0);
});
