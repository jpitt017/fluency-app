/**
 * Irregular past-participle practice sessions: the grammar "Participle
 * check", Labs "Verb forms", and the Review cards a participle mistake
 * creates. All three surfaces build their items and mark their answers here,
 * from the shared verb list in past-participles.mjs, so a form accepted in
 * one place is accepted everywhere.
 *
 * Items are always in context: the sentence is the verb's own example from
 * the teacher list, with the participle blanked out (gap), offered as
 * choices (choose), or replaced by the wrong form (fix it). The builder
 * only ever returns learner-safe fields — the prompt, the base-verb cue and,
 * for choose items, the options themselves. The answer is never in an item;
 * marking happens on the server (see markParticipleAnswer).
 *
 * Answer finality (AGENTS.md): choose is final on the first check; gap fill
 * and fix it get two tries, and the first wrong typed try returns only the
 * group hint — no answer, no forms.
 */
import { answersEquivalent } from '../b1b2/contractions.mjs';
import {
  inferPerfectFormBox,
  participleErrorFeedback,
  participleGroupHint,
} from './fix-feedback.mjs';
import {
  PAST_PARTICIPLES,
  acceptedParticipleForms,
  likeExample,
  participleFor,
  pastForms,
  perfectFormBox,
  regularPastForm,
  verbForParticiple,
} from './past-participles.mjs';

/** The three card types, in the order a short session cycles through them. */
export const PARTICIPLE_CARD_TYPES = Object.freeze(['gap', 'choose', 'fix']);

/** A grammar "Participle check" is five items. */
export const PARTICIPLE_CHECK_LENGTH = 5;

/** One Labs "Verb forms" round is at most ten items. */
export const LABS_PARTICIPLE_ROUND_LENGTH = 10;

const TYPE_CYCLE = ['gap', 'choose', 'fix', 'gap', 'choose'];

function escapeRegExp(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** The word the learner must produce, as it appears in the example sentence. */
function exampleToken(entry) {
  for (const form of acceptedParticipleForms(entry)) {
    const match = new RegExp(`\\b${escapeRegExp(form)}\\b`, 'i').exec(entry.example);
    if (match) return match[0];
  }
  return acceptedParticipleForms(entry)[0] ?? entry.participle;
}

function replaceInExample(entry, replacement) {
  const token = exampleToken(entry);
  return entry.example.replace(new RegExp(`\\b${escapeRegExp(token)}\\b`, 'gi'), replacement);
}

/**
 * The wrong form a fix-it item plants in the example sentence: the past
 * simple where it differs from the participle ("have wrote"), otherwise the
 * base form ("I've buy"), otherwise a regularised form ("I've cuted").
 * "get" plants the American form, whose feedback is the British "got" line.
 */
export function wrongParticipleForm(entry) {
  if (!entry) return '';
  if (entry.base === 'get') return 'gotten';
  const accepted = acceptedParticipleForms(entry);
  const past = pastForms(entry).find((form) => !accepted.includes(form));
  if (past) return past;
  if (!accepted.includes(entry.base)) return entry.base;
  return regularPastForm(entry.base);
}

/** Distinct spellings of this verb, for a choose item's options. */
export function participleChoiceOptions(entry) {
  if (!entry) return [];
  return [...new Set([entry.base, ...pastForms(entry), ...acceptedParticipleForms(entry)])];
}

/** The example sentence in its three exercise shapes, plus the answer. */
export function participleExampleShapes(entry) {
  return {
    corrected: entry.example,
    gap: replaceInExample(entry, `___ (${entry.base})`),
    choose: replaceInExample(entry, '___'),
    fix: replaceInExample(entry, wrongParticipleForm(entry)),
  };
}

/**
 * One learner-safe item. `index` only rotates the choose options, so the
 * right answer does not always sit in the same place. A choose item needs
 * at least two different forms: an A–A–A verb (cut/cut/cut) would offer the
 * same word three times, so it becomes a gap fill instead.
 */
export function buildParticipleItem(entry, type, index = 0) {
  if (!entry) return null;
  const shapes = participleExampleShapes(entry);
  let cardType = PARTICIPLE_CARD_TYPES.includes(type) ? type : 'gap';
  let options;
  if (cardType === 'choose') {
    const distinct = participleChoiceOptions(entry);
    if (distinct.length < 2) {
      cardType = 'gap';
    } else {
      const rotate = ((index % distinct.length) + distinct.length) % distinct.length;
      options = [...distinct.slice(rotate), ...distinct.slice(0, rotate)];
    }
  }
  return {
    id: `pp-${entry.base}-${cardType[0]}-${index}`,
    base: entry.base,
    type: cardType,
    prompt: shapes[cardType],
    ...(options ? { options } : {}),
  };
}

function entriesForBases(bases) {
  const entries = [];
  const seen = new Set();
  for (const base of bases ?? []) {
    const entry = participleFor(base);
    if (entry && !seen.has(entry.base)) {
      seen.add(entry.base);
      entries.push(entry);
    }
  }
  return entries;
}

function sessionFromEntries(entries, limit) {
  return entries.slice(0, limit).map((entry, index) => buildParticipleItem(entry, TYPE_CYCLE[index % TYPE_CYCLE.length], index));
}

/**
 * The five-item grammar check for one week: that week's verbs first (see
 * deriveWeekParticipleBases), then the rest of the list rotated by week so
 * different weeks do not all repeat the same fillers. Deterministic — the
 * same week always builds the same check.
 */
export function participleCheckItems(week, weekBases) {
  const own = entriesForBases(weekBases);
  const ownBases = new Set(own.map((entry) => entry.base));
  const rest = PAST_PARTICIPLES.filter((entry) => !ownBases.has(entry.base));
  const offset = rest.length ? (((Number(week) - 1) * PARTICIPLE_CHECK_LENGTH) % rest.length + rest.length) % rest.length : 0;
  const rotated = [...rest.slice(offset), ...rest.slice(0, offset)];
  return sessionFromEntries([...own, ...rotated], PARTICIPLE_CHECK_LENGTH);
}

/** One Labs round: up to ten verbs from a group ("ALL" for every group). */
export function labsParticipleItems(group = 'ALL', offset = 0) {
  const pool = group === 'ALL'
    ? [...PAST_PARTICIPLES]
    : PAST_PARTICIPLES.filter((entry) => entry.group === group);
  if (!pool.length) return [];
  const start = ((Number(offset) || 0) % pool.length + pool.length) % pool.length;
  const rotated = [...pool.slice(start), ...pool.slice(0, start)];
  return sessionFromEntries(rotated, LABS_PARTICIPLE_ROUND_LENGTH);
}

/**
 * The verbs a week already practises, in first-appearance order: perfect
 * form boxes, bracketed verb cues in prompts ("___ (go)"), and participle
 * forms in the week's keys (the passive weeks). Pure and content-shaped, so
 * it works for every week with grammar practice, not only Weeks 1–4: a
 * future week contributes its own verbs the same way. "have" is skipped as
 * a key signal because "had" is an auxiliary far more often than the
 * participle of have.
 */
export function deriveWeekParticipleBases(items) {
  const bases = [];
  const seen = new Set();
  const push = (entry) => {
    if (entry && !seen.has(entry.base)) {
      seen.add(entry.base);
      bases.push(entry.base);
    }
  };
  const wordsOf = (value) => String(value ?? '').toLowerCase().match(/[a-z']+/g) ?? [];
  for (const item of items ?? []) {
    if (item?.formBox && !item.formBox.continuous) push(participleFor(item.formBox.verb));
    for (const cue of String(item?.prompt ?? '').match(/\(([^)]+)\)/g) ?? []) {
      for (const word of wordsOf(cue)) push(participleFor(word));
    }
    // A continuous form box means the key's participle is "been", not this
    // verb's participle, so its key tokens must not contribute verbs.
    if (item?.formBox?.continuous) continue;
    const keyValues = [item?.key, ...(Array.isArray(item?.accepted) ? item.accepted : [])]
      .flatMap((value) => (Array.isArray(value) ? value : [value]));
    for (const value of keyValues) {
      for (const word of wordsOf(value)) {
        const entry = verbForParticiple(word);
        if (entry && entry.base !== 'have') push(entry);
      }
    }
  }
  return bases;
}

/** Present perfect or past perfect, read off the example's auxiliary. */
export function participleTense(entry) {
  const text = String(entry?.example ?? '').toLowerCase().replace(/[’‘]/g, "'");
  return /\b(had|hadn't|'d)\b/.test(text) ? 'past' : 'present';
}

function formsLine(entry) {
  return `${entry.base} → ${entry.past} → ${entry.participle}`;
}

function capitalise(word) {
  const text = String(word ?? '');
  return text ? text[0].toUpperCase() + text.slice(1) : text;
}

function answerWords(answer) {
  return String(answer ?? '')
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .split(/[^a-z']+/)
    .filter(Boolean)
    .map((word) => word.replace(/^'+|'+$/g, ''))
    .filter(Boolean);
}

/** Which teacher-list slip a wrong answer is: base, past simple, regularised, American "gotten", or something else. */
export function participleErrorKind(entry, answer) {
  if (!entry) return 'other';
  const accepted = acceptedParticipleForms(entry);
  const words = answerWords(answer);
  if (entry.base === 'get' && words.includes('gotten')) return 'gotten';
  if (words.includes(entry.base) && !accepted.includes(entry.base)) return 'base';
  if (words.some((word) => pastForms(entry).includes(word) && !accepted.includes(word))) return 'past';
  const regularised = regularPastForm(entry.base);
  if (words.includes(regularised) && !accepted.includes(regularised) && regularised !== entry.base) return 'regularised';
  return 'other';
}

/**
 * The final-feedback reason, in the teacher file's templates. The forms line
 * is part of every template; the Like line is in the regularised template
 * and again in the form box the client renders with it.
 */
export function participleFeedbackReason(entry, answer) {
  const kind = participleErrorKind(entry, answer);
  const first = acceptedParticipleForms(entry)[0] ?? entry.participle;
  const forms = formsLine(entry);
  if (kind === 'gotten') return `Nearly. In British English we say got. ${forms}.`;
  if (kind === 'base') return `Nearly. After had/have, use the past participle: ${first}. ${forms}.`;
  if (kind === 'past') {
    const pastWord = answerWords(answer).find((word) => pastForms(entry).includes(word)) ?? pastForms(entry)[0];
    const auxiliary = participleTense(entry) === 'past' ? 'had' : 'have';
    return `Nearly. ${capitalise(pastWord)} is the past simple. After ${auxiliary}, use the participle: ${first}. ${forms}.`;
  }
  if (kind === 'regularised') {
    const like = likeExample(entry);
    return `Nearly. ${capitalise(entry.base)} is irregular: ${forms}.${like ? ` Like: ${like}.` : ''}`;
  }
  return `Nearly. Use the past participle: ${first}. ${forms}.`;
}

/**
 * The "Say it" extra the form box cannot carry: "read" is spelled the same
 * in the present but sounds different, and the teacher list says to always
 * show that in Say it.
 */
export function participleSayItNote(entry) {
  if (entry?.base !== 'read') return null;
  return 'Say it: read — present /riːd/, past and participle /red/ (like the colour "red").';
}

function isCorrectParticipleAnswer(entry, type, answer) {
  const text = String(answer ?? '').trim();
  if (!text) return false;
  const accepted = acceptedParticipleForms(entry);
  if (type === 'fix') {
    // The full corrected sentence, the bare participle, or the repair phrase
    // ("have written" / "I've written") all fix the sentence. Contraction
    // equivalence comes from answersEquivalent, as everywhere else.
    const candidates = [entry.example, ...accepted];
    for (const form of accepted) candidates.push(`have ${form}`, `has ${form}`, `had ${form}`);
    // The full sentence with each accepted spelling ("I've learned…" beside
    // the taught "I've learnt…").
    const token = exampleToken(entry);
    for (const form of accepted) {
      candidates.push(entry.example.replace(new RegExp(`\\b${escapeRegExp(token)}\\b`, 'gi'), form));
    }
    return candidates.some((candidate) => answersEquivalent(text, candidate));
  }
  return accepted.some((form) => answersEquivalent(text, form)) || answersEquivalent(text, entry.example);
}

/**
 * Mark one participle answer on the server. Choose is final on the first
 * check. Gap fill and fix it get two tries: the first wrong typed try
 * returns only the group hint (retry), and the second reveals the answer
 * with the template feedback. A correct answer is final on either try.
 */
export function markParticipleAnswer(entry, type, answer, attempt = 1) {
  const cardType = PARTICIPLE_CARD_TYPES.includes(type) ? type : 'gap';
  const tries = Math.max(1, Number(attempt) || 1);
  const maxTries = cardType === 'choose' ? 1 : 2;
  const correct = isCorrectParticipleAnswer(entry, cardType, answer);
  const tense = participleTense(entry);
  const reveal = correct || tries >= maxTries;
  return {
    correct,
    final: reveal,
    retry: !reveal,
    tries: Math.min(tries, maxTries),
    maxTries,
    withHelp: correct && tries > 1,
    reason: !reveal
      ? null
      : correct
        ? `${formsLine(entry)}.`
        : participleFeedbackReason(entry, answer),
    hint: reveal ? null : participleGroupHint(entry.base),
    correctAnswer: reveal ? entry.participle : null,
    correctSentence: reveal ? entry.example : null,
    formBox: reveal ? perfectFormBox({ verb: entry.base, tense }) : null,
    sayItNote: reveal ? participleSayItNote(entry) : null,
  };
}

/**
 * Is this wrong weekly-grammar answer a participle slip for a list verb?
 * Used at Finish time to give the mistake its per-verb Review card instead
 * of a one-off sentence card. The corrected sentence identifies the verb
 * (its form box); the learner's answer must then use the base, the past
 * simple, a regularised form or "gotten" where the participle belongs. An
 * answer that already has the right participle is a different mistake and
 * keeps its ordinary card.
 */
export function participleMistakeEntry(answer, correctedSentence) {
  const formBox = inferPerfectFormBox(correctedSentence);
  if (!formBox || formBox.continuous) return null;
  const entry = participleFor(formBox.verb);
  if (!entry) return null;
  const text = Array.isArray(answer) ? answer.join(' ') : String(answer ?? '');
  if (participleErrorFeedback({ verb: entry.base, tense: formBox.tense, attempt: text })) return entry;
  const accepted = acceptedParticipleForms(entry);
  const words = answerWords(text);
  if (words.some((word) => accepted.includes(word))) return null;
  return participleErrorKind(entry, text) === 'other' ? null : entry;
}

/** The normalized_key a per-verb participle Review card carries. */
export function participleCardKey(base) {
  return `participle:${String(base ?? '').trim().toLowerCase()}`;
}

/** The verb base of a per-verb participle card, or null for any other card. */
export function participleCardBase(card) {
  const match = /^participle:([a-z]+)$/.exec(String(card?.normalized_key ?? '').trim());
  if (!match || !participleFor(match[1])) return null;
  return match[1];
}

/**
 * "Secure" means finished in Review: right on the first review and right
 * again at the one-more check a week later (finished_at), or marked Easy
 * after a right answer, which also finishes the card. Both are the app's
 * own "done for good" outcomes, so the dashboard count uses them as-is.
 */
export function isSecureParticipleCard(card) {
  return Boolean(participleCardBase(card) && (card?.finished_at || card?.mastered));
}

/** The distinct list verbs a learner has made secure, from their Review cards. */
export function secureParticipleVerbs(cards) {
  const secure = new Set();
  for (const card of cards ?? []) {
    if (isSecureParticipleCard(card)) secure.add(participleCardBase(card));
  }
  return secure;
}

/** The dashboard line: "Verb forms: X of 80 secure". */
export function participleSecurityLabel(cards) {
  return `Verb forms: ${secureParticipleVerbs(cards).size} of ${PAST_PARTICIPLES.length} secure`;
}
