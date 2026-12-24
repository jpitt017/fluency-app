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
 *
 * A session is five different verbs, five different sentences, one item per
 * verb. Which five depends on the learner's stored attempts (see
 * summariseParticipleAttempts): mistakes and unpractised verbs come first,
 * and a verb they got right in the last finished session is not asked again
 * next time while five other verbs remain. Without history the check is the
 * same fixed five for that week, so a signed-out visitor and the tests see a
 * stable page.
 */
import { startPosition } from './option-order.mjs';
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

/**
 * A check is answered in one sitting. Attempts closer together than this are
 * one session: while that session is still in progress it is left out of the
 * history, so a page refresh in the middle of a check rebuilds exactly the
 * same five cards instead of swapping the ones still to answer. Once the gap
 * is longer, the run counts as the last session and the answers given in it
 * decide what comes next.
 */
export const PARTICIPLE_SESSION_GAP_MS = 30 * 60 * 1000;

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
 * One learner-safe item. `position` is where a choose item shows the right
 * form, so that it does not always sit in the same place. A choose item needs
 * at least two different forms: an A–A–A verb (cut/cut/cut) would offer the
 * same word three times, so it becomes a gap fill instead.
 */
export function buildParticipleItem(entry, type, index = 0, position = index) {
  if (!entry) return null;
  const shapes = participleExampleShapes(entry);
  let cardType = PARTICIPLE_CARD_TYPES.includes(type) ? type : 'gap';
  let options;
  if (cardType === 'choose') {
    const distinct = participleChoiceOptions(entry);
    if (distinct.length < 2) {
      cardType = 'gap';
    } else {
      const right = distinct.find((form) => acceptedParticipleForms(entry).includes(form));
      const others = distinct.filter((form) => form !== right);
      const place = ((position % distinct.length) + distinct.length) % distinct.length;
      options = [...others.slice(0, place), right, ...others.slice(place)];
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

/**
 * The card type of each chosen verb, from the gap → choose → fix cycle. An
 * A–A–A verb (cut/cut/cut) has one distinct form, so it cannot be a choose
 * item: that slot becomes a gap and, while a later gap slot has a verb with
 * two forms, that one becomes the choose, so the session still shows all
 * three kinds of exercise.
 */
export function assignParticipleTypes(entries) {
  const types = (entries ?? []).map((_, index) => TYPE_CYCLE[index % TYPE_CYCLE.length]);
  const canChoose = (entries ?? []).map((entry) => participleChoiceOptions(entry).length >= 2);
  for (let index = 0; index < types.length; index += 1) {
    if (types[index] !== 'choose' || canChoose[index]) continue;
    const swap = types.findIndex((type, other) => other !== index && type === 'gap' && canChoose[other]);
    if (swap >= 0) types[swap] = 'choose';
    types[index] = 'gap';
  }
  return types;
}

/** Up to `limit` different verbs, one item each, in the order given. */
function sessionFromEntries(entries, limit) {
  const chosen = (entries ?? []).slice(0, limit);
  const types = assignParticipleTypes(chosen);
  // Each choose item moves the right form on by one place. The same verbs give
  // the same order, so a reload changes nothing.
  let position = startPosition(chosen.map((entry) => entry.base).join(' '));
  return chosen.map((entry, index) => buildParticipleItem(entry, types[index], index, types[index] === 'choose' ? position++ : 0));
}

function rotateByWeek(week, list) {
  if (!list.length) return list;
  const offset = (((Number(week) - 1) * PARTICIPLE_CHECK_LENGTH) % list.length + list.length) % list.length;
  return [...list.slice(offset), ...list.slice(0, offset)];
}

/**
 * The order a week's check draws from: that week's own verbs first (see
 * deriveWeekParticipleBases), then the rest of the shared list from the same
 * pattern groups first (an A–B–C week tops up with A–B–C verbs before any
 * other group), each part rotated by week so two weeks with the same groups
 * do not line up. Other groups are only a backstop for a week whose own
 * groups are too small to fill the check.
 */
export function participleCheckPool(week, weekBases) {
  const own = entriesForBases(weekBases);
  const ownBases = new Set(own.map((entry) => entry.base));
  const groups = new Set(own.map((entry) => entry.group));
  const rest = PAST_PARTICIPLES.filter((entry) => !ownBases.has(entry.base));
  return [
    ...own,
    ...rotateByWeek(week, rest.filter((entry) => groups.has(entry.group))),
    ...rotateByWeek(week, rest.filter((entry) => !groups.has(entry.group))),
  ];
}

/**
 * What the learner's stored attempts say for the next session: which verbs
 * they have practised, whose last answer was wrong, and which ones they got
 * right in the last finished session. Each attempt is
 * `{ base, correct, at }`, as written by the mark route.
 *
 * `now` decides whether the latest run of attempts is still the current
 * session: a run that started less than PARTICIPLE_SESSION_GAP_MS ago is
 * ignored, so rebuilding the page mid-check keeps the same items. Once the
 * gap is longer, that run becomes the last session and its right answers are
 * avoided next time.
 */
export function summariseParticipleAttempts(attempts = [], { now = Date.now() } = {}) {
  const rows = [];
  for (const attempt of attempts ?? []) {
    const base = String(attempt?.base ?? '').trim().toLowerCase();
    if (!base || !participleFor(base)) continue;
    const parsed = Date.parse(String(attempt?.at ?? ''));
    rows.push({ base, correct: Boolean(attempt?.correct), at: Number.isFinite(parsed) ? parsed : null });
  }
  rows.sort((left, right) => (left.at ?? 0) - (right.at ?? 0));
  // A row without a readable time never opens a new session: it stays with
  // its neighbour, as the rows arrive in the order they were written.
  let session = -1;
  let previous = null;
  for (const row of rows) {
    const newSession = previous === null
      || (row.at !== null && previous.at !== null && row.at - previous.at > PARTICIPLE_SESSION_GAP_MS);
    if (newSession) session += 1;
    row.session = session;
    previous = row;
  }
  const latest = rows[rows.length - 1];
  const currentSession = latest && latest.at !== null && Number.isFinite(now)
    && now - latest.at < PARTICIPLE_SESSION_GAP_MS
    ? latest.session
    : null;
  const finished = rows.filter((row) => row.session !== currentSession);
  const lastSession = finished.length ? finished[finished.length - 1].session : null;
  const practised = new Set();
  const lastAt = new Map();
  const lastOutcome = new Map();
  const lastSessionOutcome = new Map();
  for (const row of finished) {
    practised.add(row.base);
    lastAt.set(row.base, row.at);
    lastOutcome.set(row.base, row.correct);
    if (row.session === lastSession) lastSessionOutcome.set(row.base, row.correct);
  }
  return {
    practised,
    lastAt,
    lastWrong: new Set([...lastOutcome].filter(([, correct]) => !correct).map(([base]) => base)),
    lastSessionRight: new Set([...lastSessionOutcome].filter(([, correct]) => correct).map(([base]) => base)),
  };
}

/**
 * The order a session draws its verbs in: a verb whose last answer was wrong
 * first (it needs the practice), then one never practised, then one got
 * right in an older session, and only as a last resort one got right in the
 * last session — so five other verbs always come before a repeat of a right
 * answer. Ties keep the pool order, which is the week order.
 */
export function rankParticipleEntries(entries, summary) {
  const needsWork = [];
  const fresh = [];
  const older = [];
  const lastRight = [];
  for (const entry of entries ?? []) {
    if (!entry) continue;
    if (!summary?.practised?.has(entry.base)) fresh.push(entry);
    else if (summary.lastSessionRight?.has(entry.base)) lastRight.push(entry);
    else if (summary.lastWrong?.has(entry.base)) needsWork.push(entry);
    else older.push(entry);
  }
  // A right answer from long ago is the least bad repeat, so it comes back
  // before a recent one if the check ever has to reach into that tier.
  lastRight.sort((left, right) => (summary?.lastAt?.get(left.base) ?? 0) - (summary?.lastAt?.get(right.base) ?? 0));
  return [...needsWork, ...fresh, ...older, ...lastRight];
}

/**
 * The participle rows of week_grammar_attempts as history attempts, in the
 * order given (summariseParticipleAttempts sorts them by time). The mark
 * route stores one row per check with the item id
 * `pp-<verb>-<g|c|f>`, so the verb is read back from that id; every other
 * grammar attempt is ignored. A row that does not round-trip is skipped
 * rather than guessed at.
 */
export function participleAttemptsFromRows(rows) {
  const attempts = [];
  for (const row of rows ?? []) {
    const match = /^pp-([a-z]+)-[gcf]$/.exec(String(row?.item_id ?? '').trim());
    if (!match || !participleFor(match[1])) continue;
    attempts.push({ base: match[1], correct: Boolean(row.correct), at: String(row.created_at ?? '') });
  }
  return attempts;
}

/**
 * The five-item grammar check for one week: five different verbs, five
 * different sentences, a mix of gap fill, choose and fix it. This week's
 * verbs come first, then others from the same groups; the pool is ranked
 * against the learner's stored attempts so the next session prefers verbs
 * they have not practised or got wrong and never repeats one they got right
 * in the last session while other verbs remain. With no history the check is
 * the same fixed five for that week.
 */
export function participleCheckItems(week, weekBases, history = [], options = {}) {
  const pool = participleCheckPool(week, weekBases);
  const ranked = rankParticipleEntries(pool, summariseParticipleAttempts(history, options));
  return sessionFromEntries(ranked, PARTICIPLE_CHECK_LENGTH);
}

/**
 * One Labs round: up to ten verbs from a group ("ALL" for every group), ranked
 * the same way, so a learner's next round leads with the verbs they have not
 * practised or got wrong.
 */
export function labsParticipleItems(group = 'ALL', offset = 0, history = [], options = {}) {
  const pool = group === 'ALL'
    ? [...PAST_PARTICIPLES]
    : PAST_PARTICIPLES.filter((entry) => entry.group === group);
  if (!pool.length) return [];
  const start = ((Number(offset) || 0) % pool.length + pool.length) % pool.length;
  const rotated = [...pool.slice(start), ...pool.slice(0, start)];
  const ranked = rankParticipleEntries(rotated, summariseParticipleAttempts(history, options));
  return sessionFromEntries(ranked, LABS_PARTICIPLE_ROUND_LENGTH);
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

/** A verb counts as known well once its next review is at least a week away. */
export const KNOWN_WELL_DAYS = 7;

/**
 * True when the learner knows this verb well: FSRS now leaves a week or more
 * before the next review. A card finished under the old rules counts too.
 */
export function isSecureParticipleCard(card) {
  return Boolean(participleCardBase(card) && (card?.finished_at || card?.mastered || Number(card?.interval_days) >= KNOWN_WELL_DAYS));
}

/** The distinct list verbs a learner has made secure, from their Review cards. */
export function secureParticipleVerbs(cards) {
  const secure = new Set();
  for (const card of cards ?? []) {
    if (isSecureParticipleCard(card)) secure.add(participleCardBase(card));
  }
  return secure;
}

/** The dashboard line: "Verb forms you know well: X of 80". */
export function participleSecurityLabel(cards) {
  return `Verb forms you know well: ${secureParticipleVerbs(cards).size} of ${PAST_PARTICIPLES.length}`;
}
