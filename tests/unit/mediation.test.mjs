import { weekAccessFor } from '../helpers/week-access.mjs';
import assert from 'node:assert/strict';
import { groqClientModules } from '../helpers/groq-client-modules.mjs';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as mediation from '../../lib/b1b2/mediation.ts';
import {
  MEDIATION_FEEDBACK_UNITS,
  MEDIATION_TRANSCRIBE_UNITS,
  SPEAKING_EVALUATE_UNITS,
  buildMediationAttempt,
  decideMediationReview,
  mediationNotes,
} from '../../lib/b1b2/mediation.ts';

test('voice mediation costs one unit and never pays for a speaking evaluation', () => {
  // Task 34c · E2: every endpoint costs one unit, so the point of this test is
  // now the route the component uses, not the price difference.
  assert.equal(MEDIATION_TRANSCRIBE_UNITS, 1);
  assert.equal(MEDIATION_FEEDBACK_UNITS, 1);
  assert.equal(SPEAKING_EVALUATE_UNITS, 1);

  const component = readFileSync(new URL('../../components/b1b2/MediationTask.tsx', import.meta.url), 'utf8');
  assert.match(component, /\/api\/speaking\/transcribe/);
  assert.doesNotMatch(component, /\/api\/speaking\/evaluate/);
});

test('every voice or typed submission is saved with its transcript or text and feedback', () => {
  const shared = {
    userId: 'learner-1',
    week: 4,
    taskKey: 'week-4-mediation',
    feedback: { criteria: [], corrections: [], readerNeed: 'Yes — ...' },
    confidence: 0.9,
  };

  const voice = buildMediationAttempt({
    ...shared,
    transcript: 'Do not miss the cathedral, the harbour and the old quarter.',
    responseText: null,
  });
  assert.equal(voice.user_id, 'learner-1');
  assert.equal(voice.week, 4);
  assert.equal(voice.task_key, 'week-4-mediation');
  assert.equal(voice.transcript, 'Do not miss the cathedral, the harbour and the old quarter.');
  assert.equal(voice.response_text, null);
  assert.deepEqual(voice.feedback, shared.feedback);
  assert.equal(voice.needs_review, false);

  const typed = buildMediationAttempt({
    ...shared,
    transcript: null,
    responseText: 'Take the train, not a taxi.',
  });
  assert.equal(typed.transcript, null);
  assert.equal(typed.response_text, 'Take the train, not a taxi.');
  assert.deepEqual(typed.feedback, shared.feedback);
});

test('feedback route saves the attempt and feeds corrections into the error log', () => {
  const route = readFileSync(
    new URL('../../src/app/api/mediation/feedback/route.ts', import.meta.url),
    'utf8',
  );
  assert.match(route, /\.from\('mediation_attempts'\)/);
  assert.match(route, /persistLearnerErrors\(supabase, \{/);
  assert.match(route, /sourceType: 'mediation'/);
  assert.match(route, /transcript: mode === 'voice' \? submission : null/);
  assert.match(route, /responseText: mode === 'text' \? submission : null/);
});

test('mediation enters the review queue only via confidence, dispute or 1-in-10 spot check', () => {
  assert.deepEqual(decideMediationReview({ confidence: 0.9, attemptNumber: 3 }), {
    needsReview: false,
    reviewReason: null,
  });
  assert.equal(decideMediationReview({ confidence: 0.4, attemptNumber: 3 }).reviewReason, 'low_ai_confidence');
  assert.equal(decideMediationReview({ confidence: 0.9, disputed: true, attemptNumber: 3 }).reviewReason, 'disputed');
  assert.equal(decideMediationReview({ confidence: 0.9, attemptNumber: 10 }).reviewReason, 'spot_check');
  assert.equal(decideMediationReview({ confidence: 0.9, attemptNumber: 20 }).reviewReason, 'spot_check');
  assert.equal(decideMediationReview({ confidence: 0.9, attemptNumber: 11 }).needsReview, false);
});

const FILLER = /No specific note|Good attempt at relaying|Add one concrete detail|check whether your reader/;
const REPLY = {
  criteria: [{ label: 'Task fulfilment', note: 'You gave all three places.' }, { note: 'Easy to follow.' }, {}, { label: 'Organisation' }],
  readerNeed: 'Yes — your friend knows where to go.', confidence: 0.9,
};

test('only the notes the assessor wrote are shown; a missing part is never filled in', () => {
  assert.deepEqual(mediationNotes(REPLY), {
    criteria: [{ label: 'Task fulfilment', note: 'You gave all three places.' }, { label: 'Clarity for the reader', note: 'Easy to follow.' }],
    readerNeed: 'Yes — your friend knows where to go.', feedback: '', suggestion: '',
  });
  for (const empty of [{}, { criteria: [] }, { criteria: [null, { note: ' ' }] }, { feedback: 'Well done.' }]) assert.equal(mediationNotes(empty), null);
});

async function postMediation(answer) {
  const state = { inserted: null, updates: [], reported: 0 };
  const compiled = ts.transpileModule(readFileSync(new URL('../../src/app/api/mediation/feedback/route.ts', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const table = {
    select: () => ({ eq: async () => ({ count: 2 }) }),
    insert: (row) => { state.inserted = row; return { select: () => ({ single: async () => ({ data: { id: 'attempt-1', needs_review: row.needs_review, review_reason: row.review_reason }, error: null }) }) }; },
    update: (row) => { state.updates.push(row); return { eq: async () => ({ error: null }) }; },
  };
  const modules = {
    'next/server': { NextResponse: { json: (body, init = {}) => ({ body, status: init.status ?? 200 }) } }, ...groqClientModules(),
    '@/lib/curriculum/learner-messages.mjs': { LEARNER_MESSAGES: {} },
    '@/utils/supabase/server': { createServerSupabase: async () => ({ auth: { getUser: async () => ({ data: { user: { id: 'learner-1' } } }) }, from: () => table }) },
    '@/lib/curriculum/week-access': weekAccessFor(4),
    '@/lib/b1b2/ai-guard': { enforceAiUsage: async () => ({ allowed: true, userId: 'learner-1', headers: {} }) },
    '@/lib/b1b2/groq-json': { createGroqJsonCompletion: async () => ({ parsed: answer() }) },
    '@/lib/b1b2/feedback-schema': { CorrectionItemSchema: { safeParse: () => ({ success: false }) }, persistLearnerErrors: async () => {} },
    '@/lib/b1b2/mediation': mediation, '@/lib/curriculum/syllabus': { getWeek: () => null },
    '@/lib/b1b2/observability': { logAiRequest: async () => {} },
    '@/lib/b1b2/provider-failure-response': { reportProviderFailure: async () => { state.reported += 1; return { errorMessage: 'provider detail' }; } },
    '@/lib/b1b2/prompt-guard': { UNTRUSTED_DATA_SYSTEM_RULE: '', sanitizeLearnerText: (text) => ({ text: String(text ?? '') }), wrapLearnerSubmission: (text) => text },
  };
  const exports = {};
  runInNewContext(compiled, { exports, process: { env: { GROQ_API_KEY: 'fake-key' } }, console: { error() {} }, Date,
    require: (name) => { if (!(name in modules)) throw new Error(`Unexpected dependency ${name}`); return modules[name]; } });
  const response = await exports.POST({ json: async () => ({ text: 'Go to the harbour first.', week: 4, mode: 'text' }) });
  return { response, state };
}

test('when the assessor fails, the learner reads that there is no feedback, and a teacher gets the answer', async () => {
  for (const answer of [() => { throw Object.assign(new Error('down'), { status: 503 }); }, () => ({}), () => ({ feedback: 'Well done.' })]) {
    const { response, state } = await postMediation(answer);
    assert.equal(response.status, 200);
    assert.deepEqual([response.body.unavailable, response.body.saved, response.body.criteria.length], [true, true, 0]);
    assert.doesNotMatch(JSON.stringify([response.body, state.updates, state.inserted]), FILLER);
    assert.equal(state.updates.length, 0, 'nothing is stored as if it were feedback');
    assert.deepEqual([state.inserted.response_text, state.inserted.needs_review, state.inserted.review_reason], ['Go to the harbour first.', true, 'low_ai_confidence']);
    assert.equal(state.reported, 1);
  }
  const { response, state } = await postMediation(() => REPLY);
  assert.equal(response.body.unavailable, undefined);
  assert.equal(response.body.criteria.length, 2);
  assert.equal(state.updates.length, 1);
  assert.equal(state.inserted.needs_review, false);
});

test('the page says it honestly and shows no empty heading', () => {
  const page = readFileSync(new URL('../../components/b1b2/MediationTask.tsx', import.meta.url), 'utf8');
  assert.match(page, /We can&rsquo;t give you feedback right now\. Your answer is saved, and your teacher can read it\./);
  assert.match(page, /feedback && !feedback\.unavailable && \(/);
  assert.match(page, /\{feedback\.suggestion && /);
});
