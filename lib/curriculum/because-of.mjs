/**
 * Task 50: "because the rain" → "because of the rain".
 *
 * Because goes before a clause and because of before a noun. `becauseOfFix`
 * reads the learner's own words after because: 'noun' when the change is right,
 * 'clause' when it would break a correct sentence ("because the rain was
 * heavy"), and null when it is another change or the words do not show it.
 */
import { baseFromForm } from './learner-error-repairs.mjs';

const plain = (value) => String(value ?? '').toLowerCase().replace(/[’‘]/g, "'");
const wordsOf = (value) => plain(value).match(/[\p{L}\p{N}]+(?:'[\p{L}]+)*/gu) ?? [];
const SUBJECT_OR_AUXILIARY = /^(?:i|you|he|she|it|we|they|there|who|am|is|are|was|were|has|have|had|do|does|did|will|would|can|could|may|might|must|should)$|'(?:s|re|m|ve|ll|d)$|n't$/;
const BEFORE_A_NOUN = /^(?:the|a|an|my|your|his|her|its|our|their|this|that|these|those|some|all|no|and|or|of|more|too|much|many)$/;

export function becauseOfFix(original, corrected, learnerText = '') {
  const before = wordsOf(original), after = wordsOf(corrected);
  const at = after.findIndex((word, i) => word === 'of' && after[i - 1] === 'because' && before[i] !== 'of');
  if (at < 0 || after.filter((_, i) => i !== at).join(' ') !== before.join(' ')) return null;
  const source = plain(learnerText || original), span = plain(original).trim();
  const start = source.indexOf(span);
  if (start < 0 || source.indexOf(span, start + 1) >= 0) return null;
  // Which because it is: the same number of them stand before the new "of".
  const nth = before.slice(0, at).filter((word) => word === 'because').length;
  const because = [...source.slice(start).matchAll(/\bbecause\b/g)][nth - 1];
  if (!because) return null;
  const rest = source.slice(start + because.index + because[0].length).split(/[.,!?;:\n]|\b(?:but|so|when|if|while|although)\b|\band\s+(?=(?:i|you|he|she|it|we|they)\b)/)[0];
  const words = wordsOf(rest);
  if (!words.length) return null;
  if (words.some((word) => SUBJECT_OR_AUXILIARY.test(word))) return 'clause';
  // "flights bring", "traffic stopped": a word that can be a verb after a noun.
  const verbs = words.flatMap((word, i) => (i && !BEFORE_A_NOUN.test(words[i - 1]) && baseFromForm(word) ? [i] : []));
  if (!verbs.length) return words.length <= 7 ? 'noun' : null;
  return verbs.some((i) => i < words.length - 1 || /ed$/.test(words[i]) || baseFromForm(words[i]) !== words[i]) ? 'clause' : null;
}
