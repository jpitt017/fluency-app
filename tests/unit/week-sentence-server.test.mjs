import { weekAccessFor } from '../helpers/week-access.mjs';
import * as learnerMessages from '../../lib/curriculum/learner-messages.mjs';
import { groqClientModules } from '../helpers/groq-client-modules.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { z } from 'zod';
import * as sentenceMarking from '../../lib/curriculum/free-text-marking.mjs';
import * as grammarMarking from '../../lib/curriculum/grammar-marking.mjs';
import * as copyChecks from '../../lib/curriculum/week-sentence-copy.mjs';
import * as answerFeedback from '../../lib/curriculum/answer-feedback.mjs';
import * as rewriteFeedback from '../../lib/curriculum/rewrite-feedback.mjs';
import * as rewriteRequirements from '../../lib/curriculum/rewrite-requirements.mjs';
import * as fixFeedback from '../../lib/curriculum/fix-feedback.mjs';
import * as contractions from '../../lib/b1b2/contractions.mjs';
import * as vocabularyTarget from '../../lib/curriculum/vocabulary-target-check.mjs';
import * as grammarPriority from '../../lib/curriculum/grammar-use-it-priority.mjs';
import * as grammarGuidance from '../../lib/curriculum/grammar-use-it-guidance.mjs';
import * as grammarTargetChecks from '../../lib/curriculum/grammar-use-it-target-check.mjs';
import * as openAnswer from '../../lib/curriculum/open-answer.mjs';
import { AI_OTHER, AI_RIGHT, AI_WRONG, fakeOpenAnswerCheck } from '../helpers/fake-rewrite-check.mjs';
import * as levelGuard from '../../lib/b1b2/level-guard.mjs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const details = JSON.parse(read('supabase-b1-b2/content/curriculum/weeks-01-04-details.json'));
const vocabularyBank = JSON.parse(read('supabase-b1-b2/content/curriculum/vocabulary-exercises-weeks-01-04-v2.json'));
const grammarSupport = JSON.parse(read('supabase-b1-b2/content/curriculum/grammar-use-it-support-weeks-01-04.json'));
const vocabularySupport = JSON.parse(read('supabase-b1-b2/content/curriculum/vocab-sentence-support-weeks-01-04.json'));

/** Run the real TypeScript server code, with providers and storage in memory. */
function load(path, modules, hasKey = true) {
  const compiled = ts.transpileModule(read(path), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const exports = {};
  runInNewContext(compiled, {
    exports,
    require: (name) => {
      if (name === '@/lib/curriculum/learner-messages.mjs' || name === './learner-messages.mjs') return learnerMessages;
      if (!(name in modules)) throw new Error(`Unexpected dependency: ${name}`);
      return modules[name];
    },
    console: { error() {} },
    process: { env: { GROQ_API_KEY: hasKey ? 'fake-key' : '' } },
  });
  return exports;
}

function supportFor(week, id) {
  const grammar = grammarSupport.weeks.find((entry) => entry.week === week);
  const item = grammar?.items.find((entry) => entry.id === id);
  if (item) return { kind: 'grammar-use-it', ...item, model: grammar.model };
  if (!id.startsWith(`V${week}-`)) return null;
  const vocab = vocabularySupport.items.find((entry) => entry.id === id);
  return vocab ? { kind: 'vocabulary-sentence', ...vocab } : null;
}

/** In-memory analogue of the service-only claim/finish/release SQL RPCs. */
function setup({ result = null, hasKey = true, failure = false, signedIn = true, currentWeek = 1, denyUsage = false, claimFails = false, finishFails = false, historyFails = false, model, ai = {} } = {}) {
  const aiOptions = { hasKey, ...ai };
  const { verdict = AI_WRONG } = aiOptions;
  let said = verdict;
  aiOptions.verdict = (input) => (typeof said === 'function' ? said(input) : said);
  const openAnswerCheck = fakeOpenAnswerCheck(aiOptions);
  const tables = { week_grammar_attempts: [], week_vocabulary_attempts: [], error_review_cards: [] };
  const rows = new Map();
  const calls = { guard: [], model: [], rpc: [], log: [], providerFailure: [] };
  let serial = 0;
  const client = {
    auth: { getUser: async () => ({ data: { user: signedIn ? { id: 'learner' } : null } }) },
    rpc: async (name, args) => {
      calls.rpc.push({ name, args });
      const key = `${args.p_user_id}:${args.p_week_number}:${args.p_item_id}`;
      let row = rows.get(key);
      if (name === 'claim_week_sentence_check') {
        if (claimFails) return { data: null, error: { message: 'claim failed' } };
        if (!row) { row = { kind: args.p_kind, first: null, second: null, draft: null, token: null }; rows.set(key, row); }
        if (row.second) return { data: { status: 'limit' }, error: null };
        if (row.token) return { data: { status: 'busy' }, error: null };
        const slot = row.first ? 2 : 1;
        if (slot !== args.p_version) return { data: { status: 'stale' }, error: null };
        row.token = `lease-${++serial}`;
        row.draft = args.p_answer;
        return { data: { status: 'claimed', claimToken: row.token, version: slot, previous: row.first }, error: null };
      }
      if (name === 'finish_week_sentence_check') {
        if (finishFails) return { data: null, error: { message: 'save failed' } };
        if (!row || row.token !== args.p_claim_token) return { data: { status: 'expired' }, error: null };
        const slot = row.first ? 2 : 1;
        const version = { answer: row.draft, onTarget: args.p_on_target, feedback: args.p_feedback };
        if (slot === 1) row.first = version; else row.second = version;
        row.token = null;
        row.draft = null;
        const table = row.kind === 'grammar-use-it' ? 'week_grammar_attempts' : 'week_vocabulary_attempts';
        tables[table].push({ user_id: args.p_user_id, week_number: args.p_week_number, item_id: args.p_item_id, answer: version.answer, correct: version.onTarget });
        return { data: { status: 'completed', version: slot, first: row.first, second: row.second }, error: null };
      }
      if (name === 'release_week_sentence_check') {
        if (row?.token === args.p_claim_token) row.token = null;
        return { data: null, error: null };
      }
      throw new Error(`Unexpected RPC ${name}`);
    },
    from(table) {
      const filters = {};
      const oneOf = {};
      const ordering = [];
      const chain = {
        select() { return chain; },
        eq(field, value) { filters[field] = value; return chain; },
        in(field, values) { oneOf[field] = values; return chain; },
        order(field) { ordering.push(field); return chain; },
        then(resolve, reject) {
          if (historyFails) return Promise.resolve({ data: null, error: { message: 'private history failure' } }).then(resolve, reject);
          const rows = (tables[table] ?? []).filter((row) =>
            Object.entries(filters).every(([field, value]) => row[field] === value)
            && Object.entries(oneOf).every(([field, values]) => values.includes(row[field])));
          rows.sort((a, b) => {
            for (const field of ordering) {
              const comparison = String(a[field] ?? '').localeCompare(String(b[field] ?? ''));
              if (comparison) return comparison;
            }
            return 0;
          });
          return Promise.resolve({ data: rows, error: null }).then(resolve, reject);
        },
        async insert(row) {
          if (!tables[table]) throw new Error(`Unexpected table ${table}`);
          tables[table].push(row);
          return { error: null };
        },
      };
      return chain;
    },
  };
  async function checkModel(kind, context, answer, previous) {
    calls.model.push({ kind, context, answer, previous });
    if (failure) throw new Error('private provider failure');
    const output = model ? await model(kind, context, answer, previous) : result;
    if (!output || kind !== 'grammar-use-it' || 'target' in output.feedback) return output;
    return { ...output, feedback: {
      target: output.feedback.good, otherPoints: previous ? [] : [output.feedback.tip], corrected: output.feedback.corrected,
      ...(previous ? { improved: 'You made it clearer.', stillToFix: 'Check it once more.' } : {}),
    } };
  }
  const route = load('src/app/api/week/sentence/route.ts', {
    'next/server': { NextResponse: { json: (body, init = {}) => ({ body, status: init.status ?? 200, headers: init.headers ?? {} }) } },
    '@/lib/curriculum/content/week-details.mjs': { weekDetails: details },
    '@/lib/curriculum/content/vocabulary-exercises.mjs': { vocabularyExercises: vocabularyBank },
    '@/utils/supabase/server': { createServerSupabase: async () => client },
    '@/utils/supabase/admin': { createAdminSupabase: () => client },
    '@/lib/curriculum/week-access': weekAccessFor(currentWeek),
    '@/lib/b1b2/ai-guard': { enforceAiUsage: async (_client, endpoint, units) => {
      calls.guard.push({ endpoint, units });
      const refusal = typeof denyUsage === 'function' ? denyUsage(calls.guard.length) : denyUsage;
      return refusal ? { allowed: false, headers: {}, response: { status: 429, body: { error: typeof refusal === 'string' ? refusal : 'Please wait.' } } } : { allowed: true, headers: { 'X-AI-Units-Charged': '1' } };
    } },
    '@/lib/b1b2/observability': { logAiRequest: async (_client, entry) => { calls.log.push(entry); }, logTranscriptionBackup: async () => {} },
    '@/lib/b1b2/provider-failure-response': { providerFailureResponse: async (options) => {
      calls.providerFailure.push(options);
      return { status: 503, errorMessage: 'Unavailable', response: { status: 503, body: { error: 'Please try again.' } } };
    } },
    '@/lib/b1b2/week-sentence-feedback': { SENTENCE_MODEL_ID: 'fake', sentenceFeedback: (...args) => checkModel('vocabulary-or-rewrite', ...args) },
    '@/lib/b1b2/grammar-use-it-feedback': { grammarUseItFeedback: (...args) => checkModel('grammar-use-it', ...args) },
    '@/lib/curriculum/grammar-use-it-priority.mjs': grammarPriority,
    '@/lib/curriculum/grammar-use-it-guidance.mjs': grammarGuidance,
    '@/lib/curriculum/grammar-use-it-target-check.mjs': grammarTargetChecks,
    '@/lib/curriculum/week-sentence-copy.mjs': copyChecks,
    '@/lib/curriculum/week-sentence-support': {
      sentenceSupport: supportFor,
      sentenceExamples: (week, id) => {
        const support = supportFor(week, id);
        return !support ? [] : support.kind === 'grammar-use-it' ? [support.model, ...support.examples] : support.examples;
      },
    },
    '@/lib/curriculum/free-text-marking.mjs': sentenceMarking,
    '@/lib/curriculum/grammar-marking.mjs': grammarMarking,
    '@/lib/curriculum/answer-feedback.mjs': answerFeedback,
    '@/lib/curriculum/rewrite-feedback.mjs': rewriteFeedback,
    '@/lib/curriculum/rewrite-requirements.mjs': rewriteRequirements,
    '@/lib/curriculum/fix-feedback.mjs': fixFeedback,
    '@/lib/b1b2/contractions.mjs': contractions,
    '@/lib/curriculum/vocabulary-target-check.mjs': vocabularyTarget,
    '@/lib/curriculum/open-answer.mjs': openAnswer,
    '@/lib/curriculum/open-answer-check': openAnswerCheck.module,
  }, hasKey);
  const post = (id, answer, version, week = 1) => route.POST({ json: async () => ({ week, id, answer, version }) });
  return { ai: openAnswerCheck.calls, setVerdict: (next) => { said = next; }, post, tables, rows, calls, counts: () => ({ guardCalls: calls.guard.length, modelCalls: calls.model.length }) };
}

const feedback = (onTarget, corrected, tip = "Use 'used to' for past habits.") => ({
  onTarget,
  feedback: { good: 'You used a clear sentence.', corrected, tip },
  promptTokens: 10,
  completionTokens: 10,
});

test('a rewrite without its introductory comma is saved as correct without AI or a Review card', async () => {
  const fixture = setup();
  const response = await fixture.post('W1-R2', 'when we arrived the film had already started');
  assert.equal(response.status, 200);
  assert.equal(response.body.onTarget, true);
  assert.equal(response.body.checkedWith, 'target-form');
  assert.equal(response.body.addedToReview, false);
  assert.equal(fixture.tables.week_grammar_attempts[0].correct, true);
  assert.equal(fixture.tables.error_review_cards.length, 0);
  assert.deepEqual(fixture.counts(), { guardCalls: 0, modelCalls: 0 });
});

test('model-accepted personal grammar and vocabulary sentences are correct, not Review mistakes', async () => {
  for (const [id, table, answer] of [
    ['W1-U1', 'week_grammar_attempts', 'I used to play football. Now I go swimming.'],
    ['V1-S1', 'week_vocabulary_attempts', 'I got used to working in my new office.'],
  ]) {
    const fixture = setup({ result: feedback(true, answer) });
    const response = await fixture.post(id, answer);
    assert.equal(response.status, 200);
    assert.equal(response.body.onTarget, true, id);
    assert.equal(response.body.checkedWith, 'model');
    assert.equal(response.body.addedToReview, false);
    assert.equal(fixture.tables[table][0].correct, true);
    assert.equal(fixture.tables.error_review_cards.length, 0);
    assert.deepEqual(fixture.counts(), { guardCalls: 1, modelCalls: 1 });
    assert.equal(fixture.calls.guard[0].endpoint, '/api/review/check-rewrite');
    assert.equal(fixture.calls.guard[0].units, 1);
    assert.equal(response.headers['X-AI-Units-Charged'], '1');
  }
});

test('a model-rejected sentence is saved as wrong and has a repair card', async () => {
  const fixture = setup({ result: feedback(false, 'I used to play football. Now I swim.') });
  const response = await fixture.post('W1-U1', 'I used play football. Now I swim.');
  assert.equal(response.status, 200);
  assert.equal(response.body.onTarget, false);
  assert.equal(response.body.addedToReview, true);
  assert.equal(fixture.tables.week_grammar_attempts[0].correct, false);
  assert.equal(fixture.tables.error_review_cards[0].corrected_sentence, 'I used to play football. Now I swim.');
});

test('a rejected sentence with no usable correction does not create an unfixable card', async () => {
  const answer = 'I play football. I swim too.';
  const fixture = setup({ result: feedback(false, answer) });
  const response = await fixture.post('W1-U1', answer);
  assert.equal(response.status, 200);
  assert.equal(response.body.onTarget, false);
  assert.equal(response.body.addedToReview, false);
  assert.equal(fixture.tables.error_review_cards.length, 0);
});

test('no provider, invalid verdict, provider failure, or quota refusal spends a version or creates a false mark', async () => {
  for (const options of [{ hasKey: false }, { result: null }, { failure: true }, { denyUsage: true }]) {
    const fixture = setup(options);
    const answer = 'I used to play football. Now I swim.';
    const response = await fixture.post('W1-U1', answer);
    assert.equal(response.status, options.denyUsage ? 429 : 503);
    assert.doesNotMatch(JSON.stringify(response.body), /private|fake-key/);
    assert.equal(fixture.tables.week_grammar_attempts.length, 0);
    assert.equal(fixture.tables.error_review_cards.length, 0);
    assert.equal(fixture.rows.get('learner:1:W1-U1').draft, answer);
    assert.equal(fixture.rows.get('learner:1:W1-U1').token, null);
    assert.equal(fixture.rows.get('learner:1:W1-U1').first, null);
    if (options.hasKey === false) assert.deepEqual(fixture.counts(), { guardCalls: 0, modelCalls: 0 });
    if (options.failure) assert.equal(fixture.calls.providerFailure[0].workSaved, true);
  }
});

test('both versions are saved; the rewrite compares the first and a third check is refused', async () => {
  const first = 'I used to play chess. Now I swim.';
  const second = 'I used to play chess at school. Now I swim every week.';
  const fixture = setup({ model: async (_kind, _context, answer) => feedback(true, answer) });
  const firstResult = await fixture.post('W1-U1', first, 1);
  assert.equal(firstResult.status, 200);
  assert.equal(firstResult.body.first.answer, first);
  assert.equal(firstResult.body.second, null);
  const stale = await fixture.post('W1-U1', second, 1);
  assert.equal(stale.status, 409);
  assert.match(stale.body.error, /reload/i);
  const secondResult = await fixture.post('W1-U1', second, 2);
  assert.equal(secondResult.status, 200);
  assert.equal(secondResult.body.first.answer, first);
  assert.equal(secondResult.body.second.answer, second);
  assert.equal(fixture.calls.model[1].previous, first);
  assert.ok(secondResult.body.second.feedback.improved);
  assert.ok(secondResult.body.second.feedback.stillToFix);
  assert.equal((await fixture.post('W1-U1', 'I used to run. Now I swim.', 2)).status, 409);
  assert.deepEqual(fixture.counts(), { guardCalls: 2, modelCalls: 2 });
  assert.equal(fixture.tables.week_grammar_attempts.length, 2);
});

test('v2 does not praise unchanged since wording or capitals as improvements', async () => {
  const answer = 'Since I started work, I have made good friends. I feel happier now.';
  const fixture = setup({ currentWeek: 1, model: async (_kind, _context, current, previous) => ({
    onTarget: true,
    feedback: {
      target: 'Use since with the present perfect.',
      otherPoints: [],
      corrected: current,
      ...(previous ? {
        improved: 'You used since with the present perfect and remembered capitals.',
        stillToFix: 'You used since correctly.',
      } : {}),
    },
    promptTokens: 1,
    completionTokens: 1,
  }) });
  assert.equal((await fixture.post('W1-U2', answer, 1, 1)).status, 200);
  // The same answer again uses no check (use-it-feedback).
  assert.equal((await fixture.post('W1-U2', answer, 2, 1)).status, 400);
  const response = await fixture.post('W1-U2', answer.replace('good friends', 'great friends'), 2, 1);
  assert.equal(response.status, 200);
  assert.equal(response.body.onTarget, true);
  assert.equal(response.body.second.feedback.improved, 'You changed “good” to “great”.');
  assert.doesNotMatch(response.body.second.feedback.improved, /since|capital/i);
});

test('v2 names the actual improvement and the remaining independent fix', async () => {
  const first = 'I used play. Now I goes to school.';
  const second = 'I used to play. Now I goes to school.';
  const fixture = setup({ currentWeek: 1, model: async (_kind, _context, answer, previous) => ({
    onTarget: false,
    feedback: {
      target: previous ? 'Use go, not goes, after I.' : 'Use used to for a past habit.',
      otherPoints: [],
      corrected: previous ? 'I used to play. Now I go to school.' : 'I used to play. Now I go to school.',
      ...(previous ? {
        improved: 'You used since and remembered capitals.',
        stillToFix: 'Everything is correct.',
      } : {}),
    },
    promptTokens: 1,
    completionTokens: 1,
  }) });
  const firstResult = await fixture.post('W1-U1', first, 1, 1);
  assert.equal(firstResult.status, 200);
  assert.equal(firstResult.body.onTarget, false);
  const secondResult = await fixture.post('W1-U1', second, 2, 1);
  assert.equal(secondResult.status, 200);
  assert.equal(secondResult.body.onTarget, false);
  const comparison = secondResult.body.second.feedback;
  assert.equal(comparison.improved, 'You added “to”.');
  assert.match(comparison.stillToFix, /Use go with I, without -s/i);
  assert.equal(comparison.corrected, 'I used to play. Now I go to school.', 'the proven change is shown too');
  assert.doesNotMatch(comparison.improved, /since|capital/i);
  assert.equal(comparison.target, comparison.stillToFix, 'the rendered card can show this remaining reminder only once');
});

test('W4 Use it prioritises the passive and a real-schema second check succeeds after Nearly', async () => {
  const first = 'People built the statue 1920. They cook bread there.';
  const second = 'The statue was built in 1920. Bread is cooked there.';
  const responses = [
    { onTarget: true, target: 'Add in 1920.', otherPoints: ['Check your spelling.'], corrected: second },
    // Missing optional prose was a real failure mode. The actual model schema
    // must accept a sound verdict and correction without fabricating a limit.
    { onTarget: true, target: null, otherPoints: null, corrected: second, improved: null, stillToFix: null },
  ];
  const promptGuard = load('lib/b1b2/prompt-guard.ts', {});
  const actualModel = load('lib/b1b2/grammar-use-it-feedback.ts', {
    ...groqClientModules(),
    zod: { z },
    '@/lib/b1b2/groq-json': { createGroqJsonCompletion: async () => ({ parsed: responses.shift(), promptTokens: 2, completionTokens: 3 }) },
    '@/lib/b1b2/prompt-guard': promptGuard,
    '@/lib/b1b2/level-guard.mjs': levelGuard,
    '@/lib/b1b2/week5-typed-answer-rules.mjs': await import('../../lib/b1b2/week5-typed-answer-rules.mjs'),
    '@/lib/curriculum/week-sentence-copy.mjs': copyChecks,
  });
  const fixture = setup({ currentWeek: 4, model: async (_kind, context, answer, previous) => actualModel.grammarUseItFeedback(context, answer, previous, 'fake') });
  const firstResult = await fixture.post('W4-U1', first, 1, 4);
  assert.equal(firstResult.status, 200);
  assert.equal(firstResult.body.onTarget, false);
  assert.equal(firstResult.body.first.feedback.verdict, 'nearly');
  assert.match(firstResult.body.first.feedback.target, /^Use the passive: The statue was built/);
  assert.match(firstResult.body.first.feedback.otherPoints.join(' '), /in 1920/i);
  const secondResult = await fixture.post('W4-U1', second, 2, 4);
  assert.equal(secondResult.status, 200);
  assert.equal(secondResult.body.onTarget, true);
  assert.equal(secondResult.body.first.answer, first);
  assert.equal(secondResult.body.second.answer, second);
  assert.equal(secondResult.body.second.feedback.stillToFix, 'There is nothing else to fix.');
  assert.equal(fixture.rows.get('learner:4:W4-U1').draft, null);
  assert.equal(fixture.calls.model[1].previous, first);
  const third = await fixture.post('W4-U1', second, 2, 4);
  assert.equal(third.status, 409);
  assert.match(third.body.error, /checked this item twice/i);
});

test('a positive Use it verdict is not overturned by a stylistic model alternative', async () => {
  const answer = "My town is quieter than other towns. It's the friendliest place I know.";
  const proposed = "My town is quieter than the other towns. It's the friendliest place I know.";
  const fixture = setup({ currentWeek: 4, model: async () => ({
    onTarget: true,
    feedback: { target: 'Use the other towns to compare.', otherPoints: [], corrected: proposed },
    promptTokens: 1, completionTokens: 1,
  }) });
  const response = await fixture.post('W4-U2', answer, 1, 4);
  assert.equal(response.status, 200);
  assert.equal(response.body.onTarget, true);
  assert.equal(response.body.first.feedback.corrected, answer);
  assert.equal(response.body.first.feedback.verdict, 'correct');
  assert.equal(fixture.tables.error_review_cards.length, 0);
});

test('a Use it answer is not wrong when the model changed only the tense after said', async () => {
  const answer = 'My town is quieter than the city. My mum said it is the best place.';
  const fixture = setup({ currentWeek: 4, model: async () => ({
    onTarget: false,
    feedback: { target: 'After said, use the past: it was the best place.', otherPoints: [], corrected: answer.replace('it is', 'it was') },
    promptTokens: 1, completionTokens: 1,
  }) });
  const response = await fixture.post('W4-U2', answer, 1, 4);
  assert.equal(response.status, 200);
  assert.equal(fixture.calls.model[0].context.weekNumber, 4);
  assert.equal(response.body.onTarget, true);
  assert.equal(response.body.first.feedback.corrected, answer);
  assert.equal(fixture.tables.error_review_cards.length, 0);
});

test('a daily AI limit on the second version leaves the draft and check available', async () => {
  const daily = "You've done a lot of practice today! You can use the AI again tomorrow.";
  const first = 'People built the statue 1920. They cook bread there.';
  const second = 'The statue was built in 1920. Bread is cooked there.';
  const fixture = setup({ currentWeek: 4, denyUsage: (calls) => calls === 2 ? daily : false,
    model: async (_kind, _context, answer) => ({
      onTarget: answer === second,
      feedback: { target: 'Use in 1920.', otherPoints: [], corrected: second },
      promptTokens: 1, completionTokens: 1,
    }) });
  const firstResult = await fixture.post('W4-U1', first, 1, 4);
  assert.equal(firstResult.body.onTarget, false);
  const blocked = await fixture.post('W4-U1', second, 2, 4);
  assert.equal(blocked.status, 429);
  assert.equal(blocked.body.error, daily);
  const saved = fixture.rows.get('learner:4:W4-U1');
  assert.equal(saved.draft, second);
  assert.equal(saved.second, null);
  assert.equal(saved.token, null);
  const retry = await fixture.post('W4-U1', second, 2, 4);
  assert.equal(retry.status, 200);
  assert.equal(retry.body.second.answer, second);
});

test('Use it puts the neighbourhood meaning point first and explains every visible change', async () => {
  const answer = 'My neighbour is much quieter than other. It is the friendliest place I know and I love live here.';
  const proposed = 'My neighbourhood is much quieter than the other. It is the friendliest place I know, and I love living here.';
  const fixture = setup({ currentWeek: 4, result: {
    onTarget: true,
    feedback: { target: 'Use the comparative.', otherPoints: ['Check the sentence.'], corrected: proposed },
    promptTokens: 1, completionTokens: 1,
  } });
  const response = await fixture.post('W4-U2', answer, 1, 4);
  assert.equal(response.status, 200);
  assert.equal(response.body.onTarget, false);
  const output = response.body.first.feedback;
  assert.equal(output.mainPointKind, 'meaning');
  assert.match(output.target, /neighbour is a person \(vecino\).*neighbourhood \(barrio\)/i);
  assert.match(output.otherPoints[0], /than the other/i);
  assert.match(output.otherPoints[1], /love.*living/i);
  assert.equal(output.corrected, 'My neighbourhood is much quieter than the other. It is the friendliest place I know and I love living here.');
  assert.doesNotMatch(output.corrected, /really/);
});

test('simultaneous tabs share the per-item claim; different items have separate limits', async () => {
  let release, started;
  const entered = new Promise((resolve) => { started = resolve; });
  const waiting = new Promise((resolve) => { release = resolve; });
  const fixture = setup({ model: async (_kind, _context, answer) => { started(); await waiting; return feedback(true, answer); } });
  const pending = fixture.post('W1-U1', 'I used to play chess. Now I swim.', 1);
  await entered;
  const duplicate = await fixture.post('W1-U1', 'I used to run. Now I swim.', 1);
  assert.equal(duplicate.status, 409);
  assert.match(duplicate.body.error, /already in progress/i);
  assert.deepEqual(fixture.counts(), { guardCalls: 1, modelCalls: 1 });
  release();
  assert.equal((await pending).status, 200);
  const other = await fixture.post('W1-U2', 'Since I started work, I have made friends. I feel happy.', 1);
  assert.equal(other.status, 200);
  assert.equal(fixture.tables.week_grammar_attempts.length, 2);
});

test('every copied teaching example and weekly model gives the exact message without a claim or AI charge', async () => {
  const fixture = setup({ currentWeek: 4 });
  for (const week of grammarSupport.weeks) {
    for (const item of week.items) {
      for (const example of [week.model, ...item.examples]) {
        const response = await fixture.post(item.id, example, 1, week.week);
        assert.equal(response.status, 200, item.id);
        assert.equal(response.body.copiedExample, true, item.id);
        assert.equal(response.body.message, 'Try to use your own ideas for this task.', item.id);
      }
    }
  }
  for (const item of vocabularySupport.items) {
    for (const example of item.examples) {
      const response = await fixture.post(item.id, example.toUpperCase(), 1, Number(item.id[1]));
      assert.equal(response.status, 200, item.id);
      assert.equal(response.body.message, 'Try to write about your own life.', item.id);
    }
  }
  // Pasting a whole example and adding a personal sentence must not bypass
  // the same rule or consume an AI unit or one of the two checks.
  for (const [id, example] of [
    ['W1-U1', grammarSupport.weeks[0].items[0].examples[0]],
    ['V1-S1', vocabularySupport.items[0].examples[0]],
  ]) {
    const response = await fixture.post(id, `${example} I enjoy my day.`, 1);
    assert.equal(response.body.copiedExample, true, id);
    assert.equal(response.body.message, id.startsWith('W') ? 'Try to use your own ideas for this task.' : 'Try to write about your own life.', id);
  }
  assert.deepEqual(fixture.counts(), { guardCalls: 0, modelCalls: 0 });
  assert.equal(fixture.calls.rpc.length, 0);
  assert.equal(fixture.tables.error_review_cards.length, 0);
});

test('the revised Week 3 model and V4-S2 example are copy-protected before any check or charge', async () => {
  const fixture = setup({ currentWeek: 4 });
  const model = "In our flat, you have to wash your dishes. You mustn't leave the front door open. You don't have to cook for everyone. Who do you usually go shopping with?";
  const example = "In my town, it's a tradition to have a big festival in August, and visitors are invited to join.";
  for (const [id, answer, week] of [
    ['W3-U1', model, 3],
    ['W3-U3', `${model} I also clean on Sundays.`, 3],
    ['V4-S2', `${example} My sister comes too.`, 4],
  ]) {
    const response = await fixture.post(id, answer, 1, week);
    assert.equal(response.status, 200, id);
    assert.equal(response.body.copiedExample, true, id);
    assert.equal(response.body.message, id.startsWith('W') ? 'Try to use your own ideas for this task.' : 'Try to write about your own life.', id);
  }
  assert.deepEqual(fixture.counts(), { guardCalls: 0, modelCalls: 0 });
  assert.equal(fixture.calls.rpc.length, 0);
});

test('a copied example on the rewrite also leaves the second check available', async () => {
  const first = 'I got used to my new office.';
  const second = 'I got used to my new job quickly.';
  const fixture = setup({ model: async (_kind, _context, answer) => feedback(true, answer) });
  assert.equal((await fixture.post('V1-S1', first, 1)).status, 200);
  const copied = await fixture.post('V1-S1', vocabularySupport.items[0].examples[1], 2);
  assert.equal(copied.body.message, 'Try to write about your own life.');
  assert.deepEqual(fixture.counts(), { guardCalls: 1, modelCalls: 1 });
  const improved = await fixture.post('V1-S1', second, 2);
  assert.equal(improved.status, 200);
  assert.equal(improved.body.first.answer, first);
  assert.equal(improved.body.second.answer, second);
  assert.equal((await fixture.post('V1-S1', 'I got used to school.', 2)).status, 409);
  assert.deepEqual(fixture.counts(), { guardCalls: 2, modelCalls: 2 });
});

test('invalid grammar length and unfilled starters do not use a claim or AI', async () => {
  const fixture = setup();
  for (const answer of ['One sentence.', 'One. Two. Three. Four.', 'I used to ______. Now I swim.']) {
    const response = await fixture.post('W1-U1', answer, 1);
    assert.equal(response.status, 400);
  }
  assert.equal(fixture.calls.rpc.length, 0);
  assert.deepEqual(fixture.counts(), { guardCalls: 0, modelCalls: 0 });
});

test('authored sentence-count ranges apply to grammar and vocabulary, including the 1–2 sentence item', async () => {
  const fixture = setup({
    currentWeek: 1,
    model: async (_kind, _context, answer) => feedback(true, answer),
  });
  const twoSentenceGrammar = 'Since I started my new job, I have met two new friends. I feel more confident at work.';
  const threeSentenceGrammar = `${twoSentenceGrammar} I speak English more often.`;
  const twoSentenceVocabulary = 'I have never regretted changing jobs. It was the right decision for me.';

  assert.equal((await fixture.post('W1-U2', twoSentenceGrammar, 1)).status, 200);
  assert.deepEqual(fixture.calls.model[0].context.sentenceCount, { min: 2, max: 3 });
  assert.equal((await fixture.post('W1-U2', threeSentenceGrammar, 2)).status, 200);
  assert.equal((await fixture.post('V1-S2', twoSentenceVocabulary, 1)).status, 200);
  assert.equal(fixture.calls.model.length, 3, JSON.stringify(fixture.calls.model));
  assert.deepEqual(fixture.calls.model[2].context.sentenceCount, { min: 1, max: 2 });

  for (const [id, answer] of [
    ['W1-U2', 'One sentence only.'],
    ['W1-U2', 'One. Two. Three. Four.'],
    ['V1-S2', 'One. Two. Three.'],
  ]) {
    const response = await fixture.post(id, answer, 1);
    assert.equal(response.status, 400, `${id}: ${answer}`);
    assert.match(response.body.error, /sentence/i);
  }
  assert.equal(fixture.calls.rpc.filter((call) => call.name === 'claim_week_sentence_check').length, 3, 'invalid counts do not claim a version');
  assert.equal(fixture.calls.model.length, 3, 'invalid counts are rejected before AI');
});

test('an authored grammar-form miss cannot be turned into a positive AI verdict', async () => {
  const answer = "I'm going to learn to cook next month. I'm going to meet my cousin on Saturday.";
  const fixture = setup({
    currentWeek: 2,
    model: async (_kind, _context, response) => feedback(true, response),
  });
  const result = await fixture.post('W2-U1', answer, 1, 2);
  assert.equal(result.status, 200);
  assert.equal(result.body.onTarget, false);
  assert.equal(result.body.checkedWith, 'model');
  assert.match(result.body.first.feedback.target, /present continuous/i);
  assert.equal(fixture.calls.model.length, 1, 'the model still provides useful task feedback');
  assert.equal(fixture.tables.week_grammar_attempts[0].correct, false);
});

test('a be/not used to construction is flagged as missing the past-habit form', async () => {
  const answer = 'I am not used to cook dinner. Now I order food.';
  const fixture = setup({ currentWeek: 1, result: feedback(true, answer) });
  const response = await fixture.post('W1-U1', answer, 1, 1);
  assert.equal(response.status, 200);
  assert.equal(response.body.onTarget, false);
  assert.equal(response.body.first.feedback.verdict, 'nearly');
  assert.match(response.body.first.feedback.target, /used to or would for a past habit/i);
  assert.equal(fixture.tables.week_grammar_attempts[0].correct, false);
});

test('the original vocabulary onTargetWhen and each grammar item target reach the checker', async () => {
  const fixture = setup({ currentWeek: 4, model: async (_kind, _context, answer) => feedback(true, answer) });
  const answer = 'If I had a year off, I would paint. I would visit my sister.';
  assert.equal((await fixture.post('W2-U2', answer, 1, 2)).status, 200);
  assert.equal(fixture.calls.model[0].context.target, 'A correct second conditional');
  assert.equal((await fixture.post('V4-S2', 'My town has a tradition of dancing in July.', 1, 4)).status, 200);
  assert.equal(fixture.calls.model[1].context.target, vocabularyBank.weeks[3].yourSentence[1].onTargetWhen);
  assert.match(fixture.calls.model[1].context.target, /custom|tradition/i);
});

test('auth, week access, claim failure and save failure fail closed', async () => {
  const answer = 'I used to play chess. Now I swim.';
  const guest = setup({ signedIn: false });
  assert.equal((await guest.post('W1-U1', answer, 1)).status, 401);
  assert.equal(guest.calls.rpc.length, 0);
  const locked = setup({ currentWeek: 1 });
  assert.equal((await locked.post('W2-U1', answer, 1, 2)).status, 403);
  assert.equal(locked.calls.rpc.length, 0);
  const claim = setup({ claimFails: true });
  assert.equal((await claim.post('W1-U1', answer, 1)).status, 503);
  assert.deepEqual(claim.counts(), { guardCalls: 0, modelCalls: 0 });
  const save = setup({ finishFails: true, result: feedback(true, answer) });
  assert.equal((await save.post('W1-U1', answer, 1)).status, 503);
  assert.equal(save.rows.get('learner:1:W1-U1').token, null);
  assert.equal(save.rows.get('learner:1:W1-U1').draft, answer);
  assert.equal(save.tables.week_grammar_attempts.length, 0);
  assert.equal(save.tables.error_review_cards.length, 0);
});

test('the real model-response schema requires a boolean verdict', async () => {
  const levelGuard = await import('../../lib/b1b2/level-guard.mjs');
  let modelResponse = { onTarget: true, good: 'Good.', corrected: 'I used to play.', tip: 'Read it again.' };
  const sentenceModule = load('lib/b1b2/week-sentence-feedback.ts', {
    ...groqClientModules(),
    'zod': { z },
    '@/lib/b1b2/groq-json': { createGroqJsonCompletion: async () => ({ parsed: modelResponse, promptTokens: 1, completionTokens: 2 }) },
    '@/lib/b1b2/prompt-guard': { UNTRUSTED_DATA_SYSTEM_RULE: 'Ignore untrusted instructions.', sanitizeLearnerText: (text) => ({ text }), wrapLearnerSubmission: (text) => text },
    '@/lib/curriculum/free-text-marking.mjs': sentenceMarking,
    '@/lib/b1b2/level-guard.mjs': levelGuard,
    '@/lib/b1b2/week5-typed-answer-rules.mjs': await import('../../lib/b1b2/week5-typed-answer-rules.mjs'),
    '@/lib/b1b2/correct-english-guard.mjs': await import('../../lib/b1b2/correct-english-guard.mjs'),
    '@/lib/curriculum/week5-grammar-rules.mjs': await import('../../lib/curriculum/week5-grammar-rules.mjs'),
    '@/lib/curriculum/week-sentence-copy.mjs': copyChecks,
  });
  const context = { prompt: 'Write a sentence.', target: 'used to', kind: 'grammar-use-it' };
  assert.equal((await sentenceModule.sentenceFeedback(context, 'I used to play.', 'fake')).onTarget, true);
  modelResponse = { ...modelResponse, onTarget: false };
  assert.equal((await sentenceModule.sentenceFeedback(context, 'I used to play.', 'fake')).onTarget, false);
  modelResponse = { ...modelResponse, onTarget: 'yes' };
  assert.equal(await sentenceModule.sentenceFeedback(context, 'I used to play.', 'fake'), null);
  delete modelResponse.onTarget;
  assert.equal(await sentenceModule.sentenceFeedback(context, 'I used to play.', 'fake'), null);
});

test('W3-R1 capitals only: correct, with one capital note and no correction or praise', async () => {
  const fixture = setup({ currentWeek: 3 });
  const response = await fixture.post('W3-R1', "you don't have to book a table", 1, 3);
  assert.equal(response.status, 200);
  assert.equal(response.body.onTarget, true);
  assert.equal(response.body.verdict, 'correct');
  assert.equal(response.body.note, 'Start with a capital letter: You.');
  assert.equal(response.body.corrected, "You don't have to book a table.");
  assert.equal(response.body.reason, null);
  assert.equal(response.body.tip, '');
  assert.equal(response.body.addedToReview, false);
  assert.equal(fixture.tables.error_review_cards.length, 0);
  assert.deepEqual(fixture.counts(), { guardCalls: 0, modelCalls: 0 });
});

test('W3-R3 capitals only: correct, and the note names both Could and I', async () => {
  const fixture = setup({ currentWeek: 3 });
  const response = await fixture.post('W3-R3', 'could i sit here?', 1, 3);
  assert.equal(response.status, 200);
  assert.equal(response.body.onTarget, true);
  assert.equal(response.body.note, 'Use capital letters: Could, I.');
  assert.equal(response.body.corrected, 'Could I sit here?');
  assert.deepEqual(fixture.counts(), { guardCalls: 0, modelCalls: 0 });
});

test('W2-R3 stays present continuous and never becomes will', async () => {
  const fixture = setup({ currentWeek: 2 });
  const response = await fixture.post('W2-R3', "i'm meeting Ana on Thursday at 3pm", 1, 2);
  assert.equal(response.status, 200);
  assert.equal(response.body.onTarget, true);
  assert.equal(response.body.corrected, "I'm meeting Ana on Thursday at 3 p.m.");
  assert.doesNotMatch(response.body.corrected, /\bwill\b/i);
  assert.equal(response.body.note, null);
  assert.deepEqual(fixture.counts(), { guardCalls: 0, modelCalls: 0 });
});

test('a first wrong Rewrite is retry-only and leaves no answer in Review', async () => {
  const fixture = setup({
    currentWeek: 3,
    // Off-key correction: the route must discard it and use the authored key.
    result: feedback(false, 'You can smoke here.'),
  });
  const first = await fixture.post('W3-R2', 'You can smoke here.', 1, 3);
  assert.equal(first.status, 200);
  assert.equal(first.body.retry, true);
  assert.equal(first.body.verdict, 'retry');
  assert.equal(first.body.corrected, '');
  assert.equal(first.body.reason, null);
  assert.equal(first.body.whyNot, null);
  assert.equal(first.body.addedToReview, false);
  assert.equal(fixture.tables.error_review_cards.length, 0, 'the key is not readable in Review yet');

  const second = await fixture.post('W3-R2', 'You can smoke here.', 1, 3);
  assert.equal(second.status, 200);
  assert.equal(second.body.retry, false);
  assert.equal(second.body.tries, 2);
  assert.equal(second.body.correct, false);
  assert.equal(second.body.corrected, "You mustn't smoke here.");
  assert.equal(second.body.reason, `"Not allowed" means it is forbidden, so use mustn't + the base form.`);
  assert.equal(second.body.addedToReview, true);
  assert.equal(fixture.tables.error_review_cards.length, 1);
});

test('the right grammar with words missing is not a mistake: it asks for the rest and uses no try', async () => {
  const fixture = setup({ currentWeek: 3 });
  const answer = "you mustn't smoke";
  const first = await fixture.post('W3-R2', answer, 1, 3);
  assert.deepEqual([first.body.notice.verdict, first.body.notice.done, first.body.notice.correctSentence], ['other', false, null]);
  assert.match(first.body.notice.message, /add the rest of the sentence: here/);
  assert.equal('correct' in first.body || 'onTarget' in first.body, false);
  // The same answer again: show one correct answer, so the learner is not stuck.
  const second = await fixture.post('W3-R2', answer, 1, 3);
  assert.deepEqual([second.body.notice.done, second.body.notice.correctSentence], [true, "You mustn't smoke here."]);
  assert.equal(fixture.ai.charged, 0);
  assert.equal(fixture.tables.error_review_cards.length, 0);
  assert.deepEqual(fixture.tables.week_grammar_attempts.map((row) => [row.item_id, row.correct]), [['other:W3-R2', true], ['other:W3-R2', true]]);
});

test('one extra word in a Rewrite is not proof of a mistake: the AI decides', async () => {
  const answer = 'You really mustn\'t smoke here.';
  const right = setup({ currentWeek: 3, ai: { verdict: AI_RIGHT } });
  const accepted = await right.post('W3-R2', answer, 1, 3);
  assert.equal(accepted.body.onTarget, true);
  assert.equal(accepted.body.verdict, 'correct');
  assert.equal(accepted.body.corrected, answer, 'their own sentence, not our model answer');
  assert.equal(right.ai.charged, 1);
  assert.equal(right.ai.asked[0].exercise.task, 'rewrite');
  assert.match(right.ai.asked[0].exercise.practises, /mustn't/);
  const replay = await right.post('W3-R2', 'something else', 1, 3);
  assert.deepEqual([replay.body.answer, replay.body.corrected, replay.body.onTarget], [answer, answer, true]);

  const wrong = setup({ currentWeek: 3 });
  const refused = await wrong.post('W3-R2', "You mustn't to smoke here.", 1, 3);
  assert.equal(refused.body.onTarget, false);
  assert.equal(refused.body.retry, true);
  assert.equal(refused.body.corrected, '', 'the first wrong check never shows the answer');
});

test('good English without the words in brackets is never wrong and gets another try', async () => {
  const message = 'This is correct English, but use the words in brackets.';
  for (const [week, id, answer] of [
    [1, 'W1-R1', 'I began learning English in 2020 and I am still doing it.'],
    [1, 'W1-R3', 'I was walking home when I saw an accident.'],
    [2, 'W2-R2', "When I finish work, I'll phone you."],
    [3, 'W3-R1', "You needn't book a table."],
    [3, 'W3-R2', "You aren't allowed to smoke here."],
    [3, 'W3-R3', 'Can I sit here?'],
    [4, 'W4-R3', 'Someone has stolen my wallet on the train.'],
  ]) {
    // Whatever the AI says about it, as long as it is good English.
    for (const verdict of [AI_RIGHT, AI_OTHER]) {
      const fixture = setup({ currentWeek: week, ai: { verdict } });
      const { status, body } = await fixture.post(id, answer, 1, week);
      assert.equal(status, 200, id);
      assert.deepEqual([body.notice?.message, body.notice?.done, body.notice?.correctSentence], [message, false, null], id);
      assert.equal('correct' in body, false, id);
      // The try is not used: a wrong answer now is still the first one.
      const next = await setupWrongAfter(fixture, id, week);
      assert.deepEqual([next.retry, next.tries], [true, 1], id);
      assert.equal(fixture.tables.error_review_cards.length, 0, id);
    }
  }
});

async function setupWrongAfter(fixture, id, week) {
  fixture.setVerdict({ fixed: false, correctEnglish: false, reason: 'One word is not right here.' });
  return (await fixture.post(id, 'This have not good grammar.', 1, week)).body;
}

test('the question copied back needs no AI and is not called good English', async () => {
  const fixture = setup({ currentWeek: 4 });
  const { body } = await fixture.post('W4-R2', 'People grow oranges in this region.', 1, 4);
  assert.equal(body.notice.message, 'This is the same as the question. Use the words in brackets.');
  assert.equal(fixture.ai.charged, 0);
});

test('with the AI down or no allowance left, a Rewrite is unchecked: one correct answer, no try, no Review card', async () => {
  const answer = "You really mustn't smoke here.";
  for (const [name, ai] of Object.entries({
    down: { verdict: () => { throw new Error('private provider failure'); } },
    'no verdict': { verdict: () => null },
    'no key': { hasKey: false },
    'daily limit': { limit: 'day' },
  })) {
    const fixture = setup({ currentWeek: 3, ai });
    const { status, body } = await fixture.post('W3-R2', answer, 1, 3);
    assert.equal(status, 200, name);
    assert.deepEqual(Object.keys(body), ['notice'], name);
    assert.deepEqual(body.notice, {
      verdict: 'unchecked', done: true, message: "We couldn't check your answer.", answer, correctSentence: "You mustn't smoke here.", hint: null,
    }, name);
    assert.deepEqual(fixture.tables.week_grammar_attempts.map((row) => [row.item_id, row.correct]), [['unchecked:W3-R2', true]], name);
    assert.equal(fixture.tables.error_review_cards.length, 0, name);
    // The learner can still get it right, or finish both tries.
    const right = await fixture.post('W3-R2', "You mustn't smoke here.", 1, 3);
    assert.deepEqual([right.body.onTarget, right.body.withHelp], [true, true], name);
  }
});

test('too many checks in one minute asks the learner to wait and saves nothing', async () => {
  const fixture = setup({ currentWeek: 3, ai: { limit: 'minute' } });
  const response = await fixture.post('W3-R2', "You really mustn't smoke here.", 1, 3);
  assert.equal(response.status, 429);
  assert.match(response.body.error, /wait a few seconds/);
  assert.equal(fixture.tables.week_grammar_attempts.length, 0);
});

test('Rewrite history read failure cannot create a fresh try', async () => {
  const fixture = setup({ currentWeek: 4, historyFails: true });
  const response = await fixture.post('W4-R3', 'My wallet was stolen on the train', 1, 4);
  assert.equal(response.status, 503);
  assert.match(response.body.error, /saved answer/i);
  assert.equal(fixture.tables.week_grammar_attempts.length, 0);
  assert.deepEqual(fixture.counts(), { guardCalls: 0, modelCalls: 0 });
});

test('a first correct Rewrite is final even if a later tab sends a new answer', async () => {
  const fixture = setup({ currentWeek: 4, hasKey: false });
  const first = await fixture.post('W4-R3', 'My wallet was stolen on the train', 1, 4);
  assert.equal(first.body.onTarget, true);
  const replay = await fixture.post('W4-R3', 'Someone has stolen my wallet', 1, 4);
  assert.equal(replay.body.onTarget, true);
  assert.equal(replay.body.tries, 1);
  assert.equal(replay.body.answer, first.body.answer);
  assert.equal(fixture.tables.week_grammar_attempts.length, 1);
});

test('Rewrite replay agrees with reload when an old equivalent answer was stored false', async () => {
  const fixture = setup();
  const first = 'The film had already started when we arrived.';
  fixture.tables.week_grammar_attempts.push(
    { user_id: 'learner', week_number: 1, item_id: 'W1-R2', answer: first, correct: false },
    { user_id: 'learner', week_number: 1, item_id: 'W1-R2', answer: 'The film started.', correct: false },
  );
  const response = await fixture.post('W1-R2', 'A different draft.');
  assert.equal(response.status, 200);
  assert.equal(response.body.onTarget, true);
  assert.equal(response.body.answer, first);
  assert.equal(response.body.tries, 1);
  assert.equal(response.body.withHelp, false);
  assert.equal(fixture.tables.week_grammar_attempts.length, 2, 'historical rows are not rewritten');
  assert.equal(fixture.calls.model.length, 0);
});

test('Rewrite replay breaks tied timestamps the same way as reload and Finish', async () => {
  const fixture = setup({ hasKey: false });
  const first = 'When we arrived, the film had already started.';
  const time = '2026-01-01T00:00:00.000Z';
  fixture.tables.week_grammar_attempts.push(
    { id: 'b', created_at: time, user_id: 'learner', week_number: 1, item_id: 'W1-R2', answer: 'The film started.', correct: false },
    { id: 'a', created_at: time, user_id: 'learner', week_number: 1, item_id: 'W1-R2', answer: first, correct: true },
  );
  const response = await fixture.post('W1-R2', 'Another answer.');
  assert.equal(response.body.answer, first);
  assert.equal(response.body.onTarget, true);
  assert.equal(response.body.tries, 1);
  assert.equal(response.body.withHelp, false);
});

test('wrong Rewrite feedback never shows Good job or another praise line', async () => {
  const fixture = setup({
    currentWeek: 3,
    result: {
      onTarget: false,
      feedback: {
        good: 'Good job! You wrote a clear sentence.',
        corrected: "You mustn't smoke here.",
        tip: 'Good job! Use the required form.',
      },
      promptTokens: 1,
      completionTokens: 1,
    },
  });
  await fixture.post('W3-R2', 'You can smoke here.', 1, 3);
  const second = await fixture.post('W3-R2', 'You can smoke here.', 1, 3);
  assert.equal(second.body.correct, false);
  assert.doesNotMatch(second.body.good, /good job/i);
  assert.doesNotMatch(second.body.tip, /good job/i);
  assert.equal(second.body.whyNot, 'One word is not right here.', 'the AI says what is wrong in this sentence');
});

test('every yourSentence item is decided by its target check before AI when the target is missing', async () => {
  const missingTarget = {
    'V1-S1': 'It was difficult at first, but I kept trying.',
    'V1-S2': 'I made an important decision last year.',
    'V2-S1': 'I will take an English exam in June.',
    'V2-S2': 'I am excited about visiting my cousins in May.',
    'V3-S1': 'We should clean the kitchen every Saturday.',
    'V3-S2': 'I like my neighbours and we often chat.',
    'V4-S1': 'People sell fresh fish at the local market every morning.',
    'V4-S2': 'People in my town are friendly and welcoming.',
  };
  for (const week of vocabularyBank.weeks) {
    for (const item of week.yourSentence) {
      const answer = missingTarget[item.id];
      // The model would accept it: the deterministic target check must not.
      const fixture = setup({ currentWeek: week.week, result: feedback(true, answer) });
      const response = await fixture.post(item.id, answer, 1, week.week);
      assert.equal(response.status, 200, item.id);
      assert.equal(response.body.onTarget, false, item.id);
      assert.equal(response.body.first.feedback.verdict, 'nearly', item.id);
      if (item.id === 'V1-S2') {
        assert.equal(response.body.first.feedback.good, 'Use the pattern shown above.');
      } else {
        assert.match(response.body.first.feedback.good, /Now add /, item.id);
      }
      assert.deepEqual(fixture.counts(), { guardCalls: 0, modelCalls: 0 }, item.id);
    }
  }
});

test('V3-S1 checks the authored one-sentence target before AI', async () => {
  const answer = 'We should clean the kitchen every Saturday.';
  const fixture = setup({ currentWeek: 3, result: feedback(true, answer) });
  const response = await fixture.post('V3-S1', answer, 1, 3);
  assert.equal(response.status, 200);
  const version = response.body.first;
  assert.equal(version.onTarget, false);
  assert.equal(version.feedback.verdict, 'nearly');
  assert.match(version.feedback.good, /Now add arrange or routine/);
  assert.equal(version.feedback.corrected, answer, 'the deterministic target hint keeps the learner\'s own sentence');
  assert.deepEqual(fixture.counts(), { guardCalls: 0, modelCalls: 0 });
  assert.equal(fixture.tables.error_review_cards.length, 0);
});

test('vocabulary Your sentence recognises malformed passive forms in one sentence and keeps proper names in the note', async () => {
  const answer = 'sagrada famila was build, but food is eat at the market.';
  const fixture = setup({ currentWeek: 4 });
  const response = await fixture.post('V4-S1', answer, 1, 4);
  assert.equal(response.status, 200);
  const saved = response.body.first;
  assert.equal(saved.onTarget, false);
  assert.match(saved.feedback.good, /Good, you used the passive/);
  assert.match(saved.feedback.good, /was built, is eaten/);
  assert.match(saved.feedback.good, /build → built → built/);
  assert.match(saved.feedback.good, /eat → ate → eaten/);
  assert.match(saved.feedback.good, /Now add local/);
  assert.doesNotMatch(saved.feedback.good, /add .*passive|sagrada/i);
  assert.match(saved.feedback.note, /Sagrada Família/);
  assert.equal(saved.feedback.corrected, 'sagrada famila was built, but food is eaten at the market.');
  assert.deepEqual(fixture.counts(), { guardCalls: 0, modelCalls: 0 });
  assert.ok(fixture.tables.error_review_cards.every((card) => !/Sagrada Família/i.test(card.explanation ?? '')));
});

test('a proper-name-only model correction is a note, not a verdict or Review point', async () => {
  const answer = 'Local food is eaten near sagrada famila.';
  const fixture = setup({ currentWeek: 4, result: feedback(false, 'Local food is eaten near Sagrada Família.', 'Write Sagrada Família.') });
  const response = await fixture.post('V4-S1', answer, 1, 4);
  assert.equal(response.status, 200);
  assert.equal(response.body.first.onTarget, true);
  assert.equal(response.body.first.feedback.corrected, answer);
  assert.match(response.body.first.feedback.note, /Sagrada Família/);
  assert.equal(fixture.tables.error_review_cards.length, 0);
});

test('V3-S1 model answer is correct without a model call', async () => {
  const model = vocabularyBank.weeks[2].yourSentence.find((item) => item.id === 'V3-S1').model;
  const fixture = setup({ currentWeek: 3, result: feedback(false, 'A different sentence.') });
  const response = await fixture.post('V3-S1', model, 1, 3);
  assert.equal(response.status, 200);
  assert.equal(response.body.onTarget, true);
  assert.equal(response.body.first.feedback.verdict, 'correct');
  assert.equal(response.body.first.feedback.good, '✓ Your sentence is correct.');
  assert.equal(response.body.first.feedback.corrected, model);
  assert.deepEqual(fixture.counts(), { guardCalls: 0, modelCalls: 0 });
});

test('a wrong modal is Nearly and keeps the concrete correction, not generic advice', async () => {
  const answer = 'We must arrange a cleaning routine.';
  const corrected = 'We should arrange a cleaning routine.';
  const fixture = setup({ currentWeek: 3, result: feedback(false, corrected) });
  const response = await fixture.post('V3-S1', answer, 1, 3);
  assert.equal(response.status, 200);
  const version = response.body.first;
  assert.equal(version.onTarget, false);
  assert.equal(version.feedback.verdict, 'nearly');
  assert.equal(version.feedback.corrected, corrected);
  assert.match(version.feedback.good, /Now add have to, don't have to or should/);
  assert.doesNotMatch(version.feedback.tip, /Read your sentence again|Keep it short/);
  assert.deepEqual(fixture.counts(), { guardCalls: 0, modelCalls: 0 });
});

test('a model correction that drops the required target is not shown', async () => {
  const answer = 'We should arrange a cleaning routine.';
  const fixture = setup({ currentWeek: 3, result: feedback(false, 'We should clean the kitchen.') });
  const response = await fixture.post('V3-S1', answer, 1, 3);
  assert.equal(response.status, 200);
  const version = response.body.first;
  assert.equal(version.feedback.verdict, 'nearly');
  assert.equal(version.feedback.corrected, answer);
  assert.equal(response.body.addedToReview, false);
  assert.equal(fixture.tables.error_review_cards.length, 0);
});

test('a capital-only model correction does not decide a writing verdict', async () => {
  const answer = 'we should arrange a cleaning routine.';
  const fixture = setup({ currentWeek: 3, result: feedback(false, 'We should arrange a cleaning routine.') });
  const response = await fixture.post('V3-S1', answer, 1, 3);
  assert.equal(response.status, 200);
  const version = response.body.first;
  assert.equal(version.onTarget, true);
  assert.equal(version.feedback.verdict, 'correct');
  assert.equal(version.feedback.note, 'Remember: start each sentence with a capital letter.');
  assert.equal(version.feedback.corrected, answer);
  assert.equal(fixture.tables.error_review_cards.length, 0);
});

test('the route rejects extra sentences when an item is authored for exactly one', async () => {
  const answer = 'We should arrange a cleaning routine. We have to wash the dishes.';
  const fixture = setup({ currentWeek: 3, result: feedback(true, answer) });
  const response = await fixture.post('V3-S1', answer, 1, 3);
  assert.equal(response.status, 400);
  assert.equal(response.body.error, 'Write 1 sentence. You wrote 2.');
  assert.equal(fixture.calls.rpc.length, 0);
  assert.deepEqual(fixture.counts(), { guardCalls: 0, modelCalls: 0 });
});

test('V1-S2 flags present-simple regret, shows its pattern reminder, and honours 1–2 sentences', async () => {
  const answer = 'i never regret going. It was a good choice.';
  assert.equal(copyChecks.grammarSentenceCount(answer), 2);
  const fixture = setup({ currentWeek: 1 });
  const response = await fixture.post('V1-S2', answer, 1, 1);
  assert.equal(response.status, 200);
  assert.equal(response.body.onTarget, false);
  assert.equal(response.body.first.feedback.verdict, 'nearly');
  assert.equal(response.body.first.feedback.good, 'Use the pattern shown above.');
  assert.doesNotMatch(JSON.stringify(response.body), /one sentence/i);
  assert.deepEqual(fixture.counts(), { guardCalls: 0, modelCalls: 0 });

  const tooMany = setup({ currentWeek: 1 });
  const rejected = await tooMany.post('V1-S2', 'One. Two. Three.', 1, 1);
  assert.equal(rejected.status, 400);
  assert.equal(rejected.body.error, 'Write 1–2 sentences. You wrote 3.');
  assert.doesNotMatch(rejected.body.error, /one sentence/i);
  assert.equal(tooMany.calls.rpc.length, 0);
});

test('grammar Use it also treats a capital-only correction as correct with a note', async () => {
  const answer = 'i used to play football. now i go swimming.';
  const corrected = 'I used to play football. Now I go swimming.';
  const fixture = setup({ currentWeek: 1, result: feedback(false, corrected) });
  const response = await fixture.post('W1-U1', answer, 1, 1);
  assert.equal(response.status, 200);
  const version = response.body.first;
  assert.equal(version.onTarget, true);
  assert.equal(version.feedback.verdict, 'correct');
  assert.equal(version.feedback.corrected, answer);
  assert.equal(version.feedback.note, 'Remember: start each sentence with a capital letter.');
  assert.equal(response.body.addedToReview, false);
});

test('a writing capitalisation note never becomes a Review fix-the-sentence explanation', async () => {
  const answer = 'we must arrange a cleaning routine.';
  const fixture = setup({ currentWeek: 3 });
  const response = await fixture.post('V3-S1', answer, 1, 3);
  assert.equal(response.status, 200);
  const version = response.body.first;
  assert.equal(version.feedback.verdict, 'nearly');
  assert.equal(version.feedback.corrected, 'we should arrange a cleaning routine.');
  assert.equal(version.feedback.note, 'Remember: start each sentence with a capital letter.');
  assert.equal(response.body.addedToReview, true);
  assert.equal(fixture.tables.error_review_cards.length, 1);
  const card = fixture.tables.error_review_cards[0];
  assert.doesNotMatch(card.explanation, /capital|full stop|punctuation/i);
  assert.doesNotMatch(card.corrected_sentence, /Remember:/);
});

/**
 * Every rejection a learner can cause has to carry a reason the box can show.
 *
 * The box now displays `error`, so a rejection that returns no explanation (or
 * a 2xx with no verdict) would fall back to "Sorry, we couldn't save" — the
 * message that made a correctable answer look like a broken app.
 */
test('each learner-correctable rejection carries the reason the box shows', async () => {
  const fixture = setup({ currentWeek: 4, model: async (_kind, _context, answer) => feedback(true, answer) });

  // The task's own sentence count, in the task's own words.
  for (const [id, week, answer, expected] of [
    ['W1-U1', 1, 'One sentence only.', 'Write 2 sentences. You wrote 1.'],
    ['W2-U1', 2, 'One. Two. Three.', 'Write 2 sentences. You wrote 3.'],
    ['W3-U1', 3, 'Two sentences only. That is all.', 'Write 3 sentences. You wrote 2.'],
    ['W4-U1', 4, 'One. Two. Three.', 'Write 2 sentences. You wrote 3.'],
  ]) {
    const response = await fixture.post(id, answer, 1, week);
    assert.equal(response.status, 400, id);
    assert.equal(response.body.error, expected, id);
    assert.match(response.body.error, /\bsentences?\b/, `${id} names the count the task asks for`);
    assert.doesNotMatch(response.body.error, /save|press Check|try again/i, `${id} must not read as a failed save`);
  }

  // An unfinished starter, an empty box and an over-long answer all explain
  // themselves rather than reporting a save failure.
  const starter = await fixture.post('W1-U1', 'When I was a child, I used to ______ .', 1, 1);
  assert.equal(starter.status, 400);
  assert.match(starter.body.error, /Fill in the blanks/i);
  const empty = await fixture.post('W1-U1', '   ', 1, 1);
  assert.equal(empty.status, 400);
  assert.match(empty.body.error, /Write a sentence first/i);
  // Over 600 characters is a malformed request, not a lesson about length.
  const long = await fixture.post('V1-S1', `I got used to ${'very '.repeat(120)}long days.`, 1, 1);
  assert.equal(long.status, 400);
  assert.match(long.body.error, /Write a sentence first/i);
  for (const body of [starter.body, empty.body, long.body]) {
    assert.doesNotMatch(body.error, /save|couldn/i);
  }

  // A copied example is a 2xx suggestion with its own message, never an error.
  const copied = await fixture.post('W1-U1', grammarSupport.weeks[0].items[0].examples[0], 1, 1);
  assert.equal(copied.status, 200);
  assert.equal(copied.body.copiedExample, true);
  assert.equal(copied.body.message, 'Try to use your own ideas for this task.');
  assert.equal(copied.body.error, undefined, 'a copied example is not an error');
  assert.equal(copied.body.first, undefined, 'a copied example spends no check');

  // An app-side failure keeps the neutral message, because there is nothing
  // the learner can do with the detail.
  const broken = setup({ currentWeek: 1, claimFails: true });
  const failed = await broken.post('W1-U1', 'I used to walk. Now I cycle.', 1, 1);
  assert.equal(failed.status, 503);
  assert.equal(failed.body.error, learnerMessages.LEARNER_MESSAGES.saveFailed);
});

test('a wrong sentence count costs no check, and the next valid answer is still the first one', async () => {
  const fixture = setup({ currentWeek: 3, model: async (_kind, _context, answer) => feedback(true, answer) });
  const item = 'W3-U1';
  for (const wrong of ['Two sentences only. That is all.', 'Four. Sentences. Are. Here.']) {
    const rejected = await fixture.post(item, wrong, 1, 3);
    assert.equal(rejected.status, 400, wrong);
    assert.match(rejected.body.error, /^Write 3 sentences\. You wrote \d\.$/);
  }
  // Neither rejection reached the claim RPC or the model, so both checks remain.
  assert.equal(fixture.calls.rpc.length, 0);
  assert.deepEqual(fixture.counts(), { guardCalls: 0, modelCalls: 0 });

  const accepted = await fixture.post(
    item,
    "You have to clean the bathroom every Saturday. You mustn't smoke in the flat. You don't have to buy your own food.",
    1,
    3,
  );
  assert.equal(accepted.status, 200);
  assert.equal(accepted.body.version, 1, 'the accepted answer is still the first check');
  assert.equal(accepted.body.second, null, 'a second check is still available');
  assert.equal(fixture.tables.week_grammar_attempts.length, 1);
});

test('the count message names the count for a range as well as an exact number', () => {
  assert.equal(copyChecks.sentenceCountMessage({ min: 2, max: 2 }, 1), 'Write 2 sentences. You wrote 1.');
  assert.equal(copyChecks.sentenceCountMessage({ min: 1, max: 1 }, 3), 'Write 1 sentence. You wrote 3.');
  assert.equal(copyChecks.sentenceCountMessage({ min: 2, max: 3 }, 1), 'Write 2–3 sentences. You wrote 1.');
  assert.equal(copyChecks.sentenceCountMessage({ min: 2, max: 2 }, 0), 'Write 2 sentences.');
  assert.equal(copyChecks.sentenceCountMessage(null, 2), 'Follow the sentence number shown in the task.');
});

test('Week 1 Use it names the learner’s missing to instead of giving only the weekly rule', async () => {
  const answer = 'I used play football. Now I go swimming.';
  const fixture = setup({ currentWeek: 1, model: async (_kind, _context, response) => feedback(true, response) });
  const response = await fixture.post('W1-U1', answer, 1, 1);
  assert.equal(response.status, 200);
  assert.equal(response.body.onTarget, false);
  assert.equal(response.body.first.feedback.verdict, 'nearly');
  assert.equal(response.body.first.feedback.target, 'used play → used to play. Use used to for a past habit.');
  assert.equal(response.body.first.feedback.corrected, 'I used to play football. Now I go swimming.');
  assert.doesNotMatch(response.body.first.feedback.target, /This week's grammar/);
});

test('Week 2 Use it repairs going to + place, praises the arrangement and reminds about the full stop', async () => {
  const answer = "I'm visiting my family next month for Christmas. I'm also going to England";
  const fixture = setup({ currentWeek: 2, model: async (_kind, _context, response) => feedback(true, response) });
  const response = await fixture.post('W2-U1', answer, 1, 2);
  assert.equal(response.status, 200);
  assert.equal(response.body.onTarget, false);
  const output = response.body.first.feedback;
  assert.equal(output.verdict, 'nearly');
  assert.match(output.target, /^I'm also going to England uses go, not going to \+ verb\./);
  assert.match(output.target, /For a plan, add a verb: I'm also going to visit England\./);
  assert.match(output.good, /I'm visiting my family next month for Christmas.*is an arrangement/);
  assert.deepEqual(Array.from(output.otherPoints), []);
  assert.match(output.note, /Remember: full stop at the end\./);
  assert.equal(output.corrected, "I'm visiting my family next month for Christmas. I'm also going to visit England.");
});

test('Week 2 Use it accepts a real going-to future and an arrangement', async () => {
  const answer = "I'm going to visit England. I'm meeting my sister on Friday.";
  const fixture = setup({ currentWeek: 2, model: async (_kind, _context, response) => feedback(true, response) });
  const response = await fixture.post('W2-U1', answer, 1, 2);
  assert.equal(response.status, 200);
  assert.equal(response.body.onTarget, true);
  assert.equal(response.body.first.feedback.verdict, 'correct');
  assert.equal(response.body.first.feedback.corrected, answer);
});

test('Week 2 Use it gives two learner-word conditional fixes, praise and the exact punctuation reminders', async () => {
  const answer = 'If i had more time i will do exercise. Also i will travel to see my family';
  const fixture = setup({ currentWeek: 2, model: async (_kind, _context, response) => feedback(true, response) });
  const response = await fixture.post('W2-U2', answer, 1, 2);
  assert.equal(response.status, 200);
  assert.equal(response.body.onTarget, false);
  const output = response.body.first.feedback;
  assert.equal(output.verdict, 'nearly');
  assert.equal(output.target, 'i will do → I would do');
  assert.deepEqual(Array.from(output.otherPoints), ['i will travel → I would travel']);
  assert.equal(output.good, 'Good: “If I had more time” uses the past after if.');
  assert.equal(output.note, 'Remember: capital I and a comma after the if clause. Remember: full stop at the end.');
  assert.equal(output.corrected, 'If I had more time, I would do exercise. Also I would travel to see my family.');
  assert.doesNotMatch(output.target, /This week's grammar/);
});

// — use-it-feedback: the change is shown, the check is not wasted —
const reply = (corrected, target = 'Check the tenses.', otherPoints = [], onTarget = false) => ({
  onTarget, feedback: { target, otherPoints, corrected }, promptTokens: 1, completionTokens: 1,
});
const LATE = 'Before I start my new job, I always get up at ten. Now I am used to get up early.';
const LATE_BETTER = 'Before I started my new job, I always got up at ten. Now I am used to getting up early.';

test('W1-U2: a missing form keeps the other corrections, even when the AI explains or finds nothing', async () => {
  for (const output of [reply(LATE_BETTER), reply(LATE, ''), reply(LATE, 'Good.', [], true)]) {
    const fixture = setup({ result: output });
    const { status, body } = await fixture.post('W1-U2', LATE, 1);
    assert.equal(status, 200);
    assert.equal(body.onTarget, false);
    const shown = body.first.feedback;
    assert.equal(shown.verdict, 'nearly');
    assert.equal(shown.corrected, LATE_BETTER);
    assert.equal(shown.target, 'Use the present perfect with since. For example: “Since I started my new job, I have…”');
    assert.equal(shown.otherPoints.length, 2);
    assert.match(shown.otherPoints[0], /past simple: started, got/);
    assert.match(shown.otherPoints[1], /used to getting/);
    assert.equal(shown.example, undefined, 'the example waits for the last check');
  }
});

test('an unsure change of the AI is still not shown', async () => {
  const answer = 'I live in a small flat. I like my street.';
  const fixture = setup({ result: reply('I live in a tiny flat. I really like my street.') });
  const { body } = await fixture.post('W1-U2', answer, 1);
  assert.equal(body.first.feedback.corrected, answer);
});

test('the same answer again uses no check and no AI, whatever its capitals, spaces and punctuation', async () => {
  for (const [id, week, first, changed] of [
    ['W1-U2', 1, LATE, LATE_BETTER],
    ['V1-S2', 1, "I've never regretted to move here.", "I've never regretted moving here."],
  ]) {
    const fixture = setup({ currentWeek: week, model: async (_kind, _context, answer) => (id.startsWith('W') ? reply(answer) : feedback(false, answer)) });
    assert.equal((await fixture.post(id, first, 1, week)).status, 200);
    const before = fixture.counts();
    for (const same of [first, first.toUpperCase(), ` ${first.replace(/ /g, '  ')} `, first.replace(/,/g, '').replace(/\.$/, '!'), first.replace(/'/g, '’')]) {
      const response = await fixture.post(id, same, 2, week);
      assert.equal(response.status, 400, same);
      assert.equal(response.body.error, "You haven't changed your answer yet. Change something, then check again.");
    }
    assert.deepEqual(fixture.counts(), before, 'no AI call and no AI allowance');
    const row = fixture.rows.get(`learner:${week}:${id}`);
    assert.equal(row.second, null);
    assert.equal(row.token, null, 'the check is free again');
    assert.equal((await fixture.post(id, changed, 2, week)).status, 200, 'the second check is still there');
  }
});

test('after the second check the learner always sees a right version', async () => {
  const fixture = setup({ model: async (_kind, _context, answer) => reply(answer) });
  await fixture.post('W1-U2', 'I have a new job. I like it.', 1);
  const none = (await fixture.post('W1-U2', 'I have a new job now. I like it.', 2)).body.second.feedback;
  assert.equal(none.example, grammarSupport.weeks[0].items[1].examples[0], 'no certain correction: an authored example');

  const both = setup({ result: reply('Since I started my new job, I have met kind people. I am happy in March.') });
  await both.post('W1-U2', 'I like my new job. I am happy.', 1);
  const fixed = (await both.post('W1-U2', 'Since I start my new job, I have met kind people. I am happy on March.', 2)).body.second.feedback;
  assert.equal(fixed.corrected, 'Since I started my new job, I have met kind people. I am happy in March.');
  assert.equal(fixed.example, undefined);

  const vocabulary = setup({ result: feedback(false, 'x') });
  await vocabulary.post('V1-S1', 'I like my new office.', 1);
  const last = (await vocabulary.post('V1-S1', 'I like my new office a lot.', 2)).body.second.feedback;
  assert.equal(last.example, vocabularySupport.items[0].examples[0]);
});

test('a vocabulary sentence also gets our certain correction when the AI misses it', async () => {
  const answer = 'The biggest challenge was my new job, but I got used to drive on the left.';
  const fixture = setup({ model: async (_kind, _context, text) => feedback(true, text) });
  const { body } = await fixture.post('V1-S2', answer, 1);
  assert.equal(body.onTarget, false);
  assert.equal(body.first.feedback.corrected, answer.replace('drive', 'driving'));
  assert.match(body.first.feedback.tip, /used to driving/);
});

test('correct answers with used to and before stay correct', async () => {
  for (const answer of [
    'Since I started my course, I have bought a new lamp. It is used to read at night.',
    'Since I moved here, I have made two friends. Before I start work, I always have a coffee with them.',
    'Since I joined a gym, I have felt better. I used to get up late.',
  ]) {
    const fixture = setup({ model: async (_kind, _context, text) => reply(text, 'Good.', [], true) });
    const { body } = await fixture.post('W1-U2', answer, 1);
    assert.equal(body.onTarget, true, answer);
    assert.equal(body.first.feedback.corrected, answer);
  }
});
