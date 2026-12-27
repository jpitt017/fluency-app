// Task 50: the small model test, run offline with a stand-in for Groq.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import YAML from 'yaml';
import { createBudget, EvalStopped, PRICES, safeError, STOP_MESSAGES } from '../../scripts/real-model-eval/budget.mjs';
import { brokenJsonReason, changedSentences, correctEnglishTexts, mistakeRows } from '../../scripts/real-model-eval/task50-report.mjs';
import { REAL_MISTAKES, runTask50, WORD_MODELS } from '../../scripts/real-model-eval/task50.mjs';
import { readWordMeaning } from '../../lib/b1b2/word-meaning-prompt.mjs';
import { ALL_CORRECT_ENGLISH } from '../fixtures/correct-english.mjs';
// CI runs this file, so it also runs the tests of the Task 50 fixes.
import './task50-rules.mjs';
import './task50-recoveries.mjs';
import './task50-saved-words.mjs';
// The next real-model test uses the same budget, so it is tested here too.
import './fair-answers-eval.mjs';
import { savedWordAnswer, savedWordPlace } from '../fixtures/saved-words.mjs';
import { EXTRA_SAVED_WORDS, TASK50_WORDS } from '../fixtures/saved-words-task50.mjs';

const [LARGE] = WORD_MODELS;
const pacing = { wait: async () => {} };
const reply = (content, extra = {}) => ({ choices: [{ message: { content: typeof content === 'string' ? content : JSON.stringify(content) }, finish_reason: 'stop', ...extra }], usage: { prompt_tokens: 900, completion_tokens: 100 } });
const params = (model = LARGE, max = 4096) => ({ model, messages: [{ role: 'system', content: 'x' }], max_completion_tokens: max });
const spendLimit = () => Object.assign(new Error('400'), { status: 400, error: { error: { type: 'spend_limit_reached', message: 'Organization org_abc123 reached its limit' } } });

/** Groq when nothing is wrong: right word cards, no corrections, and every original called correct. */
function goodGroq(request) {
  const [system, user] = request.messages.map((message) => message.content);
  if (system.startsWith('You explain one word')) {
    const item = TASK50_WORDS.find((entry) => { const { sentence, word } = savedWordPlace(entry); return user.replace(/\[\[|\]\]/g, '') === `Sentence: ${sentence}` && user.includes(`[[${entry.tap}]]`) && word >= 0; });
    return reply(savedWordAnswer(item));
  }
  if (system.startsWith('You are an independent English correction verifier')) {
    const { edits } = JSON.parse(user.slice(user.indexOf('\n') + 1));
    return reply({ edits: edits.map(({ id }) => ({ id, original_correct: request.approveAll ? 'no' : 'yes', corrected_correct: 'yes', same_meaning: 'yes' })) });
  }
  return reply({ corrections: [] });
}

test('32 words: 20 new ones, word for word from the course texts, each with a sample answer that passes', () => {
  assert.equal(TASK50_WORDS.length, 32);
  assert.equal(new Set(TASK50_WORDS.map((item) => item.id)).size, 32);
  assert.ok(TASK50_WORDS.some((item) => item.tap === 'corner'));
  const { reading, listening } = JSON.parse(readFileSync('supabase-b1-b2/content/curriculum/weeks-01-04-details.json', 'utf8'));
  const texts = [...reading.weeks.map((week) => week.text), ...listening.weeks.map((week) => week.script)].join('\n').replace(/\s+/g, ' ');
  for (const item of EXTRA_SAVED_WORDS) {
    assert.ok(texts.includes(item.sentence), item.id);
    const { sentence, word } = savedWordPlace(item);
    assert.ok(word >= 0, item.id);
    assert.ok(readWordMeaning(savedWordAnswer(item), sentence, word), item.id);
  }
});

test('each correct sentence is in exactly one text, and neighbours in the list are kept apart', () => {
  const texts = correctEnglishTexts(ALL_CORRECT_ENGLISH);
  assert.deepEqual(texts.flatMap((text) => text.sentences).sort(), [...ALL_CORRECT_ENGLISH].sort());
  assert.ok(ALL_CORRECT_ENGLISH.length >= 170);
  for (const { sentences } of texts) {
    for (let i = 1; i < sentences.length; i += 1) assert.equal(ALL_CORRECT_ENGLISH.indexOf(sentences[i]) - ALL_CORRECT_ENGLISH.indexOf(sentences[i - 1]), 14);
    // Long enough for the app's second, sentence-by-sentence check (65 words).
    assert.ok(sentences.join(' ').split(' ').length >= 65);
  }
});

test('every changed sentence is found, with what it became', () => {
  const sentences = ['My family are very kind.', 'I like tea.', 'We met in May.'];
  assert.deepEqual(changedSentences(sentences, sentences.join('\n')), []);
  const only = (text) => changedSentences(sentences, text).map(({ index, after, wordsChanged }) => [index, after, wordsChanged]);
  assert.deepEqual(only('My family is very kind. I like tea. We met in May.'), [[0, 'My family is very kind.', true]]);
  assert.deepEqual(only('My family are very kind. We like tea. We met in May.'), [[1, 'We like tea.', true]]);
  assert.deepEqual(only('My family are very kind. I like tea. Then we met in May.'), [[2, 'Then we met in May.', true]]);
  assert.deepEqual(only('My family are very kind. I like tea. We met in May last year.'), [[2, 'We met in May last year.', true]]);
  assert.deepEqual(only('My family are very kind, I like tea. We met in May.'), [[0, 'My family are very kind,', false]]);
  assert.deepEqual(only('My family are very kind. We met in May.'), [[1, '', true]]);
});

test('the reason for broken JSON is kept', () => {
  const call = { limit: 2048, outputTokens: 2048, reasoningTokens: 2040, content: '', finishReason: 'length' };
  assert.equal(brokenJsonReason({ ...call, content: '{"name": true}', finishReason: 'stop' }), null);
  assert.match(brokenJsonReason(call), /cut off at the limit of 2048 tokens \(2048 tokens used, 2040 of them on thinking\), before any answer/);
  assert.match(brokenJsonReason({ ...call, content: 'Sorry', finishReason: 'stop' }), /valid JSON object.*finish reason: stop.*“Sorry”/);
  assert.match(brokenJsonReason({ ...call, finishReason: 'stop' }), /empty answer/);
  const error = safeError({ status: 400, error: { error: { code: 'json_validate_failed', message: 'Failed to validate JSON', failed_generation: '{"card": "corner' } } });
  assert.match(brokenJsonReason({ error }), /Groq refused the answer as invalid JSON: “\{"card": "corner”/);
  assert.equal(brokenJsonReason({ error: safeError({ status: 503 }) }), null);
});

test('the budget stops before the request that could pass it', async () => {
  const worst = 4096 * PRICES[LARGE].output / 1e6;
  const budget = createBudget(worst * 1.5);
  let sent = 0;
  // Groq reports no usage, so the whole reserve is counted.
  const send = budget.guard(async () => { sent += 1; return { choices: [] }; });
  await send(params());
  await assert.rejects(send(params()), (error) => error instanceof EvalStopped && error.reason === 'budget');
  await assert.rejects(send(params(LARGE, 1)), EvalStopped);
  assert.equal(sent, 1);
  assert.ok(budget.state.spentUsd <= budget.state.limitUsd);
  await assert.rejects(createBudget(2).guard(async () => {})(params('another-model')), /no price/);
});

test('a refused request is free; one that may have run is counted in full', async () => {
  const after = async (error) => { const budget = createBudget(2); await assert.rejects(budget.guard(async () => { throw error; })(params())); return budget.state; };
  assert.equal((await after({ status: 429 })).spentUsd, 0);
  assert.ok((await after({ status: 503 })).spentUsd > 0.002);
  assert.ok((await after({ status: 400, error: { error: { code: 'json_validate_failed' } } })).spentUsd > 0.002);
  assert.equal((await after(spendLimit())).stopped, 'spend_limit');
  assert.equal((await after({ status: 401 })).stopped, 'key');
});

test('no key or account id is saved from an error', () => {
  const saved = JSON.stringify(safeError({ status: 429, headers: { authorization: 'Bearer gsk_secret' }, error: { error: { message: 'Limit for org_01abc with gsk_secret9' } } }));
  assert.doesNotMatch(saved, /01abc|secret/);
});

test('a whole run: 96 word requests, every correct sentence and every real mistake in speaking and writing', async () => {
  const seen = new Set(); let words = 0; let saves = 0;
  const result = await runTask50({ pacing, save: () => { saves += 1; }, create: async (request) => {
    seen.add(request.model); words += request.messages[0].content.startsWith('You explain one word') ? 1 : 0; return goodGroq(request);
  } });
  assert.equal(words, 96);
  assert.deepEqual([...seen], [LARGE]);
  assert.equal(result.words.length, 96);
  assert.equal(result.mistakes.length, 18);
  assert.equal(result.mistakes.flatMap((item) => item.sentences).length, REAL_MISTAKES.length * 2);
  assert.equal(result.english.length, 28);
  assert.equal(saves, 96 + 28 + 18);
  // The model suggested nothing, so any change here comes from our own rules.
  // The report must name each one, and must not blame the model for it.
  const changes = result.english.flatMap((item) => item.changes);
  assert.ok(changes.every((change) => change.startedBy === 'our rule'));
  for (const change of changes) assert.ok(result.report.includes(`| ${change.before} | ${change.after} |`), change.before);
  assert.equal(result.complete, true);
  assert.ok(result.budget.spentUsd < 2);
  assert.match(result.report, /\| gpt-oss-120b \| 32 of 32 \| 96 of 96 \| 0 \| 0 \|/);
  assert.ok(result.report.includes(`| Fully checked | ${ALL_CORRECT_ENGLISH.length} | ${ALL_CORRECT_ENGLISH.length} |`));
  const changed = (skill) => result.english.filter((item) => item.skill === skill).flatMap((item) => item.changes).filter((change) => change.wordsChanged).length;
  assert.ok(result.report.includes(`| **Words changed: a wrong correction** | ${changed('speaking')} | ${changed('writing')} |`));
});

test('a wrong correction is listed with the raw suggestion; a stopped one is listed apart', async () => {
  const wrong = { original: 'I like cooking, and I love trying new recipes at the weekend.', corrected_sentence: 'I like cooking, and I loved trying new recipes at the weekend.', explanation: 'Use the past simple.', error_category: 'tense', severity: 'moderate' };
  const stopped = { original: 'Neither of my brothers likes football.', corrected_sentence: 'My brothers are both terrible at sport.', explanation: 'Better style.', error_category: 'other', severity: 'minor' };
  const result = await runTask50({ pacing, create: async (request) => {
    const text = request.messages[1].content;
    const isCheck = /verifier|You explain one word/.test(request.messages[0].content);
    const corrections = isCheck ? [] : [wrong, stopped].filter((item) => text.includes(item.original));
    return corrections.length ? reply({ corrections }) : goodGroq({ ...request, approveAll: true });
  } });
  for (const skill of ['speaking', 'writing']) {
    const all = result.english.filter((item) => item.skill === skill);
    const suggestions = all.flatMap((item) => item.suggestions);
    assert.ok(suggestions.some((item) => item.original === stopped.original && !item.reachedLearner && item.stoppedBy), skill);
    const changed = all.flatMap((item) => item.changes).filter((change) => change.after.includes('I loved trying'));
    const reached = suggestions.some((item) => item.original === wrong.original && item.reachedLearner);
    assert.ok(reached && changed.length && changed.every((change) => change.startedBy === 'model'), skill);
    assert.ok(all.some((item) => item.calls.some((call) => call.content?.includes('I loved trying'))), 'the raw answer is saved');
  }
  assert.match(result.report, /My brothers are both terrible at sport/);
});

test("Groq's spend limit ends the run at once with a clear message", async () => {
  let sent = 0;
  const result = await runTask50({ pacing, create: async (request) => { sent += 1; if (sent > 10) throw spendLimit(); return goodGroq(request); } });
  assert.equal(sent, 11);
  assert.equal(result.budget.stopped, 'spend_limit');
  assert.equal(result.complete, false);
  assert.equal(result.english.length, 0);
  assert.match(STOP_MESSAGES.spend_limit, /spend limit is reached.*live app uses the same Groq account/);
  assert.ok(result.report.includes(STOP_MESSAGES.spend_limit));
});

test('a spend limit in the middle of a correction stops too, although the app would try its backup', async () => {
  let after = 0; let stoppedAt = false;
  const result = await runTask50({ pacing, create: async (request) => {
    if (stoppedAt) after += 1;
    if (!request.messages[0].content.startsWith('You explain one word')) { stoppedAt = true; throw spendLimit(); }
    return goodGroq(request);
  } });
  assert.equal(after, 0);
  assert.equal(result.budget.stopped, 'spend_limit');
  assert.equal(result.english.length, 1);
  assert.equal(result.english[0].status, 'not checked');
});

test('broken JSON is counted, never asked again for a word, and the backup model is not used', async () => {
  const asked = [];
  const result = await runTask50({ pacing, create: async (request) => {
    const word = request.messages[0].content.startsWith('You explain one word');
    if (word && request.messages[1].content.includes('[[corner]]')) { asked.push(1); return reply('{"card": "corner', { finish_reason: 'length' }); }
    if (!word) assert.equal(request.model, LARGE);
    if (!word && request.messages[1].content.includes('Stratford-upon-Avon')) return reply('not JSON');
    return goodGroq(request);
  } });
  assert.equal(asked.length, 3);
  assert.match(result.report, /corner, gpt-oss-120b, run 1: cut off at the limit of 2048 tokens/);
  const incomplete = result.english.filter((item) => item.status !== 'checked');
  assert.deepEqual([...new Set(incomplete.map((item) => item.id))].length, 1);
  assert.ok(incomplete.every((item) => item.firstTry && item.failedCalls.length));
  assert.equal(result.complete, false);
});

test('a real mistake is counted as corrected, left, or changed in another way', () => {
  const wanted = [{ group: 'x', text: 'I live here since May.', wanted: 'I have lived here since May.' }];
  const result = (after) => mistakeRows([{ skill: 'speaking', sentences: [wanted[0].text], changes: after ? [{ index: 0, after }] : [] }], wanted)[0].result;
  assert.equal(result("I've lived here since May."), 'corrected');
  assert.equal(result('I lived here since May.'), 'changed in another way');
  assert.equal(result(null), 'not corrected');
});

test('the budget holds for the whole run', async () => {
  const result = await runTask50({ pacing, limitUsd: 0.02, create: async (request) => goodGroq(request) });
  assert.equal(result.budget.stopped, 'budget');
  assert.ok(result.budget.spentUsd <= 0.02);
  assert.ok(result.report.includes(STOP_MESSAGES.budget));
});

test('it starts only by hand, for the owner, alone, with the present secret and a $2 budget', () => {
  const { jobs, on } = YAML.parse(readFileSync('.github/workflows/real-model-eval.yml', 'utf8'));
  const input = on.workflow_dispatch.inputs.task50;
  assert.deepEqual([input.type, input.default], ['boolean', false]);
  const job = jobs['small-model-test'];
  assert.match(job.if, /^github\.event_name == 'workflow_dispatch' && inputs\.task50 && github\.actor == github\.repository_owner &&/);
  assert.match(jobs['fixture-eval'].if, /&& !inputs\.task50 && !inputs\.words\)$/);
  const steps = job.steps.filter((step) => step.env);
  assert.equal(steps.length, 1);
  assert.deepEqual(steps[0].env, { GROQ_API_KEY: '${{ secrets.GROQ_API_KEY }}' });
  assert.match(steps[0].run, /run-task50\.mjs$/);
  assert.match(readFileSync('scripts/real-model-eval/task50.mjs', 'utf8'), /export const BUDGET_USD = 2;/);
});
