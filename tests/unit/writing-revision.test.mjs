import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  revisionStage, isRevisedText, bandChanges, improvementSteps, highlightChanges,
  addedWords, changedSpanCount, skipReasonError, portfolioDraftLabel, draftTabs, SKIP_COUNTED_AS,
} from '../../lib/b1b2/writing-revision.mjs';

const DRAFT1 = 'In the summer I visited Pamplona with my family, we stayed outside the city.';
const DRAFT2 = 'In the summer I visited Pamplona with my family. We stayed at a campsite outside the city.';

test('revision stage moves first -> revise -> complete, and skip ends the loop', () => {
  assert.equal(revisionStage([]), 'first');
  assert.equal(revisionStage([{}]), 'revise');
  assert.equal(revisionStage([{}, {}]), 'complete');
  assert.equal(revisionStage([{}], true), 'skipped');
  assert.equal(SKIP_COUNTED_AS, 'with help');
});

test('a second draft must actually differ from the first', () => {
  assert.equal(isRevisedText(DRAFT1, DRAFT1), false);
  assert.equal(isRevisedText(DRAFT1, `  ${DRAFT1}  `), false);
  assert.equal(isRevisedText(DRAFT1, DRAFT2), true);
});

test('band changes show only the areas that moved, with the arrow wording', () => {
  const before = {
    content: { score: 3 }, communicative_achievement: { score: 3 },
    organisation: { score: 2 }, language: { score: 2 },
  };
  const after = {
    content: { score: 3 }, communicative_achievement: { score: 3 },
    organisation: { score: 3 }, language: { score: 3 },
  };
  const changes = bandChanges(before, after);
  assert.deepEqual(changes.map((c) => c.text), ['Organisation: 2 → 3', 'Language: 2 → 3']);
  assert.equal(changes[0].delta, 1);
  assert.deepEqual(bandChanges(before, null), []);
});

test('improvement steps are capped at three and name the change and reason', () => {
  const points = [1, 2, 3, 4].map((n) => ({ original: `o${n}`, corrected_sentence: `c${n}`, explanation: `why ${n}` }));
  const steps = improvementSteps(points, 5);
  assert.equal(steps.length, 3);
  assert.match(steps[0].action, /o1.*c1/);
  assert.equal(steps[0].reason, 'why 1');
});

test('highlighting keeps the comma-splice fix and the capital visible', () => {
  const added = addedWords(DRAFT1, DRAFT2);
  assert.ok(added.includes('campsite'), `expected "campsite" highlighted, got ${JSON.stringify(added)}`);
  assert.ok(added.includes('We'), 'the new capital on "We" should be highlighted');
  assert.ok(changedSpanCount(DRAFT1, DRAFT2) >= 2);
  assert.equal(changedSpanCount(DRAFT1, DRAFT1), 0);
});

test('highlight segments only use same / added / removed', () => {
  for (const segment of highlightChanges(DRAFT1, DRAFT2)) {
    assert.ok(['same', 'added', 'removed'].includes(segment.type));
    assert.equal(typeof segment.text, 'string');
  }
});

test('skip reasons need 8 to 200 characters', () => {
  assert.ok(skipReasonError('no time'));
  assert.equal(skipReasonError('I ran out of time today'), null);
  assert.ok(skipReasonError('x'.repeat(201)));
  assert.ok(skipReasonError('   '));
});

test('portfolio labels pair Draft 1 and Draft 2', () => {
  const draft1 = { id: 'a' };
  const draft2 = { id: 'b', revisedFrom: 'a' };
  const all = [draft1, draft2];
  assert.equal(portfolioDraftLabel(draft1, all), 'Draft 1 · first draft');
  assert.equal(portfolioDraftLabel(draft2, all), 'Draft 2 · revised');
  assert.equal(portfolioDraftLabel({ id: 'z' }, all), null);
});

test('draft tabs reflect which drafts have been checked', () => {
  assert.deepEqual(draftTabs([{ result: { ok: true } }, {}]), [
    { id: 1, label: 'Draft 1', checked: true },
    { id: 2, label: 'Draft 2', checked: false },
  ]);
});
