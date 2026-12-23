// Task 44b: the rules may only change what the text itself proves is wrong.
import test from 'node:test';
import assert from 'node:assert/strict';
import { W1 } from '../fixtures/writing/task44.mjs';
import { SINCE, PRESENT_AFTER_PAST, PAST_AND_HAVE_TO, CORRECT_ENGLISH } from '../fixtures/correct-english.mjs';
import { collectWritingEdits, applyWritingEdits } from '../../lib/b1b2/writing-edits.mjs';
import { verifySelectedEdits } from '../../lib/b1b2/edit-verifier.mjs';
import { scoreWriting, writingTables } from '../../scripts/real-model-eval/writing-score.mjs';

/** Every rule and spelling edit, with no model proposal, in a few weeks. */
const ruleEdits = (text) => [...new Set([1, 3, 8, 16, 24, 32].flatMap((weekNumber) =>
  collectWritingEdits(text, [], { weekNumber }).accepted.map((edit) => `${edit.original} → ${edit.corrected_sentence} (${edit.ruleId ?? edit.kind})`)))];
const stays = (sentences) => { for (const text of sentences) assert.deepEqual(ruleEdits(text), [], text); };
const becomes = (text, better) => assert.equal(applyWritingEdits(text, collectWritingEdits(text, [], { weekNumber: 1 }).accepted).text, better);

test('1: "ever since" + clause and a finished count after "since then" stay', () => {
  stays(SINCE);
});

test('1: "Since then" and "Ever since," with a past simple are still corrected', () => {
  becomes('I joined a club. Since then, I made lots of friends.', "I joined a club. Since then, I've made lots of friends.");
  becomes('I joined a club. Ever since, I made lots of friends.', "I joined a club. Ever since, I've made lots of friends.");
});

test('2: a true present or future sentence after a past sentence stays', () => {
  stays(PRESENT_AFTER_PAST);
});

test('2: a finished step in a past story is still corrected', () => {
  becomes('I arrived in May and I was lonely. Eventually, I find a good language exchange.', 'I arrived in May and I was lonely. Eventually, I found a good language exchange.');
  becomes('I moved to Madrid last year. Before that, I live in a very small town.', 'I moved to Madrid last year. Before that, I lived in a very small town.');
  const rules = ruleEdits(W1.text).join('\n');
  for (const fix of ['I live → I lived', 'I find → I found', "I made → I've made", 'I face → I faced']) assert.ok(rules.includes(fix), fix);
});

test('3: the other past and have-to rules leave correct sentences alone', () => {
  stays(PAST_AND_HAVE_TO);
});

test('3: the errors those rules are for are still corrected', () => {
  becomes('At my old school, we have strict rules, and we wear a uniform.', 'At my old school, we had strict rules, and we wore a uniform.');
  becomes('Last year I move to Madrid.', 'Last year I moved to Madrid.');
  becomes('You don\'t have come on Friday.', 'You don\'t have to come on Friday.');
  becomes('The biggest challenge I face was the language.', 'The biggest challenge I faced was the language.');
});

/** A verifier that answers the same for every edit. */
const says = (original_correct, same_meaning = 'yes') => async (params) => {
  const { edits } = JSON.parse(params.messages[1].content.split('\n').slice(1).join('\n'));
  return { choices: [{ message: { content: JSON.stringify({ edits: edits.map(({ id }) => ({ id, original_correct, corrected_correct: 'yes', same_meaning })) }) } }] };
};
const keeps = async (text, create) => {
  const edits = collectWritingEdits(text, [], { weekNumber: 1 }).accepted.map((edit) => ({ ...edit, channel: 'writing' }));
  assert.ok(edits.length, text);
  return (await verifySelectedEdits(create, text, edits)).accepted.length;
};

test('4: "original correct" stops a rule that the text cannot prove', async () => {
  for (const text of ['I arrived in May and I was lonely. Eventually, I find a good language exchange.', 'The biggest challenge I face was the language.']) {
    assert.equal(await keeps(text, says('yes')), 0, text);
    assert.equal(await keeps(text, says('no', 'no')), 1, text);
  }
  for (const text of ['Last year I move to Madrid.', 'I moved last year. Before that, I live in a very small town.', "You don't have come on Friday."]) {
    assert.equal(await keeps(text, says('yes')), 1, text);
  }
});

test('4: a model proposal cannot borrow a rule that writing has guarded', async () => {
  const text = 'Last year I visited Girona, and it is my favourite city.';
  const edit = { original: 'it is', corrected_sentence: 'it was', at: text.indexOf('it is') };
  assert.equal((await verifySelectedEdits(says('yes'), text, [{ ...edit, channel: 'writing' }])).accepted.length, 0);
});

test('5: both verbs of "If we would think before we download" change, or neither', () => {
  const text = 'If we would think before we download something, we would avoid many problems.';
  const fixed = 'If we thought before we downloaded something, we would avoid many problems.';
  becomes(text, fixed);
  // The model changing only the first verb cannot split the pair.
  const { accepted } = collectWritingEdits(text, [{ original: 'If we would think', corrected_sentence: 'If we thought', explanation: 'Second conditional.' }], { weekNumber: 16 });
  assert.equal(accepted.length, 1);
  assert.equal(applyWritingEdits(text, accepted).text, fixed);
});

test('5: another second verb, and one that is already past', () => {
  becomes('If he would check the price before he buys clothes, he would save money.', 'If he checked the price before he bought clothes, he would save money.');
  becomes('If we would think before we posted, we would avoid problems.', 'If we thought before we posted, we would avoid problems.');
});

test('6: a model fix never adds a negative the sentence does not have', () => {
  const fix = (text, original, corrected_sentence) => applyWritingEdits(text, collectWritingEdits(text, [{ original, corrected_sentence, explanation: 'Check the verb form.' }], { weekNumber: 3 }).accepted).text;
  const text = 'Did you walk a lot? I did, until I moved to the city.';
  assert.equal(fix(text, 'I did', "I didn't"), text);
  assert.equal(fix(text, 'I did, until I moved to the city.', "I didn't, until I moved to the city."), text);
  assert.equal(fix('She no like coffee.', 'She no like', "She doesn't like"), "She doesn't like coffee.");
});

test('the learner\'s own small "i" is still corrected', () => {
  becomes('Yesterday i went to Reus with Marta.', 'Yesterday I went to Reus with Marta.');
});

test('6: the eval report always prints the edits outside the expected list', () => {
  const fixture = { id: 'T', text: 'You will buy less snacks. He go home.', expected: [{ wrong: 'He go', accepted: ['He goes'] }], ignore: ['less snacks'] };
  const table = (corrected) => writingTables([{ ...scoreWriting(fixture, { corrected, correctedAvailable: true, allCorrections: [], corrections: [], areas: {} }), run: 1 }], 1).split('### Edits outside the expected list')[1];
  assert.match(table('You will buy less snacks. He goes home.'), /None\./);
  assert.match(table('You will buy fewer snacks. He goes home.'), /less snacks\. → You will buy fewer snacks\. \(allowed extra, not counted\)/);
  assert.match(table('You will get less snacks. He goes home.'), /- T run 1: You will buy less snacks\. → You will get less snacks\.\n/);
});

test('correct B1–B2 British sentences get no rule edit', () => {
  assert.ok(CORRECT_ENGLISH.length >= 40);
  stays(CORRECT_ENGLISH);
});
