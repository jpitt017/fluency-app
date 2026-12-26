import { extractVerbPhrase, formLabel, timeClausePhrase } from './learner-form-detection.mjs';
import { answersEquivalent } from '../b1b2/contractions.mjs';
import { isGrammarGapFill, stripRepeatedGapSubjects } from './grammar-marking.mjs';

/**
 * A few teacher-authored explanations use grammar terms that are harder for B1
 * learners. Keep the teacher bank unchanged and use these explicit learner
 * versions after checking an answer (and when restoring that answer).
 */
export const LEARNER_GRAMMAR_REASONS = Object.freeze({
  'W1-C5': '"No, not yet" shows that the question is about life up to now, so use the present perfect: Have you ever lived.',
  'W1-G1': 'It shows what was happening when the rain interrupted it.',
  'W1-F3': "Know is a state verb, so we don't say 'was knowing'. Use had + past participle (had known) for something that started before another past action.",
  'W2-R2': 'Use will in the main part of the sentence, and the present simple after as soon as.',
  'W3-L1': 'In questions, do comes before the subject.',
});

/** Return the learner's explanation without changing the teacher's copy. */
export function learnerGrammarReason(item) {
  if (!item) return null;
  return Object.hasOwn(LEARNER_GRAMMAR_REASONS, item.id) ? LEARNER_GRAMMAR_REASONS[item.id] : item.reason ?? null;
}

const LEARNER_FORM_NAMES = Object.freeze({
  'past-simple-finished': 'the past simple',
  'past-perfect': 'the past perfect',
  'used-to-would': 'a form for past habits and states',
  'present-simple-habit': 'the present simple for a habit',
  'articles-a-an': 'a or an before a job or thing',
  'past-continuous': 'the past continuous',
  'present-perfect-experience': 'the present perfect',
  'present-perfect-continuous': 'the present perfect continuous',
  'present-continuous-arrangement': 'the present continuous for an arrangement',
  'time-clauses-present-simple': 'the present simple after a time word',
  'going-to-plan-prediction': 'going to for a plan',
  'will-offer-opinion': 'will for an offer or opinion',
  'present-simple-timetable': 'the present simple for a timetable',
  'conditionals-0-2': 'a conditional sentence',
  'obligation-have-to-must': 'have to or must for an obligation',
  'no-obligation-dont-have-to': 'don’t have to when something is not necessary',
  'advice-should': 'should for advice',
  'prohibition-mustnt': 'mustn’t for something that is not allowed',
  'question-word-order': 'the correct word order in a question',
  'contrast-linkers': 'a linking word to show a contrast',
  'relative-clauses': 'a relative clause to describe a place or person',
  'comparatives': 'a comparative to compare two things',
  'past-simple-passive': 'the past passive',
  'present-simple-passive': 'the present passive',
  'ability-can-could': 'can or could for ability',
  'permission-can-could': 'can or could to ask permission',
  'deduction-must': 'must for something you are almost sure is true',
  'deduction-might': 'might, may or could for something possible',
  'deduction-cant': 'can’t for something you are almost sure is not true',
  'deduction-continuous': 'a modal + be + -ing for a guess about now',
  'deduction-subject': 'a subject before the modal',
  'reported-say-tell': 'said (that), or told and a person',
  'reported-tense': 'the verb after said or told',
});

/**
 * The "Correct + tip" line for a non-target accepted alternative: the
 * acceptedWhy note for the answer the learner chose. The exact target answer
 * gets no tip — the tip names the target form to practise next. (A
 * contraction/expansion twin of the target still gets the tip: the learner
 * wrote a different surface form than the week practises.)
 */
export function learnerAcceptedAltTip(item, answer) {
  const tips = item && typeof item.acceptedWhy === 'object' ? item.acceptedWhy : null;
  if (!tips) return null;
  const text = String(Array.isArray(answer) ? answer.join(' ... ') : answer ?? '').trim();
  if (!text) return null;
  const squash = (value) => String(value ?? '').toLowerCase().replace(/\s+/g, ' ').replace(/[.!?。]+$/g, '').trim();
  const keyText = Array.isArray(item.key) ? item.key.join(' ... ') : String(item.key ?? '');
  if (squash(text) === squash(keyText)) return null;
  // "is not going to" has its own note: look for it before its short twin's.
  const notes = Object.entries(tips).filter(([, note]) => typeof note === 'string' && note.trim());
  const found = notes.find(([alternative]) => squash(alternative) === squash(text))
    ?? notes.find(([alternative]) => answersEquivalent(alternative, text));
  return found ? found[1].trim() : null;
}

/** The grammar a rule practises, in plain words ("the past simple"), or null. */
export function practisedForm(rule) {
  return LEARNER_FORM_NAMES[rule] ?? null;
}

/** A gap phrase is not sentence-initial, even when the learner capitalised
 * its first letter. Keep full-sentence openers such as "Could I…" unchanged. */
function labelVerbPhrase(item, answer, phrase) {
  if (!phrase) return phrase;
  const raw = String(Array.isArray(answer) ? answer.join(' ... ') : answer ?? '').trim();
  const startsAnswer = raw.startsWith(phrase);
  const sentenceOpener = startsAnswer && !isGrammarGapFill(item)
    && (/[.!?]\s*$/u.test(raw) || /\b(?:i|you|he|she|it|we|they)\b/iu.test(phrase));
  return sentenceOpener ? phrase : phrase.charAt(0).toLocaleLowerCase('en-GB') + phrase.slice(1);
}

/** A two-gap answer with the words between its gaps: "can I borrow", not "can
 * borrow". The answer comes as two parts, or joined ("Can ... borrow"). */
function twoGapPhrase(item, answer) {
  const between = /_{2,}(?:\s*\([^)]*\))?\s+([^_]+?)\s+_{2,}/.exec(String(item?.prompt ?? ''))?.[1];
  const parts = (Array.isArray(answer) ? answer : String(answer ?? '').split(/\s*\.{3}\s*/)).map((part) => String(part).trim());
  if (!between || parts.length !== 2 || parts.some((part) => !part || part.split(/\s+/).length > 3)) return null;
  const phrase = `${parts[0]} ${between} ${parts[1]}`;
  return phrase.charAt(0).toLocaleLowerCase('en-GB') + phrase.slice(1);
}

/** Short learner-facing praise based on the item's target form and the answer. */
export function learnerGrammarPraise(item, answer) {
  const repeated = stripRepeatedGapSubjects(item, answer).repeatedWords[0];
  if (repeated) return `You don't need to type '${repeated}' — it's already in the sentence.`;
  const reason = learnerGrammarReason(item);
  if (!reason) return null;
  const text = String(Array.isArray(answer) ? answer.join(' ... ') : answer ?? '').trim();
  const cleanReason = reason.replace(/;+/g, ',').replace(/\.{2,}/g, '.').trim();
  // Name the form the learner actually wrote, not the item's target form, and
  // show the whole verb form ("had known", "were driving"), never only the
  // participle and never a different form than they used.
  const form = formLabel(item, answer);
  const phrase = twoGapPhrase(item, answer) ?? timeClausePhrase(item, answer) ?? labelVerbPhrase(item, answer, extractVerbPhrase(answer) ?? text);
  const tip = learnerAcceptedAltTip(item, answer);
  // "Will be + -ing is also correct: …" names the form itself, so it is the whole
  // line. The item's own form label would name a form the learner did not use.
  if (tip && (!form || /\bis also correct\b/u.test(tip))) return tip;
  if (form && phrase && tip) {
    // Correct + tip is encouragement, not a second correction. The note says
    // why the accepted answer works; it never sends the learner back to the key.
    const tipText = /(?:^|\.\s+)Tip:/iu.test(tip) ? tip : `Tip: ${tip}`;
    return `You used ${form}: ${phrase}. ${tipText}`;
  }
  const praise = form && phrase
    ? `You used ${form}: ${phrase} — ${cleanReason}`
    : cleanReason;
  return praise.replace(/ — ([A-Z])/, (_all, first) => ` — ${first.toLowerCase()}`);
}
