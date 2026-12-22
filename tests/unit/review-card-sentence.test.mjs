import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildSingleErrorCard, cardSentenceProblem, slipKind, britishSentence } from '../../lib/b1b2/review-card-sentence.mjs';
import { evaluateAiCorrectionForCard } from '../../lib/b1b2/ai-review-card-filter.mjs';
import { normalizeAiReviewCard } from '../../lib/b1b2/british-english.mjs';
import { computeWordDiff } from '../../lib/b1b2/diff.ts';

// Task 49 (7.14, 7.14c): one mistake per card, a fully correct answer, and
// slips fixed in the feedback only.
const evals = JSON.parse(readFileSync(new URL('../fixtures/review-card-multi-error-evals.json', import.meta.url), 'utf8'));

/** The pure steps persistLearnerErrors() runs for one reported mistake. */
function cardFor(sentence, target, errors) {
  if (slipKind(target.original, target.corrected)) return null;
  const single = buildSingleErrorCard({ sentence, target, others: errors.filter((other) => other !== target) });
  if (!single.ok) return null;
  const normalized = normalizeAiReviewCard({ promptSentence: single.promptSentence, correctedSentence: single.correctedSentence, explanation: target.explanation });
  const filtered = evaluateAiCorrectionForCard({
    original: single.promptSentence,
    corrected: normalized.correctedSentence,
    category: target.category,
    contextSentence: null,
    explanation: normalized.explanation,
    requireExplanation: true,
    wholeSentence: true,
  });
  return filtered.ok ? [filtered.promptSentence, filtered.correctedSentence, filtered.contextSentence] : null;
}

test('eval set: sentences with 3–4 mistakes give one card per real mistake, with nothing else left to fix', () => {
  for (const item of evals.cases) {
    for (const target of item.errors) {
      const expected = item.expected[target.original];
      const card = cardFor(item.sentence, target, item.errors);
      if (expected === null) {
        assert.equal(card, null, `${item.id}: "${target.original}" must not become a card`);
        continue;
      }
      assert.ok(card, `${item.id}: "${target.original}" should become a card`);
      assert.deepEqual(card.slice(0, 2), expected, `${item.id}: "${target.original}"`);
      assert.equal(card[2], null, `${item.id}: the same sentence is not repeated as Context`);
      assert.equal(cardSentenceProblem(card[1]), null, `${item.id}: answer is well formed`);
      assert.match(card[1], /\.$/, 'the answer ends with a full stop');
      assert.doesNotMatch(card[1], /\bmovies?\b|\bapartment\b/i, 'the answer is British English');
    }
  }
});

test('slips are not cards: a repeated word, a missing space or an obvious typo', () => {
  assert.equal(slipKind('to to socialise', 'to socialise'), 'repeated-word');
  assert.equal(slipKind('a goodway', 'a good way'), 'spacing');
  assert.equal(slipKind('my freind', 'my friend'), 'typo');
  // Real mistakes stay cards: a real-word confusion and an inflection.
  assert.equal(slipKind('their house', 'there house'), null);
  assert.equal(slipKind('She live here', 'She lives here'), null);
  assert.equal(slipKind('I need relax', 'I need to relax'), null);
});

test('a broken or empty answer is never a card', () => {
  assert.equal(cardSentenceProblem('When you go to the. Shop you must bring a bag.'), 'broken-sentence');
  assert.equal(cardSentenceProblem('I like it it a lot.'), 'doubled-word');
  assert.equal(cardSentenceProblem('i like it'), 'not-a-sentence');
  assert.equal(cardSentenceProblem('I had had enough.'), null);
  assert.equal(buildSingleErrorCard({ sentence: 'I go there.', target: { original: 'missing words', corrected: 'x' } }).reason, 'not_found');
});

test('British English applies to spelling and to the common US words', () => {
  assert.equal(britishSentence('I watch movies in my apartment and color pictures.'), 'I watch films in my flat and colour pictures.');
  assert.equal(britishSentence('Movies are fun.'), 'Films are fun.');
});

test("the changes line keeps the learner's capitals and contractions (It's, not it 's)", () => {
  const diff = computeWordDiff("It's a good way to socialise and maybe make common ground.", "It's a good way to socialise and maybe find common ground.");
  assert.deepEqual(diff.filter((token) => token.type === 'same').map((token) => token.text).slice(0, 2), ["It's", 'a']);
  assert.deepEqual(diff.filter((token) => token.type !== 'same').map((token) => [token.type, token.text]), [['removed', 'make'], ['added', 'find']]);
  assert.ok(!diff.some((token) => token.text === "'s" || token.text === 'it'));
});

test('persistLearnerErrors skips slips and builds each card with the other mistakes corrected', () => {
  const writer = readFileSync(new URL('../../lib/b1b2/feedback-schema.ts', import.meta.url), 'utf8');
  assert.match(writer, /if \(slipKind\(row\.original, row\.corrected\)\) continue;/);
  assert.match(writer, /buildSingleErrorCard\(\{\s*sentence: containingSentence,/);
  assert.match(writer, /others: sortedErrors\.filter\(\(other\) => other !== row\)/);
  assert.match(writer, /if \(single && !single\.ok && single\.reason !== 'not_found'\) continue;/);
  assert.match(writer, /contextSentence: !single\?\.ok &&/);
  assert.match(writer, /wholeSentence: Boolean\(single\?\.ok\),/);
});
