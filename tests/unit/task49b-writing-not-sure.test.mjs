// Task 49: a refused fix that may point at a mistake is never "No corrections needed".
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { verifiedWritingFeedback } from '../../lib/b1b2/verify-writing-feedback.ts';
import { NOT_SURE_MESSAGE, writingFeedbackDisplay } from '../../lib/b1b2/writing-revision.mjs';
import { isPossibleMistake } from '../../lib/b1b2/possible-mistake.mjs';

const verifier = (verdict) => ({ chat: { completions: { create: async (params) => {
  if (!verdict) throw new Error('verifier down');
  const { edits } = JSON.parse(params.messages[1].content.split('\n').slice(1).join('\n'));
  return { choices: [{ message: { content: JSON.stringify({ edits: edits.map(({ id }) => ({ id, ...verdict })) }) } }], usage: {} };
} } } });
const RIGHT = { original_correct: 'yes', corrected_correct: 'yes', same_meaning: 'yes' };
const BAD_FIX = { original_correct: 'no', corrected_correct: 'no', same_meaning: 'yes' };
const check = async (text, corrections, verdict) => {
  const { validated } = await verifiedWritingFeedback(verifier(verdict), { corrections }, text, { weekNumber: 1 });
  const display = writingFeedbackDisplay({ draftText: text, corrected: validated.corrected, correctedAvailable: validated.correctedAvailable, possibleMistake: validated.possibleMistake, corrections: validated.corrections, upgrades: validated.b2Upgrades, b2Text: validated.b2Text });
  return { validated, display };
};
const FIX = { original: 'arrived to the station', corrected_sentence: 'arrived on the station', error_category: 'preposition', explanation: 'Use the preposition on after arrive.', severity: 'moderate' };

test('the message is the approved wording', () => {
  assert.equal(NOT_SURE_MESSAGE, "We didn't find anything we're sure about. Read your text once more.");
  for (const file of ['components/labs/WritingFeedbackView.tsx', 'src/app/portfolio/page.tsx']) assert.match(readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8'), /\{NOT_SURE_MESSAGE\}/, file);
  // The flag is sent to the page and saved, so a reload says the same.
  assert.equal(readFileSync(new URL('../../src/app/api/writing/correct/route.ts', import.meta.url), 'utf8').match(/possibleMistake: validated\.possibleMistake/g).length, 2);
});

test('the check says the words are wrong but the fix is bad: not sure', async () => {
  const text = 'In summer I am going at the beach with friends.';
  const fix = { original: 'going at the beach', corrected_sentence: 'going in the beach', error_category: 'preposition', explanation: 'Use the preposition in here.', severity: 'moderate' };
  const { validated, display } = await check(text, [fix], BAD_FIX);
  assert.deepEqual(validated.allCorrections, []);
  assert.equal(display.showNotSure, true);
  assert.equal(display.showNoCorrections, false);
});

test('a known false friend with a wrong fix: not sure', async () => {
  const { validated, display } = await check('We stayed at a camping near the sea.', [{ original: 'a camping', corrected_sentence: 'a camp', error_category: 'word_choice', explanation: 'Use camp.', severity: 'moderate' }], RIGHT);
  assert.deepEqual(validated.allCorrections, []);
  assert.equal(display.showNotSure, true);
  assert.equal(display.showNoCorrections, false);
});

test('no suggestions, an optional comma, or words the check found right: no corrections needed', async () => {
  const text = 'In my opinion, the park is lovely. I went there with two friends last week.';
  const comma = { original: 'In my opinion, the', corrected_sentence: 'In my opinion the', error_category: 'punctuation', explanation: 'Remove the comma.', severity: 'minor' };
  const style = { original: 'with two friends', corrected_sentence: 'together with two friends', error_category: 'other', explanation: 'This is better.', severity: 'minor' };
  const right = { original: 'went there', corrected_sentence: 'have gone there', error_category: 'verb_tense', explanation: 'This is better.', severity: 'minor' };
  for (const list of [[], [comma], [style], [comma, style, right]]) {
    const { validated, display } = await check(text, list, RIGHT);
    assert.deepEqual(validated.allCorrections, []);
    assert.equal(display.showNoCorrections, true, JSON.stringify(list));
    assert.equal(display.showNotSure, false);
  }
});

test('a text with a correction never gets either message', async () => {
  const { validated, display } = await check('I depend of my sister. She helps me every day.', [{ original: 'depend of', corrected_sentence: 'depend on', error_category: 'preposition', explanation: 'Use depend on, not depend of.', severity: 'moderate' }], { ...RIGHT, original_correct: 'no' });
  assert.equal(validated.possibleMistake, false);
  assert.equal(display.showCorrected, true);
  assert.equal(display.showNotSure || display.showNoCorrections, false);
});

test('which refusals may point at a mistake', () => {
  const at = (reason, extra = {}) => isPossibleMistake({ reason, original: FIX.original, corrected: FIX.corrected_sentence, explanation: FIX.explanation, ...extra });
  assert.equal(at('meaning_changed'), true, 'a named rule');
  assert.equal(at('missing_rule', { explanation: 'This is wrong.' }), true, 'called wrong');
  assert.equal(at('missing_rule', { explanation: 'This is better.' }), false, 'a style choice');
  assert.equal(at('week_structure_correct'), false, "the learner's words are right");
  assert.equal(at('missing_rule', { original: 'late, and', corrected: 'late and' }), false, 'an optional comma');
  assert.equal(at('missing_rule', { original: 'late, we', corrected: 'late. We', explanation: 'Use a full stop between two sentences.' }), true, 'two sentences run together');
});
