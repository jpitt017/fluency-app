import test from 'node:test';
import assert from 'node:assert/strict';
import {
  inRemovalScope,
  invalidCardReason,
  reclassifyOther,
  summarize,
  userKey,
} from '../../scripts/cleanup-invalid-review-cards.mjs';

const aiCard = (overrides = {}) => ({
  id: '11111111-1111-4111-8111-111111111111',
  user_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  category: 'other',
  card_format: 'fix_sentence',
  learner_error_id: '22222222-2222-4222-8222-222222222222',
  suspended: false,
  mastered: false,
  updated_at: '2026-12-01T00:00:00.000Z',
  prompt_sentence: 'She go to school every day.',
  corrected_sentence: 'She goes to school every day.',
  context_sentence: 'She go to school every day.',
  explanation: 'After she, use goes with an s.',
  ...overrides,
});

test('a card the current guards reject is reported with the guard reason', () => {
  // Task 34c · F9: "at 20 years old" is correct English — an optional rewrite
  // must never sit in Review as a fix.
  const age = aiCard({
    prompt_sentence: 'I moved here at 20 years old.',
    corrected_sentence: 'I moved here when I was 20 years old.',
    explanation: 'Use when she was 20 instead of at 20 years old.',
  });
  assert.equal(invalidCardReason(age), 'task_tip_only');

  // Punctuation/capitalisation-only "fixes" are not a language rule and are
  // normalised away by the diff ("with, we" -> "with. We").
  const caps = aiCard({
    prompt_sentence: 'We had fun with, we went home.',
    corrected_sentence: 'We had fun with. We went home.',
    explanation: 'Start a new sentence with a capital letter.',
  });
  assert.equal(invalidCardReason(caps), 'no_change');
});

test('a card that still passes the current validators is kept', () => {
  assert.equal(invalidCardReason(aiCard()), null);
});

test('authored key cards (cloze/choice) are out of scope, not flagged', () => {
  const cloze = aiCard({ card_format: 'cloze', prompt_sentence: 'I ___ to school.', corrected_sentence: 'go' });
  assert.equal(invalidCardReason(cloze), null);
  assert.equal(inRemovalScope(cloze), false);
});

test('only non-suspended, unmastered, AI-linked fix_sentence cards are removable', () => {
  assert.equal(inRemovalScope(aiCard()), true);
  assert.equal(inRemovalScope(aiCard({ suspended: true })), false);
  assert.equal(inRemovalScope(aiCard({ mastered: true })), false);
  assert.equal(inRemovalScope(aiCard({ learner_error_id: null })), false);
});

test('summarize groups by reason and hashed user key, and leaks no text', () => {
  const good = aiCard();
  const age = aiCard({
    id: '33333333-3333-4333-8333-333333333333',
    prompt_sentence: 'I moved here at 20 years old.',
    corrected_sentence: 'I moved here when I was 20 years old.',
    explanation: 'Use when she was 20 instead of at 20 years old.',
  });
  const authored = aiCard({
    id: '44444444-4444-4444-8444-444444444444',
    learner_error_id: null,
    prompt_sentence: 'I ___ to school.',
    corrected_sentence: 'go',
    card_format: 'cloze',
  });
  // An authored answer-key card that fails the same validators is counted for
  // the owner to see, but is never part of the removal set.
  const authoredFix = aiCard({
    id: '55555555-5555-4555-8555-555555555555',
    learner_error_id: null,
    prompt_sentence: 'We had fun with, we went home.',
    corrected_sentence: 'We had fun with. We went home.',
    explanation: 'Start a new sentence with a capital letter.',
  });
  const summary = summarize([good, age, authored, authoredFix]);
  assert.equal(summary.scanned, 4);
  assert.equal(summary.removalScope, 2);
  assert.equal(summary.wouldRemove, 1);
  assert.equal(summary.byReason.task_tip_only, 1);
  assert.equal(summary.skipped.otherFormat, 1);
  assert.equal(summary.authored.open, 1);
  assert.equal(summary.authored.wouldRemove, 1);
  assert.equal(summary.authored.byReason.no_change, 1);
  assert.equal(Object.keys(summary.byUser).length, 1);
  // The report is counts, reasons and IDs only.
  const serialised = JSON.stringify(summary);
  assert.ok(!serialised.includes('20 years old'), 'no learner text in the report');
  assert.ok(!serialised.includes('After she'), 'no explanation text in the report');
  assert.equal(summary.examples[0].reason, 'task_tip_only');
});

test('user keys are stable, short and do not contain the user id', () => {
  const key = userKey('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
  assert.equal(key, userKey('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'));
  assert.match(key, /^[0-9a-f]{10}$/);
  assert.ok(!key.includes('aaaa'));
});

test('reclassifyOther moves an other card only when a rule matches', () => {
  assert.equal(
    reclassifyOther({ category: 'other', explanation: 'Use the past simple here.', prompt_sentence: 'x', corrected_sentence: 'y' }),
    'tense',
  );
  assert.equal(
    reclassifyOther({ category: 'other', explanation: 'Start a new sentence with a capital letter.', prompt_sentence: 'x', corrected_sentence: 'y' }),
    'spelling',
  );
  assert.equal(reclassifyOther({ category: 'other', explanation: 'Very good writing!', prompt_sentence: 'x', corrected_sentence: 'y' }), null);
  assert.equal(reclassifyOther({ category: 'tense', explanation: 'Use the past simple.', prompt_sentence: 'x', corrected_sentence: 'y' }), null);
});
