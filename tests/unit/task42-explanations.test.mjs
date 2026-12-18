// Task 42 · 29: every explanation is a grammatical B1 sentence about its own fix.
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkedSpeakingCorrections } from '../../lib/b1b2/speaking-quality.mjs';
import { rankTryTwoFixes } from '../../lib/b1b2/speaking-corrections.mjs';
import { explanationGrammarProblem, finalFixExplanation, normaliseExplanation } from '../../lib/b1b2/feedback-display.mjs';
import { TASK42_FIXTURES } from '../fixtures/speaking/task42.mjs';

test('item 29: the checker finds the broken shapes from the retest', () => {
  assert.equal(explanationGrammarProblem("Use 'Recommend' is followed by a gerund."), 'use-before-clause');
  assert.equal(explanationGrammarProblem('Use the plural subject → plural verb.'), 'arrow');
  assert.equal(explanationGrammarProblem("Use the comparative: no 'more' with -er."), 'use-before-label');
  assert.equal(explanationGrammarProblem('Use the the past simple here.'), 'doubled-word');
  assert.equal(explanationGrammarProblem('use has with one city'), 'not-a-sentence');
  assert.equal(explanationGrammarProblem('Use the present continuous for a fixed future plan: I am going.'), null);
  assert.equal(explanationGrammarProblem("After 'recommend', use the -ing form."), null);
});

test('item 29 (F32): a broken explanation is mended or rewritten from the fix', () => {
  assert.equal(normaliseExplanation("Use 'Recommend' is followed by a gerund"), "'Recommend' is followed by a gerund.");
  assert.equal(finalFixExplanation('Plural subject → plural verb', 'peoples', 'people'), 'Say "people" instead of "peoples" here.');
  assert.equal(finalFixExplanation("'Peoples' → 'people'", 'peoples', 'people'), "Say 'people', not 'Peoples'.");
});

for (const [id, fixture] of Object.entries(TASK42_FIXTURES)) {
  test(`item 29 (${id}, week ${fixture.week}): every rule explanation and Fix these reason is a grammatical sentence`, () => {
    const kept = checkedSpeakingCorrections(fixture.transcript, [], { weekNumber: fixture.week });
    for (const item of kept) assert.equal(explanationGrammarProblem(item.explanation), null, `${item.original}: ${item.explanation}`);
    for (const fix of rankTryTwoFixes(kept, { limit: 20 })) assert.equal(explanationGrammarProblem(fix.reason), null, `${fix.before}: ${fix.reason}`);
  });
}

test('F31 (week 4): the deterministic pass changes only "a half an hour"', () => {
  const { F31 } = TASK42_FIXTURES;
  const kept = checkedSpeakingCorrections(F31.transcript, [], { weekNumber: 4 });
  assert.deepEqual(kept.map((item) => [item.original, item.corrected_sentence]), [['for a half an hour', 'for half an hour']]);
});

test('F27–F32: the deterministic pass finds most expected spans and touches no protected text', () => {
  const norm = (value) => String(value).toLowerCase().replace(/[’]/g, "'");
  // F33 (added in task 43) leaves three errors to the model: see task43-guards.
  for (const [id, fixture] of Object.entries(TASK42_FIXTURES).filter(([key]) => key !== 'F33')) {
    const kept = checkedSpeakingCorrections(fixture.transcript, [], { weekNumber: fixture.week });
    const found = fixture.expected.filter(([original, ...accepted]) => kept.some((item) => {
      const before = norm(item.original), after = norm(item.corrected_sentence);
      return (norm(original).includes(before) || before.includes(norm(original)))
        && accepted.some((answer) => norm(answer).includes(after) || after.includes(norm(answer)));
    }));
    assert.ok(found.length / fixture.expected.length >= 0.75, `${id}: ${found.length}/${fixture.expected.length}`);
    for (const item of kept) for (const safe of fixture.mustNotChange) {
      assert.ok(!norm(safe).includes(norm(item.original)) || norm(item.original) === norm(item.corrected_sentence), `${id}: ${item.original} inside "${safe}"`);
    }
  }
});
