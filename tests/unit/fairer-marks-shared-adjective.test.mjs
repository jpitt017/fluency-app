// "I feel sorry for him, and very grateful to you" is correct: one verb covers both.
import assert from 'node:assert/strict';
import test from 'node:test';
import { isPossibleMistake, leavesDoubt } from '../../lib/b1b2/possible-mistake.mjs';
import { repeatsSharedBe, SHARED_ADJECTIVE } from '../../lib/b1b2/shared-adjective-guard.mjs';
import { checkedSpeakingCorrections, speakingCorrectionDropReason } from '../../lib/b1b2/speaking-quality.mjs';
import { verifiedWritingFeedback } from '../../lib/b1b2/verify-writing-feedback.ts';
import { collectWritingEdits } from '../../lib/b1b2/writing-edits.mjs';
import { MARKS_ANSWERS } from '../../scripts/real-model-eval/marks-answers.mjs';

const fix = (original, corrected_sentence) => ({ original, corrected_sentence, error_category: 'tense', severity: 'moderate', explanation: 'Add a subject and the verb be before an adjective: I am, he is, I was.' });
const KEEP = [
  ['I was tired but very happy.', 'I was tired but I was very happy.'],
  ['She felt nervous at first, and proud at the end.', 'She felt nervous at first, and she felt proud at the end.'],
  ['She felt nervous at first, and proud at the end.', 'She felt nervous at first, and she was proud at the end.'],
  ['My brother is tall and very funny.', 'My brother is tall and he is very funny.'],
  ['The town is small and very quiet.', 'The town is small and it is very quiet.'],
  ["I'm sorry for the delay and very grateful for your help.", "I'm sorry for the delay and I'm very grateful for your help."],
];
const CORRECT = [
  ['I went home and very tired.', 'I went home and I was very tired.'],
  ['My brother lives in Leeds and very happy there.', 'My brother lives in Leeds and he is very happy there.'],
  ['Is very difficult.', 'It is very difficult.'],
  // Another person, another time, or another verb: there is nothing to share.
  ['The film was boring and very tired.', 'The film was boring and I was very tired.'],
  ['I was tired yesterday but very happy now.', 'I was tired yesterday but I am very happy now.'],
  ['I was happy because I went home and very tired.', 'I was happy because I went home and I was very tired.'],
  ['My brother is tall, lives in Leeds and very happy there.', 'My brother is tall, lives in Leeds and he is very happy there.'],
  ['He was happy, walked home and very tired.', 'He was happy, walked home and he was very tired.'],
  // No adjective before, or a noun after.
  ['I was at home and very tired.', 'I was at home and I was very tired.'],
  ['The hotel was clean and very good food.', 'The hotel was clean and it was very good food.'],
  ["I wasn't ready and very nervous.", "I wasn't ready and I was very nervous."],
];
const written = (text, corrected, original = text) => collectWritingEdits(text, [fix(original, corrected)], { weekNumber: 1 });
const quiet = (run) => { const { info } = console; console.info = () => {}; try { return run(); } finally { console.info = info; } };

test('correct English is kept, in writing and in speaking', () => {
  for (const [text, corrected] of KEEP) {
    assert.equal(repeatsSharedBe(text, corrected, text), true, text);
    const { accepted, rejected } = written(text, corrected);
    assert.deepEqual(accepted, [], text);
    assert.ok(rejected.length && rejected.every(({ reason }) => reason === SHARED_ADJECTIVE), `${text} ${JSON.stringify(rejected)}`);
    assert.equal(speakingCorrectionDropReason(fix(text, corrected), text, 1), SHARED_ADJECTIVE, text);
    assert.deepEqual(quiet(() => checkedSpeakingCorrections(text, [fix(text, corrected)], { weekNumber: 1 })), [], text);
  }
});

test('the check refuses none of the real mistakes', () => {
  for (const [text, corrected] of CORRECT) {
    assert.equal(repeatsSharedBe(text, corrected, text), false, text);
    assert.ok(written(text, corrected).rejected.every(({ reason }) => reason !== SHARED_ADJECTIVE), text);
    assert.notEqual(speakingCorrectionDropReason(fix(text, corrected), text, 1), SHARED_ADJECTIVE, text);
  }
});

test('the three named mistakes are still corrected, in writing and in speaking', () => {
  for (const [text, corrected] of CORRECT.slice(0, 3)) {
    assert.ok(written(text, corrected).accepted.length > 0, text);
    assert.ok(quiet(() => checkedSpeakingCorrections(text, [fix(text, corrected)], { weekNumber: 1 })).length > 0, text);
  }
});

test('a short correction, and one inside a wider correction with a real fix', () => {
  const text = 'I was tired but very happy. She were tired and very hungry, and he go home.';
  for (const [before, after] of [['but', 'but I was'], ['but very', 'but I was very'], ['very happy', 'I was very happy']]) assert.equal(repeatsSharedBe(before, after, text), true, before);
  const mixed = 'Yesterday I goed to work. I was tired but very happy with my childrens.';
  const { accepted } = written(mixed, 'I was tired but I was very happy with my children.', 'I was tired but very happy with my childrens.');
  assert.ok(accepted.some((edit) => edit.corrected_sentence.includes('children')), JSON.stringify(accepted));
  assert.ok(accepted.every((edit) => !/I was very/.test(edit.corrected_sentence)));
});

test('it leaves no doubt: a correct text goes from 4 to 5 when both AI checks are wrong about it', async () => {
  const refusal = { reason: SHARED_ADJECTIVE, original: 'and very', corrected: 'and I am very', explanation: 'This is wrong: use a subject and be.', severity: 'major' };
  assert.equal(isPossibleMistake(refusal), false);
  assert.equal(leavesDoubt(refusal), false);
  const { text } = MARKS_ANSWERS.find(({ id }) => id === 'writing-strong');
  const approve = { chat: { completions: { create: async ({ messages }) => {
    const { edits } = JSON.parse(messages[1].content.slice(messages[1].content.indexOf('\n') + 1));
    return { choices: [{ message: { content: JSON.stringify({ edits: edits.map(({ id }) => ({ id, original_correct: 'no', corrected_correct: 'yes', same_meaning: 'yes' })) }) } }], usage: {} };
  } } } };
  const areas = Object.fromEntries(['content', 'communicative_achievement', 'organisation', 'language'].map((key) => [key, { score: key === 'language' ? 4 : 5, strength: '', improvement: '' }]));
  for (const [before, after] of [['and very grateful to Rosa', 'and I am very grateful to Rosa'], [text.split('\n\n').at(-1).split('. ')[1], text.split('\n\n').at(-1).split('. ')[1].replace('and very', 'and I am very')]]) {
    const { validated } = await verifiedWritingFeedback(approve, { corrections: [fix(before, after)], areas }, text, { weekNumber: 1 }, { proposalsComplete: true });
    assert.deepEqual(validated.allCorrections, []);
    assert.equal(validated.possibleMistake, false);
    assert.equal(validated.correctedAvailable, true);
    assert.equal(validated.areas.language.score, 5);
  }
});
