import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  revisionStage, savedWeeklyDrafts, skippedWeeklyDraft, revisionSkipReason, restorableWeeklyDrafts, isRevisedText, bandChanges, bandChangeGroups, improvementSteps, highlightChanges, writingFeedbackDisplay, correctedTextCoversCorrections,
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

test('each estimated band is labelled up, down or unchanged by its actual direction', () => {
  const before = {
    content: { score: 3 }, communicative_achievement: { score: 3 },
    organisation: { score: 2 }, language: { score: 5 },
  };
  const after = {
    content: { score: 3 }, communicative_achievement: { score: 3 },
    organisation: { score: 3 }, language: { score: 4 },
  };
  const changes = bandChanges(before, after);
  assert.deepEqual(changes.map(({ text, direction }) => [text, direction]), [
    ['Did you answer the task?: 3 → 3', 'Stayed the same'],
    ['Right style for the reader?: 3 → 3', 'Stayed the same'],
    ['Easy to follow?: 2 → 3', 'Went up'],
    ['Grammar and words: 5 → 4', 'Went down'],
  ]);
  const groups = bandChangeGroups(before, after);
  assert.deepEqual(groups.map((group) => `${group.direction}: ${group.changes.map((c) => c.text).join(', ')}`), [
    'Went up: Easy to follow?: 2 → 3',
    'Went down: Grammar and words: 5 → 4',
    'Stayed the same: Did you answer the task?: 3 → 3, Right style for the reader?: 3 → 3',
  ]);
  assert.deepEqual(bandChanges(before, null), []);
  assert.deepEqual(bandChangeGroups({}, {}), []);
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

test('empty feedback has no phantom Corrected, B2 text or highlight caption', () => {
  const text = 'I realised the colour was beautiful and organised a visit.';
  assert.deepEqual(writingFeedbackDisplay({ draftText: text, corrected: text, corrections: [], upgrades: [], b2Text: text }), {
    showCorrected: false, showHighlightCaption: false, showB2Text: false, showNoCorrections: true, showNotSure: false,
  });
  const deletion = writingFeedbackDisplay({
    draftText: 'I must to go.', corrected: 'I must go.',
    corrections: [{ original: 'must to go', corrected_sentence: 'must go' }], upgrades: [], b2Text: 'I must go.',
  });
  assert.equal(deletion.showCorrected, true, 'a deletion is a real correction');
  assert.equal(deletion.showHighlightCaption, false, 'nothing is added to highlight');
  assert.equal(deletion.showB2Text, false);
  assert.equal(deletion.showNoCorrections, false);
  const upgradeOnly = writingFeedbackDisplay({
    draftText: text, corrected: text, corrections: [], upgrades: [{ b2: 'example' }], b2Text: 'example',
  });
  assert.equal(upgradeOnly.showCorrected, false);
  assert.equal(upgradeOnly.showB2Text, true);
  assert.equal(upgradeOnly.showNoCorrections, true, 'a B2 idea is not a correction');
  const capitalOnly = writingFeedbackDisplay({
    draftText: 'i like the colour blue.', corrected: 'I like the colour blue.', corrections: [], upgrades: [], b2Text: 'I like the colour blue.',
  });
  assert.deepEqual(capitalOnly, {
    showCorrected: true, showHighlightCaption: true, showB2Text: false, showNoCorrections: false, showNotSure: false,
  }, 'a real capital fix is shown and highlighted, not hidden as already above B2');
  assert.equal(writingFeedbackDisplay({ draftText: text, corrections: [], upgrades: [] }).showNoCorrections, true,
    'the explicit empty lists do not depend on a corrected-text field');
  assert.equal(writingFeedbackDisplay({ draftText: text, corrected: text, corrections: [] }).showNoCorrections, false,
    'missing legacy upgrades are not proof of no corrections');
  assert.equal(writingFeedbackDisplay({ draftText: text }).showNoCorrections, false, 'missing legacy feedback is not proof of no corrections');
  assert.deepEqual(writingFeedbackDisplay({
    draftText: text,
    corrected: text,
    corrections: [],
    upgrades: [],
    b2Text: text,
  }), {
    showCorrected: false, showHighlightCaption: false, showB2Text: false, showNoCorrections: true, showNotSure: false,
  }, 'Task 48a: a content point beside it does not hide the unchanged text');
});

test('Corrected fails closed when a stored correction was not applied', () => {
  const corrections = [{ original: 'depend of', corrected_sentence: 'depend on' }];
  assert.equal(correctedTextCoversCorrections('I depend on my mum.', corrections), true);
  assert.equal(correctedTextCoversCorrections('I depend of my mum.', corrections), false);
  assert.deepEqual(writingFeedbackDisplay({
    draftText: 'I depend of my mum.', corrected: 'I depend of my mum.',
    corrections, upgrades: [], b2Text: 'I depend of my mum.',
  }), {
    showCorrected: false, showHighlightCaption: false, showB2Text: false, showNoCorrections: false, showNotSure: false,
  });
  assert.equal(writingFeedbackDisplay({
    draftText: 'I depend of my mum.', corrected: 'I depend of my mum.', correctedAvailable: false,
    corrections: [], upgrades: [], b2Text: 'I depend of my mum.',
  }).showCorrected, false);
});

test('restore only the latest linked weekly pair or an open first draft', () => {
  const base = { source: 'week', weekNumber: 4, body: 'words', feedback: {} };
  const first = { ...base, id: 'first', createdAt: '2026-01-01T00:00:00Z', revisedFrom: null };
  const second = { ...base, id: 'second', createdAt: '2026-01-02T00:00:00Z', revisedFrom: 'first' };
  assert.deepEqual(savedWeeklyDrafts([first], 4), [first]);
  assert.deepEqual(savedWeeklyDrafts([first, second], 4), [first, second]);
  assert.deepEqual(restorableWeeklyDrafts([first], 4, false), [], 'one first draft needs the unlock marker');
  assert.deepEqual(restorableWeeklyDrafts([first], 4, true), [first]);
  assert.deepEqual(restorableWeeklyDrafts([first, second], 4, false), [first, second], 'a saved pair proves completion even if the model read fails');
  assert.deepEqual(savedWeeklyDrafts([second], 4), [], 'an orphan is not evidence both are saved');
  const unrelated = { ...second, id: 'other', revisedFrom: null };
  assert.deepEqual(savedWeeklyDrafts([first, unrelated], 4), [unrelated], 'two independent checks are not a pair');
  const wrongWeek = { ...second, weekNumber: 3 };
  assert.deepEqual(savedWeeklyDrafts([first, wrongWeek], 4), [first]);
  const labs = { ...second, source: 'labs' };
  assert.deepEqual(savedWeeklyDrafts([first, labs], 4), [first]);
  const skipped = { ...first, feedback: { revisionSkip: { reason: 'No time today.' } } };
  assert.deepEqual(savedWeeklyDrafts([skipped], 4), []);
  // The week page restores the skip itself, on any device.
  assert.equal(skippedWeeklyDraft([skipped], 4), skipped);
  assert.equal(revisionSkipReason(skipped), 'No time today.');
  assert.equal(skippedWeeklyDraft([skipped], 3), null, 'another week');
  assert.equal(skippedWeeklyDraft([first], 4), null, 'an open first draft is not skipped');
  assert.equal(skippedWeeklyDraft([skipped, second], 4), null, 'a saved second draft wins');
  assert.equal(skippedWeeklyDraft([skipped, unrelated], 4), null, 'newer work wins');
  for (const revisionSkip of [null, 'x', {}, { reason: ' ' }]) assert.equal(revisionSkipReason({ feedback: { revisionSkip } }), '');
});
