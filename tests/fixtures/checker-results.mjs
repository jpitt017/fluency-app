// What the checker does with a sentence before the second AI check: the fixed
// rules, and an AI suggestion when there is one. No AI is called.
import { checkedSpeakingCorrections } from '../../lib/b1b2/speaking-quality.mjs';
import { applyAllCorrections } from '../../lib/b1b2/speaking-corrections.mjs';
import { applyWritingEdits, collectWritingEdits } from '../../lib/b1b2/writing-edits.mjs';

const quiet = (run) => {
  const saved = [console.info, console.warn];
  console.info = console.warn = () => {};
  try { return run(); } finally { [console.info, console.warn] = saved; }
};
const REASON = 'Use this form here, because it is the correct form for this meaning.';
const items = (pairs) => pairs.map(([original, corrected, explanation = REASON]) => ({ original, corrected_sentence: corrected, explanation, error_category: 'tense', severity: 'moderate' }));

export const writingEdits = (text, week, ...suggestions) => quiet(() => collectWritingEdits(text, items(suggestions), { weekNumber: week }).accepted);
export const speakingEdits = (text, week, ...suggestions) => quiet(() => checkedSpeakingCorrections(text, items(suggestions), { weekNumber: week }));
/** The learner's text with every kept correction in it. */
export const written = (text, week, ...suggestions) => applyWritingEdits(text, writingEdits(text, week, ...suggestions)).text;
export const spoken = (text, week, ...suggestions) => applyAllCorrections(text, speakingEdits(text, week, ...suggestions)).text ?? text;
