import test from 'node:test';
import assert from 'node:assert/strict';
import { normalize, containsPhrase, matchExpected, outsideExpectedEdits } from '../../scripts/real-model-eval/matcher.mjs';
import { pacedCompletion } from '../../scripts/real-model-eval/rate-limit.mjs';

test('match requires wrong span gone and an accepted form, ignoring case, punctuation and contractions', () => {
  const expected = [{ wrong: 'I already paid', accepted: ["I've already paid"] }];
  assert.equal(matchExpected('I have already paid!', expected)[0].found, true);
  assert.equal(matchExpected("I've already paid, but I already paid yesterday.", expected)[0].found, false);
  assert.equal(matchExpected('I paid.', expected)[0].found, false);
  assert.equal(containsPhrase('my best designs', 'my best design'), false);
  assert.equal(normalize("I don't, I'll"), 'i do not i will');
});

test('an accepted insertion can make a contained wrong span correct without hiding a separate wrong occurrence', () => {
  const expected = [{ wrong: 'Alone is useful', accepted: ['Being alone is useful'] }];
  assert.equal(matchExpected('Being alone is useful too.', expected)[0].found, true);
  assert.equal(matchExpected('Being alone is useful, and alone is useful in another way.', expected)[0].found, false);
  assert.deepEqual(outsideExpectedEdits('Alone is useful.', 'Being alone is useful.', expected), []);
});

test('edits outside expected spans are listed as complete sentence transitions', () => {
  const edits = outsideExpectedEdits('I want change my job. The beach is nice.', 'I want to change my job. The beach is awful.', [{ wrong: 'want change', accepted: ['want to change'] }]);
  assert.deepEqual(edits, [{ before: 'The beach is nice.', after: 'The beach is awful.' }]);
  assert.ok(!edits.some(e => e.after.includes(' to ')));
});

test('an outside-span change in the same sentence as an expected repair keeps full review context', () => {
  const source = 'I want change my job and the beach is nice.';
  const better = 'I want to change my job and the beach is awful.';
  const edits = outsideExpectedEdits(source, better, [{ wrong: 'want change', accepted: ['want to change'] }]);
  assert.deepEqual(edits, [{ before: source, after: better }]);
});

test('expected word-form substitutions are not reported as outside edits', () => {
  assert.deepEqual(outsideExpectedEdits(
    'I intend to studying every evening after work.',
    'I intend to study every evening after work.',
    [{ wrong: 'intend to studying', accepted: ['intend to study'] }],
  ), []);
  assert.deepEqual(outsideExpectedEdits(
    'My mum was cook for us and we would go to the park after that.',
    'My mum was cooking for us and we would go to the park after that.',
    [{ wrong: 'was cook', accepted: ['was cooking'] }],
  ), []);
  assert.deepEqual(outsideExpectedEdits(
    'And they are still finish it today.',
    'And it is still being finished today.',
    [{ wrong: 'they are still finish it', accepted: ['it is still being finished', 'is still being finished'] }],
  ), []);
  const source = 'My mum was cook for us, and the old beach is nice.';
  const better = 'My mum was cooking for us, and the old beach is awful.';
  assert.deepEqual(outsideExpectedEdits(source, better, [{ wrong: 'was cook', accepted: ['was cooking'] }]), [
    { before: source, after: better },
  ]);
});

test('sequential calls retry 429 and 5xx with bounded exponential backoff', async () => {
  const waits = []; let calls = 0;
  const paced = pacedCompletion(async () => { calls++; if (calls < 3) throw Object.assign(new Error('no'), { status: calls === 1 ? 429 : 503 }); return 'ok'; }, { wait: async ms => waits.push(ms) });
  assert.equal(await paced.call({}), 'ok');
  assert.deepEqual(waits, [1500, 5500, 9500]);
  assert.deepEqual(paced.stats, { calls: 1, attempts: 3, retried: 2, failed: 0 });
  const failed = pacedCompletion(async () => { throw Object.assign(new Error('no'), { status: 429 }); }, { wait: async () => {} });
  await assert.rejects(failed.call({}));
  assert.deepEqual(failed.stats, { calls: 1, attempts: 5, retried: 4, failed: 1 });
});

test('F1 article evidence distinguishes the wrong phrase from the corrected one', async () => {
  const { expected } = await import('../fixtures/speaking/task34b-expected.mjs');
  const article = expected.F1.find(item => item.wrong.includes('half marathon'));
  assert.equal(matchExpected('My goal is to run a half marathon.', [article])[0].found, true);
  assert.equal(matchExpected('My goal is to run half marathon.', [article])[0].found, false);
});
