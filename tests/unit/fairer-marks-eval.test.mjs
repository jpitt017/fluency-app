// The marks test, run offline with a stand-in for Groq. It never calls the AI.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import YAML from 'yaml';
import { MARKS_ANSWERS } from '../../scripts/real-model-eval/marks-answers.mjs';
import { BUDGET_USD, runMarks } from '../../scripts/real-model-eval/marks.mjs';

const pacing = { wait: async () => {} };
const usage = { prompt_tokens: 5000, completion_tokens: 2500 };
const reply = (content, finish_reason = 'stop') => ({ choices: [{ message: { content: typeof content === 'string' ? content : JSON.stringify(content) }, finish_reason }], usage });
const KEYS = ['grammar_and_vocabulary', 'discourse_management', 'content', 'communicative_achievement', 'organisation', 'language'];
const areas = (grammar, other = 4) => Object.fromEntries(KEYS.map((key) => [key, { score: /grammar|language/.test(key) ? grammar : other, strength: 'Clear.', improvement: '' }]));
const answerOf = ({ messages }) => MARKS_ANSWERS.find((item) => messages[1].content.includes(item.text));
const FAIR = { weak: 2, middle: 3, strong: 5 };
/** Groq with fair marks. `change(answer, call)` can give another grammar mark. */
const fakeGroq = (change = () => undefined) => {
  const calls = [];
  const create = async (params) => {
    calls.push(params);
    const answer = answerOf(params);
    assert.ok(answer, 'only the eight invented answers are sent');
    const mark = change(answer, calls.filter((call) => answerOf(call) === answer).length);
    return reply({ corrections: [], areas: areas(mark === undefined ? FAIR[answer.level] : mark) });
  };
  return { create, calls };
};

test('the eight answers: four talks, four texts, and a real number of mistakes', () => {
  for (const skill of ['speaking', 'writing']) {
    assert.deepEqual(MARKS_ANSWERS.filter((item) => item.skill === skill).map((item) => item.level), ['weak', 'middle', 'strong', 'strong']);
  }
  for (const { id, text, level, mistakes = [] } of MARKS_ANSWERS) {
    for (const mistake of mistakes) assert.ok(text.includes(mistake), `${id}: ${mistake}`);
    if (level === 'middle') {
      assert.equal(mistakes.length, 12, id);
      assert.ok(text.split(/\s+/).length >= 120 && text.split(/\s+/).length <= 150, id);
    }
    if (level === 'strong') assert.ok(mistakes.length <= 2, id);
  }
});

test('fair marks pass, only the marking is paid for, and the tokens are in the report', async () => {
  for (const runs of [1, 3]) {
    const groq = fakeGroq();
    const result = await runMarks({ create: groq.create, runs, pacing });
    assert.deepEqual(result.problems, []);
    assert.equal(result.passed, true);
    assert.equal(groq.calls.length, 8 * runs);
    assert.ok(groq.calls.every((call) => call.model === 'openai/gpt-oss-120b'));
    assert.match(result.report, new RegExp(`\\| openai/gpt-oss-120b \\| ${8 * runs} \\| ${40000 * runs} \\| ${20000 * runs} \\|`));
    assert.match(result.report, new RegExp(`Total: ${60000 * runs} tokens`));
  }
});

test('the middle talk: 3 in at least 2 of 3 runs, and never 4 or 5', async () => {
  const middle = (...marks) => runMarks({ runs: 3, pacing, create: fakeGroq((answer, call) => (answer.id === 'speaking-middle' ? marks[call - 1] : undefined)).create });
  assert.equal((await middle(3, 2, 3)).passed, true);
  assert.match((await middle(3, 4, 3)).problems.join(), /speaking-middle: must never get 4 or 5/);
  assert.match((await middle(2, 2, 3)).problems.join(), /speaking-middle: should get 3 in at least 2 of 3/);
});

test('weak and strong answers, and big changes between runs, are reported', async () => {
  const run = (change, runs = 3) => runMarks({ runs, pacing, create: fakeGroq(change).create });
  assert.match((await run((answer) => (answer.level === 'weak' ? 3 : undefined))).problems.join(), /speaking-weak: should get 1 or 2/);
  assert.match((await run((answer) => (answer.id === 'writing-strong-harder' ? 3 : undefined))).problems.join(), /writing-strong-harder: should get 4 or 5/);
  assert.match((await run((answer) => (answer.level === 'strong' ? 4 : undefined))).problems.join(), /speaking: no strong answer gets a 5/);
  assert.match((await run((answer, call) => (answer.id === 'speaking-strong' && call === 1 ? 3 : undefined))).problems.join(), /changes by more than 1 between runs/);
});

test('a missing mark is counted, asked for once more, and never read as a mark', async () => {
  const copied = 'one whole number from 0 to 5, from the band descriptions';
  const filled = await runMarks({ pacing, create: fakeGroq((answer, call) => (answer.id === 'writing-weak' && call === 1 ? copied : undefined)).create });
  const row = filled.rows.find((item) => item.id === 'writing-weak');
  assert.deepEqual([row.marks.language, row.missingAtFirst, row.stillMissing], [2, 1, 0]);
  const never = await runMarks({ pacing, create: fakeGroq((answer) => (answer.id === 'writing-weak' ? copied : undefined)).create });
  assert.equal(never.rows.find((item) => item.id === 'writing-weak').marks.language, null);
  assert.match(never.problems.join(), /writing-weak: a grammar mark is missing/);
  const cut = await runMarks({ pacing, create: async () => reply('{"corrections":[', 'length') });
  assert.equal(cut.complete, false);
  assert.match(cut.report, /answer not readable \(length\)/);
});

test('it stops at $0.30 and at a Groq limit, and then it is not a result', async () => {
  const dear = fakeGroq();
  const result = await runMarks({ runs: 3, pacing, create: async (params) => ({ ...await dear.create(params), usage: { prompt_tokens: 50000, completion_tokens: 60000 } }) });
  assert.equal(result.budget.stopped, 'budget');
  assert.equal(BUDGET_USD, 0.3);
  assert.ok(result.budget.spentUsd < 0.36, String(result.budget.spentUsd));
  assert.equal(result.passed, false);
  assert.match(result.report, /Not complete/);
  let calls = 0;
  const busy = await runMarks({ pacing: { ...pacing, maxRetries: 0 }, create: async () => { calls += 1; throw Object.assign(new Error('busy'), { status: 429 }); } });
  assert.equal(busy.budget.stopped, 'rate_limit');
  assert.ok(calls <= 2, String(calls));
});

test('it starts only by hand, for the owner, and alone', () => {
  const { jobs, on } = YAML.parse(readFileSync('.github/workflows/real-model-eval.yml', 'utf8'));
  const { inputs } = on.workflow_dispatch;
  assert.ok(Object.keys(inputs).length <= 25, 'GitHub allows 25 inputs');
  assert.equal(inputs.marks.default, false);
  assert.deepEqual(inputs.marks_runs.options, ['1', '3']);
  assert.equal(inputs.marks_runs.default, '1');
  assert.match(jobs.marks.if, /^github\.event_name == 'workflow_dispatch' && inputs\.marks && github\.actor == github\.repository_owner &&/);
  for (const other of ['words', 'task50', 'fair_answers', 'week5', 'transcription_eval', 'transcription_e2e', 'transcription_webm']) assert.ok(jobs.marks.if.includes(`!inputs.${other}`), other);
  assert.match(jobs['fixture-eval'].if, /&& !inputs\.marks /);
  assert.deepEqual(jobs.marks.permissions, { contents: 'read' });
  assert.match(jobs.marks.steps.find((step) => step.env).run, /run-marks\.mjs$/);
  assert.match(readFileSync('scripts/real-model-eval/run-marks.mjs', 'utf8'), /GITHUB_EVENT_NAME !== 'workflow_dispatch'\) throw/);
});
