import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { distinctLines, withoutRepeats } from '../../lib/curriculum/feedback-lines.mjs';
import { endGroups, inputGroupLabel, wellAndReview } from '../../lib/curriculum/end-screen.mjs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const details = JSON.parse(read('supabase-b1-b2/content/curriculum/weeks-01-04-details.json'));

test('a line already on the screen is not said again', () => {
  const rule = 'Use the past simple with a finished time.';
  assert.deepEqual(withoutRepeats([`Correct: I went. ${rule}`], { rule, why: 'Yesterday is finished.' }), { rule: null, why: 'Yesterday is finished.' });
  assert.deepEqual(withoutRepeats([], { reason: rule, whyNot: rule }), { reason: rule, whyNot: null });
  assert.deepEqual(distinctLines([rule, rule]), [rule]);
});

test('the end screen names one good group and one to review, never the same one', () => {
  const groups = endGroups([
    { label: 'details', correct: true }, { label: 'details', correct: true }, { label: 'details', correct: false },
    { label: 'the main idea', correct: false }, { label: 'the main idea', correct: undefined },
  ]);
  assert.deepEqual(groups, [{ label: 'details', right: 2, total: 3 }, { label: 'the main idea', right: 0, total: 1 }]);
  const picked = wellAndReview(groups);
  assert.equal(picked.well.label, 'details');
  assert.equal(picked.review.label, 'the main idea');
  assert.deepEqual(wellAndReview([]), { well: null, review: null });
  // Everything right: nothing to review. Everything wrong: no false praise.
  assert.equal(wellAndReview([{ label: 'a', right: 2, total: 2 }]).review, null);
  assert.equal(wellAndReview([{ label: 'a', right: 0, total: 2 }]).well, null);
  assert.equal(wellAndReview([{ label: 'a', right: 0, total: 2 }]).review.label, 'a');
});

test('every reading and listening question id names a known kind of question', () => {
  for (const skill of ['reading', 'listening']) for (const week of details[skill].weeks) for (const { id } of week.questions) {
    assert.match(id, /^[RL]\d+-[GDIX]\d+$/, id);
    assert.ok(inputGroupLabel(id));
  }
});

test('reading and listening: a learner halfway comes back to the questions, a finished one to the result', () => {
  const task = read('components/b1b2/WeekInputTask.tsx');
  assert.match(task, /useState\(\(\) => \(complete \? 2 : answered > 0 \? 1 : 0\)\)/);
  // The end screen needs every answer, so it can never show early.
  assert.match(task, /\{complete && \(\s*<EndScreen/);
});

test('wrong is red and only "nearly right" is amber in every marked task', () => {
  for (const file of ['WeekInputTask', 'ListeningSupport', 'GapText', 'VocabularyPractice']) {
    const source = read(`components/b1b2/${file}.tsx`);
    assert.match(source, /verdictPanelClass\(/, file);
    assert.doesNotMatch(source, /correct \?[^:]*:\s*'[^']*amber/, `${file}: a wrong answer must not be amber`);
  }
});
