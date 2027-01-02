// Shared checks for the speaking and writing repairs in
// tests/unit/task48a-speaking-missed-fixes*.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { learnerErrorRepairs } from '../../lib/curriculum/learner-error-repairs.mjs';
import { checkedSpeakingCorrections } from '../../lib/b1b2/speaking-quality.mjs';
import { applyAllCorrections, rankTryTwoFixes } from '../../lib/b1b2/speaking-corrections.mjs';
import { collectWritingEdits } from '../../lib/b1b2/writing-edits.mjs';
import { dedupeFixes, finalFixExplanation } from '../../lib/b1b2/feedback-display.mjs';
import { weekGrammarStructures } from '../../lib/curriculum/week-grammar.mjs';
import { planLinesForWeek } from '../../lib/curriculum/phrase-error-finders.mjs';

export const WEEKS = Array.from({ length: 32 }, (_, index) => index + 1);
const bare = (sentence) => sentence.replace(/[,.?!]/g, '').replace(/\s+/g, ' ').trim();
const proposals = (pairs) => pairs.map(([original, corrected_sentence]) => ({ original, corrected_sentence, explanation: 'Use the correct form here.', error_category: 'tense', severity: 'moderate' }));
export const spoken = (text, week, model = []) => checkedSpeakingCorrections(text, proposals(model), { weekNumber: week });
export const better = (text, week, model = []) => applyAllCorrections(text, spoken(text, week, model)).text;
export const fixes = (text, model = [], week = 1) => dedupeFixes(rankTryTwoFixes(spoken(text, week, model), {})).map((fix) => `${fix.before} → ${fix.after}`);
export const written = (text, week, model = []) => collectWritingEdits(text, proposals(model), { weekNumber: week }).accepted.filter((edit) => edit.kind !== 'capital');
export const writtenBetter = (text, week, model = []) => [...written(text, week, model)].sort((a, b) => b.at - a.at)
  .reduce((value, edit) => value.slice(0, edit.at) + edit.corrected_sentence + value.slice(edit.end), text);
export const ruleIds = (text, week, channel) => learnerErrorRepairs(text, { weekNumber: week, structures: weekGrammarStructures(week), planLines: planLinesForWeek(week), channel }).map((item) => item.rule_id);

/** `pairs` is [the learner's words, the better version]; `stay` must not change. */
export function checkRule(id, { pairs, stay }) {
  test(`${id}: the errors are corrected in every week, in speaking and in writing`, () => {
    for (const [said, fixed] of pairs) {
      for (const week of WEEKS) {
        assert.equal(better(said, week), fixed, `week ${week}`);
        assert.equal(better(bare(said), week), bare(fixed), `week ${week}, no punctuation`);
        assert.equal(writtenBetter(said, week), fixed, `week ${week}, writing`);
        assert.ok(ruleIds(said, week, 'speaking').includes(id), said);
      }
    }
  });
  test(`${id}: correct English stays in every week, in speaking and in writing`, () => {
    for (const sentence of [...stay, ...pairs.map(([, fixed]) => fixed)]) {
      for (const text of new Set([sentence, bare(sentence)])) {
        for (const week of WEEKS) {
          for (const channel of ['speaking', 'writing']) assert.deepEqual(ruleIds(text, week, channel), [], `week ${week}, ${channel}: ${text}`);
          assert.deepEqual(spoken(text, week).map((item) => item.corrected_sentence), [], `week ${week}: ${text}`);
        }
      }
      for (const week of WEEKS) assert.deepEqual(written(sentence, week).map((item) => item.corrected_sentence), [], `week ${week}: ${sentence}`);
    }
  });
  test(`${id}: the explanation is a sentence learners can read`, () => {
    for (const [said] of pairs) {
      for (const item of learnerErrorRepairs(said, { weekNumber: 1 })) assert.equal(finalFixExplanation(item.explanation, item.original, item.corrected_sentence), item.explanation);
    }
  });
}
