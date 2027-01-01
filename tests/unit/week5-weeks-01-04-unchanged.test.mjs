import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { WEEKS, promptsForWeek, proposalsForWeek, rulesForWeek } from '../fixtures/weeks-01-04-checker.mjs';

const saved = JSON.parse(readFileSync(new URL('../fixtures/weeks-01-04-checker.json', import.meta.url), 'utf8'));
const json = (value) => JSON.parse(JSON.stringify(value));

// The only changes that the owner agreed for Weeks 1–4. Each one takes away a
// wrong correction; only RULES_ADDED adds one.
/** B: need is a base verb, not an -ed form. C: must for a guess in a past story. */
const RULES_GONE = {
  candidates: ['It must need a new battery.', 'It might need a new battery.'],
  speaking: ['Last night I got a message and then it must know my name.'],
  writing: ['Last night I got a message and then it must know my name.'],
};
/** The owner asked for these corrections in every week (speaking-missed-fixes, use-it-feedback). */
const RULES_ADDED = {
  'He gave me some advices.': ['advices → advice | Advice is uncountable, so it has no plural -s: advice.'],
  'I am studying English since three years.': ['I am studying English since three years → I have been studying English for three years | Say how long with the present perfect and for: I have been … for three years.'],
};
/** Writing had this correction already; speaking now has the same one. */
const SPEAKING_ADDED = 'I got used to live alone.';
/** A: both tenses are correct after said or told. C as above. */
const SUGGESTIONS_GONE = [
  'She said she is ill. || she is ill → she was ill',
  'She said that she is tired. || she is tired → she was tired',
  'Yesterday she said she is ill. || she is ill → she was ill',
  'He told me yesterday that the train is late. || the train is late → the train was late',
  'She told me she works in Leeds. || she works → she worked',
  'She said she is happy because she passed her exam last week. || she is happy → she was happy',
  'Last night I got a message and then it must know my name. || it must know → it had to know',
];

for (const week of WEEKS) {
  test(`Week ${week}: the prompts, the profiles and the week lists are the same, word for word`, () => {
    assert.deepEqual(json(promptsForWeek(week)), saved[week].prompts);
  });

  test(`Week ${week}: the fixed rules change only in B and C`, () => {
    const expected = json(saved[week].rules);
    for (const [part, texts] of Object.entries(RULES_GONE)) for (const text of texts) {
      assert.ok(expected[part][text], `${text}: the old copy has a wrong result here`);
      delete expected[part][text];
    }
    for (const [text, result] of Object.entries(RULES_ADDED)) for (const part of ['speaking', 'writing']) {
      assert.equal(expected[part][text], undefined, `${text}: the old copy has no correction here`);
      expected[part][text] = result;
    }
    assert.equal(expected.speaking[SPEAKING_ADDED], undefined);
    expected.speaking[SPEAKING_ADDED] = expected.writing[SPEAKING_ADDED];
    assert.deepEqual(json(rulesForWeek(week)), expected);
  });

  test(`Week ${week}: possible AI suggestions change only in A and C`, () => {
    const expected = json(saved[week].proposals);
    for (const key of SUGGESTIONS_GONE) {
      assert.ok(expected[key].speaking.length + expected[key].writing.length, `${key}: the old copy lets a wrong change through`);
      expected[key] = { guard: 'meaning_changed', speaking: [], writing: [] };
    }
    assert.deepEqual(json(proposalsForWeek(week)), expected);
  });
}
