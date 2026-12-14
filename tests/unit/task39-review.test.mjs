import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWorksheet, worksheetMarkdown, countReview, reviewByProvider } from '../../scripts/real-model-eval/review.mjs';

const runs = [
  { id: 'F22', run: 1, provider: 'gemini', complete: true, betterChanges: [
    { before: 'is hold', after: 'is held' },
    { before: 'big tour groups', after: 'large tour groups' },
  ] },
  { id: 'F22', run: 1, provider: 'groq', complete: false, error: 'incomplete' },
];

test('the worksheet lists every change in Better with a blank verdict', () => {
  const rows = buildWorksheet(runs);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((row) => row.key), ['F22#1#gemini#1', 'F22#1#gemini#2']);
  assert.ok(rows.every((row) => row.verdict === ''));
  assert.match(worksheetMarkdown(rows), /\| F22 \| gemini \| is hold \| is held \|  \|  \|/);
});

test('false corrections and unnecessary edits are counted separately, and an unfilled row is unreviewed', () => {
  const rows = buildWorksheet(runs);
  const counts = countReview([
    { key: rows[0].key, verdict: 'valid' },
    { key: rows[1].key, verdict: 'unnecessary_edit' },
  ]);
  assert.deepEqual(counts, { false_correction: 0, unnecessary_edit: 1, valid: 1, unclear: 0, unreviewed: 0 });
  assert.equal(countReview([]).unreviewed, 0);
  const partial = countReview({ [rows[0].key]: { verdict: 'false_correction' } });
  assert.deepEqual(partial, { false_correction: 1, unnecessary_edit: 0, valid: 0, unclear: 0, unreviewed: 0 });
});

test('an unknown verdict is rejected rather than silently dropped', () => {
  assert.throws(() => countReview([{ key: 'a', verdict: 'good' }]), /Unknown review verdict: good/);
});

test('the per-provider review keeps the two kinds apart', () => {
  const rows = buildWorksheet(runs);
  const byProvider = reviewByProvider(rows, [
    { key: rows[0].key, verdict: 'valid' },
    { key: rows[1].key, verdict: 'unnecessary_edit' },
  ]);
  assert.deepEqual(byProvider.gemini, { changes: 2, false_correction: 0, unnecessary_edit: 1, valid: 1, unclear: 0, unreviewed: 0 });
});
