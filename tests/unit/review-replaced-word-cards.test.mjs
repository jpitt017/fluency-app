import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createReviewEnricher } from '../../lib/curriculum/review-card-enrichment.mjs';

/**
 * Task 49a: migration 0109 was cancelled. On live, 2 cards (1 account, 0 review
 * history rows) still belong to replaced words: module-1 "turning point" and
 * module-3 "get around". They stay as they are, so Review must still open and
 * mark them although the words left the Weeks 1-4 content.
 */
const json = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const details = json('../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json');
const enricher = createReviewEnricher({
  details,
  vocabularyBank: json('../../supabase-b1-b2/content/curriculum/vocabulary-exercises-weeks-01-04-v2.json'),
  vocabularyMeanings: json('../../lib/curriculum/vocabulary-meanings.json'),
  inputReasons: json('../../lib/curriculum/input-reasons.json'),
  vocabPractice: json('../../supabase-b1-b2/content/curriculum/vocab-review-practice-weeks-01-04.json'),
  retiredGrammar: json('../../lib/curriculum/retired-grammar-items.json'),
});

const OLD_CARDS = [
  { deck_slug: 'module-1', term: 'turning point', definition: 'a time when something important changes', translation_es: 'un punto de inflexión' },
  { deck_slug: 'module-3', term: 'get around', definition: 'travel from place to place', translation_es: null },
];

const taughtTerms = new Set(details.weeks.flatMap((week) => ['core', 'collocations', 'optional']
  .flatMap((group) => (week.vocabulary?.[group] ?? []).map((entry) => entry.target.toLowerCase()))));

test('the two words on the old cards are no longer taught in Weeks 1-4', () => {
  for (const card of OLD_CARDS) assert.equal(taughtTerms.has(card.term), false, card.term);
});

test('an old card for a replaced word still opens: it keeps its own term and meaning', () => {
  for (const card of OLD_CARDS) {
    const meta = enricher.enrichVocabReviewCard(card);
    assert.equal(meta.collocation, card.term);
    assert.equal(meta.meaning, card.definition, `${card.term} shows its stored meaning`);
    assert.equal(meta.es, card.translation_es);
    // No practice item points at a word that is no longer taught.
    assert.deepEqual(meta.practiceItems, []);
  }
});

test('an old card with no stored meaning does not throw', () => {
  const meta = enricher.enrichVocabReviewCard({ term: 'get around', definition: null });
  assert.equal(meta.collocation, 'get around');
  assert.equal(meta.meaning, '');
});
