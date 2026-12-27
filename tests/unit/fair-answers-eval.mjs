// The real-model test of the shared answer check, run offline with a stand-in
// for Groq. Imported by task50-small-model-test.test.mjs, which CI runs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import YAML from 'yaml';
import { runFairAnswers } from '../../scripts/real-model-eval/fair-answers.mjs';
import { FAIR_ANSWERS } from '../../scripts/real-model-eval/fair-answers-fixtures.mjs';
import { createReviewEnricher } from '../../lib/curriculum/review-card-enrichment.mjs';
import { answersEquivalent } from '../../lib/b1b2/contractions.mjs';
import { fixAnswerEquivalent } from '../../lib/curriculum/fix-feedback.mjs';
import { needsAnotherVersion, provenWrongAnswer } from '../../lib/curriculum/open-answer.mjs';

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const enricher = createReviewEnricher({
  details: readJson('supabase-b1-b2/content/curriculum/weeks-01-04-details.json'),
  vocabularyBank: readJson('supabase-b1-b2/content/curriculum/vocabulary-exercises-weeks-01-04-v2.json'),
  vocabularyMeanings: readJson('lib/curriculum/vocabulary-meanings.json'),
  inputReasons: readJson('lib/curriculum/input-reasons.json'),
  vocabPractice: readJson('supabase-b1-b2/content/curriculum/vocab-review-practice-weeks-01-04.json'),
  retiredGrammar: readJson('lib/curriculum/retired-grammar-items.json'),
});
const pacing = { wait: async () => {} };
const reply = (verdict) => ({ choices: [{ message: { content: JSON.stringify(verdict) } }], usage: { prompt_tokens: 500, completion_tokens: 150 } });
const asked = (request) => {
  const user = request.messages[1].content;
  return FAIR_ANSWERS.find((row) => user.includes(`: ${row.original}\n`) && user.includes(`\n${row.answer}\n`));
};
const perfect = (request) => { const { right } = asked(request); return reply({ fixed: right, correctEnglish: right, reason: 'Check the verb.' }); };

test('fair answers: 40 correct and 40 wrong, all different', () => {
  assert.equal(FAIR_ANSWERS.filter((row) => row.right).length, 40);
  assert.equal(FAIR_ANSWERS.filter((row) => !row.right).length, 40);
  assert.equal(new Set(FAIR_ANSWERS.map((row) => `${row.original}|${row.answer}`)).size, 80);
  const course = readFileSync('supabase-b1-b2/content/curriculum/weeks-01-04-details.json', 'utf8');
  for (const row of FAIR_ANSWERS) assert.equal(course.includes(row.original), false, row.id);
});

test('fair answers: the word rules can decide none of them, so the app would ask the AI', () => {
  for (const row of FAIR_ANSWERS) {
    if (row.kind === 'review') {
      const result = enricher.checkReviewCardAnswer({ prompt_sentence: row.original, corrected_sentence: row.reference, category: row.practises, explanation: '' }, row.answer);
      assert.equal(result.matched, false, row.id);
      continue;
    }
    const item = { id: row.id, step: row.kind === 'rewrite' ? 'Rewrite' : 'Fix', prompt: row.original, key: row.reference };
    assert.equal(answersEquivalent(row.answer, row.reference) || fixAnswerEquivalent(row.answer, row.reference, row.original), false, row.id);
    assert.equal(provenWrongAnswer(item, row.answer), null, row.id);
    assert.equal(needsAnotherVersion(item, row.answer), false, row.id);
  }
});

test('fair answers: the report counts what the model got wrong, and the cost', async () => {
  const clean = await runFairAnswers({ pacing, create: async (request) => perfect(request) });
  assert.equal(clean.complete, true);
  assert.equal(clean.budget.requests, 80);
  assert.match(clean.report, /Correct answers refused: \*\*0 of 40\*\*/);
  assert.match(clean.report, /Wrong answers accepted: \*\*0 of 40\*\*/);
  assert.ok(clean.budget.spentUsd > 0 && clean.budget.spentUsd < 0.05);

  const refused = FAIR_ANSWERS.find((row) => row.id === 'review-right-1');
  const accepted = FAIR_ANSWERS.find((row) => row.id === 'fix-wrong-1');
  const mixed = await runFairAnswers({ pacing, create: async (request) => {
    const row = asked(request);
    if (row === refused) return reply({ fixed: false, reason: 'The comparative is not right.' });
    if (row === accepted) return reply({ fixed: true, correctEnglish: true, reason: 'Good.' });
    return perfect(request);
  } });
  assert.match(mixed.report, /Correct answers refused: \*\*1 of 40\*\*/);
  assert.match(mixed.report, /Wrong answers accepted: \*\*1 of 40\*\*/);
  assert.ok(mixed.report.includes(refused.answer) && mixed.report.includes(accepted.answer));
});

test('fair answers: it stops at the budget and keeps the results so far', async () => {
  const result = await runFairAnswers({ pacing, limitUsd: 0.003, create: async (request) => perfect(request) });
  assert.equal(result.budget.stopped, 'budget');
  assert.equal(result.complete, false);
  assert.ok(result.budget.spentUsd <= 0.003 && result.answers.length > 0 && result.answers.length < 80);
  assert.match(result.report, /STOPPED/);
  assert.match(readFileSync('scripts/real-model-eval/fair-answers.mjs', 'utf8'), /export const BUDGET_USD = 1;/);
});

test('fair answers: broken JSON is "not checked", never a refusal', async () => {
  const result = await runFairAnswers({ pacing, create: async () => ({ choices: [{ message: { content: 'Sorry' } }], usage: { prompt_tokens: 500, completion_tokens: 5 } }) });
  assert.equal(result.complete, false);
  assert.match(result.report, /refused: \*\*0 of 0\*\*[\s\S]*Not checked: 80/);
});

test('fair answers: it starts only by hand, for the owner, and alone', () => {
  const { jobs, on } = YAML.parse(readFileSync('.github/workflows/real-model-eval.yml', 'utf8'));
  const input = on.workflow_dispatch.inputs.fair_answers;
  assert.deepEqual([input.type, input.default], ['boolean', false]);
  const job = jobs['fair-answers'];
  assert.match(job.if, /^github\.event_name == 'workflow_dispatch' && inputs\.fair_answers && github\.actor == github\.repository_owner &&/);
  for (const other of ['words', 'task50', 'transcription_eval', 'transcription_e2e', 'transcription_webm']) assert.ok(job.if.includes(`!inputs.${other}`), other);
  assert.match(jobs['fixture-eval'].if, /&& !inputs\.fair_answers /);
  const steps = job.steps.filter((step) => step.env);
  assert.deepEqual(steps.map((step) => step.env), [{ GROQ_API_KEY: '${{ secrets.GROQ_API_KEY }}' }]);
  assert.match(steps[0].run, /run-fair-answers\.mjs$/);
});
