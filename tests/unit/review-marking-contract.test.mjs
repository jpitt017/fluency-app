import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as fixFeedback from '../../lib/curriculum/fix-feedback.mjs';
import { createReviewEnricher } from '../../lib/curriculum/review-card-enrichment.mjs';
import { keepTimePosition } from '../../lib/curriculum/word-proof.mjs';
import { RIGHT_ANSWERS, WRONG_ANSWERS } from '../fixtures/fair-review-answers.mjs';

const require = createRequire(import.meta.url);

/**
 * The review card and the rewrite route must agree on one field name.
 *
 * The card decides "was this answer marked?" from the response, and what it
 * decides there is what sets the FSRS rating. It asked `'correct' in result`
 * while the route sends `fixed`, so the branch could never be taken: every
 * marked answer fell through to the four self-ratings and requirement 1
 * (marking sets the rating) did nothing at all.
 *
 * `tsc` accepted it because the response type declared `correct?: boolean` — an
 * invented optional field is exactly what makes a dead branch type-check. So the
 * assertion here is on the contract, not on behaviour:
 *
 *   1. the route's success payload sends `fixed`;
 *   2. the card reads `fixed`, and never `correct`, from that payload.
 */
const route = readFileSync(new URL('../../src/app/api/review/check-rewrite/route.ts', import.meta.url), 'utf8');
const studio = readFileSync(new URL('../../components/b1b2/ErrorReviewStudio.tsx', import.meta.url), 'utf8');

test('the rewrite route reports the mark as "fixed"', () => {
  assert.match(route, /\bfixed,/, 'the success payload no longer sends `fixed`');
});

test('the review card reads the mark from "fixed"', () => {
  assert.match(studio, /checkResult\?\.fixed/, 'the card does not read `fixed`');
  assert.match(studio, /\bBoolean\(checkResult\?\.fixed\)/, 'the grade does not come from `fixed`');
});

test('the card never keys the marking branch off a field the route does not send', () => {
  assert.doesNotMatch(studio, /checkResult\?\.correct/, 'reads `correct`, which the route never sends');
  assert.doesNotMatch(studio, /'correct' in checkResult/, "branches on 'correct', which is never present");
  // An optional invented field is what hid this from tsc, so it must not exist.
  assert.doesNotMatch(studio, /^\s*correct\?: boolean;/m, 'the response type redeclares `correct`');
});

/** The real route, with a fake card, a fake provider and the real card marking. */
function loadRoute({ card, answer, apiKey = 'fake-key', guard, marking, rewrite = 'I moved to Leeds back in 2023.' }) {
  const state = { asked: 0, updates: [], logs: [] };
  const compiled = ts.transpileModule(route, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const table = {
    select: () => table, eq: () => table,
    maybeSingle: async () => ({ data: card, error: null }),
    update: (values) => { state.updates.push(values); return table; },
  };
  const modules = {
    'next/server': { NextResponse: { json: (body, init = {}) => ({ body, status: init.status ?? 200 }) } },
    'groq-sdk': class {}, zod: require('zod'),
    '@/utils/supabase/server': { createServerSupabase: async () => ({ auth: { getUser: async () => ({ data: { user: { id: 'learner' } } }) }, from: () => table }) },
    '@/lib/b1b2/ai-guard': { enforceAiUsage: async () => guard ?? { allowed: true, headers: {} } },
    '@/lib/b1b2/diff': { computeWordDiff: () => [{ text: 'diff' }], normalizeSentenceForCompare: (value) => value.toLowerCase() },
    // Not one of the card's own answers, so only the AI can say if it is right.
    '@/lib/curriculum/review-enrichment': marking ?? { checkReviewCardAnswer: () => ({ matched: false }), enrichErrorReviewCard: () => ({ options: [], hint: 'Look at the verb.' }) },
    '@/lib/curriculum/fix-feedback.mjs': fixFeedback,
    '@/lib/curriculum/word-proof.mjs': { keepTimePosition },
    '@/lib/curriculum/participle-practice.mjs': { participleCardBase: () => null },
    '@/lib/b1b2/review-card-format.mjs': { reviewRetryHint: () => 'Look at the verb.' },
    '@/lib/b1b2/groq-json': { createGroqJsonCompletion: async () => { state.asked += 1; return { parsed: answer(), promptTokens: 1, completionTokens: 1 }; } },
    '@/lib/b1b2/level-guard.mjs': { MAX_B1B2_SENTENCE_WORDS: 20, simplifyToB1B2: (value) => value },
    '@/lib/b1b2/observability': { logAiRequest: async (_client, row) => { state.logs.push(row); } },
    '@/lib/b1b2/provider-failure-response': { providerFailureResponse: async () => { throw new Error('not expected'); } },
    '@/lib/b1b2/prompt-guard': { sanitizeLearnerText: (text) => ({ text }), UNTRUSTED_DATA_SYSTEM_RULE: '', wrapLearnerSubmission: (text) => text },
  };
  const exports = {};
  runInNewContext(compiled, { exports, process: { env: apiKey ? { GROQ_API_KEY: apiKey } : {} }, console: { error() {} }, Date,
    require: (name) => { if (!(name in modules)) throw new Error(`Unexpected dependency ${name}`); return modules[name]; } });
  const post = (attempt) => exports.POST({ json: async () => ({ cardId: CARD.id, rewrite, attempt }) });
  return { state, post };
}
const CARD = { id: '11111111-1111-4111-8111-111111111111', prompt_sentence: 'I have moved to Leeds in 2023.', corrected_sentence: 'I moved to Leeds in 2023.', explanation: 'Use the past simple with a finished time.', category: 'tense', mastered: false };

test('when the AI cannot check an answer, the route never says it is wrong', async () => {
  const failures = {
    'provider error': { answer: () => { throw Object.assign(new Error('down'), { status: 503 }); } },
    'broken answer': { answer: () => ({ reason: 'no verdict' }) },
    'no key': { answer: () => ({}), apiKey: '' },
  };
  for (const [name, options] of Object.entries(failures)) {
    for (const attempt of [1, 2]) {
      const { post, state } = loadRoute({ card: CARD, ...options });
      const response = await post(attempt);
      assert.equal(response.status, 200, name);
      assert.equal(response.body.unchecked, true, name);
      // `fixed` is what sets the grade, so an unchecked answer must not have it.
      assert.equal('fixed' in response.body, false, name);
      assert.equal(response.body.retry, false, `${name}: it is not a used try`);
      assert.equal(response.body.correctedSentence, 'I moved to Leeds in 2023.');
      assert.equal(state.logs[0].statusCode, 503, 'the failure is still logged');
    }
  }
});

test('a real "wrong" from the AI is still wrong, and a real "right" is still right', async () => {
  const wrong = loadRoute({ card: CARD, answer: () => ({ fixed: false, reason: 'Use the past simple here.' }) });
  assert.equal((await wrong.post(1)).body.retry, true);
  const second = (await wrong.post(2)).body;
  assert.deepEqual([second.fixed, second.retry, second.unchecked], [false, false, undefined]);
  const right = await loadRoute({ card: CARD, answer: () => ({ fixed: true, reason: 'Good past simple.' }) }).post(1);
  assert.deepEqual([right.body.fixed, right.body.unchecked], [true, undefined]);
});

test('with the AI down, the real word rules never turn a correct answer into a wrong one', async () => {
  // Cards that are not in the course, so no content is needed.
  const marking = createReviewEnricher({});
  const check = ([, prompt, corrected, rewrite], attempt) => loadRoute({
    card: { ...CARD, prompt_sentence: prompt, corrected_sentence: corrected, explanation: '' },
    marking, rewrite, answer: () => { throw new Error('down'); },
  }).post(attempt);
  for (const row of RIGHT_ANSWERS) {
    for (const attempt of [1, 2]) {
      const { body } = await check(row, attempt);
      if (row[4] === 'accept') assert.equal(body.fixed, true, row[3]);
      else assert.deepEqual([body.unchecked, 'fixed' in body], [true, false], row[3]);
    }
  }
  for (const row of WRONG_ANSWERS) {
    const { body } = await check(row, 1);
    assert.notEqual(body.fixed, true, row[3]);
    if (row[4] !== 'refuse') { assert.equal(body.unchecked, true, row[3]); continue; }
    // A proven mistake needs no AI, and the first wrong try never shows the answer.
    assert.deepEqual([body.fixed, body.retry, body.correctedSentence, body.reason], [false, true, null, null], row[3]);
    assert.equal((await check(row, 2)).body.correctedSentence, keepTimePosition(row[1], row[2], row[3]) ?? row[2], row[3]);
  }
});

test('the card shows an unchecked answer without a cross and lets the learner choose the grade', () => {
  assert.match(studio, /We couldn&rsquo;t check your answer\. Compare it with this one:/);
  assert.match(studio, /attempt\.trim\(\) && !unchecked && \(/, 'the red box is only for a checked answer');
  // Our sentence is one of several only when nobody checked a typed answer.
  assert.match(studio, /const compareOnly = unchecked && !hasChoices;/);
  assert.match(studio, /\{compareOnly \? 'One correct answer' : 'Correct answer'\}/);
  assert.match(studio, /\{compareOnly && \(\s*<p[^>]*>Your answer can be different and still be correct\.<\/p>/);
  // No answer, no connection and an error status all end the same way.
  assert.equal((studio.match(/setCheckResult\(UNCHECKED\)/g) ?? []).length, 2);
  // Only a result with `fixed` sets the grade; the rest gets the four buttons.
  assert.match(studio, /'fixed' in checkResult && !checkResult\.retry/);
  assert.doesNotMatch(studio.match(/const UNCHECKED[\s\S]*?};/)[0], /fixed/);
});
