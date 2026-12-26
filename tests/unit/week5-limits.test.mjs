// Week 5: a wrong correction is worse than a missed mistake.
import assert from 'node:assert/strict';
import test from 'node:test';
import { verifySelectedEdits } from '../../lib/b1b2/edit-verifier.mjs';
import { sentenceFeedback } from '../../lib/b1b2/week-sentence-feedback.ts';
import { withWillBeKept } from '../../lib/curriculum/week5-grammar-rules.mjs';
import { prioritiseGrammarUseItFeedback } from '../../lib/curriculum/grammar-use-it-priority.mjs';
import { WEEK5_CORRECT, WEEK5_MISSING_IT, WEEK5_MISTAKES } from '../fixtures/week5-grammar.mjs';
import { WEEK5_CERTAIN, WEEK5_CERTAIN_WRITING, WEEK5_LEAVE_ALONE, WEEK5_SECOND_CHECK } from '../fixtures/week5-limits.mjs';
import { spoken, speakingEdits, writingEdits as findWritingEdits, written } from '../fixtures/checker-results.mjs';

// The writing route marks each edit in this way.
const writingEdits = (text, week) => findWritingEdits(text, week).map((edit) => ({ ...edit, channel: 'writing' }));
const YES = { original_correct: 'yes', corrected_correct: 'yes', same_meaning: 'yes' };
const REFUSALS = [YES, { ...YES, same_meaning: 'no' }, { original_correct: 'no', corrected_correct: 'yes', same_meaning: 'no' }, { original_correct: 'no', corrected_correct: 'no', same_meaning: 'yes' }];
/** How many edits stay after the second check gives this answer; null = no answer. */
async function kept(text, edits, answer) {
  const saved = [console.info, console.warn]; console.info = console.warn = () => {};
  try {
    const result = await verifySelectedEdits(async (params) => {
      if (!answer) throw new Error('down');
      const { edits: asked } = JSON.parse(params.messages[1].content.split('\n').slice(1).join('\n'));
      return { choices: [{ message: { content: JSON.stringify({ edits: asked.map(({ id }) => ({ id, ...answer })) }) } }] };
    }, text, edits, edits, undefined, { weekNumber: 5 });
    return result.accepted.length;
  } finally { [console.info, console.warn] = saved; }
}
const typed = (answer, corrected, weekNumber = 5) => prioritiseGrammarUseItFeedback({ target: "must, might or can't for a guess", answer, weekNumber, feedback: { target: 'Look at this.', otherPoints: [], corrected } });

test('without the second check, our rules leave correct and unclear sentences alone', () => {
  for (const text of [...WEEK5_LEAVE_ALONE, ...WEEK5_CORRECT]) for (const week of [5, 6, 20, 32]) {
    assert.equal(written(text, week), text, `writing, week ${week}`);
    assert.equal(spoken(text, week), text, `speaking, week ${week}`);
    assert.equal(typed(text, text, week).feedback.corrected, text, `typed, week ${week}`);
  }
});

test("mustn't be true is not a guess after an instruction", () => {
  assert.equal(written("Choose a false name. It mustn't be true.", 5), "Choose a false name. It mustn't be true.");
  assert.equal(spoken("Choose a false name. It mustn't be true.", 5), "Choose a false name. It mustn't be true.");
});

test('the second check cannot stop a correction that is certain', async () => {
  for (const [list, ways] of [[WEEK5_CERTAIN, [[written, writingEdits], [spoken, speakingEdits]]], [WEEK5_CERTAIN_WRITING, [[written, writingEdits]]]]) {
    for (const [text, result] of list) for (const [apply, find] of ways) {
      assert.equal(apply(text, 5), result);
      for (const answer of [...REFUSALS, null]) assert.equal(await kept(text, find(text, 5), answer), 1, `${text} ${JSON.stringify(answer)}`);
    }
  }
  for (const [text] of WEEK5_CERTAIN_WRITING) assert.equal(spoken(text, 5), text);
});

test('the second check decides about a likely mistake, and no answer means no correction', async () => {
  for (const [text, result] of WEEK5_SECOND_CHECK) for (const [apply, find] of [[written, writingEdits], [spoken, speakingEdits]]) {
    if (!result) { assert.equal(apply(text, 5), text); continue; }
    assert.equal(apply(text, 5), result);
    for (const answer of [...REFUSALS, null]) assert.equal(await kept(text, find(text, 5), answer), 0, `${text} ${JSON.stringify(answer)}`);
    assert.equal(await kept(text, find(text, 5), { ...YES, original_correct: 'no' }), 1);
  }
  for (const text of ['Must be a scam.', 'Might be the battery.']) {
    for (const answer of [...REFUSALS, null]) assert.equal(await kept(text, writingEdits(text, 5), answer), 0);
    assert.equal(await kept(text, writingEdits(text, 5), { ...YES, original_correct: 'no' }), 1);
  }
});

test('typed answers: a certain correction is shown even when the AI uses other words', () => {
  for (const [answer, suggestion, result] of [
    ['I got a strange message. Must be a scam.', 'I got a strange message, so it must be a scam.', 'I got a strange message. It must be a scam.'],
    ['I got a strange message. Must be a scam.', 'I got a strange message. It might be a scam.', 'I got a strange message. It must be a scam.'],
    ["I don't believe it. It mustn't be true.", "I don't believe it because it can't be true.", "I don't believe it. It can't be true."],
    ["I don't believe it. It mustn't be true.", "I don't believe it. It must not be true.", "I don't believe it. It can't be true."],
    ["My phone won't turn on. It can be the battery.", 'My phone is broken because of the battery.', "My phone won't turn on. It might be the battery."],
    ['She said me that she was tired.', 'She was tired, she told me.', 'She told me that she was tired.'],
  ]) {
    const found = typed(answer, suggestion);
    assert.equal(found.feedback.corrected, result);
    assert.equal(found.knownError, true);
    assert.ok(found.feedback.target.length > 20);
    assert.equal(typed(answer, suggestion, 4).knownError, false, 'not in Weeks 1–4');
  }
});

test('typed answers: an unsure correction needs the AI to agree', () => {
  for (const [answer, result] of [['Must be a scam.', 'It must be a scam.'], ["It mustn't be true.", "It can't be true."], ['Someone is at the door. It can be a friend.', 'Someone is at the door. It might be a friend.']]) {
    assert.equal(typed(answer, answer).feedback.corrected, answer);
    assert.equal(typed(answer, result).feedback.corrected, result);
  }
});

/** The real function, with one AI answer. */
const sentence = (answer, corrected, weekNumber, tip = 'Use might for a guess.') => sentenceFeedback({ prompt: 'Make a guess.', target: 'postman', kind: 'vocabulary-sentence', weekNumber }, answer, 'test',
  { chat: { completions: { create: async () => ({ choices: [{ message: { content: JSON.stringify({ onTarget: false, good: 'Good.', corrected, tip }) } }], usage: {} }) } } });

test('typed sentences never change It will be to might or must', async () => {
  const text = 'It will be the postman because he comes at ten.';
  for (const modal of ['might', 'must', 'may', 'could']) {
    const result = await sentence(text, text.replace('will', modal), 5);
    assert.equal(result.onTarget, true);
    assert.equal(result.feedback.corrected, text);
    assert.doesNotMatch(result.feedback.tip, /might|must/);
  }
  const other = await sentence('It will be the postman because he come at ten.', 'It might be the postman because he comes at ten.', 5);
  assert.equal(other.onTarget, false);
  assert.equal(other.feedback.corrected, text);
  assert.doesNotMatch(other.feedback.tip, /might/);
  assert.equal(withWillBeKept("That'll be the postman.", 'That must be the postman.', 5), "That'll be the postman.");
  assert.equal(withWillBeKept('It must be a scam.', 'It might be a scam.', 5), 'It might be a scam.');
  assert.equal((await sentence(text, text.replace('will', 'might'), 4)).onTarget, false, 'Weeks 1–4 stay the same');
});

test('She said me too stays when the AI suggests told', () => {
  for (const pair of [['said me', 'told me', 'Use told with a person: told me.'], ['She said me too.', 'She told me too.', 'Use told with a person: told me.']]) {
    assert.equal(written('She said me too.', 5, pair), 'She said me too.');
    assert.equal(spoken('She said me too.', 5, pair), 'She said me too.');
  }
});

test('no new correction reaches Weeks 1–4', () => {
  const all = [...WEEK5_LEAVE_ALONE, ...[...WEEK5_CERTAIN, ...WEEK5_CERTAIN_WRITING, ...WEEK5_SECOND_CHECK, ...WEEK5_MISTAKES.slice(1), ...WEEK5_MISSING_IT].map(([text]) => text)];
  for (const text of all) for (const week of [1, 2, 3, 4, null]) {
    assert.equal(written(text, week), text, `week ${week}`);
    assert.equal(spoken(text, week), text, `week ${week}`);
    assert.equal(typed(text, text, week).feedback.corrected, text);
  }
});
