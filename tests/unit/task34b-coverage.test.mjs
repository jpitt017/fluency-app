import test from 'node:test';
import assert from 'node:assert/strict';
import { F6, F7 } from '../fixtures/speaking/task34b.mjs';
import { phrasesUsed } from '../../lib/curriculum/speaking-support.mjs';
import { cueChecklistFromEvidence } from '../../lib/b1b2/speaking-feedback.mjs';
import { stripLeadingCountdown } from '../../lib/b1b2/verbatim-transcription.mjs';
import { hasObviousLeftoverError } from '../../lib/b1b2/speaking-quality.mjs';

test('F6 finds all four key phrases, including an open time slot', () => {
  assert.deepEqual(phrasesUsed(F6.transcript, F6.phrases), F6.phrases);
  const alternative = "If I do not get a place next summer I will try again";
  assert.deepEqual(phrasesUsed(alternative, [F6.phrases[3]]), [F6.phrases[3]]);
  assert.deepEqual(phrasesUsed('I will try again', [F6.phrases[3]]), []);
});

test('F7 covers all four cues with grounded evidence and detects comparisons itself', () => {
  const labels = ['An event or custom', 'A fact about the past', 'A comparison', 'My recommendation'];
  const model = [
    { label: labels[0], quote: 'a big festival called La Mesa is held on September' },
    { label: labels[1], quote: 'It started in 1882 by the architect Antoni Gaudi' },
    { label: labels[3], quote: 'I recommend to visit partway because the views are amazing' },
  ];
  const items = cueChecklistFromEvidence(model, F7.transcript, labels);
  assert.ok(items.every(item => item.covered && F7.transcript.includes(item.quote)));
  assert.match(items[2].quote, /quieter than/);
  for (const sentence of ['It is more peaceful than the centre.', 'It is the most popular place.', 'It is the nicest place.', 'It is as quiet as the park.']) {
    assert.equal(cueChecklistFromEvidence([], sentence, ['A comparison'])[0].covered, true);
  }
});

test('arrangement evidence prefers the future arrangement over a past payment', () => {
  const text = "I'm starting an online course on Monday. I already paid.";
  const list = cueChecklistFromEvidence([{ label: 'Already arranged', quote: 'I already paid' }], text, ['Already arranged']);
  assert.match(list[0].quote, /starting an online course on Monday/);
});

test('only a complete leading countdown is stripped', () => {
  assert.equal(stripLeadingCountdown('Two, one, go. This is my answer.'), 'This is my answer.');
  assert.equal(stripLeadingCountdown('Three, two, one, go! We set off.'), 'We set off.');
  assert.equal(stripLeadingCountdown('We said two, one, go.'), 'We said two, one, go.');
  assert.equal(stripLeadingCountdown('Two people go to work.'), 'Two people go to work.');
});

test('model sentence guard spots known leftover forms', () => {
  for (const sentence of ['I will applying for jobs.', 'I intend to studying tonight.', 'People who likes art.', 'I will cook cooking dinner.', 'I want change my job.', 'This is more better.']) assert.equal(hasObviousLeftoverError(sentence), true, sentence);
  assert.equal(hasObviousLeftoverError('I will apply for jobs.'), false);
  assert.equal(hasObviousLeftoverError('I will bring a cake and sing.'), false);
  assert.equal(hasObviousLeftoverError('I intend to bring a friend.'), false);
});
