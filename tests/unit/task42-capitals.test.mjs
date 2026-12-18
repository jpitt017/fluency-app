// Task 42 · 30: Whisper's capitals and punctuation are never the learner's errors.
import test from 'node:test';
import assert from 'node:assert/strict';
import { caseOrPunctuationOnly, checkedSpeakingCorrections, cleanSpokenVersion, strayCapitalWords } from '../../lib/b1b2/speaking-quality.mjs';
import { applyAllCorrections, pickPracticeSentence, pickRerecordSentence } from '../../lib/b1b2/speaking-corrections.mjs';

test('item 30 (Week 4, F33 shape): "…, And the" is lower-cased silently in Better, never deleted', () => {
  const transcript = "Barcelona is a vibrant coastal city, And the beaches are lovely in June.";
  assert.deepEqual(strayCapitalWords(transcript).map((item) => item.word), ['And']);
  assert.equal(cleanSpokenVersion(transcript), 'Barcelona is a vibrant coastal city, and the beaches are lovely in June.');
});

test('item 30: names, "I" and sentence starts keep their capitals (weeks 1, 2, 8)', () => {
  assert.deepEqual(strayCapitalWords('Last summer I visited Maria in Valencia. And then we went home.'), []);
  assert.deepEqual(strayCapitalWords("My friend said I'm late, but I wasn't."), []);
  assert.deepEqual(strayCapitalWords('We cleaned the Beach on Saturday, and the beach looked great.').map((item) => item.word), ['Beach']);
});

test('item 30: a capital-only or comma-only edit is never counted as an error (weeks 3, 4, 12)', () => {
  for (const [week, transcript, original, corrected] of [
    [3, 'You have to clean the kitchen, And you mustn\'t smoke.', 'And you', 'and you'],
    [4, 'The festival is held in June, So many people come.', 'So many', 'so many'],
    [12, 'Rarely have I seen such a thing, Because it is rare.', 'such a thing, Because', 'such a thing because'],
  ]) {
    assert.equal(caseOrPunctuationOnly(original, corrected), true);
    const kept = checkedSpeakingCorrections(transcript, [{ original, corrected_sentence: corrected, explanation: 'Use lower case.', error_category: 'other' }], { weekNumber: week });
    assert.deepEqual(kept, [], `week ${week}`);
  }
});

test('item 30: a correction never ADDS a capital mid-sentence ("Also, Cheap flights make")', () => {
  const transcript = 'I like travelling. Also, the bus are often late.';
  const kept = checkedSpeakingCorrections(transcript, [{ original: 'the bus are', corrected_sentence: 'The bus is', explanation: 'Use is with one bus.', error_category: 'subject_verb' }], { weekNumber: 2 });
  assert.deepEqual(kept.map((item) => item.corrected_sentence), ['the bus is']);
  assert.equal(applyAllCorrections(transcript, kept).text, 'I like travelling. Also, the bus is often late.');
  // A sentence start keeps its capital.
  const start = checkedSpeakingCorrections('The bus are late.', [{ original: 'The bus are', corrected_sentence: 'The bus is', explanation: 'Use is with one bus.', error_category: 'subject_verb' }], { weekNumber: 2 });
  assert.equal(start[0].corrected_sentence, 'The bus is');
});

test('item 30: "Record this sentence again" never picks a sentence whose only change is a capital', () => {
  const transcript = 'The city is great, And the food is lovely. My brother go there every year.';
  const changes = [{ before: 'And the food', after: 'and the food' }, { before: 'My brother go', after: 'My brother goes' }];
  const corrected = 'The city is great, and the food is lovely. My brother goes there every year.';
  const practice = pickPracticeSentence(transcript, corrected, changes);
  assert.equal(practice?.original, 'My brother go there every year.');
  assert.equal(pickRerecordSentence(transcript, [{ before: 'And the food', after: 'and the food' }, { before: 'My brother go', after: 'My brother goes' }]), 'My brother go there every year.');
});
