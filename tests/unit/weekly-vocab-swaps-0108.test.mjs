// Task 49a (1.6, 1.13): migration 0108 adds the 16 replacement Weeks 1–4 cards
// to the weekly deck. These checks pin both rolling-deployment directions
// without a database: the SQL is additive and idempotent (old app, new schema),
// and the new app's weekly Review update fails soft when a term is not in the
// deck yet (new app, old schema).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const sql = readFileSync(new URL('../../supabase-b1-b2/migrations/0108_weekly_vocab_card_swaps.sql', import.meta.url), 'utf8');
const details = JSON.parse(readFileSync(new URL('../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json', import.meta.url), 'utf8'));
const meanings = JSON.parse(readFileSync(new URL('../../lib/curriculum/vocabulary-meanings.json', import.meta.url), 'utf8'));
const reviewSource = readFileSync(new URL('../../lib/b1b2/week-vocab-review.ts', import.meta.url), 'utf8');

const NEW_TERMS = [
  'lonely', 'experience', 'proud (of)', 'make friends', 'settle down',
  'aim to', 'plan to', 'gain experience', 'miss a deadline',
  'reliable', 'fall out (with)', 'move in',
  'accommodation', 'souvenir', 'be delayed', 'plan a trip',
];
const REPLACED = [
  'make a change', 'improve your skills', 'meet a deadline', 'invite (someone) round',
  'adapt', 'turning point', 'memorable', 'take a risk', 'work towards', 'take the first step',
  'rely on', 'keep a promise', 'get around', 'welcoming', 'take a guided tour', 'travel light',
];

function rows() {
  const json = sql.match(/\$rows\$(\[[\s\S]*?\])\$rows\$/)[1];
  return JSON.parse(json);
}

test('0108 inserts exactly the 16 replacement cards, with the authored definition and example', () => {
  const inserted = rows();
  assert.deepEqual(inserted.map((row) => row.term).sort(), [...NEW_TERMS].sort());
  const definitions = new Map(meanings.weeks.flatMap((week) => week.definitions.map((entry) => [entry.target, entry.definition])));
  const cards = new Map(details.weeks.flatMap((week) =>
    [...week.vocabulary.core, ...week.vocabulary.collocations].map((entry) => [entry.target, entry])));
  for (const row of inserted) {
    assert.equal(row.definition, definitions.get(row.term), `${row.term} definition matches the meanings file`);
    assert.equal(row.example, cards.get(row.term).example, `${row.term} example matches the weekly card`);
    assert.equal(row.ipa, cards.get(row.term).ipa, `${row.term} IPA matches the weekly card`);
    assert.match(row.band, /^B[12]$/);
  }
});

test('old app, new schema: 0108 is additive and idempotent, and never touches learner cards', () => {
  const body = sql.replace(/^--.*$/gm, '').toLowerCase();
  assert.match(body, /on conflict \(deck_id, term\) do nothing/);
  for (const forbidden of [/\bdelete\b/, /\bdrop\b/, /\balter\b/, /\bupdate\b/, /\btruncate\b/, /\bvocab_cards\b/, /\bvocab_reviews\b/, /\brevoke\b/]) {
    assert.doesNotMatch(body, forbidden, `0108 must not ${forbidden}`);
  }
  // The replaced items stay in the deck: their removal is a separate, approved migration.
  for (const term of REPLACED) assert.ok(!rows().some((row) => row.term === term));
});

test('new app, old schema: a term missing from the deck is a soft no-op, not an error', () => {
  // Before 0108 the new card terms have no vocab_items row. The weekly Review
  // update returns { updated: false } when the item lookup finds nothing, so
  // the learner's answer is still saved and marked.
  assert.match(reviewSource, /if \(itemError \|\| !items\?\.length\) return \{ updated: false, dueAt: null \};/);
  assert.match(reviewSource, /if \(!candidates\.length\) return \{ updated: false, dueAt: null \};/);
});

test('no weekly card, exercise or word box still uses a replaced word', () => {
  const exercises = JSON.parse(readFileSync(new URL('../../supabase-b1-b2/content/curriculum/vocabulary-exercises-weeks-01-04-v2.json', import.meta.url), 'utf8'));
  const practice = JSON.parse(readFileSync(new URL('../../supabase-b1-b2/content/curriculum/vocab-review-practice-weeks-01-04.json', import.meta.url), 'utf8'));
  const cardTargets = details.weeks.flatMap((week) =>
    ['core', 'collocations', 'optional'].flatMap((group) => week.vocabulary[group].map((entry) => entry.target)));
  for (const term of REPLACED) {
    assert.ok(!cardTargets.includes(term), `${term} is not a weekly card`);
    assert.ok(!practice.items.some((item) => item.term === term || item.options.includes(term)), `${term} is not in Review practice`);
  }
  const surfaces = ['take a risk', 'make a change', 'improve my skills', 'invite friends round', 'adaptable',
    'turning point', 'memorable', 'work towards', 'take the first step', 'get around', 'welcoming', 'take a guided tour', 'travelled'];
  for (const week of exercises.weeks) {
    const used = [
      ...week.match.items.map((item) => item.word),
      ...week.text.wordBox,
      ...week.text.items.map((item) => item.key),
      ...[...week.chooseVerb, ...week.wordForms].flatMap((item) => item.options),
      ...week.typeTheWord.items.map((item) => item.key),
    ];
    for (const surface of surfaces) assert.ok(!used.includes(surface), `week ${week.week} still uses ${surface}`);
  }
  // The 12 level-order words wait in the Weeks 9–16 bank; the 4 EVP words are gone.
  const bank = details.vocabularyBank['weeks-09-16'].map((entry) => entry.target).sort();
  assert.deepEqual(bank, REPLACED.slice(4).sort());
});
