/**
 * Task 48b: the app does not guess at unclear words.
 *
 * A speaking transcript is a machine's guess at what it heard. When a
 * correction only swaps a word for one that sounds like it ("berry" → "very",
 * "know" → "now", "leave" → "live"), nobody knows which one the learner said,
 * so it is never an error, a card or a sound tip. The learner's word stays.
 *
 * A wrong word that sounds different ("I made a photo" → "I took a photo") and
 * a wrong form ("this people" → "these people") are still learner errors.
 *
 * Pure functions, no dictionary: the speaking panel loads this in the browser.
 */
import { ingForm, participleFor, pastForms, regularPastForm, verbForPast } from '../curriculum/past-participles.mjs';

/** Real words that a transcript, or a Spanish speaker's sounds, can mix up.
 * Word forms (live/life, this/these, man/men, was/were) are left out: there a
 * correction is about grammar. */
const SOUND_ALIKE = `know now no|live leave|want won't wont|then than|there their they're|its it's|your you're|to too two|were where we're
  weather whether|quite quiet|loose lose|walk work|word world|whose who's|of have|wear where|hear here|by buy bye|new knew|hour our|right write
  sea see|meet meat|week weak|piece peace|price prize|think thing sink|three tree free|fit feet|sit seat|hit heat|fill feel|fell felt|pull pool|full fool
  bad bed|had head|cap cup|cat cut|sun son|kitchen chicken|thirteen thirty|fourteen forty|fifteen fifty|sixteen sixty|seventeen seventy|eighteen eighty|nineteen ninety
  year ear|wine vine|cold code|coat cot|close clothes|hungry angry|low law|found fund|country county|crowd cloud|glass grass|light right|flesh fresh|play pray
  wait weight|which witch|through threw|past passed|aloud allowed|fair fare|plain plane|road rode|sale sail|tail tale|steal steel|whole hole|one won|wonder wander
  mouth month|lunch launch|snake snack|soup soap|cheap chip ship sheep jeep|for four|bought brought|can can't cannot|hope hop|bear bare beer|bar bare|pain pen|paper pepper`
  .split(/[|\n]/).map((group) => group.trim().split(/\s+/)).filter((group) => group.length > 1);

const ALIKE = new Map();
for (const group of SOUND_ALIKE) for (const word of group) ALIKE.set(word, new Set([...(ALIKE.get(word) ?? []), ...group]));

const plain = (value) => String(value ?? '').toLowerCase().replace(/[’‘]/g, "'");
/** Same sound, other spelling: only the machine chose the letters, so the
 * improved answer may still write them correctly. */
const HOMOPHONES = `then than|there their they're|its it's|your you're|to too two|weather whether|whose who's|of have|hear here|by buy bye|new knew|hour our|right write|sea see|
  meet meat|week weak|piece peace|sun son|road rode|sale sail|tail tale|steal steel|whole hole|one won|which witch|through threw|past passed|aloud allowed|fair fare|plain plane|wait weight|four for`
  .split('|').map((group) => new Set(group.trim().split(/\s+/)));
const homophones = (a, b) => HOMOPHONES.some((group) => group.has(a) && group.has(b));

/** One spelling for sounds that a Spanish accent, or the machine, runs together. */
const respelled = (word) => word.replace(/'/g, '').replace(/^e(?=s[bcdfgklmnpqtvwz])/, '').replace(/v/g, 'b').replace(/ph/g, 'f').replace(/z/g, 's').replace(/([^aeiou])\1+/g, '$1');

/** True when the two words sound alike and are different words. */
export function soundsLike(said, other) {
  const a = plain(said), b = plain(other);
  if (!a || !b || a === b) return false;
  // "meet" → "met" is a tense, not a sound.
  const base = (word) => verbForPast(word)?.base ?? word;
  if (base(a) === base(b)) return false;
  if (ALIKE.get(a)?.has(b)) return true;
  if (a.length > 3 && b.length > 3 && a.endsWith('s') && b.endsWith('s') && ALIKE.get(a.slice(0, -1))?.has(b.slice(0, -1))) return true;
  return a.length > 2 && b.length > 2 && respelled(a) === respelled(b);
}

/** "I leave in Madrid" → "I've lived in Madrid": the swap hides in a new tense. */
const swapsVerb = (said, other) => {
  const base = verbForPast(other)?.base ?? (/^[a-z]{2,}ed$/.test(other) ? [other.slice(0, -1), other.slice(0, -2)].find((word) => ALIKE.has(word)) : undefined);
  return Boolean(base) && base !== said && ALIKE.get(said)?.has(base) === true;
};

/** Verbs that a learner may put after an unclear "know". */
const AFTER_KNOW = /^(?:have|has|had|am|is|are|live|work|feel|own|use|go|play|speak|enjoy|prefer|need|understand|want|like|love|think|study|make|do|get|see|take|cook|travel)$/;

/** Words that start a new statement, or a negative, when added after "know". */
const NEW_CLAUSE = /^(?:i|we|you|they|i'\w+|we'\w+|you'\w+|they'\w+|not|no|now|don't|doesn't)$/;

function tokensOf(text) {
  return [...String(text ?? '').matchAll(/[\p{L}\p{N}]+(?:['’‘][\p{L}]+)*/gu)].map((match) => ({ word: match[0], key: plain(match[0]), at: match.index, end: match.index + match[0].length }));
}

/** Word-by-word pairs of kept words, and the stretches between them. */
function aligned(a, b) {
  const n = a.length, m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i -= 1) for (let j = m - 1; j >= 0; j -= 1) dp[i][j] = a[i].key === b[j].key ? 1 + dp[i + 1][j + 1] : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out = [];
  let i = 0, j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i].key === b[j].key) { out.push({ kept: true, from: i, a: [a[i]], b: [b[j]] }); i += 1; j += 1; continue; }
    const from = i, to = j;
    while ((i < n || j < m) && !(i < n && j < m && a[i].key === b[j].key)) {
      if (j < m && (i === n || dp[i][j + 1] > dp[i + 1][j])) j += 1; else if (i < n) i += 1; else j += 1;
    }
    out.push({ kept: false, from, a: a.slice(from, i), b: b.slice(to, j) });
  }
  return out;
}

/**
 * A speaking correction with every guess taken back: the learner's unclear
 * words return, and the other changes in the same proposal stay.
 *
 * @param {string} original the learner's words
 * @param {string} corrected the proposed words
 * @param {readonly string[]} [unclear] other words the transcript misheard
 * @param {{ preceding?: string, following?: string, wholeAnswer?: boolean }} [options] the
 *   text around the original; `wholeAnswer` for a rewrite of the full answer, where only a
 *   plain one-for-one swap is taken back
 * @returns {{ text: string, words: string[] }} the safe text, and the words kept
 */
export function withUnclearWordsKept(original, corrected, unclear = [], { preceding = '', following = '', wholeAnswer = false } = {}) {
  const source = String(original ?? ''), target = String(corrected ?? '');
  const a = tokensOf(source), b = tokensOf(target);
  if (!a.length || !b.length || a.length > 600 || b.length > 700) return { text: target, words: [] };
  // A whole sentence offered for a short quote cannot be lined up safely; the
  // small edits taken from it are checked again one by one.
  if (!wholeAnswer && b.length > a.length * 2 + 4) return { text: target, words: [] };
  const known = new Set(unclear.map(plain));
  const parts = aligned(a, b);
  const words = new Set();
  // "I know have work": whatever replaces "know" there is a guess, and so is a
  // change to the words right after it.
  const lostKnow = parts.filter((part) => !part.kept).flatMap((part) => part.a.filter((token) => token.key === 'know').map(() => part))
    .find((part) => {
      const at = part.from + part.a.findIndex((token) => token.key === 'know');
      return AFTER_KNOW.test(a[at + 1]?.key ?? tokensOf(following)[0]?.key ?? '');
    });
  const knowAt = lostKnow ? lostKnow.from + lostKnow.a.findIndex((token) => token.key === 'know') : -1;
  const out = [];
  const push = (tokens, text) => tokens.forEach((token) => out.push({ token, text }));
  let changed = false;
  for (const part of parts) {
    if (part.kept) { push(part.b, target); continue; }
    const revert = () => { push(part.a, source); changed = true; };
    if (lostKnow && (part === lostKnow || part.from > knowAt && part.from <= knowAt + 2)) { words.add('know'); revert(); continue; }
    // "I know have work" → "I know I have work" chooses a meaning too. "I know
    // how to speak" and "I know it is difficult" only add a missing word.
    if (!part.a.length && part.b.some((token) => NEW_CLAUSE.test(token.key))
      && (part.from ? a[part.from - 1].key : tokensOf(preceding).at(-1)?.key) === 'know'
      && AFTER_KNOW.test(a[part.from]?.key ?? tokensOf(following)[0]?.key ?? '')) { words.add('know'); revert(); continue; }
    if (wholeAnswer && part.a.length !== part.b.length) { push(part.b, target); continue; }
    const next = part.b.map((token) => ({ token, text: target }));
    const free = new Set(next.keys());
    let gone = false;
    part.a.forEach((token, index) => {
      const pair = [...free].find((at) => soundsLike(token.key, next[at].token.key) && !(wholeAnswer && (at !== index || homophones(token.key, next[at].token.key))))
        ?? (known.has(token.key) && part.a.length === part.b.length ? index : -1);
      if (pair >= 0) { next[pair] = { token, text: source }; free.delete(pair); words.add(token.key); changed = true; }
      else if (known.has(token.key) || part.b.some((other) => swapsVerb(token.key, other.key))) { gone = true; words.add(token.key); }
    });
    if (gone) { revert(); continue; }
    out.push(...next);
  }
  if (!changed) return { text: target, words: [] };
  // Put the words back together with the spaces and marks of the text they
  // came from.
  let text = target.slice(0, b[0].at);
  out.forEach(({ token, text: from }, index) => {
    if (index) {
      const list = from === source ? a : b;
      const at = list.indexOf(token);
      text += at > 0 ? from.slice(list[at - 1].end, token.at) : ' ';
    }
    text += token.word;
  });
  return { text: text + target.slice(b.at(-1).end), words: [...words] };
}

/* ------------------------------------------------------------------------ */
/* Fixes that give the learner's words a new meaning (speaking and writing)  */
/* ------------------------------------------------------------------------ */

const LITTLE_WORDS = new Set(`a an the and but or so of to in on at for with from by about as than that this these those it there
  i you he she we they me him her us them my your his its our their is am are was were be been being i'm it's you're we're they're he's she's that's not very also too`.split(/\s+/));
const HELPERS = /^(?:am|is|are|was|were|be|been|have|has|had|do|does|did|will|would|can|could|should|must|may|might|shall|isn't|aren't|wasn't|weren't|haven't|hasn't|hadn't|don't|doesn't|didn't|won't|wouldn't|can't|couldn't|shouldn't|mustn't|cannot|[a-z]+'(?:m|re|ve|ll|d)|(?:it|he|she|that|there|what)'s)$/;
const COMMON_VERBS = /^(?:matter|need|want|like|love|work|help|live|think|know|use|play|keep|look|seem|mean|depend|protect|include|require|improve|provide|happen|believe|agree|enjoy|prefer|start|stop|open|close|cost|stay|visit|cook|clean|wash|talk|walk|travel|study|call|ask|show|change|learn|move|save|share|allow|become|remain|apply|exist|count|come|go|make|get|take|give|find|feel|see|say|tell|wear|eat|buy|pay|leave|bring|follow|avoid|reduce|cause|affect|create|offer|support|prevent)s?$/;
const isVerb = (word) => HELPERS.test(word) || COMMON_VERBS.test(word) || Boolean(verbForPast(word)) || Boolean(participleFor(word)) || /[a-z]{2,}ed$/.test(word);
const gainedWords = (before, after) => {
  const left = tokensOf(before).map((token) => token.key);
  return tokensOf(after).map((token) => token.key).filter((word) => { const at = left.indexOf(word); if (at < 0) return true; left.splice(at, 1); return false; });
};

/**
 * A fragment made into a sentence that says something new: "safety and hygiene.
 * If you wear protective clothing." → "safety and hygiene matter if you wear…".
 * A missing "be" ("My job very interesting") is a real error and still allowed.
 */
export function completesFragment(before, after, context = '') {
  const gained = gainedWords(before, after);
  if (!gained.length) return false;
  // A whole sentence offered for a short quote is cut into small edits first.
  if (tokensOf(after).length > tokensOf(before).length * 2 + 4) return false;
  const lost = gainedWords(after, before);
  const newVerb = gained.filter((word) => isVerb(word) && !lost.some((other) => word.slice(0, 3) === other.slice(0, 3)
    || HELPERS.test(word) && HELPERS.test(other) || verbForPast(word)?.base === other || verbForPast(other)?.base === word));
  // An "if" and a verb that the learner did not say.
  if (gained.includes('if') && newVerb.length) return true;
  // Two sentences joined by a verb from nowhere.
  const breaks = (value) => (String(value).match(/[.!?]+\s+(?=\S)/g) ?? []).length;
  if (breaks(before) > breaks(after) && newVerb.some((word) => !HELPERS.test(word))) return true;
  // A verb or idea added to a sentence that has no verb and no person in it.
  const source = String(context || before);
  const at = source.toLowerCase().indexOf(String(before).toLowerCase());
  if (at < 0) return false;
  const start = Math.max(-1, ...['.', '!', '?', '\n'].map((mark) => source.lastIndexOf(mark, Math.max(0, at - 1)))) + 1;
  const rest = source.slice(at + String(before).length).search(/[.!?\n]/);
  const sentence = tokensOf(source.slice(start, rest < 0 ? undefined : at + String(before).length + rest)).map((token) => token.key);
  if (sentence.some((word) => isVerb(word) || /ing$/.test(word) || /^(?:i|you|he|she|it|we|they)$/.test(word))) return false;
  return !lost.length && newVerb.some((word) => !LITTLE_WORDS.has(word) || gained.some((other) => !LITTLE_WORDS.has(other)));
}

/** What proves a habit in the past: a repeated time and a past frame. */
const REPEATED = /\b(?:every|each|most|always|usually|often|normally|generally|on (?:mon|tues|wednes|thurs|fri|satur|sun)days|at (?:the )?weekends?|in the (?:mornings|evenings))\b/i;
const PAST_FRAME = /\b(?:used to|before|when i was|when we were|in those days|back then|at that time|as a child|(?:last|that) (?:year|month|summer|winter)|in (?:19|20)\d\d)\b/i;

/**
 * "I went to stay at home most evenings" → "I stayed at home…": the learner
 * said that they went. "I used to stay" is allowed only when the text proves
 * that it was a habit.
 */
export function losesWentTo(before, after, context = '') {
  const source = String(context || before);
  const at = source.toLowerCase().indexOf(String(before).toLowerCase());
  const following = at < 0 ? '' : source.slice(at + String(before).length);
  const verb = /\bwent\s+to\s+([a-z]+)\b/i.exec(plain(before))?.[1] ?? (/\bwent(?:\s+to)?\s*$/i.test(plain(before)) ? /^\s+(?:to\s+)?([a-z]+)/i.exec(plain(following))?.[1] : undefined);
  if (!verb || /\bw(?:ent|as going|ere going)\b|\bgone?\b|\bgo\b/.test(plain(after))) return false;
  const entry = participleFor(verb);
  if (!entry && !COMMON_VERBS.test(verb)) return false;
  const right = plain(after);
  const forms = [verb, ingForm(verb), regularPastForm(verb), ...(entry ? pastForms(entry) : [])];
  if (!forms.some((form) => new RegExp(`\\b${form}\\b`).test(right)) && !/\b(?:used to|would)\s*$/.test(right)) return false;
  if (/\b(?:used to|would)\b/.test(right)) return !(REPEATED.test(source) && PAST_FRAME.test(source));
  return true;
}
