import test from 'node:test';
import assert from 'node:assert/strict';
import { extractCorrectionEdits } from '../../lib/b1b2/correction-edits.mjs';
import { checkedSpeakingCorrections } from '../../lib/b1b2/speaking-quality.mjs';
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
