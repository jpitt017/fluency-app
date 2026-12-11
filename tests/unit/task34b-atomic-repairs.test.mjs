import test from 'node:test';
import assert from 'node:assert/strict';
import { atomicGrammarRepairs } from '../../lib/curriculum/atomic-grammar-repairs.mjs';
import { checkedSpeakingCorrections } from '../../lib/b1b2/speaking-quality.mjs';
import { applyAllCorrections } from '../../lib/b1b2/speaking-corrections.mjs';
import { selectCorrections } from '../../lib/b1b2/writing-feedback-quality.mjs';

const proposal = (original, corrected_sentence, explanation = 'Use the correct verb form.') => ({ original, corrected_sentence, explanation, error_category: 'tense', severity: 'moderate' });

test('keeps independently verified time-clause and modal repairs from a rejected sentence', () => {
  const text = 'When you will plan before your trip, you can to book cheap hotels and save time.';
  const fixes = checkedSpeakingCorrections(text, [proposal(text, 'When you plan before your trip, you can book cheap hotels and save time.', 'Use present simple for future plans.')]);
  assert.deepEqual(fixes.map(f => f.original), ['When you will plan', 'can to book']);
  assert.equal(applyAllCorrections(text, fixes).text, 'When you plan before your trip, you can book cheap hotels and save time.');
});

test('salvages model-proposed base forms and duplicated cook, not unrelated rewrites', () => {
  for (const [before, after] of [['I intend to studying tonight.', 'I intend to study tonight.'], ['I will applying for jobs.', 'I will apply for jobs.'], ['I will cook cooking dinner.', 'I will cook dinner.']]) {
    const fixes = checkedSpeakingCorrections(before, [proposal(before, after)]);
    assert.equal(applyAllCorrections(before, fixes).text, after);
  }
  const before = 'My goal is run a race and I am a nurse.';
  const fixes = checkedSpeakingCorrections(before, [proposal(before, 'My goal is to run a race and I am a doctor.')]);
  assert.equal(applyAllCorrections(before, fixes).text, 'My goal is to run a race and I am a nurse.');
  assert.deepEqual(atomicGrammarRepairs('I intend to bring a friend.', 'I intend to bring a friend.'), []);
});

test('writing salvage validates the atomic fix and retains unsafe proposal rejection', () => {
  const text = 'Last month I spend three days there, and it was become my favourite city.';
  const result = selectCorrections([proposal(text, 'Last month I spent three days there, and it became my favourite city.')], { learnerText: text, limit: 32 });
  assert.ok(result.accepted.some(fix => fix.original === 'was become' && fix.corrected_sentence === 'became'));
  assert.ok(result.rejected.some(item => item.reason === 'unexplained_change'));
});

test('does not split protected linkers or change correct forms', () => {
  for (const text of ['To begin with, we visited the cathedral.', 'People who like art are welcome.', 'I will bring a friend.']) {
    assert.deepEqual(atomicGrammarRepairs(text, text.replace('To begin with,', 'To begin. With,')), []);
  }
});
