import assert from 'node:assert/strict';
import test from 'node:test';
import { falseCorrectionReason } from '../../lib/b1b2/false-correction-guard.mjs';
import { checkedSpeakingCorrections } from '../../lib/b1b2/speaking-quality.mjs';

const fix = (original, corrected_sentence) => ({ original, corrected_sentence, explanation: 'Use this form.', error_category: 'other', severity: 'minor' });

test('one article is enough for two nouns with "or"', () => {
  const text = 'We can visit a small museum or cafe if we get tired.';
  for (const [before, after] of [
    ['visit a small museum or cafe if we get tired', 'visit a small museum or a cafe if we get tired'],
    ['or cafe', 'or a cafe'],
    ['cafe', 'a cafe'],
  ]) assert.equal(falseCorrectionReason(before, after, text), 'meaning_changed', before);
  assert.deepEqual(checkedSpeakingCorrections(text, [fix('or cafe', 'or a cafe')]).map(item => item.corrected_sentence), []);
});

test('a missing article is still fixed when no "a … or" comes before it', () => {
  assert.equal(falseCorrectionReason('to restaurant', 'to a restaurant', 'I go to restaurant with my friends.'), null);
  assert.equal(falseCorrectionReason('or cafe', 'or a cafe', 'We can go to museum or cafe.'), null);
});

test('recommend and suggest are never "corrected" to to + verb', () => {
  assert.equal(falseCorrectionReason('I recommend visit the old church.', 'I recommend to visit the old church.'), 'meaning_changed');
  assert.equal(falseCorrectionReason('suggest go', 'suggest to go'), 'meaning_changed');
  for (const [before, after] of [['recommend', 'recommend to'], ['visit', 'to visit']]) {
    assert.equal(falseCorrectionReason(before, after, 'I recommend visit the old church.'), 'meaning_changed', before);
  }
  assert.equal(falseCorrectionReason('recommend', 'recommend to', 'I recommend my friends this place.'), null);
  assert.equal(falseCorrectionReason('I recommend visit the old church.', 'I recommend visiting the old church.'), null);
  assert.equal(falseCorrectionReason('recommend this for my friends', 'recommend this to my friends'), null);
  assert.equal(falseCorrectionReason('I would recommend for my friends', 'I would recommend to my friends'), null);
});
