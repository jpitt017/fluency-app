// "It mustn't be true" after news is certain (from Week 5). "He said me neither"
// keeps its words in every week.
import assert from 'node:assert/strict';
import test from 'node:test';
import { verifySelectedEdits } from '../../lib/b1b2/edit-verifier.mjs';
import { sentenceFeedback } from '../../lib/b1b2/week-sentence-feedback.ts';
import { prioritiseGrammarUseItFeedback } from '../../lib/curriculum/grammar-use-it-priority.mjs';
import { speaking, writing } from '../../scripts/real-model-eval/task50.mjs';
import { WEEK5_TEXTS } from '../../scripts/real-model-eval/week5.mjs';
import { spoken, speakingEdits, writingEdits, written } from '../fixtures/checker-results.mjs';

const WEEKS = [1, 2, 3, 4, 5, 6, 20, 32, null];
const WAYS = [[written, (text) => writingEdits(text, 5).map((edit) => ({ ...edit, channel: 'writing' }))], [spoken, (text) => speakingEdits(text, 5)]];
const NO = { original_correct: 'yes', corrected_correct: 'yes', same_meaning: 'no' };
/** How many edits stay when the second check refuses all of them. */
async function keptAfterNo(text, edits) {
  const saved = [console.info, console.warn]; console.info = console.warn = () => {};
  try {
    const answer = async (params) => ({ choices: [{ message: { content: JSON.stringify({ edits: JSON.parse(params.messages[1].content.split('\n').slice(1).join('\n')).edits.map(({ id }) => ({ id, ...NO })) }) } }] });
    return (await verifySelectedEdits(answer, text, edits, edits, undefined, { weekNumber: 5 })).accepted.length;
  } finally { [console.info, console.warn] = saved; }
}

test("It mustn't be true after news: the second check cannot stop the correction", async () => {
  for (const news of ['He says that he is a prince.', 'She told me that she met the king.', 'He told us he was a doctor.', 'My brother said that the shop was closed.', 'Maria says she is 100 years old.', 'Yesterday my old friend told me that he won a car.', 'They say that Leeds is closed.']) {
    for (const [mustnt, start] of [["It mustn't be true.", ''], ['It mustn’t be true.', ''], ['It must not be true.', ''], ["But it mustn't be true.", 'But ']]) for (const [apply, find] of WAYS) {
      const text = `${news} ${mustnt}`;
      assert.equal(apply(text, 5), `${news} ${start}${start ? 'it' : 'It'} can't be true.`);
      assert.equal(await keptAfterNo(text, find(text)), 1, text);
    }
  }
});

/** The text of the real-model test in which the second check still stopped it. */
const REAL_TEST_TEXT = [
  'It must to be a scam.', "He says that he is a prince. It mustn't be true.", 'Someone is at the door. It can be the postman.', 'She said me she was tired.',
  'She told that it was fake.', 'Yesterday I must go to the doctor.', 'She said she is at the cinema last night.',
];
test("the exact text of the real-model test: It can't be true, also when the second check says no", async () => {
  assert.ok(WEEK5_TEXTS.some((text) => JSON.stringify(text.map((item) => item.text)) === JSON.stringify(REAL_TEST_TEXT)), 'the same text as in the real-model test');
  const saved = [console.info, console.warn]; console.info = console.warn = () => {};
  const reply = (content) => ({ choices: [{ message: { content: JSON.stringify(content) }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1 } });
  const suggestions = [[], [{ original: "It mustn't be true.", corrected_sentence: "It can't be true.", explanation: "Use can't be for a guess.", error_category: 'modal_verb', severity: 'moderate' }]];
  try {
    for (const corrections of suggestions) for (const answer of [NO, { ...NO, same_meaning: 'yes' }, { original_correct: 'no', corrected_correct: 'no', same_meaning: 'yes' }]) {
      const client = { chat: { completions: { create: async ({ messages: [system, user] }) => (system.content.startsWith('You are an independent English correction verifier')
        ? reply({ edits: JSON.parse(user.content.slice(user.content.indexOf('\n') + 1)).edits.map(({ id }) => ({ id, ...answer })) }) : reply({ corrections })) } } };
      for (const [evaluate, gap] of [[speaking, ' '], [writing, '\n']]) {
        const { final } = await evaluate(client, REAL_TEST_TEXT.join(gap), 5);
        assert.match(final, /He says that he is a prince\. It can't be true\./);
      }
    }
  } finally { [console.info, console.warn] = saved; }
});

test('before the news, must counts only in an instruction', async () => {
  const news = "He says that he is a prince. It mustn't be true.";
  for (const [first, kept] of [['It must be a trick.', 1], ['She must be tired.', 1], ['We must invent a person.', 0], ['I must say one thing.', 0], ['Choose a person.', 0], ['This is for the exam.', 0]]) {
    for (const [, find] of WAYS) assert.equal(await keptAfterNo(`${first} ${news}`, find(`${first} ${news}`)), kept, first);
  }
  for (const first of ['You must write a story.', 'You must say one thing.', 'This is for homework.', 'This is a task.', 'These are the rules.', 'Read the instructions.']) {
    for (const [apply] of WAYS) assert.equal(apply(`${first} ${news}`, 5), `${first} ${news}`);
  }
});

test("a rule with It mustn't be true or real stays", async () => {
  for (const text of [
    "The story is for homework. It mustn't be true.", "This is a task. It mustn't be true.", "Choose a false name. It mustn't be true.", "Write a story. It mustn't be true.",
    "My teacher says that the story is for homework. It mustn't be true.", "She told me that the task is easy. It mustn't be true.", "He said that you must write a story. It mustn't be true.",
    "The story is for homework. He says that it is short. It mustn't be true.", "The instructions say that we need a name. It mustn't be true.",
  ]) for (const [apply] of WAYS) assert.equal(apply(text, 5), text);
});

test("the second check still decides when it is not clear", async () => {
  for (const text of [
    "It mustn't be true.", "He says that he is a prince. It mustn't be real.", "She told me that the ring is gold. It mustn't be real.",
    "My teacher says that the first sentence is short. It mustn't be true.", "She told me that we should invent something. It mustn't be true.", "He told me a joke. It mustn't be true.",
    "I got a message. It mustn't be true.", "She told me that I can say anything. It mustn't be true.", "He said that this one is false. It mustn't be true.",
  ]) for (const [, find] of WAYS) assert.equal(await keptAfterNo(text, find(text)), 0, text);
});

test("Weeks 1–4: It mustn't be true after news stays as it was", () => {
  for (const week of [1, 2, 3, 4, null]) for (const [apply] of WAYS) assert.equal(apply("He says that he is a prince. It mustn't be true.", week), "He says that he is a prince. It mustn't be true.");
});

const ME_TOO = [
  ['He said me neither.', ['said to me neither', 'told me neither', 'told to me neither', 'said it to me neither', 'said that me neither']],
  ['She said me too.', ['said to me too', 'told me too', 'told to me too', 'said it to me too', 'said for me too']],
];
test('all weeks: nothing is added or changed before me too and me neither', () => {
  for (const [text, wrong] of ME_TOO) for (const words of wrong) for (const week of WEEKS) {
    const own = /said me \w+/.exec(text)[0], result = text.replace(own, words);
    const short = [own.replace(/ \w+$/, ''), words.replace(/ \w+$/, '')];
    for (const pair of [[text, result], [own, words], short]) for (const [apply] of WAYS) assert.equal(apply(text, week, [...pair, 'Use to with a person after said.']), text, `week ${week}: ${pair[1]}`);
  }
  for (const [apply] of WAYS) assert.equal(apply('I like tea and she said me too, so we had tea.', 3, ['said me too', 'said to me too', 'Use to with a person.']), 'I like tea and she said me too, so we had tea.');
});

test('all weeks: other mistakes in the same sentence are still corrected', () => {
  for (const week of WEEKS) for (const [apply] of WAYS) {
    assert.equal(apply('She like tea and he said me too.', week, ['She like tea and he said me too.', 'She likes tea and he said to me too.', 'Add -s to the verb after she.']), 'She likes tea and he said me too.', `week ${week}`);
    assert.equal(apply('Yesterday she say me too.', week, ['she say', 'she said', 'Use the past simple, because the action is finished.']), 'Yesterday she said me too.', `week ${week}`);
  }
  // Here "me" is the person who heard it.
  for (const week of WEEKS) for (const [apply] of WAYS) assert.equal(apply('She said me too many things.', week, ['said me', 'told me', 'Use told with a person: told me.']), 'She told me too many things.', `week ${week}`);
});

test('quotation marks are still fine', () => {
  for (const week of WEEKS) for (const [apply] of WAYS) {
    const result = apply('She said me too.', week, ['She said me too.', 'She said "me too".', 'Use quotation marks for the words that she said.']);
    assert.ok(['She said me too.', 'She said "me too".'].includes(result), result);
    assert.equal(apply('She said "me too".', week, ['said "me too"', 'told me too', 'Use told with a person.']), 'She said "me too".');
  }
});

test('all weeks: typed answers keep me too and me neither', async () => {
  const sentence = (answer, corrected, weekNumber) => sentenceFeedback({ prompt: 'Say what your friend said.', target: 'said', kind: 'vocabulary-sentence', weekNumber }, answer, 'test',
    { chat: { completions: { create: async () => ({ choices: [{ message: { content: JSON.stringify({ onTarget: false, good: 'Good.', corrected, tip: 'Use told with a person: told me.' }) } }], usage: {} }) } } });
  for (const [text, wrong] of ME_TOO) for (const words of wrong) for (const week of WEEKS) {
    const corrected = text.replace(/said me \w+/, words);
    const found = prioritiseGrammarUseItFeedback({ target: 'said (that) or told + person', answer: text, weekNumber: week, feedback: { target: 'Use told with a person: told me.', otherPoints: [], corrected } });
    assert.equal(found.feedback.corrected, text);
    assert.equal(found.knownError, false);
    const result = await sentence(text, corrected, week ?? undefined);
    assert.equal(result.feedback.corrected, text, corrected);
    assert.equal(result.onTarget, true);
    assert.doesNotMatch(result.feedback.tip, /told/);
  }
  const other = await sentence('She like tea and he said me too.', 'She likes tea and he told me too.', 3);
  assert.equal(other.feedback.corrected, 'She likes tea and he said me too.');
  assert.equal(other.onTarget, false);
  assert.doesNotMatch(other.feedback.tip, /told/);
  assert.equal((await sentence('Yesterday she say me too.', 'Yesterday she said to me too.', 3)).feedback.corrected, 'Yesterday she said me too.');
  assert.equal((await sentence('She said me too many things.', 'She told me too many things.', 3)).feedback.corrected, 'She told me too many things.');
});

test('the real-model test has a repeated guess only once in each text', () => {
  for (const text of WEEK5_TEXTS) assert.ok((text.map((item) => item.text).join(' ').match(/Must be a scam/g) ?? []).length <= 1);
  assert.equal(WEEK5_TEXTS.flat().length, 103);
});
