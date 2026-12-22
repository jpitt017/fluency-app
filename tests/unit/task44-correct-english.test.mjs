// Task 44b: the rules may only change what the text itself proves is wrong.
import test from 'node:test';
import assert from 'node:assert/strict';
import { W1 } from '../fixtures/writing/task44.mjs';
import { collectWritingEdits, applyWritingEdits } from '../../lib/b1b2/writing-edits.mjs';

/** Every rule and spelling edit, with no model proposal, in a few weeks. */
const ruleEdits = (text) => [...new Set([1, 3, 8, 16, 24, 32].flatMap((weekNumber) =>
  collectWritingEdits(text, [], { weekNumber }).accepted.map((edit) => `${edit.original} → ${edit.corrected_sentence} (${edit.ruleId ?? edit.kind})`)))];
const stays = (sentences) => { for (const text of sentences) assert.deepEqual(ruleEdits(text), [], text); };
const becomes = (text, better) => assert.equal(applyWritingEdits(text, collectWritingEdits(text, [], { weekNumber: 1 }).accepted).text, better);

test('1: "ever since" + clause and a finished count after "since then" stay', () => {
  stays([
    'I have felt happier ever since I changed jobs.',
    'Ever since I moved to Lleida, I have slept better.',
    'Since then, I went back twice, but I have not returned since.',
    'Since then I was ill once, but I am fine.',
    'I have been much happier since then, and I made the right choice.',
  ]);
});

test('1: "Since then" and "Ever since," with a past simple are still corrected', () => {
  becomes('I joined a club. Since then, I made lots of friends.', "I joined a club. Since then, I've made lots of friends.");
  becomes('I joined a club. Ever since, I made lots of friends.', "I joined a club. Ever since, I've made lots of friends.");
});

test('2: a true present or future sentence after a past sentence stays', () => {
  stays([
    'We moved in 2020. Finally, I have a job I like.',
    'I arrived last month. Finally, I feel at home here.',
    'I moved here in 2020. It was hard. Eventually, I have to find a better flat.',
    'I came here alone. Eventually, I get used to every new place.',
    'I worked in a bank. Then I start a new job on Monday.',
    'I was a shy child. At first, I find it hard to talk to new people, but I relax quickly.',
    'I tried coffee last year. Eventually, I get a headache.',
  ]);
});

test('2: a finished step in a past story is still corrected', () => {
  becomes('I arrived in May and I was lonely. Eventually, I find a good language exchange.', 'I arrived in May and I was lonely. Eventually, I found a good language exchange.');
  becomes('I moved to Madrid last year. Before that, I live in a very small town.', 'I moved to Madrid last year. Before that, I lived in a very small town.');
  const rules = ruleEdits(W1.text).join('\n');
  for (const fix of ['I live → I lived', 'I find → I found', "I made → I've made", 'I face → I faced']) assert.ok(rules.includes(fix), fix);
});
