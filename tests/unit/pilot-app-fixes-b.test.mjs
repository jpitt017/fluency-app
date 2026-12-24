import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { computeWordDiff, markChangedWords } from '../../lib/b1b2/diff.ts';
import { finalFixExplanation, isGoodExplanation, normaliseExplanation } from '../../lib/b1b2/feedback-display.mjs';
import { fullSentenceFor } from '../../lib/curriculum/answer-feedback.mjs';
import { grammarLearnerSentence } from '../../lib/curriculum/grammar-marking.mjs';
import { choiceFeedbackLines } from '../../lib/curriculum/input-choice-feedback.mjs';
import { restoreInputAnswer } from '../../lib/curriculum/input-feedback.mjs';
import { VOCABULARY_STEP_INSTRUCTIONS, WORDS_WITH_AUDIO_INSTRUCTION } from '../../lib/curriculum/learner-instructions.mjs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const details = JSON.parse(read('supabase-b1-b2/content/curriculum/weeks-01-04-details.json'));
const inputReasons = JSON.parse(read('lib/curriculum/input-reasons.json')).items;
const text = (tokens) => tokens.map((token) => token.text).join(' ');
const words = (tokens, type) => tokens.filter((token) => token.type === type).map((token) => token.text);

test('6: the Listen line is shown only when every word has a recording', () => {
  assert.doesNotMatch(VOCABULARY_STEP_INSTRUCTIONS[0], /listen/i);
  assert.match(WORDS_WITH_AUDIO_INSTRUCTION, /Tap Listen to hear each one\./);
  assert.match(read('components/b1b2/VocabularyPractice.tsx'), /step === 0 && cards\.length > 0 && cards\.every\(\(card\) => card\.audioUrl\)\s*\? WORDS_WITH_AUDIO_INSTRUCTION : VOCABULARY_STEP_INSTRUCTIONS\[step\]/);
});

test('7: a gap card never shows "The changes"', () => {
  const studio = read('components/b1b2/ErrorReviewStudio.tsx');
  assert.match(studio, /const showChanges = !isQuestion && !isGapCard && hasRealChanges\(diffTokens\);/);
  assert.equal(studio.match(/<WordDiffLine tokens/g).length, 3);
  assert.equal(studio.match(/showChanges && \(/g).length, 3, 'every changes line uses the one rule');
});

test('18: the correct sentence keeps its capital letter and has no stray space', () => {
  const landlord = "We're meeting the landlord at ten tomorrow. It's all arranged.";
  const marked = markChangedWords("We meet the landlord at ten tomorrow. It's all arranged.", landlord);
  assert.equal(text(marked), landlord);
  assert.deepEqual(words(marked, 'added'), ["We're", 'meeting']);
  const clouds = "Look at those clouds! It's going to rain.";
  assert.equal(text(markChangedWords('Look at those clouds! It will rain.', clouds)), clouds);
  assert.deepEqual(words(markChangedWords('Look at those clouds! It will rain.', clouds), 'added'), ["It's", 'going', 'to']);
  // Same words, written another way: nothing is marked.
  assert.deepEqual(words(markChangedWords('We are meeting.', "We're meeting."), 'added'), []);
});

test('18: every accepted grammar sentence is shown exactly as written, whatever the learner typed', () => {
  for (const { grammar } of details.weeks) {
    for (const item of grammar.practice.items) {
      if (item.step === 'Use it' || item.options.length || !item.prompt.includes('___')) continue;
      const wrong = Array.isArray(item.key) ? item.key.map(() => 'zzz') : 'zzz';
      const correct = fullSentenceFor(item.prompt, item.key);
      assert.equal(text(markChangedWords(grammarLearnerSentence(item, wrong) ?? '', correct)), correct, item.id);
      assert.doesNotMatch(correct, /^\p{Ll}|\s['’](?:s|re|ll|ve|m|d)\b/u, item.id);
    }
  }
});

test('18: the changes line keeps the capital letter and never cuts "It\'s"', () => {
  const landlord = computeWordDiff('We meet the landlord.', "We're meeting the landlord.");
  assert.deepEqual(words(landlord, 'same'), ['We', 'the', 'landlord.']);
  assert.deepEqual(words(landlord, 'added'), ['are', 'meeting']);
  const rain = computeWordDiff('It will rain.', "It's going to rain.");
  assert.deepEqual(words(rain, 'removed'), ['It', 'will']);
  assert.deepEqual(words(rain, 'added'), ["It's", 'going', 'to']);
});

test('30: a True/False reason is a full sentence, then the quotation on its own line', () => {
  let checked = 0;
  for (const skill of ['reading', 'listening']) for (const { week, questions } of details[skill].weeks) for (const item of questions) {
    if (!/^(?:True|False)\s*\(/.test(item.key)) continue;
    const reviewed = inputReasons.find((entry) => entry.week === week && entry.skill === skill && entry.id === item.id);
    for (const answer of item.options) {
      const correct = item.key.startsWith(answer);
      const feedback = restoreInputAnswer(item, { answer, correct }, reviewed);
      const lines = choiceFeedbackLines(feedback);
      assert.equal(lines.length, 2, `${item.id}: ${lines}`);
      assert.match(lines[0], /^\p{Lu}[^“”]*\.$/u, item.id);
      assert.match(lines[1], /^“\p{Lu}[^”]+”$/u, item.id);
    }
    checked += 1;
  }
  assert.ok(checked >= 9);
  // An item with no reason yet still gets a sentence, not the bare note.
  const item = { options: ['True', 'False'], key: 'False (she had visited twice on holiday)' };
  assert.deepEqual(choiceFeedbackLines(restoreInputAnswer(item, { answer: 'True', correct: false }, { sourceLine: 'I had visited the UK twice on holiday.' })),
    ['She had visited twice on holiday.', '“I had visited the UK twice on holiday.”']);
});

test('"Use in past narrative the verb must be…" is written as a sentence', () => {
  for (const raw of ['in past narrative the verb must be in the past simple', 'Use in past narrative the verb must be in the past simple.']) {
    const fixed = normaliseExplanation(raw);
    assert.equal(fixed, 'In a story about the past, the verb must be in the past simple.');
    assert.equal(isGoodExplanation(fixed), true);
    assert.equal(finalFixExplanation(raw, 'Then I go home', 'Then I went home'), fixed);
  }
  // Labels still become a full sentence.
  assert.equal(normaliseExplanation('will for quick decisions'), 'Use will for quick decisions.');
  assert.equal(normaliseExplanation('modal can for ability'), 'Use the modal can for ability.');
  assert.equal(normaliseExplanation('on Monday, not in Monday'), 'Use on Monday, not in Monday.');
});
