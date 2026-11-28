import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  NEW_CARDS_PER_TASK,
  findDuplicateCard,
  matchesWeekGrammar,
  orderCorrectionsForCards,
} from '../../lib/curriculum/review-new-cards.mjs';

/**
 * Keeping Review from growing (requirement 3b).
 *
 * At most 3 new mistake cards from one writing or speaking task, the week's
 * grammar first, and the same mistake again raises occurrence_count on the card
 * the learner already has instead of adding a second one.
 */

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

const correction = (extra = {}) => ({
  category: 'tense',
  severity: 'moderate',
  prompt_sentence: 'I have moved to Leeds in 2023.',
  corrected_sentence: 'I moved to Leeds in 2023.',
  normalized_key: 'i have moved to leeds in 2023',
  normalized_corrected: 'i moved to leeds in 2023',
  weekGrammarMatch: false,
  ...extra,
});

test('one task adds at most three new cards', () => {
  assert.equal(NEW_CARDS_PER_TASK, 3);
  const writer = read('lib/b1b2/feedback-schema.ts');
  // The limit is enforced where the cards are created, and the count is of
  // cards actually added (a duplicate does not spend a slot).
  assert.match(writer, /if \(createdCount >= NEW_CARDS_PER_TASK\) continue;/);
  assert.match(writer, /createdCount \+= 1;/);
});

test("this week's grammar is picked first", () => {
  const corrections = [
    correction({ category: 'article', severity: 'major' }),
    correction({ category: 'preposition', severity: 'major' }),
    correction({ category: 'tense', weekGrammarMatch: true }),
    correction({ category: 'collocation', severity: 'major' }),
  ];
  const ordered = orderCorrectionsForCards(corrections);
  assert.equal(ordered[0].category, 'tense', 'the week’s grammar leads');
});

test('after the week’s grammar, the most serious error comes next', () => {
  const corrections = [
    correction({ category: 'article', severity: 'minor' }),
    correction({ category: 'tense', severity: 'major' }),
    correction({ category: 'preposition', severity: 'moderate' }),
  ];
  assert.deepEqual(
    orderCorrectionsForCards(corrections).map((entry) => entry.category),
    ['tense', 'preposition', 'article'],
  );
});

test('equal corrections keep the order the feedback gave them', () => {
  const corrections = ['a', 'b', 'c'].map((category) => correction({ category }));
  assert.deepEqual(
    orderCorrectionsForCards(corrections).map((entry) => entry.category),
    ['a', 'b', 'c'],
  );
});

test('a week grammar point is matched from the correction, not guessed from nothing', () => {
  assert.equal(matchesWeekGrammar({ rule: 'Present perfect vs past simple' }, 'Present perfect'), true);
  assert.equal(matchesWeekGrammar({ error_category: 'preposition' }, 'Present perfect'), false);
  assert.equal(matchesWeekGrammar({ rule: 'anything' }, null), false);
});

test('the same mistake again is a duplicate of the existing card', () => {
  const existing = [{
    id: 'card-1',
    category: 'tense',
    prompt_sentence: 'I have moved to Leeds in 2023.',
    corrected_sentence: 'I moved to Leeds in 2023.',
    normalized_key: 'i have moved to leeds in 2023',
    occurrence_count: 1,
  }];
  const again = findDuplicateCard(correction(), existing);
  assert.equal(again?.id, 'card-1');
});

test('a near-identical sentence in the same category is also the same mistake', () => {
  const existing = [{
    id: 'card-1',
    category: 'tense',
    prompt_sentence: 'I have moved to Leeds in 2023.',
    corrected_sentence: 'I moved to Leeds in 2023.',
    normalized_key: 'older key',
    occurrence_count: 2,
  }];
  const again = findDuplicateCard(correction({ normalized_key: 'another key' }), existing);
  assert.equal(again?.id, 'card-1', 'token overlap catches a reworded repeat');
});

test('a different mistake is a new card', () => {
  const existing = [{
    id: 'card-1',
    category: 'tense',
    prompt_sentence: 'I have moved to Leeds in 2023.',
    corrected_sentence: 'I moved to Leeds in 2023.',
    normalized_key: 'i have moved to leeds in 2023',
    occurrence_count: 1,
  }];
  assert.equal(
    findDuplicateCard(correction({
      category: 'preposition',
      prompt_sentence: 'I arrived to the station late.',
      corrected_sentence: 'I arrived at the station late.',
      normalized_key: 'i arrived to the station late',
      normalized_corrected: 'i arrived at the station late',
    }), existing),
    null,
  );
});

test('the same sentence with the same correction never spawns a card in a second category', () => {
  const existing = [{
    id: 'card-1',
    category: 'tense',
    prompt_sentence: 'I have moved to Leeds in 2023.',
    corrected_sentence: 'I moved to Leeds in 2023.',
    normalized_key: 'i have moved to leeds in 2023',
    occurrence_count: 1,
  }];
  const sameSentence = correction({ category: 'verb_form' });
  assert.equal(findDuplicateCard(sameSentence, existing)?.id, 'card-1');
});

test('a repeat raises occurrence_count instead of inserting, and does not spend a slot', () => {
  const writer = read('lib/b1b2/feedback-schema.ts');
  assert.match(writer, /occurrence_count: \(duplicate\.occurrence_count \?\? 1\) \+ 1/);
  assert.match(writer, /duplicate\.occurrence_count = \(duplicate\.occurrence_count \?\? 1\) \+ 1;/);
  // The duplicate branch continues before the new-card limit is looked at.
  const duplicateBranch = writer.indexOf('if (duplicate) {');
  const limit = writer.indexOf('if (createdCount >= NEW_CARDS_PER_TASK) continue;');
  assert.ok(duplicateBranch > 0 && limit > duplicateBranch, 'duplicates are handled before the limit');
});

test('the old five-a-day creation cap is gone, because the queue owns the daily limit', () => {
  const writer = read('lib/b1b2/feedback-schema.ts');
  assert.doesNotMatch(writer, /DAILY_NEW_ERROR_CARD_CAP/);
  const queue = read('lib/b1b2/review-queue.mjs');
  assert.match(queue, /export const NEW_CARDS_PER_DAY = 10;/);
});

test('the routes pass the week’s grammar so it can be picked first', () => {
  for (const path of [
    'src/app/api/writing/correct/route.ts',
    'src/app/api/speaking/evaluate/route.ts',
    'src/app/api/mediation/feedback/route.ts',
  ]) {
    assert.match(read(path), /weekGrammar/, `${path} does not pass this week's grammar`);
  }
});
