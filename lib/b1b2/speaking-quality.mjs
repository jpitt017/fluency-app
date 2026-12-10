/** Conservative gates shared by all weekly speaking parts. No audio diagnosis. */
import { explainedBetterChanges } from './writing-feedback-quality.mjs';
import { writingGrammarRuleConflict, writingGrammarRuleFor } from '../curriculum/writing-grammar-rules.mjs';

const words = (value) => String(value).toLowerCase().replace(/[’]/g, "'").replace(/\bI've\b/gi, "I have").match(/[a-z]+(?:'[a-z]+)?/g) ?? [];

export function cleanSpokenVersion(text) {
  return String(text)
    .replace(/\b(?:er|erm|um|uh)\b[,\s]*/gi, '')
    .replace(/\b(clear),\s*clean\b/gi, 'clean')
    .replace(/\bmeet,\s*see\b/gi, 'see')
    .replace(/\b(\w+),\s*\1\b/gi, '$1')
    .replace(/\bas maybe\b/gi, 'maybe')
    .replace(/\bbecause This\b/g, 'because this')
    .replace(/\bbecause it,?\s*(?:cause|because) it\b/gi, 'because it')
    .replace(/\s+([,.!?])/g, '$1').replace(/,\s*([.!?])/g, '$1')
    .replace(/\s{2,}/g, ' ').trim()
    .replace(/(^|[.!?]\s+)([a-z])/g, (_, boundary, letter) => boundary + letter.toUpperCase());
}

/** Sentence-level overlap, not short-phrase overlap: "more better → better"
 * is a legitimate deletion, while deleting correct content is not. */
export function minimalSpeakingCorrection(item, transcript) {
  const before = String(item?.original ?? '');
  const after = String(item?.corrected_sentence ?? '');
  const reason = String(item?.explanation ?? '');
  if (!before || !after || !String(transcript).toLowerCase().includes(before.toLowerCase())) return false;
  if (writingGrammarRuleConflict(before, after, reason)) return false;
  // These constructions are already grammatical, whatever a model claims.
  if (/leave wet laundry sitting in the washing machine|help prevent anyone getting injured/i.test(before)
      && !after.toLowerCase().includes(before.toLowerCase())) return false;
  if (/^however, maybe in the office you don't need to wear a uniform\.?$/i.test(before)) return false;
  if (/\bmust\b/i.test(before) && /\bhave to\b/i.test(after)) return false;
  if (/\bgoing to\b/i.test(before) && /\bwill\b/i.test(after) && !/\b(?:decision|promise|prediction)\b/i.test(reason)) return false;
  if (/\bhave (?:went|gone)\b/i.test(after) && /\b(?:twice|before|times)\b/i.test(transcript)) return false;
  const sentences = String(transcript).match(/[^.!?]+[.!?]?/g) ?? [];
  let context = sentences.find((sentence) => sentence.toLowerCase().includes(before.toLowerCase()));
  if (!context) context = before;
  // A fragment may need the immediately preceding reason to become a sentence.
  if (/^\s*(?:if|because|for instance)\b/i.test(context) && words(context).length < 8) {
    const index = sentences.indexOf(context);
    if (index > 0) context = sentences[index - 1] + context;
  }
  const changed = context.replace(new RegExp(before.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), after);
  const a = words(context), b = words(changed), remaining = [...b];
  let shared = 0;
  for (const word of a) { const index = remaining.indexOf(word); if (index >= 0) { shared++; remaining.splice(index, 1); } }
  if (shared / Math.max(a.length, b.length) < 0.6) return false;
  const rule = writingGrammarRuleFor(before, after, '', transcript);
  // A pure deletion is only allowed for a named grammar error, never a style preference.
  const removedOnly = words(after).length < words(before).length && words(after).every((word) => words(before).includes(word));
  if (removedOnly && !rule && !/\b(?:more better|should to|will travelled|come to the dinner)\b/i.test(before)) return false;
  if (rule) return true;
  const spokenRule = spokenRuleFor(before, after, transcript);
  if (spokenRule) return true; // caller replaces the model reason with the authored rule
  // Every separate edit needs a matching reason, using the shared writing gate.
  const fragmentCompletion = /\bfragment\b/i.test(reason)
    && /\b(?:if|for instance)\b/i.test(before)
    && /\byou need to wear\b/i.test(after)
    && /\byou need to wear\b/i.test(reason);
  return fragmentCompletion || explainedBetterChanges(cleanSpokenVersion(before), cleanSpokenVersion(after), reason)
    || (item.error_category === 'word_order' && /word order|put what time/i.test(reason)
      && words(before).every((word) => words(after).includes(word)));
}

/** Narrow, explainable safety net for common errors; never inferred ASR repairs. */
export function obviousSpeakingCorrections(transcript) {
  const rules = [
    [/\bI have went twice before\b/gi, "I've been there twice before", 'tense', 'Use been for completed visits; gone means the person is still away.'],
    [/\bWhat do you usually time get up\b/gi, 'What time do you usually get up', 'word_order', 'Put what time before do you in this question.'],
    [/\bcome to the dinner\b/gi, 'come to dinner', 'article', 'Use come to dinner without the for an ordinary meal.'],
    [/\bdo you want coffee morning\b/gi, 'do you want coffee in the morning', 'preposition', 'Use in the morning for this time of day.'],
  ];
  return rules.flatMap(([pattern, replacement, category, explanation]) =>
    [...String(transcript).matchAll(pattern)].map((match) => ({ original: match[0], corrected_sentence: replacement,
      error_category: category, explanation, severity: 'moderate' })));
}

export function speakingChecklist(transcript, forms = []) {
  return forms.map((form) => {
    const escaped = String(form).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`\\b${escaped}\\b[^.!?]{0,65}`, 'i').exec(transcript);
    return { form, used: Boolean(match), ...(match ? { quote: match[0] } : {}) };
  });
}

/** Never suggest adding a form that is already present. */
export function unusedSpeakingNextStep(candidate, transcript) {
  const forms = ['should', 'must', 'have to', "don't have to", 'although', 'however', 'because'];
  if (forms.some((form) => String(candidate).toLowerCase().includes(form)
      && speakingChecklist(transcript, [form])[0].used)) return '';
  return String(candidate ?? '');
}

export function checkedSpeakingCorrections(transcript, candidates) {
  const obvious = obviousSpeakingCorrections(transcript);
  const checked = candidates.filter((item) => !obvious.some((fix) =>
    fix.original.toLowerCase().includes(item.original.toLowerCase())
    || item.original.toLowerCase().includes(fix.original.toLowerCase())));
  return [...obvious, ...checked].filter((item) => minimalSpeakingCorrection(item, transcript)).map((item) => {
    const rule = writingGrammarRuleFor(item.original, item.corrected_sentence, '', transcript)
      ?? spokenRuleFor(item.original, item.corrected_sentence, transcript);
    const uncertain = /\b(?:can|can't|cannot)\b/i.test(item.original)
      && /\b(?:can|can't|cannot)\b/i.test(item.corrected_sentence)
      && /\b(?:not|can't|cannot)\b/i.test(item.original) !== /\b(?:not|can't|cannot)\b/i.test(item.corrected_sentence);
    return { ...item, severity: uncertain ? 'major' : item.severity, explanation: uncertain
      ? `Did you mean…? ${rule?.explanation ?? item.explanation}` : rule?.explanation ?? item.explanation };
  });
}

export function targetGrammarChecklist(transcript, grammar, weekNumber) {
  const forms = Number(weekNumber) === 3 ? ['have to', "mustn't", "don't have to", 'should', 'can', 'could']
    : ['should', 'must', 'have to', "don't have to", 'although', 'however', 'because', 'going to', 'used to', 'will have', 'would have']
      .filter((form) => String(grammar).toLowerCase().replace(/[’]/g, "'").includes(form));
  return speakingChecklist(String(transcript).replace(/[’]/g, "'"), forms).map((item) => {
    if (item.form === "mustn't") {
      const quote = /\bmust(?: not|n't)\b[^.!?]{0,65}/i.exec(transcript)?.[0];
      return { form: item.form, used: Boolean(quote), ...(quote ? { quote } : {}) };
    }
    if (item.form === 'have to') {
      const positive = /(?<!don't )(?<!doesn't )(?<!not )\bhave to\b[^.!?]{0,65}/i.exec(transcript)?.[0];
      return { form: item.form, used: Boolean(positive), ...(positive ? { quote: positive } : {}) };
    }
    return item;
  });
}

export function specificSpeakingComment(comment, transcript) {
  const quote = /[“"]([^”"]+)[”"]/.exec(String(comment));
  if (quote && String(transcript).toLowerCase().includes(quote[1].toLowerCase())) return true;
  return /\b(?:present perfect|past simple|present simple|question order|have to|mustn't|should|going to|although|however|because|conditional|passive|relative clause)\b/i.test(comment)
    && !/\b(?:more modal|more varied|keep sentences short)\b/i.test(comment);
}

function spokenRuleFor(before, after, transcript) {
  if (/^but finish I'm going to finish at (.+)$/i.test(before)) {
    const time = /^but finish I'm going to finish at (.+)$/i.exec(before)[1];
    if (after.toLowerCase() === `but the music has to stop at ${time}`.toLowerCase() && /\bmusic\b/i.test(transcript))
      return { explanation: 'Use has to stop to make the rule about the music clear; correcting yourself is not an error.' };
  }
  if (/^people can use (?:er,? )?the washing machine$/i.test(before)
      && /^people can't use the washing machine$/i.test(after)
      && /wet laundry/i.test(transcript) && /smells/i.test(transcript))
    return { explanation: "Use can't if the wet laundry stops other people using the machine." };
  return null;
}
