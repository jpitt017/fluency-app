import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { placementAnswerText, scorePlacement } from '../../lib/b1b2/placement-scoring.mjs';

const fixture = JSON.parse(readFileSync(new URL('../fixtures/placement-questions-v2.json', import.meta.url)));
const migration = readFileSync(new URL('../../supabase-b1-b2/migrations/0028_placement_questions_v2.sql', import.meta.url), 'utf8');

test('migration contains the exact supplied question and text data', () => {
  const bank = JSON.parse(migration.split('$bank$')[1]);
  assert.deepEqual(bank.questions, fixture.questions);
  assert.deepEqual(bank.texts, fixture.texts);
  assert.equal(bank.questions.length, 24);
  assert.equal(bank.texts.length, 2);
});

const key = fixture.questions.map((q) => ({ options: q.options, answer: q.options[q.answer_index] }));
const wrong = ({ options, answer }) => options.find((option) => option !== answer);

test('score boundaries and validation', () => {
  for (const [score, placement] of [[0, 'foundation'], [11, 'foundation'], [12, 'stage1'], [18, 'stage1'], [19, 'stage2'], [24, 'stage2']]) {
    const answers = key.map((entry, index) => index < score ? entry.answer : wrong(entry));
    assert.deepEqual(scorePlacement(answers, key), { score, total: 24, placement });
  }
  assert.throws(() => scorePlacement([], key));
  assert.throws(() => scorePlacement(key.map((entry) => entry.answer), key.slice(1)));
  assert.throws(() => scorePlacement(key.map(() => 4), key));
  assert.throws(() => scorePlacement(key.map(() => 'not an option'), key));
});

test('task 49e: placement compares the option text, wherever the option stands', () => {
  const answers = key.map((entry) => entry.answer);
  const turned = key.map(({ options, answer }) => ({ options: [...options].reverse(), answer }));
  assert.equal(scorePlacement(answers, key).score, 24);
  assert.equal(scorePlacement(answers, turned).score, 24);
  // A page or a saved test from before the change sends places in the list.
  assert.equal(scorePlacement(fixture.questions.map((q) => q.answer_index), key).score, 24);
  assert.equal(placementAnswerText(2, ['a', 'b', 'c', 'd']), 'c');
  assert.equal(placementAnswerText(-1, ['a']), -1);
});

test('Task 49 (7.65): "I\'m not sure" is a valid answer that always counts as wrong', async () => {
  const { PLACEMENT_NOT_SURE, PLACEMENT_NOT_SURE_LABEL } = await import('../../lib/b1b2/placement-scoring.mjs');
  assert.equal(PLACEMENT_NOT_SURE, -1);
  assert.equal(PLACEMENT_NOT_SURE_LABEL, "I'm not sure");
  assert.deepEqual(scorePlacement(key.map(() => PLACEMENT_NOT_SURE), key), { score: 0, total: 24, placement: 'foundation' });
  const mixed = key.map(({ answer }, index) => (index < 12 ? answer : PLACEMENT_NOT_SURE));
  assert.equal(scorePlacement(mixed, key).score, 12);
  // Only -1 is the not-sure value; other negatives are still rejected.
  assert.throws(() => scorePlacement(key.map(() => -2), key), /24 valid answers/);
  const client = readFileSync(new URL('../../components/b1b2/PlacementQuizClient.tsx', import.meta.url), 'utf8');
  assert.match(client, /data-testid="placement-not-sure"/);
  assert.match(client, /onClick=\{\(\) => selectOption\(PLACEMENT_NOT_SURE\)\}/);
});
