import { answersEquivalent } from '../b1b2/contractions.mjs';
import { fullSentenceFor } from './answer-feedback.mjs';
import { bareFixMatches, participleGroupHint } from './fix-feedback.mjs';

/** Deterministic marking for the fixed-answer grammar items.
 * This module must only be called on the server with the private item bank.
 */
export function normaliseGrammarAnswer(value) {
  return value.normalize('NFKC').replace(/[’‘]/g, "'").trim().toLocaleLowerCase('en-GB')
    .replace(/\s+/g, ' ').replace(/[.!?]+$/g, '').trim();
}

/**
 * Compare an authored grammar answer to a learner's answer, treating
 * contracted and full forms as equivalent. In a full-sentence Fix or Rewrite
 * only, an authored comma after a single introductory when, while or as-soon-as
 * clause may be left out. Other commas remain significant.
 */
export function matchesGrammarAnswer(expected, answer, allowIntroductoryComma = false) {
  const expectedNorm = normaliseGrammarAnswer(expected);
  const answerNorm = normaliseGrammarAnswer(answer);
  if (expectedNorm === answerNorm) return true;
  if (answersEquivalent(expected, answer, { preserveCommas: true })) return true;
  if (!allowIntroductoryComma || !/^(?:when|while|as soon as)\b/.test(expectedNorm)
      || (expectedNorm.match(/,/g) ?? []).length !== 1) return false;
  const withoutIntroComma = expectedNorm.replace(/,\s*/g, ' ');
  return withoutIntroComma === answerNorm
    || answersEquivalent(withoutIntroComma, answer, { preserveCommas: true });
}

/** Gap-fill grammar items have a quiet first retry before the key is revealed. */
export function isGrammarGapFill(item) {
  return item?.step === 'Complete' && Array.isArray(item.options) && item.options.length === 0;
}

export function grammarGapHint(item) {
  return typeof item?.hint === 'string' && item.hint.trim()
    ? item.hint.trim()
    : 'Check the subject and tense, using the verb in brackets.';
}

/** First-try guidance for a typed repair, without exposing the corrected sentence. */
export function grammarFixHint(item, answer) {
  if (typeof item?.hint === 'string' && item.hint.trim()) return item.hint.trim();
  const text = (Array.isArray(answer) ? answer.join(' ... ') : String(answer ?? '')).toLowerCase().replace(/[’‘]/g, "'");
  if (item?.formBox?.verb === 'cook' && /\b(?:was|were)\s+(?:already\s+)?cooked\b/.test(text)) {
    return "Nearly. 'Was cooked' is passive — it means someone cooked your flatmate! For an earlier action, use had + past participle.";
  }
  if (item?.formBox?.verb) {
    const hint = participleGroupHint(item.formBox.verb);
    if (hint) return hint;
  }
  if (item?.rule === 'past-perfect') return 'Look at which action happened first. Check the verb form after the subject.';
  if (item?.rule === 'past-simple-finished') return 'Check the time phrase and the verb form.';
  return 'Check the sentence and the grammar point you are practising.';
}

/** Place the learner's answer into its sentence without duplicating whole-box answers. */
export function grammarAnswerSentence(item, answer) {
  const expectedSentence = fullSentenceFor(item.prompt, item.key);
  const parts = Array.isArray(answer) ? answer : [answer];
  const nonEmpty = parts.filter((part) => typeof part === 'string' && part.trim());
  const typedSentence = nonEmpty.find((part) => answersEquivalent(part, expectedSentence));
  if (typedSentence) return typedSentence.trim();
  const repeatedSentence = nonEmpty.length > 1
    && nonEmpty.every((part) => answersEquivalent(part, nonEmpty[0]))
    && nonEmpty[0].trim().split(/\s+/).length >= 3
    ? nonEmpty[0].trim()
    : null;
  if (repeatedSentence) return repeatedSentence;
  const context = item.prompt.split(/___(?:\s*\([^)]*\))?/g).map((part) => part.trim()).filter(Boolean);
  const sentenceLikeInput = nonEmpty.find((part) => part.trim().split(/\s+/).length >= 3
    && context.some((phrase) => part.toLocaleLowerCase('en-GB').includes(phrase.toLocaleLowerCase('en-GB'))));
  if (sentenceLikeInput) return sentenceLikeInput.trim();
  const full = fullSentenceFor(item.prompt, answer);
  return full && !/_{2,}/.test(full) ? full : null;
}

/**
 * Answer is a string, or one string per blank for multi-part answers. Gap-fill
 * learners may also type the complete sentence in any one gap; duplicated full
 * sentences across every box are treated as one sentence rather than appended.
 */
export function markFixedGrammarAnswer(item, answer) {
  if (item.step === 'Use it') throw new Error('Personal answers require AI feedback');
  if (isGrammarGapFill(item)) {
    const fullSentence = fullSentenceFor(item.prompt, item.key);
    const parts = Array.isArray(answer) ? answer : [answer];
    const nonEmpty = parts.filter((part) => typeof part === 'string' && part.trim());
    if (nonEmpty.length && nonEmpty.every((part) => answersEquivalent(part, fullSentence))) return true;
  }
  if (Array.isArray(item.key)) {
    let parts = answer;
    // Multiple-choice options encode the two blanks with an ellipsis.
    if (typeof answer === 'string' && item.options.includes(answer)) parts = answer.split(/\s*\.{3}\s*/);
    if (!Array.isArray(parts) || parts.length !== item.key.length || parts.some(x => typeof x !== 'string')) {
      throw new Error('Please answer each blank.');
    }
    if (parts.some((part) => !part.trim())) {
      if (isGrammarGapFill(item)) return false;
      throw new Error('Please answer each blank.');
    }
    return item.key.every((key, index) => {
      const accepted = Array.isArray(item.accepted[index]) ? item.accepted[index] : [];
      return [key, ...accepted].some(value => matchesGrammarAnswer(value, parts[index]));
    });
  }
  if (typeof answer !== 'string' || !answer.trim()) throw new Error('Please write an answer.');
  const accepted = Array.isArray(item.accepted)
    ? item.accepted.filter(value => typeof value === 'string')
    : [];
  if (
    [item.key, ...accepted].some(value =>
      matchesGrammarAnswer(value, answer, item.step === 'Fix' || item.step === 'Rewrite'),
    )
  ) {
    return true;
  }
  // A Fix answer can be the repair on its own ("i had known") as well as the
  // complete corrected sentence. The learner still sees the full sentence.
  if (item.step === 'Fix' && typeof item.key === 'string' && bareFixMatches(item.prompt, item.key, answer)) {
    return true;
  }
  if (item.options.length && !item.options.includes(answer)) throw new Error('Please choose one of the answers.');
  return false;
}

/** Adaptive branches use only Choose and Complete, never meaning or extra items. */
export function grammarBranch(items, results) {
  const core = items.filter(item => item.step === 'Choose' || item.step === 'Complete');
  if (!core.length || core.some(item => typeof results[item.id] !== 'boolean')) return null;
  const correct = core.filter(item => results[item.id]).length;
  return { correct, total: core.length, extra: correct / core.length < 0.6, skipRewrite: correct / core.length >= 0.9 };
}

/** Build a fresh answer-free object rather than removing fields from the teacher payload. */
export function projectLearnerGrammar(practice) {
  return {
    notice: practice.notice.text,
    items: practice.items.map(item => ({
      id: item.id,
      step: item.step,
      prompt: item.prompt,
      options: [...item.options],
      blankCount: Array.isArray(item.key) && !item.options.length ? item.key.length : 1,
    })),
  };
}
