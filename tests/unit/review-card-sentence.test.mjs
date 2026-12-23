import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { articleFor, buildSingleErrorCard, cardSentenceProblem, looksLikeQuestion, slipKind, britishSentence } from '../../lib/b1b2/review-card-sentence.mjs';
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

// Task 49 review (23 Dec): swaps keep the grammar, and questions keep "?".
test('a British swap fixes a/an: "an apartment" becomes "a flat", never "an flat"', () => {
  const card = buildSingleErrorCard({
    sentence: 'I live in an apartment and I work in a bank since 2020.',
    target: { original: 'I work', corrected: 'I have worked' },
  });
  assert.deepEqual(card, {
    ok: true,
    promptSentence: 'I live in a flat and I work in a bank since 2020.',
    correctedSentence: 'I live in a flat and I have worked in a bank since 2020.',
  });
  assert.equal(britishSentence('An apartment in the centre is expensive.'), 'A flat in the centre is expensive.');
  assert.equal(britishSentence('There is an elevator in our building.'), 'There is a lift in our building.');
  assert.equal(britishSentence('I bought a new cellphone.'), 'I bought a new mobile phone.');
  assert.equal(articleFor('hour'), 'an');
  assert.equal(articleFor('university'), 'a');
});

test('cardSentenceProblem rejects a wrong a/an before a swapped word', () => {
  assert.equal(cardSentenceProblem('I live in an flat and I have worked in a bank since 2020.'), 'wrong-article');
  assert.equal(cardSentenceProblem('We took an lift to the top.'), 'wrong-article');
  assert.equal(cardSentenceProblem('It was a holiday to remember.'), null);
  assert.equal(cardSentenceProblem('I ate an apple and a biscuit.'), null);
});

test('an unsafe swap leaves the learner\'s word alone', () => {
  // Compounds: "film theatre" is not what a British speaker says.
  assert.equal(britishSentence('We met at the movie theater.'), 'We met at the movie theatre.');
  assert.equal(britishSentence('They live in an apartment building.'), 'They live in an apartment building.');
  assert.equal(britishSentence('She gave a great elevator pitch.'), 'She gave a great elevator pitch.');
  assert.equal(britishSentence('My uncle was a garbage man.'), 'My uncle was a garbage man.');
  // Singular or counted "candy" cannot take the plural "sweets".
  assert.equal(britishSentence('Candy is bad for your teeth.'), 'Candy is bad for your teeth.');
  assert.equal(britishSentence('She gave me a candy.'), 'She gave me a candy.');
  assert.equal(britishSentence('I ate a piece of candy.'), 'I ate a piece of candy.');
  assert.equal(britishSentence("Don't eat too much candy."), "Don't eat too much candy.");
  // Where the grammar allows it, the swap still happens.
  assert.equal(britishSentence('The children love candy.'), 'The children love sweets.');
  assert.equal(britishSentence('We watched a movie last night.'), 'We watched a film last night.');
});

test('ten more American words, in normal sentences, become grammatical British English', () => {
  const cases = [
    ['The truck was parked outside our house.', 'The lorry was parked outside our house.'],
    ['We took the elevator to the fifth floor.', 'We took the lift to the fifth floor.'],
    ['Children were playing on the sidewalk.', 'Children were playing on the pavement.'],
    ['Please put the garbage in the trash can.', 'Please put the rubbish in the bin.'],
    ['I left my car in the parking lot.', 'I left my car in the car park.'],
    ['What is your zip code?', 'What is your postcode?'],
    ['We stopped at a gas station on the way.', 'We stopped at a petrol station on the way.'],
    ['I ordered a burger and french fries.', 'I ordered a burger and chips.'],
    ['The kitchen faucet is broken again.', 'The kitchen tap is broken again.'],
    ['My winter clothes are in the closet.', 'My winter clothes are in the wardrobe.'],
    ['I failed math at school.', 'I failed maths at school.'],
    ['We drove on the freeway for three hours.', 'We drove on the motorway for three hours.'],
    ['I bought some medicine at the drugstore.', "I bought some medicine at the chemist's."],
    ['My cell phone is broken.', 'My mobile phone is broken.'],
  ];
  for (const [american, british] of cases) {
    assert.equal(britishSentence(american), british, american);
    assert.equal(cardSentenceProblem(british), null, british);
  }
});

test('a question ends with a question mark, with or without one in the learner\'s text', () => {
  const card = buildSingleErrorCard({ sentence: 'Do you like live here', target: { original: 'like live', corrected: 'like living' } });
  assert.deepEqual(card, { ok: true, promptSentence: 'Do you like live here?', correctedSentence: 'Do you like living here?' });
  const wh = buildSingleErrorCard({ sentence: 'Where you do live.', target: { original: 'you do live', corrected: 'do you live' } });
  assert.equal(wh.ok && wh.correctedSentence, 'Where do you live?');
  assert.equal(cardSentenceProblem('Do you like living here.'), 'question-without-question-mark');
  assert.equal(cardSentenceProblem('Do you like living here?'), null);
  // Statements that start like questions keep their full stop.
  for (const statement of ['When I was young, I lived in Madrid', 'Do your homework first', 'What a lovely day', 'Have a nice weekend']) {
    assert.equal(looksLikeQuestion(statement), false, statement);
  }
  for (const question of ['Do you like living here', 'How often do you go swimming', 'Is your sister at home', 'Can I ask you something']) {
    assert.equal(looksLikeQuestion(question), true, question);
  }
});

test('"the movies" as a place or outing becomes "the cinema"; other uses become "films"', () => {
  const cases = [
    ['We go to the movies every Friday.', 'We go to the cinema every Friday.'],
    ['Last night we went to the movies.', 'Last night we went to the cinema.'],
    ['I met her at the movies.', 'I met her at the cinema.'],
    ['She goes to the movies with her sister.', 'She goes to the cinema with her sister.'],
    ['Have you been to the movies recently?', 'Have you been to the cinema recently?'],
    ['I love movies.', 'I love films.'],
    ['The movies I like are all old.', 'The films I like are all old.'],
    ['We talked about the movies we had seen.', 'We talked about the films we had seen.'],
  ];
  for (const [american, british] of cases) assert.equal(britishSentence(american), british, american);
});

test('"semester" stays: it is normal at British universities', () => {
  assert.equal(britishSentence('I studied in Lisbon for a semester.'), 'I studied in Lisbon for a semester.');
  assert.equal(britishSentence('The semesters are long.'), 'The semesters are long.');
});
