// What the checker says and does in Weeks 1–4 (invented sentences only). The
// result is kept in weeks-01-04-checker.json, taken from main before the Week 5
// grammar was added, so a later change to Weeks 1–4 cannot go unseen.
// The speaking and writing prompts are a newer copy: the five agreed bands.
//
// To take a new copy after an agreed change (never to make a red test green):
//   node --conditions=react-server --experimental-strip-types \
//     --experimental-loader ./scripts/real-model-eval/loader.mjs \
//     tests/fixtures/weeks-01-04-checker.mjs > tests/fixtures/weeks-01-04-checker.json
import { fileURLToPath } from 'node:url';
import { buildSpeakingSystemPrompt, buildWritingSystemPrompt } from '../../lib/b1b2/feedback-schema.ts';
import { buildSentenceSystemPrompt } from '../../lib/b1b2/week-sentence-feedback.ts';
import { buildGrammarUseItSystemPrompt } from '../../lib/b1b2/grammar-use-it-feedback.ts';
import { checkedSpeakingCorrections, obviousSpeakingCorrections, targetGrammarChecklist } from '../../lib/b1b2/speaking-quality.mjs';
import { falseCorrectionReason, correctWeekStructureReason } from '../../lib/b1b2/false-correction-guard.mjs';
import { findWeekGrammarCandidates } from '../../lib/b1b2/week-grammar-candidates.mjs';
import { weekGrammarCheckPrompt } from '../../lib/b1b2/week-grammar-pass.mjs';
import { collectWritingEdits } from '../../lib/b1b2/writing-edits.mjs';
import { weekGrammarBrief, weekGrammarStructures } from '../../lib/curriculum/week-grammar.mjs';
import { plainGrammarTargetsForWeek } from '../../lib/curriculum/week-writing-support.mjs';
import { STRUCTURE_PROFILES } from '../../lib/curriculum/week-grammar-profiles.mjs';
import { ALL_CORRECT_ENGLISH } from './correct-english.mjs';
import { TASK50_RULES } from './task50-rules.mjs';
import { WEEK5_PROPOSALS, WEEK5_SENTENCES } from './week5-grammar.mjs';

export const WEEKS = [1, 2, 3, 4];
const quiet = (run) => {
  const saved = [console.info, console.warn];
  console.info = console.warn = () => {};
  try { return run(); } finally { [console.info, console.warn] = saved; }
};
const pair = (item) => `${item.original} → ${item.corrected_sentence} | ${item.explanation ?? ''}`;
const filled = (entries) => Object.fromEntries(entries.filter(([, value]) => value && value.length));

/** Prompts, week lists and rule profiles, word for word. */
export function promptsForWeek(week) {
  const brief = weekGrammarBrief(week);
  return {
    structures: weekGrammarStructures(week),
    brief: brief.text,
    profiles: brief.structures.map((name) => STRUCTURE_PROFILES[name]),
    grammarPass: weekGrammarCheckPrompt(brief, [{ kind: 'k', phrase: 'p' }]),
    writing: buildWritingSystemPrompt('British', { weekNumber: week, grammar: brief.grammarPoints.join('; ') }, 'B1', false, [100, 120]),
    speaking: buildSpeakingSystemPrompt('Talk about it.', 'British', { weekNumber: week, weekGrammar: brief.grammarPoints.join('; '), grammarBrief: brief.text }),
    sentence: buildSentenceSystemPrompt(week),
    useIt: [buildGrammarUseItSystemPrompt(false, week), buildGrammarUseItSystemPrompt(true, week)],
    writingTargets: plainGrammarTargetsForWeek(week, ''),
    checklist: targetGrammarChecklist("You must log in. It might be true. It can't be late. We have to go and I will.", brief.grammarPoints.join('; '), week),
  };
}

/** What the fixed rules find in each sentence, with no AI. */
export function rulesForWeek(week) {
  const wrong = [...new Set([
    ...TASK50_RULES.flatMap((rule) => (rule.mistakes ?? []).map((row) => row[0])),
    ...Object.values(STRUCTURE_PROFILES).flatMap((profile) => profile.commonErrors.map((item) => item.error)),
  ])].filter((text) => typeof text === 'string');
  const sentences = [...new Set([...ALL_CORRECT_ENGLISH, ...wrong, ...WEEK5_SENTENCES])];
  return quiet(() => ({
    candidates: filled(sentences.map((text) => [text, findWeekGrammarCandidates(text, week).map((item) => `${item.kind}: ${item.span}`)])),
    speaking: filled(sentences.map((text) => [text, obviousSpeakingCorrections(text, { weekNumber: week, channel: 'speaking' }).map(pair)])),
    writing: filled(sentences.map((text) => [text, obviousSpeakingCorrections(text, { weekNumber: week, channel: 'writing' }).map(pair)])),
  }));
}

/** What happens to a possible AI suggestion before the second AI check. */
export function proposalsForWeek(week) {
  return quiet(() => Object.fromEntries(WEEK5_PROPOSALS.map(([text, original, corrected, explanation]) => {
    const item = { original, corrected_sentence: corrected, explanation, error_category: 'tense', severity: 'moderate' };
    return [`${text} || ${original} → ${corrected}`, {
      guard: falseCorrectionReason(original, corrected, text) ?? correctWeekStructureReason(original, corrected, text),
      speaking: checkedSpeakingCorrections(text, [item], { weekNumber: week }).map(pair),
      writing: collectWritingEdits(text, [item], { weekNumber: week }).accepted.map(pair),
    }];
  })));
}

export const snapshot = () => Object.fromEntries(WEEKS.map((week) => [week, { prompts: promptsForWeek(week), rules: rulesForWeek(week), proposals: proposalsForWeek(week) }]));

if (process.argv[1] === fileURLToPath(import.meta.url)) process.stdout.write(`${JSON.stringify(snapshot(), null, 1)}\n`);
