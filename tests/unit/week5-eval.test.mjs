// The Week 5 real-model test, run offline with a stand-in for Groq.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import YAML from 'yaml';
import { BUDGET_USD_PER_RUN, MAX_REQUESTS_PER_RUN, runWeek5, WEEK5_SENTENCE_ANSWERS, WEEK5_TEXTS, WEEK5_TYPED } from '../../scripts/real-model-eval/week5.mjs';

const pacing = { wait: async () => {} };
const ITEMS = [...WEEK5_TEXTS.flat(), ...WEEK5_TYPED];
const usage = { prompt_tokens: 3000, completion_tokens: 600 };
const reply = (content) => ({ choices: [{ message: { content: JSON.stringify(content) }, finish_reason: 'stop' }], usage });

/** Groq when nothing is wrong: every mistake is found, and nothing else. */
function goodGroq({ messages }) {
  const [system, user] = messages.map((message) => message.content);
  if (system.startsWith('You are an independent English correction verifier')) {
    const { edits } = JSON.parse(user.slice(user.indexOf('\n') + 1));
    return reply({ edits: edits.map(({ id }) => ({ id, original_correct: 'no', corrected_correct: 'yes', same_meaning: 'yes' })) });
  }
  const typed = WEEK5_TYPED.find((item) => user.includes(item.text) && user.includes(item.task.prompt));
  if (typed) return reply({ onTarget: typed.text === typed.wanted, target: 'Check the verb.', good: 'Good.', otherPoints: [], corrected: typed.wanted, tip: 'Check the verb.' });
  return reply({ corrections: ITEMS.filter((item) => item.text !== item.wanted && user.includes(item.text))
    .map((item) => ({ original: item.text, corrected_sentence: item.wanted, explanation: 'Check the verb form here.', category: 'modal_verb' })) });
}

test('Week 5 test: a model with no mistakes gets everything right, inside the stops', async () => {
  for (const runs of [1, 3]) {
    const result = await runWeek5({ create: async (params) => goodGroq(params), pacing, runs });
    assert.deepEqual(result.rows.filter((row) => row.outcome !== 'right').map((row) => `${row.skill}: ${row.text} → ${row.after ?? row.error}`), []);
    assert.equal(result.complete, true);
    assert.equal(result.budget.limitUsd, BUDGET_USD_PER_RUN * runs);
    assert.ok(result.budget.requests <= MAX_REQUESTS_PER_RUN * runs, String(result.budget.requests));
  }
});

test('Week 5 test: a lazy model leaves correct English alone, and our own rules still work', async () => {
  const result = await runWeek5({ pacing, create: async (params) => (/independent English correction verifier/.test(params.messages[0].content) ? goodGroq(params) : reply({ corrections: [], onTarget: true, target: 'Good.', good: 'Good.', corrected: WEEK5_TYPED.find((item) => params.messages[1].content.includes(item.text))?.text ?? 'x', tip: 'Good.' })) });
  assert.deepEqual(result.rows.filter((row) => row.outcome === 'correct English changed'), []);
  assert.deepEqual(result.rows.filter((row) => row.skill === 'typed grammar answer' && row.outcome !== 'right'), []);
});

test('Week 5 test: it stops at the budget, at the request limit and at a Groq limit', async () => {
  const dear = await runWeek5({ pacing, create: async (params) => ({ ...goodGroq(params), usage: { prompt_tokens: 100000, completion_tokens: 90000 } }) });
  assert.equal(dear.budget.stopped, 'budget');
  assert.ok(dear.budget.spentUsd <= BUDGET_USD_PER_RUN + 0.1);
  assert.equal(dear.complete, false);
  let calls = 0;
  const busy = await runWeek5({ pacing: { ...pacing, maxRetries: 0 }, create: async () => { calls += 1; throw Object.assign(new Error('busy'), { status: 429 }); } });
  assert.equal(busy.budget.stopped, 'rate_limit');
  assert.ok(calls <= 3, String(calls));
  assert.match(busy.report, /The live app shares this limit/);
});

test("Week 5 test: the report saves the second check's reason", async () => {
  const no = async (params) => (/independent English correction verifier/.test(params.messages[0].content)
    ? reply({ edits: JSON.parse(params.messages[1].content.split('\n').slice(1).join('\n')).edits.map(({ id }) => ({ id, original_correct: 'yes', corrected_correct: 'yes', same_meaning: 'no' })) }) : goodGroq(params));
  const result = await runWeek5({ pacing, create: no });
  const row = result.rows.find((item) => item.skill === 'writing' && item.text === "It mustn't be true.");
  assert.equal(row.outcome, 'mistake not corrected');
  assert.equal(row.secondCheck[0].originalCorrect, 'yes');
  assert.match(result.report, /It mustn't be true\. \|[^\n]*learner's words correct: yes, correction correct: yes, same meaning: no/);
});

test('Week 5 test: She said "me too" is accepted, She told me too is not', async () => {
  for (const [after, outcome] of [['She said "me too".', 'right'], ['She said, “Me too.”', 'right']]) {
    const result = await runWeek5({ pacing, create: async (params) => (/independent English/.test(params.messages[0].content) || !params.messages[1].content.includes('She said me too.') ? goodGroq(params)
      : reply({ corrections: [{ original: 'She said me too.', corrected_sentence: after, explanation: 'Use quotation marks for the words that she said.', category: 'punctuation' }] })) });
    for (const row of result.rows.filter((item) => item.text === 'She said me too.')) assert.equal(row.outcome, outcome, row.after);
  }
});

test('Week 5 test: invented sentences only, both ways of checking', () => {
  assert.equal(WEEK5_TEXTS.length, 10);
  assert.equal(WEEK5_TYPED.length, 12);
  assert.equal(WEEK5_SENTENCE_ANSWERS.length, 6);
});

test('Week 5 test: it starts only by hand, for the owner, and alone', () => {
  const { jobs, on } = YAML.parse(readFileSync('.github/workflows/real-model-eval.yml', 'utf8'));
  assert.equal(on.workflow_dispatch.inputs.week5.default, false);
  assert.deepEqual(on.workflow_dispatch.inputs.week5_runs.options, ['1', '3']);
  const job = jobs['week5-grammar'];
  assert.match(job.if, /^github\.event_name == 'workflow_dispatch' && inputs\.week5 && github\.actor == github\.repository_owner &&/);
  for (const other of ['words', 'task50', 'fair_answers', 'transcription_eval', 'transcription_e2e', 'transcription_webm']) assert.ok(job.if.includes(`!inputs.${other}`), other);
  assert.match(jobs['fixture-eval'].if, /&& !inputs\.week5 /);
  assert.match(job.steps.find((step) => step.env).run, /run-week5\.mjs$/);
});
