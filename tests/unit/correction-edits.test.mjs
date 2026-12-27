import test from 'node:test';
import assert from 'node:assert/strict';
import { extractCorrectionEdits } from '../../lib/b1b2/correction-edits.mjs';
import { checkedSpeakingCorrections } from '../../lib/b1b2/speaking-quality.mjs';
import { spoken, written } from '../fixtures/checker-results.mjs';
import { applyAllCorrections } from '../../lib/b1b2/speaking-corrections.mjs';
const proposal = (original, corrected_sentence) => ({ original, corrected_sentence, explanation: 'Use the correct verb form.', error_category: 'tense' });

test('alignment normalises contractions and punctuation without inventing corrections', () => {
  const source = "I'm learning, and I'm happy.";
  assert.deepEqual(extractCorrectionEdits(proposal(source, 'I am learning and I am happy!'), source), { edits: [], rejected: [] });
});

test('alignment separates local changes and anchors each edit uniquely', () => {
  const source = 'When you will plan, you can to book a hotel.';
  const out = extractCorrectionEdits(proposal(source, 'When you plan, you can book a hotel.'), source);
  assert.equal(out.edits.length, 2);
  assert.deepEqual(out.edits.map(x => x.removed), [['will'], ['to']]);
  for (const edit of out.edits) assert.equal(source.toLowerCase().indexOf(edit.original.toLowerCase()), source.toLowerCase().lastIndexOf(edit.original.toLowerCase()));
});

test('allows immediate repetitions and does not delete a different word', () => {
  for (const [source, expected] of [['The the cat sleeps.', 'The cat sleeps.'], ['I will cook cooking dinner.', 'I will cook dinner.']]) {
    const fixes = checkedSpeakingCorrections(source, [proposal(source, expected)]);
    assert.equal(applyAllCorrections(source, fixes).text, expected);
  }
  const source = 'I will cook a healthy dinner.';
  const fixes = checkedSpeakingCorrections(source, [proposal(source, 'I will cook dinner.')]);
  assert.equal(applyAllCorrections(source, fixes).text, source);
});

test('the speaking gate does not split a fixed linker', () => {
  const source = 'To begin with, we visited the cathedral.';
  const bad = { ...proposal('To begin with, we', 'To begin. With we'), explanation: 'Use a full stop.' };
  assert.deepEqual(checkedSpeakingCorrections(source, [bad]), []);
});

test('does not extract changes from an invented original or a large completion', () => {
  assert.equal(extractCorrectionEdits(proposal('I like apples.', 'I like pears.'), 'I like oranges.').rejected[0].reason, 'not_in_transcript');
  const source = 'All in all';
  const result = extractCorrectionEdits(proposal(source, 'All in all it is a beautiful place to visit for many reasons.'), source);
  assert.equal(result.edits.length, 0);
  assert.equal(result.rejected[0].reason, 'too_many_words');
});

test('a short named span with a full-sentence target yields only independently checked local edits', () => {
  const transcript = "If I don't work out, I stay home and do cycling instead.";
  const item = { original: 'do cycling', corrected_sentence: "If I don't work out, I stay home and go cycling instead.", explanation: "We 'go cycling', not 'do cycling'.", error_category: 'collocation', severity: 'moderate' };
  const checked = checkedSpeakingCorrections(transcript, [item]);
  const result = applyAllCorrections(transcript, checked);
  assert.equal(result.text, "If I don't work out, I stay home and go cycling instead.");
});

test('alignment never strands punctuation when salvaging an insertion', () => {
  for (const [text, target, explanation] of [
    ['next week, Monday', 'next week, on Monday', 'Use on for days.'],
    ['clear, clean', 'clear and clean', 'Coordinate adjectives with and.'],
    ['meet, see clients', 'meet or see clients', 'Add or to connect verbs.'],
  ]) {
    const checked = checkedSpeakingCorrections(text, [{ original: text, corrected_sentence: target, explanation, error_category: 'preposition' }]);
    const result = applyAllCorrections(text, checked).text;
    assert.doesNotMatch(result, /(?:and|on|or),/);
  }
});

const ENDS = ['. ', '! ', '? ', '\n', '.\n'];
/** The short suggestion that crosses the sentence end, and the whole text as the suggestion. */
const bothWays = (first, second, fixed, end, run) => {
  const text = `${first}${end}${second}`, good = `${first}${end}${fixed}`;
  run(text, good, [text, good]);
  run(`My name is Ana. ${text} That is all.`, `My name is Ana. ${good} That is all.`, [text, good]);
  run(`My name is Ana. ${text} That is all.`, `My name is Ana. ${good} That is all.`, [`My name is Ana. ${text} That is all.`, `My name is Ana. ${good} That is all.`]);
};

test('an added subject goes after the sentence end, not before it', () => {
  for (const [first, second, fixed] of [
    ['I live in Leeds', 'Is a big city.', 'It is a big city.'],
    ['We went to the beach', 'Was very hot.', 'It was very hot.'],
    ['My sister lives in Rome', 'Works in a bank.', 'She works in a bank.'],
    ['I was tired', 'Went home early.', 'I went home early.'],
    ['I need a bag', 'Has to be blue.', 'It has to be blue.'],
    ['I live in Leeds', 'Love this city.', 'I love this city.'],
  ]) for (const week of [2, 4, 5]) for (const end of ENDS) bothWays(first, second, fixed, end, (text, good, suggestion) => {
    assert.equal(written(text, week, suggestion), good, `week ${week}`);
    // Speaking may leave the sentence alone, but it never puts the word on the wrong side.
    assert.ok([text, good].includes(spoken(text, week, suggestion)), `speaking, week ${week}: ${text}`);
  });
});

test('"Must be" after a sentence end: fixed in Weeks 1–4, a correct note from Week 5', () => {
  for (const [first, second, fixed] of [
    ['I need a new bag', 'Must be a blue one.', 'It must be a blue one.'],
    ['I am looking for a flat', 'Must be near the station.', 'It must be near the station.'],
  ]) for (const week of [1, 2, 3, 4, 5, 20]) for (const end of ENDS) bothWays(first, second, fixed, end, (text, good, suggestion) => {
    assert.equal(written(text, week, suggestion), week < 5 ? good : text, `week ${week}`);
  });
});

test('added words stay on the side of the sentence end where the proposal has them', () => {
  const pairs = (source, target) => extractCorrectionEdits(proposal(source, target), source).edits.map((edit) => [edit.original, edit.corrected_sentence]);
  const shop = 'I went to the shop with my friend. We had fun.';
  assert.deepEqual(pairs(shop, 'I went to the shop with my friend yesterday. We had fun.'), [['friend', 'friend yesterday']]);
  for (const week of [2, 4, 5]) assert.ok([shop, 'I went to the shop with my friend yesterday. We had fun.'].includes(written(shop, week, [shop, 'I went to the shop with my friend yesterday. We had fun.'])));
  // Words on both sides are two changes.
  assert.deepEqual(pairs('I met my friend. Is a doctor.', 'I met my friend yesterday. She is a doctor.'), [['friend', 'friend yesterday'], ['Is', 'She is']]);
  assert.deepEqual(pairs('I have two brother. Is a big family.', 'I have two brothers. It is a big family.'), [['brother', 'brothers'], ['Is', 'It is']]);
  // The same first word twice: the change grows to the right, inside its own sentence.
  assert.deepEqual(pairs('I like it. Is good. Is long.', 'I like it. It is good. Is long.'), [['Is good', 'It is good']]);
});

test('added words with no safe place are dropped', () => {
  for (const [source, target] of [
    ['I live in Leeds. Is a big city.', 'I live in Leeds, and it is a big city.'],
    ['I live in Leeds.', 'I live in Leeds. It is big.'],
    ['I was tired I went home.', 'I was tired. So I went home.'],
  ]) {
    assert.deepEqual(extractCorrectionEdits(proposal(source, target), source), { edits: [], rejected: [{ reason: 'sentence_end' }] });
    for (const week of [2, 4, 5]) assert.equal(written(source, week, [source, target]), source);
  }
});

test('a suggestion that makes a contraction keeps the sentence end too', () => {
  const text = "I live in Leeds. Is a big city. I apply today.";
  for (const week of [2, 4, 5]) assert.doesNotMatch(written(text, week, [text, "I live in Leeds. It is a big city. I'll apply today."]), /Leeds It/);
});
