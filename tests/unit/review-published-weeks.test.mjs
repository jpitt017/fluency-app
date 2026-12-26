// A Review card is matched by its text, so a card with the text of a question
// from a week in preparation could show that week's answer. Review therefore
// builds its cards from published weeks only. The draft week here is invented.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { loadAppModule } from '../helpers/load-app-module.mjs';
import { isLearnerVisibleWeek } from '../../lib/curriculum/week-content-status.mjs';

const DRAFT = Array.from({ length: 32 }, (_, index) => index + 1).find((week) => !isLearnerVisibleWeek(week));
const read = (file) => JSON.parse(readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8'));
const CONTENT = 'supabase-b1-b2/content/curriculum';
const add = (file, list, item) => { const data = read(file); data[list].push(item); return data; };

const details = read(`${CONTENT}/weeks-01-04-details.json`);
details.weeks.push({
  number: DRAFT,
  grammar: { ruleExamples: {}, practice: { items: [{ id: 'WX-G1', step: 'Practise', target: 'x', prompt: 'The zebra ___ over the bridge.', key: 'galloped', reason: 'Zebra reason.' }] } },
  vocabulary: { core: [{ target: 'zebra crossing', example: 'Use the zebra crossing.', extraExample: 'Zebra extra.' }] },
});
details.reading.weeks.push({ week: DRAFT, text: 'x', questions: [{ id: 'RX-X2', question: 'The zebra ___ in the park.', key: 'slept' }] });

const { enrichErrorReviewCard, enrichVocabReviewCard, checkReviewCardAnswer, reviewPracticeItemWeek } = await loadAppModule('lib/curriculum/review-enrichment.ts', {
  '../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json': details,
  './vocabulary-meanings.json': add('lib/curriculum/vocabulary-meanings.json', 'weeks', { week: DRAFT, definitions: [{ target: 'zebra crossing', definition: 'Zebra meaning.' }] }),
  './input-reasons.json': add('lib/curriculum/input-reasons.json', 'items', { week: DRAFT, id: 'RX-X2', reason: 'Zebra input reason.' }),
  '../../supabase-b1-b2/content/curriculum/vocab-review-practice-weeks-01-04.json': add(`${CONTENT}/vocab-review-practice-weeks-01-04.json`, 'items', { week: DRAFT, id: 'VPX-1', term: 'make friends', prompt: 'The zebra will ___ soon.', key: 'make friends' }),
  '../../supabase-b1-b2/content/curriculum/vocabulary-exercises-weeks-01-04-v2.json': add(`${CONTENT}/vocabulary-exercises-weeks-01-04-v2.json`, 'weeks', { week: DRAFT, chooseVerb: [{ id: 'VX-C1', question: 'The zebra must ___ a decision.', options: ['make', 'do'], answer_index: 0, reason: 'Zebra verb.' }], wordForms: [] }),
  './retired-grammar-items.json': read('lib/curriculum/retired-grammar-items.json'),
});

test('a card with the text of a draft question gets nothing from that week', () => {
  assert.equal(reviewPracticeItemWeek('WX-G1'), DRAFT, 'the invented week is loaded');
  for (const prompt of ['The zebra ___ over the bridge.', 'The zebra ___ in the park.', 'The zebra must ___ a decision.']) {
    const card = { prompt_sentence: prompt, corrected_sentence: 'My own sentence.', normalized_key: prompt };
    const view = enrichErrorReviewCard(card);
    assert.equal(view.itemId, null, prompt);
    assert.doesNotMatch(JSON.stringify(view), /galloped|slept|Zebra (?:reason|verb|input)/, prompt);
    assert.doesNotMatch(JSON.stringify(checkReviewCardAnswer(card, 'wrong')), /galloped|slept|make a|Zebra/, prompt);
  }
});

test('a draft word gives no meaning, and no draft practice for a published word', () => {
  assert.doesNotMatch(JSON.stringify(enrichVocabReviewCard({ term: 'zebra crossing' })), /Zebra|Use the/);
  const published = enrichVocabReviewCard({ term: 'make friends' });
  assert.ok(published.practiceItems.length > 0);
  assert.doesNotMatch(JSON.stringify(published), /zebra/i);
});

test('cards from published weeks are the same as before', async () => {
  const { createReviewEnricher } = await import('../../lib/curriculum/review-card-enrichment.mjs');
  const real = await loadAppModule('lib/curriculum/review-enrichment.ts');
  const all = createReviewEnricher({
    details: read(`${CONTENT}/weeks-01-04-details.json`),
    vocabularyBank: read(`${CONTENT}/vocabulary-exercises-weeks-01-04-v2.json`),
    vocabularyMeanings: read('lib/curriculum/vocabulary-meanings.json'),
    inputReasons: read('lib/curriculum/input-reasons.json'),
    vocabPractice: read(`${CONTENT}/vocab-review-practice-weeks-01-04.json`),
    retiredGrammar: read('lib/curriculum/retired-grammar-items.json'),
  });
  let cards = 0;
  for (const week of read(`${CONTENT}/weeks-01-04-details.json`).weeks.filter((entry) => isLearnerVisibleWeek(entry.number))) {
    for (const item of week.grammar.practice.items) {
      const card = { prompt_sentence: item.prompt, corrected_sentence: null };
      assert.deepEqual(real.enrichErrorReviewCard(card), all.enrichErrorReviewCard(card), item.id);
      cards += 1;
    }
    for (const word of [...week.vocabulary.core, ...week.vocabulary.collocations]) {
      assert.deepEqual(real.enrichVocabReviewCard({ term: word.target }), all.enrichVocabReviewCard({ term: word.target }), word.target);
    }
  }
  assert.ok(cards > 50);
});
