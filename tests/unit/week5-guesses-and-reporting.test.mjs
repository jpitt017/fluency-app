// Week 5 in the checker: guesses (must, might, may, could, can't) and reported
// statements. The fixed rules start in Week 5 and reach every later week.
import assert from 'node:assert/strict';
import test from 'node:test';
import { verifySelectedEdits } from '../../lib/b1b2/edit-verifier.mjs';
import { ALL_CORRECT_ENGLISH } from '../fixtures/correct-english.mjs';
import { WEEK5_CORRECT, WEEK5_MISSING_IT, WEEK5_MISTAKES } from '../fixtures/week5-grammar.mjs';
import { spoken, speakingEdits, writingEdits, written } from '../fixtures/checker-results.mjs';

const LATER = [5, 6, 20, 32];
const REPORTING = 'Use told with a person: told me.';

test('correct guesses, rules, general statements and reported statements stay', () => {
  for (const text of WEEK5_CORRECT) for (const week of [1, 3, ...LATER, null]) {
    assert.equal(written(text, week), text, `writing, week ${week}`);
    assert.equal(spoken(text, week), text, `speaking, week ${week}`);
  }
});

test('the new rules change no other correct English', () => {
  const near = [
    'The man I told that it was fake was angry.', 'The people told that it was fake were angry.', 'She has been told that he is ill.', 'He told that to his boss.',
    'He told that man the truth.', 'He tells that story every Christmas.', 'He said him, not me.', 'They said you that day were great.', 'She said me and my brother are the same.',
    'My brother is a doctor. It can be the best job in the world.', 'My phone is dead. When it happens, it can be the battery.', "My car won't start. Can it be the battery?",
    'Batteries die quickly. It can be the charger.', "This is a game. Say a sentence. It mustn't be true.", "It mustn't be the same colour.",
    'Must be 18 or over.', 'Must be signed.', 'Must be a good driver.', 'Must be a fluent English speaker.', 'Could be a scam?', 'Must be joking!', 'I think it must be a scam.',
  ];
  for (const text of [...near, ...ALL_CORRECT_ENGLISH]) for (const week of LATER) {
    assert.equal(written(text, week), written(text, 4), `writing, week ${week}: ${text}`);
    assert.equal(spoken(text, week), spoken(text, 4), `speaking, week ${week}: ${text}`);
  }
  for (const text of near) assert.equal(written(text, 5), text);
});

test('the Week 5 mistakes are corrected with one small change and a reason', () => {
  for (const [text, result] of WEEK5_MISTAKES) for (const week of LATER) {
    assert.equal(written(text, week), result, `writing, week ${week}`);
    assert.equal(spoken(text, week), result, `speaking, week ${week}`);
    for (const edits of [writingEdits(text, week), speakingEdits(text, week)]) {
      assert.equal(edits.length, 1);
      assert.ok(edits[0].explanation.length > 20, text);
    }
  }
});

test('Weeks 1–4, and work with no week, do not get the new corrections', () => {
  for (const [text] of [...WEEK5_MISTAKES.slice(1), ...WEEK5_MISSING_IT]) for (const week of [1, 2, 3, 4, null]) {
    assert.equal(written(text, week), text, `week ${week}`);
    assert.equal(spoken(text, week), text, `week ${week}`);
  }
});

test('a missing It is corrected in writing with the right capital, and stays in speaking', () => {
  for (const [text, result] of WEEK5_MISSING_IT) {
    assert.equal(written(text, 5), result);
    assert.equal(spoken(text, 5), text);
    // Also when an AI suggests it, in one word or in a whole sentence.
    assert.equal(written(text, 5, [text, result]), result);
    assert.equal(spoken(text, 5, [text, result]), text);
  }
  for (const [from, to] of [['Must be', 'It must be'], ['Must', 'It must'], ['Must be broken.', 'It must be broken.']]) {
    assert.equal(written('Must be broken.', 5, [from, to]), 'It must be broken.');
    assert.equal(spoken('Must be broken.', 5, [from, to]), 'Must be broken.');
  }
  const two = ['It makes a strange noise. Must be broken.', 'It makes a strange noise. It must be broken.'];
  assert.equal(written(two[0], 5, two), two[1]);
});

test('It can be the battery is a mistake only as a clear guess about one situation', () => {
  assert.equal(written("My phone won't turn on. It can be the battery.", 5), "My phone won't turn on. It might be the battery.");
  for (const text of ["If a phone won't turn on, it can be the battery.", 'It can be difficult to find the problem.', 'It can be the battery.', "A phone won't turn on. It can be the battery."]) {
    for (const to of ['it might be', 'it could be', 'it must be']) {
      const from = /it can be/i.exec(text)[0];
      const proposal = [from, from[0] === 'I' ? `I${to.slice(1)}` : to];
      assert.equal(written(text, 5, proposal), text);
      assert.equal(spoken(text, 5, proposal), text);
    }
  }
});

test("mustn't be is a mistake only as a guess", () => {
  assert.equal(written("It mustn't be true.", 5), "It can't be true.");
  for (const text of ["It mustn't be late.", "It mustn't be longer than 180 words.", "You mustn't be late."]) {
    assert.equal(written(text, 5, ["mustn't be", "can't be"]), text);
    assert.equal(spoken(text, 5, ["mustn't be", "can't be"]), text);
  }
});

test('no AI suggestion can change a correct guess or a rule into another meaning', () => {
  for (const [text, from, to] of [
    ['It will be the postman.', 'It will be', 'It must be'],
    ['You must log in.', 'You must log', 'You have to log'],
    ['It might be a scam.', 'might be', 'can be'],
    ['It must be a scam.', 'must be', 'has to be'],
    ['It must be a scam.', 'must be', 'should be'],
    ["It can't be a scam.", "can't be", "mustn't be"],
    ["It can't be a scam.", "can't be", 'might be'],
  ]) for (const week of LATER) {
    assert.equal(written(text, week, [from, to]), text);
    assert.equal(spoken(text, week, [from, to]), text);
  }
});

test('said + person and told + that also work with other people and verbs', () => {
  for (const [text, result] of [
    ['My neighbour said me to wait.', 'My neighbour told me to wait.'],
    ['They said him the truth.', 'They told him the truth.'],
    ['She said her that it was a scam.', 'She told her that it was a scam.'],
    ['My brother told that he was busy.', 'My brother said that he was busy.'],
    ['The message tells that my account is closed.', 'The message says that my account is closed.'],
    ['I got a call and he told that my card was blocked.', 'I got a call and he said that my card was blocked.'],
  ]) {
    assert.equal(written(text, 5), result);
    assert.equal(spoken(text, 5), result);
  }
  assert.equal(written('She said me that she is tired.', 5, ['said me that she is', 'told me that she was', REPORTING]), 'She told me that she is tired.');
});

test('the second AI check can stop a guess that may be correct, not a clear mistake', async () => {
  const says = (verdict) => async (params) => {
    const { edits } = JSON.parse(params.messages[1].content.split('\n').slice(1).join('\n'));
    return { choices: [{ message: { content: JSON.stringify({ edits: edits.map(({ id }) => ({ id, ...verdict })) }) } }] };
  };
  const log = console.info; console.info = () => {};
  try {
    const kept = async (text, verdict, week = 5) => {
      for (const edits of [writingEdits(text, week), speakingEdits(text, week)]) {
        const { accepted } = await verifySelectedEdits(says(verdict), text, edits, edits, undefined, { weekNumber: week });
        assert.equal(accepted.length, verdict.expected, text);
      }
    };
    const correct = { original_correct: 'yes', corrected_correct: 'yes', same_meaning: 'yes' };
    await kept("My phone won't turn on. It can be the battery.", { ...correct, expected: 0 });
    await kept('She said me that she was tired.', { ...correct, expected: 1 });
    await kept('She told that it was fake.', { ...correct, expected: 1 });
    await kept("It mustn't be true.", { original_correct: 'no', corrected_correct: 'yes', same_meaning: 'no', expected: 1 });
    await kept("My phone won't turn on. It can be the battery.", { original_correct: 'no', corrected_correct: 'yes', same_meaning: 'no', expected: 1 });
  } finally { console.info = log; }
});
