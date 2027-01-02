// The marks test, run offline with a stand-in for Groq. It never calls the AI.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import YAML from 'yaml';
import { MARKS_ANSWERS } from '../../scripts/real-model-eval/marks-answers.mjs';
import { BUDGET_USD, judge, runMarks } from '../../scripts/real-model-eval/marks.mjs';

const pacing = { wait: async () => {} };
const usage = { prompt_tokens: 3000, completion_tokens: 1500 };
const reply = (content, finish_reason = 'stop') => ({ choices: [{ message: { content: typeof content === 'string' ? content : JSON.stringify(content) }, finish_reason }], usage });
const KEYS = ['grammar_and_vocabulary', 'discourse_management', 'content', 'communicative_achievement', 'organisation', 'language'];
const areas = (grammar, other = 4) => Object.fromEntries(KEYS.map((key) => [key, { score: /grammar|language/.test(key) ? grammar : other, strength: 'Clear.', improvement: '' }]));
const answerOf = ({ messages }) => MARKS_ANSWERS.find((item) => messages[1].content.includes(item.text));
const isMarking = ({ messages }) => messages[0].content.includes('"areas": {') || messages[0].content.includes('Mark ONLY the areas below');
const isSecondCheck = ({ messages }) => messages[0].content.startsWith('You are an independent English correction verifier');
const secondCheck = (verdict) => (params) => {
  const { edits } = JSON.parse(params.messages[1].content.slice(params.messages[1].content.indexOf('\n') + 1));
  return reply({ edits: edits.map((edit) => ({ id: edit.id, ...verdict(edit) })) });
};
const approve = secondCheck(() => ({ original_correct: 'no', corrected_correct: 'yes', same_meaning: 'yes' }));
const EIGHT = [['I use to spend', 'I used to spend'], ["I didn't saw", "I didn't see"], ['my wife finded', 'my wife found'], ["we didn't knew", "we didn't know"],
  ['he missed to his friends', 'he missed his friends'], ['we have make', 'we have made'], ['My childrens play', 'My children play'], ['I am more calm', 'I am calmer']]
  .map(([original, corrected_sentence]) => ({ original, corrected_sentence, error_category: 'tense', explanation: 'Use the correct form of the word here.', severity: 'moderate' }));
const FAIR = { weak: 2, middle: 3, strong: 5 };
/** Groq with fair marks. `change(answer, call)` can give another grammar mark. */
const fakeGroq = (change = () => undefined) => {
  const calls = [];
  const create = async (params) => {
    calls.push(params);
    const answer = answerOf(params);
    if (isSecondCheck(params)) return approve(params);
    if (!isMarking(params)) return reply({ corrections: [] });
    assert.ok(answer, 'only the eight invented answers are sent');
    const mark = change(answer, calls.filter((call) => isMarking(call) && answerOf(call) === answer).length);
    return reply({ corrections: answer.id === 'writing-middle' ? EIGHT : [], areas: areas(mark === undefined ? FAIR[answer.level] : mark) });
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

test('fair marks pass, every answer gets every check, and the tokens are in the report', async () => {
  for (const runs of [1, 3]) {
    const groq = fakeGroq();
    const result = await runMarks({ create: groq.create, runs, pacing });
    assert.deepEqual(result.problems, []);
    assert.equal(result.passed, true);
    assert.equal(groq.calls.filter(isMarking).length, 8 * runs);
    // And 7 more for the texts: 4 sentence checks, 1 check of the week's grammar,
    // and the second check for the 2 texts with corrections. The talks get 9 more:
    // 4 sentence checks, 2 checks of the week's grammar, and the second check for
    // the 3 talks where the app's own rules find a mistake.
    const requests = 24 * runs;
    assert.equal(groq.calls.length, requests);
    assert.ok(groq.calls.every((call) => call.model === 'openai/gpt-oss-120b'));
    assert.match(result.report, new RegExp(`\\| openai/gpt-oss-120b \\| ${requests} \\| ${3000 * requests} \\| ${1500 * requests} \\|`));
    assert.match(result.report, new RegExp(`Total: ${4500 * requests} tokens`));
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
  assert.match((await run((answer) => (answer.id === 'writing-strong-harder' ? 2 : undefined))).problems.join(), /writing-strong-harder: should get 4 or 5/);
  const { rows } = await run();
  const noFive = rows.map((row) => ({ ...row, marks: Object.fromEntries(Object.entries(row.marks).map(([key, value]) => [key, Math.min(4, value)])) }));
  assert.deepEqual(judge(noFive, 3), ['speaking: no strong answer gets a 5 for grammar', 'writing: no strong answer gets a 5 for grammar']);
  assert.match((await run((answer, call) => (answer.id === 'speaking-strong' && call === 1 ? 2 : undefined))).problems.join(), /changes by more than 1 between runs/);
});

test('writing is judged on the final mark, with the first mark beside it', async () => {
  const ai = (answer) => (answer.skill === 'writing' && answer.level === 'strong' ? 4 : undefined);
  const result = await runMarks({ pacing, create: fakeGroq(ai).create });
  const row = result.rows.find((item) => item.id === 'writing-strong');
  assert.deepEqual([row.firstGrammar, row.marks.language, row.checksFinished], [4, 5, true]);
  assert.deepEqual(result.problems, []);
  assert.match(result.report, /\| writing-strong \| 1 \| 5 \| 4 \|/);
  assert.match(result.report, /\| writing-middle \| 1 \| 3 \| 3 \|/);
  // A check that fails leaves the first mark, and the report says why.
  const fake = fakeGroq(ai);
  const broken = await runMarks({ pacing: { ...pacing, maxRetries: 0 }, create: async (params) => {
    if (!isMarking(params) && !isSecondCheck(params)) throw Object.assign(new Error('down'), { status: 500 });
    return fake.create(params);
  } });
  assert.equal(broken.rows.find((item) => item.id === 'writing-strong').marks.language, 4);
  assert.match(broken.report, /a check did not finish/);
  assert.match(broken.problems.join(), /writing: no strong answer gets a 5/);
});

test('speaking is judged on the final mark too, with the first mark beside it', async () => {
  const ai = (answer) => ({ 'speaking-strong': 4, 'speaking-strong-harder': 3 })[answer.id];
  const result = await runMarks({ pacing, create: fakeGroq(ai).create });
  const marks = Object.fromEntries(result.rows.map((row) => [row.id, [row.firstGrammar, row.marks.grammar_and_vocabulary, row.checksFinished]]));
  assert.deepEqual([marks['speaking-weak'], marks['speaking-strong'], marks['speaking-strong-harder']], [[2, 2, true], [4, 5, true], [3, 4, true]]);
  assert.match(result.report, /\| speaking-strong \| 1 \| 5 \| 4 \|/);
  assert.match(result.report, /final mark that the learner sees, after all the app's checks/);
  const fake = fakeGroq(ai);
  const broken = await runMarks({ pacing: { ...pacing, maxRetries: 0 }, create: async (params) => {
    if (!isMarking(params)) throw Object.assign(new Error('down'), { status: 500 });
    return fake.create(params);
  } });
  const row = broken.rows.find((item) => item.id === 'speaking-strong');
  assert.deepEqual([row.marks.grammar_and_vocabulary, row.checksFinished], [4, false]);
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

test('the report lists the raw corrections for the strong answers, and what the app does with them', async () => {
  const row = (original, corrected_sentence, error_category) => ({ original, corrected_sentence, error_category, explanation: 'Use would have + past participle for an unreal past result: would have happened, would never have opened.', severity: 'moderate' });
  // One real mistake, one false correction and one that changes nothing.
  const given = {
    'writing-strong-harder': [
      row('none of this would happen', 'none of this would have happened', 'tense'),
      row('I was terrified of letting everyone down', 'I was terrified of let everyone down', 'tense'),
      row('I had never lived abroad before', 'I had never lived abroad before', 'tense'),
    ],
    'speaking-strong-harder': [row('I would never open the shop', 'I would never have opened the shop', 'tense')],
    'writing-middle': EIGHT,
    'writing-weak': [row('My change was the work', 'My change was my work', 'article')],
  };
  const make = (verdict) => async (params) => {
    if (isSecondCheck(params)) return secondCheck(verdict)(params);
    if (!isMarking(params)) return reply({ corrections: [] });
    const answer = answerOf(params);
    return reply({ corrections: given[answer.id] ?? [], areas: areas(FAIR[answer.level]) });
  };
  const yes = { original_correct: 'no', corrected_correct: 'yes', same_meaning: 'yes' };
  const no = { original_correct: 'yes', corrected_correct: 'no', same_meaning: 'yes' };
  const result = await runMarks({ pacing, create: make(({ original }) => (/lett?ing|let\b/.test(original) ? no : yes)) });
  const list = result.rows.find((item) => item.id === 'writing-strong-harder').correctionList;
  assert.deepEqual(list.map(({ original, corrected, category }) => [original, corrected, category]), given['writing-strong-harder'].map((item) => [item.original, item.corrected_sentence, item.error_category]), 'raw, word for word');
  assert.equal(list[0].result, 'the learner would see it');
  assert.match(list[1].result, /^removed by /);
  assert.match(list[2].result, /^removed by a fixed check/);
  assert.equal(result.rows.find((item) => item.id === 'speaking-strong-harder').correctionList[0].result, 'the learner would see it');
  assert.match(result.report, /\| writing-strong-harder \| 1 \| none of this would happen \| none of this would have happened \| tense \| the learner would see it \|/);
  assert.match(result.report, /\| writing-strong \| 1 \| no corrections \|/);
  assert.equal(result.rows.find((item) => item.id === 'writing-weak').correctionList, undefined, 'only the strong answers');
  assert.deepEqual(result.problems, [], 'the list never changes the result');

  const refused = await runMarks({ pacing, create: make(() => no) });
  assert.equal(refused.rows.find((item) => item.id === 'writing-strong-harder').correctionList[0].result, 'removed by the second AI check');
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
