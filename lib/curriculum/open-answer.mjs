/**
 * Typed sentence exercises with more than one correct answer: weekly Fix and
 * Rewrite, the word-order question, the participle Fix items and the same
 * items in Review's extra practice.
 *
 * The word rules accept what is certain and refuse only a proven mistake. The
 * shared AI check (lib/b1b2/rewrite-ai-check.ts) decides the rest. Two results
 * are not marks and must never look like a mistake:
 *
 *   unchecked  Nobody could check the answer (AI down, daily limit).
 *   other      Good English that does not do this exercise, for example it
 *              does not use the words in brackets.
 *
 * Neither uses a try. Both are kept next to the normal attempts, under
 * `unchecked:<item>` and `other:<item>`, always with `correct: true`, so no
 * report can read them as a wrong answer. An unchecked answer, or a second
 * "other" answer, shows one correct answer and lets the learner go on: the
 * question is done, but it is not in the score.
 *
 * Nothing here depends on a week number.
 */
import { answersEquivalent, tokenizeForMarking } from '../b1b2/contractions.mjs';
import { fullSentenceFor } from './answer-feedback.mjs';
import { grammarAnswerSentence } from './grammar-marking.mjs';
import { nearlyRightGrammarFeedback } from './learner-grammar-marking.mjs';
import { learnerGrammarReason, practisedForm } from './learner-grammar-reasons.mjs';
import { participleErrorFeedback, provenMistakeFeedback, wrongPhraseFeedback } from './fix-feedback.mjs';
import { LEARNER_MESSAGES } from './learner-messages.mjs';
import { isRecognisedPassiveParticiple } from './past-participles.mjs';
import { clearlyActiveForPassive, rewriteContentOmission } from './rewrite-feedback.mjs';
import { requiredFormFor } from './rewrite-requirements.mjs';

export const UNCHECKED_PREFIX = 'unchecked:';
export const OTHER_PREFIX = 'other:';

/**
 * @typedef {{ id: string, step?: string, prompt: string, key?: unknown, accepted?: unknown[], options?: string[],
 *   rule?: string, reason?: string | null, hint?: string | null, formBox?: any }} OpenItem
 * @typedef {{ verdict: 'unchecked' | 'other', done: boolean, message: string, answer: string,
 *   correctSentence: string | null, hint: string | null }} OpenAnswerNotice
 */

/** A typed item that asks for a sentence, not for one word or form in a gap. */
export function isOpenAnswerItem(item) {
  return Boolean(item) && item.step !== 'Use it' && !(item.options?.length)
    && typeof item.key === 'string' && !/_{2,}/.test(String(item.prompt ?? ''));
}

/**
 * Gaps where the learner can write good English in another form than the one
 * the gap practises: "Could I borrow…?" for "(can / borrow)", or "ought to
 * talk" for "(should / talk)". It is not right, but it is not a mistake either.
 * An answer with two gaps is a list of its parts. Short and full forms count as
 * the same answer ("needn't" and "need not").
 */
const OTHER_FORM_GAPS = Object.freeze({
  'W1-G2': ['were going'],
  'W2-G2': ['would enjoy'],
  'W3-VF1': ['used to have to'],
  'W3-VF2': ['has got to'],
  'W3-G1': ['have got to work'],
  'W3-G2': ["needn't bring", "don't need to bring"],
  'W3-G4': ['ought to talk'],
  'W4-VF2': ['got stolen'],
  'W4-G2': ['got delivered'],
  'W3-G5': [['Could', 'borrow']],
  'W3-E3': [['Can', 'ask']],
  'W5-VF1': ['might be', 'may be', 'could be', 'have to be'],
  'W5-VF2': ['must know'],
  'W5-VF3': ['must be waiting'],
  'W5-G1': ['has to be'],
  'W5-G2': ["couldn't know"],
  'W5-G4': ['might be cooking', 'may be cooking', 'could be cooking'],
  'W5-G5': ["couldn't be working", 'might not be working', 'may not be working'],
  'W5-L2': ['had got', 'has got'],
  'W5-E1': ['might be', 'may be', 'could be', 'has to be'],
  'W5-E2': ["couldn't be", 'might not be', 'may not be'],
});

/** Good English in another form than the gap practises. The answer is one string: "Could ... borrow". */
export function usesOtherForm(item, answer) {
  if (!item || !Object.hasOwn(OTHER_FORM_GAPS, item.id)) return false;
  const sentence = grammarAnswerSentence(item, String(answer ?? ''));
  return Boolean(sentence) && OTHER_FORM_GAPS[item.id].some((form) => answersEquivalent(sentence, fullSentenceFor(item.prompt, form)));
}

/** Can this item have an answer without a mark? */
export function canBeWithoutMark(item) {
  return isOpenAnswerItem(item) || Boolean(item && Object.hasOwn(OTHER_FORM_GAPS, item.id));
}

/** Must this unlisted answer be looked at again before it is called wrong? A gap never goes to the AI. */
export function needsOpenCheck(item, answer) {
  return isOpenAnswerItem(item) || usesOtherForm(item, answer);
}

/** @returns {'fix' | 'rewrite' | 'order'} */
export function openAnswerTask(item) {
  if (item.step === 'Rewrite') return 'rewrite';
  return /^put the words in order\b/i.test(item.prompt) ? 'order' : 'fix';
}

/** What the exercise practises, in plain words, for the AI check. */
export function openAnswerPractises(item) {
  return requiredFormFor(item.id) || practisedForm(item.rule) || 'the grammar in the reference correction';
}

const BRACKETS = /\s*\(([^()]+)\)\s*$/;
const bracketText = (prompt) => BRACKETS.exec(String(prompt ?? '').trim())?.[1].trim().toLowerCase() ?? null;
/** "do" and "does" are the same words for "(don't have to)". */
const phraseOf = (text) => ` ${tokenizeForMarking(text).map((word) => (word === 'does' ? 'do' : word)).join(' ')} `;

/**
 * Does the answer use the words or the grammar in brackets? Null when the
 * exercise has none, or when the word rules cannot be sure.
 * @returns {boolean | null}
 */
export function usesRequiredWords(item, answer) {
  if (openAnswerTask(item) === 'order') {
    const given = tokenizeForMarking(String(item.key)).sort().join(' ');
    return tokenizeForMarking(answer).sort().join(' ') === given;
  }
  const required = bracketText(item.prompt);
  if (item.step !== 'Rewrite' || !required) return null;
  const text = phraseOf(answer);
  if (required === 'passive') {
    if (clearlyActiveForPassive(answer, 'passive')) return false;
    const passive = [...text.matchAll(/ (?:am|is|are|was|were|be|been|being|get|gets|got)(?: (?:not|\w+ly|already|always|never|often|usually|also))* (?=(\w+))/g)];
    return passive.some((match) => isRecognisedPassiveParticiple(match[1])) ? true : null;
  }
  if (required === 'present continuous') {
    return /\w{2,}ing /.test(text.replaceAll(' going to ', ' ')) ? null : false;
  }
  // Real words to use, such as "since". Any other label is not a word to look for.
  if (!phraseOf(String(item.key)).includes(phraseOf(required))) return null;
  return text.includes(phraseOf(required));
}

/** The learner sent the sentence back unchanged, without the words in brackets. */
export function copiesRewritePrompt(item, answer) {
  return item.step === 'Rewrite' && bracketText(item.prompt) !== null
    && answersEquivalent(answer, String(item.prompt).trim().replace(BRACKETS, ''));
}

/**
 * The mistake the word rules can prove, or null: then the answer may be right
 * and only the AI can say.
 * @returns {{ message: string, nearly: boolean } | null}
 */
export function provenWrongAnswer(item, answer) {
  const task = openAnswerTask(item);
  const text = String(answer ?? '');
  const key = String(item.key);
  const known = nearlyRightGrammarFeedback(item, text);
  if (known) return { message: known, nearly: true };
  if (task === 'order') return null;
  const reason = learnerGrammarReason(item) ?? '';
  const participle = item.formBox
    ? participleErrorFeedback({ verb: item.formBox.verb, tense: item.formBox.tense, attempt: text, corrected: key })
    : null;
  if (participle) return { message: participle, nearly: true };
  if (task === 'fix') {
    if (answersEquivalent(text, item.prompt)) return { message: reason ? `Not yet. ${reason}` : 'Not yet. The mistake is still there.', nearly: false };
    const phrase = wrongPhraseFeedback(item.prompt, key, text, item.formBox?.verb, reason);
    if (phrase) return { message: phrase, nearly: false };
  }
  // The sentence above a Rewrite with brackets is correct English already.
  const flawed = task === 'rewrite' && bracketText(item.prompt) !== null ? '' : item.prompt;
  return provenMistakeFeedback(flawed, key, text, reason);
}

/** The right grammar with part of the sentence missing: "My wallet was stolen". */
function missingContent(item, answer) {
  return item.step === 'Rewrite'
    ? rewriteContentOmission({ answer, candidates: [item.key, ...(item.accepted ?? [])], requiredForm: requiredFormFor(item.id) })
    : null;
}

/** An answer the word rules can already send back for a change, with no AI and no mark. */
export function needsAnotherVersion(item, answer) {
  return usesOtherForm(item, answer) || copiesRewritePrompt(item, answer) || missingContent(item, answer) !== null;
}

/** Good English that does not do the exercise: say what to change, never "wrong". */
export function otherAnswerMessage(item, answer) {
  // The two permission gaps practise the word in brackets; the others, the form.
  if (usesOtherForm(item, answer)) return Array.isArray(item.key) ? LEARNER_MESSAGES.otherWords : LEARNER_MESSAGES.otherForm;
  if (openAnswerTask(item) === 'order') return LEARNER_MESSAGES.otherOrder;
  // Some questions are notes ("Finish work, then phone you."), not good English.
  if (copiesRewritePrompt(item, answer)) return LEARNER_MESSAGES.sameAsQuestion;
  const missing = missingContent(item, answer);
  if (missing) return missing.message;
  const uses = usesRequiredWords(item, answer);
  if (uses === false) return LEARNER_MESSAGES.otherWords;
  // The word rules could not tell which of the two is missing.
  if (uses === null && item.step === 'Rewrite' && bracketText(item.prompt)) return LEARNER_MESSAGES.otherWordsOrMeaning;
  return LEARNER_MESSAGES.otherMeaning;
}

/**
 * @param {'unchecked' | 'other'} verdict
 * @param {{ answer: string, message?: string, correctSentence?: string | null, hint?: string | null, done?: boolean }} details
 * @returns {OpenAnswerNotice}
 */
export function openAnswerNotice(verdict, { answer, message, correctSentence = null, hint = null, done = verdict === 'unchecked' }) {
  return {
    verdict,
    done,
    message: message ?? LEARNER_MESSAGES.unchecked,
    answer,
    // One correct answer is shown only when the question is done.
    correctSentence: done ? correctSentence : null,
    hint: done ? null : hint,
  };
}

/**
 * The saved notice for one item, from its `unchecked:` and `other:` rows,
 * oldest first. The caller ignores it once the item has a final mark.
 * @param {OpenItem} item
 * @param {{ item_id: string, answer: unknown }[]} rows
 * @returns {OpenAnswerNotice | null}
 */
export function savedOpenAnswerNotice(item, rows) {
  const last = rows[rows.length - 1];
  if (!last || !canBeWithoutMark(item)) return null;
  const done = answeredWithoutMark(rows).size > 0;
  const answer = typeof last.answer === 'string' ? last.answer : '';
  const details = { answer, done, correctSentence: isOpenAnswerItem(item) ? String(item.key) : fullSentenceFor(item.prompt, item.key), hint: item.hint ?? null };
  return last.item_id.startsWith(UNCHECKED_PREFIX)
    ? openAnswerNotice('unchecked', details)
    : openAnswerNotice('other', { ...details, message: otherAnswerMessage(item, answer) });
}

/**
 * The items that are done without a mark: one unchecked answer, or two good
 * English answers that did not do the exercise. An item in "Fix your mistakes"
 * keeps its own prefix ("fix:W1-F1"). Rows that are normal attempts are ignored.
 * @param {{ item_id?: unknown }[]} rows
 * @returns {Set<string>}
 */
export function answeredWithoutMark(rows) {
  const done = new Set();
  const seen = new Set();
  for (const row of rows) {
    const open = openAnswerRow(row.item_id);
    if (!open) continue;
    if (open.prefix === UNCHECKED_PREFIX || seen.has(open.id)) done.add(open.id);
    seen.add(open.id);
  }
  return done;
}

/** "unchecked:W1-F1" or "other:W1-F1" → its prefix and item, or null. */
export function openAnswerRow(itemId) {
  const prefix = [UNCHECKED_PREFIX, OTHER_PREFIX].find((value) => String(itemId ?? '').startsWith(value));
  return prefix ? { prefix, id: String(itemId).slice(prefix.length) } : null;
}
