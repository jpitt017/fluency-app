/**
 * Task 49 (7.14, 7.14c): build a "Fix the sentence" Review card that tests
 * exactly one mistake, from a learner sentence that may contain several.
 *
 * - Every other mistake reported in the same sentence is corrected first, so
 *   the card's sentence keeps only the target mistake, and the "Correct
 *   answer" is the whole sentence with nothing left to fix.
 * - Slips (a repeated word, a missing space, an obvious typo) are not cards:
 *   there is nothing to learn. A slip inside a bigger correction is fixed on
 *   both sides, so the real point still becomes its own card.
 * - British English, a capital letter and a full stop on the answer; a
 *   broken answer ("when you go to the. Shop") is not made into a card.
 *
 * Pure functions: no model call. A rejected card stays in the feedback only.
 */
import { toBritishEnglish } from './british-english.mjs';
import { isCommonB1B2Word } from './level-guard.mjs';

/**
 * Card-only British vocabulary: American words a Spanish learner meets in US
 * media. Each swap keeps the grammar of the sentence: singular for singular,
 * plural for plural, mass for mass, and "a"/"an" is corrected before the new
 * word. Where a swap would not be safe (a compound such as "movie theatre",
 * singular or counted "candy"), the learner's word is left alone.
 */
const BRITISH_WORDS = new Map(Object.entries({
  movie: 'film', movies: 'films', apartment: 'flat', apartments: 'flats',
  vacation: 'holiday', vacations: 'holidays',
  cellphone: 'mobile phone', cellphones: 'mobile phones', 'cell phone': 'mobile phone', 'cell phones': 'mobile phones',
  candy: 'sweets', candies: 'sweets', soccer: 'football',
  truck: 'lorry', trucks: 'lorries', elevator: 'lift', elevators: 'lifts',
  sidewalk: 'pavement', sidewalks: 'pavements', garbage: 'rubbish', trash: 'rubbish',
  'trash can': 'bin', 'trash cans': 'bins', 'garbage can': 'bin', 'garbage cans': 'bins',
  'parking lot': 'car park', 'parking lots': 'car parks', 'zip code': 'postcode', 'zip codes': 'postcodes',
  'gas station': 'petrol station', 'gas stations': 'petrol stations', 'french fries': 'chips',
  faucet: 'tap', faucets: 'taps', closet: 'wardrobe', closets: 'wardrobes',
  math: 'maths', freeway: 'motorway', freeways: 'motorways',
  drugstore: "chemist's", drugstores: 'chemists',
}));

const COUNTING_WORDS = new Set(['a', 'an', 'one', 'this', 'that', 'each', 'every', 'much', 'little', 'another']);
const SINGULAR_VERBS = new Set(['is', 'was', 'has', 'does', "isn't", "wasn't", "hasn't", "doesn't", 'tastes', 'costs', 'looks', 'smells', 'makes', 'contains']);

/** Contexts where the learner's word stays: the swap would break the phrase or the grammar. */
const UNSAFE = {
  movie: ({ next }) => /^theat(re|er)s?$/.test(next),
  movies: ({ next }) => /^theat(re|er)s?$/.test(next),
  apartment: ({ next }) => /^(building|buildings|complex|complexes|block|blocks)$/.test(next),
  apartments: ({ next }) => /^(building|buildings|complex|complexes|block|blocks)$/.test(next),
  // "candy" is uncountable in American English, "sweets" is plural: "candy
  // is", "a candy", "a piece of candy" and "much candy" cannot take "sweets".
  candy: ({ prev, prev2, next }) => COUNTING_WORDS.has(prev) || SINGULAR_VERBS.has(next)
    || (prev === 'of' && /^(piece|bit)$/.test(prev2))
    || /^(bar|bars|store|stores|shop|shops|cane|canes|floss|apple|apples)$/.test(next),
  elevator: ({ next }) => next === 'pitch',
  trash: ({ prev, next }) => prev === 'to' || /^(truck|trucks|man|men|talk)$/.test(next),
  garbage: ({ next }) => /^(truck|trucks|man|men|disposal)$/.test(next),
  closet: ({ prev, prev2 }) => prev === 'the' && prev2 === 'of',
};

const SWAP_PATTERN = new RegExp(
  `\\b(${[...BRITISH_WORDS.keys()].sort((a, b) => b.length - a.length).map((key) => key.replace(/ /g, '\\s+')).join('|')})\\b`,
  'gi',
);
const BRITISH_OUTPUTS = [...new Set(BRITISH_WORDS.values())];

/** "a" or "an" by the sound of the next word (enough for card vocabulary). */
export function articleFor(word) {
  const w = String(word ?? '').toLowerCase();
  if (/^(hour|honest|honour|honor|heir)/.test(w)) return 'an';
  if (/^(uni|use|usu|uti|eu|one|once|ewe)/.test(w)) return 'a';
  return /^[aeiou]/.test(w) ? 'an' : 'a';
}

const neighbour = (text, from, direction) => {
  const slice = direction < 0 ? text.slice(0, from) : text.slice(from);
  const list = slice.split(/[^A-Za-z']+/).filter(Boolean).map((w) => w.toLowerCase());
  return direction < 0 ? [list.at(-1) ?? '', list.at(-2) ?? ''] : [list[0] ?? ''];
};

// "the movies" as a place or an outing is "the cinema" in British English:
// "go to / went to / at the movies". Other uses become "films" below.
const CINEMA_PATTERN = /\b((?:go|goes|going|went|gone|been|go out)\s+to|at)(\s+)the(\s+)movies\b/gi;

function britishWords(text) {
  const source = String(text ?? '').replace(CINEMA_PATTERN, (_, verb, s1, s2) => `${verb}${s1}the${s2}cinema`);
  let out = '';
  let last = 0;
  for (const match of source.matchAll(SWAP_PATTERN)) {
    const word = match[0];
    const key = word.toLowerCase().replace(/\s+/g, ' ');
    const swap = BRITISH_WORDS.get(key);
    const [prev, prev2] = neighbour(source, match.index, -1);
    const [next] = neighbour(source, match.index + word.length, 1);
    out += source.slice(last, match.index);
    last = match.index + word.length;
    if (!swap || UNSAFE[key]?.({ prev, prev2, next })) {
      out += word;
      continue;
    }
    // Fix "a"/"an" straight before the new word: "an apartment" → "a flat".
    out = out.replace(/\b(a|an)(\s+)$/i, (_, article, space) => {
      const fixed = articleFor(swap);
      return (article[0] === 'A' ? fixed[0].toUpperCase() + fixed.slice(1) : fixed) + space;
    });
    out += word[0] === word[0].toUpperCase() ? swap[0].toUpperCase() + swap.slice(1) : swap;
  }
  return out + source.slice(last);
}

const AUXILIARIES = new Set(['do', 'does', 'did', 'is', 'are', 'am', 'was', 'were', 'have', 'has', 'had', 'can', 'could',
  'will', 'would', 'should', 'shall', 'may', 'might', 'must', "don't", "doesn't", "didn't", "isn't", "aren't", "wasn't",
  "weren't", "haven't", "hasn't", "can't", "couldn't", "won't", "wouldn't", "shouldn't"]);
const SUBJECTS = new Set(['i', 'you', 'he', 'she', 'it', 'we', 'they', 'there']);
const DETERMINERS = new Set(['the', 'this', 'that', 'these', 'those', 'your', 'my', 'his', 'her', 'our', 'their', 'its', 'any', 'anyone', 'anybody', 'everyone']);
const WH_WORDS = new Set(['what', 'where', 'when', 'why', 'who', 'whom', 'whose', 'which', 'how']);
// Verbs that also start imperatives ("Do your homework", "Have a nice day")
// count as a question only before a subject pronoun.
const IMPERATIVE_AUX = new Set(['do', "don't", 'have', 'has', 'had']);

/**
 * True when the sentence is a question, with or without its question mark:
 * "Do you like living here", "Where do you live", "How often do you go".
 * "When I was young…" and "Do your homework" are statements.
 */
export function looksLikeQuestion(text) {
  const s = String(text ?? '').trim();
  if (/\?["'’”)]*$/.test(s)) return true;
  const [w0 = '', w1 = '', w2 = ''] = s.split(/\s+/).map((w) => w.toLowerCase().replace(/[’‘]/g, "'").replace(/^[^a-z']+|[^a-z']+$/g, ''));
  if (AUXILIARIES.has(w0)) {
    return SUBJECTS.has(w1) || (!IMPERATIVE_AUX.has(w0) && DETERMINERS.has(w1));
  }
  if (WH_WORDS.has(w0)) {
    if (AUXILIARIES.has(w1)) return true;
    // "How often do…", "What time is…", "Which bus did…"
    return AUXILIARIES.has(w2) && !SUBJECTS.has(w1) && !['a', 'an'].includes(w1);
  }
  return false;
}

/** Spelling and vocabulary in British English. */
export function britishSentence(text) {
  return britishWords(toBritishEnglish(String(text ?? '')));
}

const bare = (word) => String(word ?? '').toLowerCase().replace(/[’‘]/g, "'").replace(/^[^a-z0-9']+|[^a-z0-9']+$/g, '');
const words = (text) => String(text ?? '').trim().split(/\s+/).filter(Boolean);

/** Optimal string alignment distance (adjacent swaps count as one edit). */
function editDistance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...new Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j += 1) d[0][j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

/** An obvious typo: one non-word close to a common word ("freind" → "friend").
 *  A real word ("their" → "there", "live" → "lives") is a learning point. */
function isTypo(before, after) {
  const a = bare(before);
  const b = bare(after);
  if (!a || !b || a === b || a.length < 4 || !/^[a-z]+$/.test(a) || !/^[a-z]+$/.test(b)) return false;
  if (a.startsWith(b) || b.startsWith(a)) return false;
  if (isCommonB1B2Word(a)) return false;
  return isCommonB1B2Word(b) && editDistance(a, b) <= 2;
}

/** Word-level LCS diff of two word lists, grouped into change hunks. */
function hunks(aWords, bWords) {
  const a = aWords.map(bare);
  const b = bWords.map(bare);
  const dp = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      dp[i][j] = a[i] && a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const out = [];
  let current = null;
  let i = 0;
  let j = 0;
  const flush = () => { if (current) out.push(current); current = null; };
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] && a[i] === b[j]) {
      flush();
      i += 1;
      j += 1;
    } else if (j >= b.length || (i < a.length && dp[i + 1][j] >= dp[i][j + 1])) {
      current ??= { aStart: i, aEnd: i, bStart: j, bEnd: j };
      i += 1;
      current.aEnd = i;
    } else {
      current ??= { aStart: i, aEnd: i, bStart: j, bEnd: j };
      j += 1;
      current.bEnd = j;
    }
  }
  flush();
  return out;
}

/** Why one change hunk is a slip, or null when it is a real mistake. */
function hunkSlip(aWords, bWords, hunk) {
  const removed = aWords.slice(hunk.aStart, hunk.aEnd);
  const added = bWords.slice(hunk.bStart, hunk.bEnd);
  if (!added.length && removed.length) {
    const before = bare(aWords[hunk.aStart - 1]);
    const after = bare(aWords[hunk.aEnd]);
    if (removed.every((word) => bare(word) === before || bare(word) === after)) return 'repeated-word';
  }
  if (removed.length && added.length && removed.map(bare).join('') === added.map(bare).join('')) return 'spacing';
  if (removed.length === 1 && added.length === 1 && isTypo(removed[0], added[0])) return 'typo';
  return null;
}

/** "repeated-word", "spacing" or "typo" when the whole correction is a slip. */
export function slipKind(original, corrected) {
  const a = words(original);
  const b = words(corrected);
  const changes = hunks(a, b);
  if (!changes.length) return null;
  const kinds = changes.map((hunk) => hunkSlip(a, b, hunk));
  return kinds.every(Boolean) ? kinds[0] : null;
}

/** Apply the slip hunks of (a → b) to a, keeping the real mistakes. */
function withoutSlips(prompt, corrected) {
  const a = words(prompt);
  const b = words(corrected);
  const changes = hunks(a, b);
  const real = changes.filter((hunk) => !hunkSlip(a, b, hunk));
  if (!real.length) return null;
  const out = [];
  let i = 0;
  for (const hunk of changes) {
    out.push(...a.slice(i, hunk.aStart));
    out.push(...(hunkSlip(a, b, hunk) ? b.slice(hunk.bStart, hunk.bEnd) : a.slice(hunk.aStart, hunk.aEnd)));
    i = hunk.aEnd;
  }
  out.push(...a.slice(i));
  return out.join(' ');
}

const indexOfWhole = (text, needle) => {
  if (!needle) return -1;
  const lower = text.toLowerCase();
  const target = needle.toLowerCase();
  let at = lower.indexOf(target);
  while (at >= 0) {
    const left = at === 0 || !/[a-z0-9']/i.test(text[at - 1]);
    const right = at + target.length >= text.length || !/[a-z0-9']/i.test(text[at + target.length]);
    if (left && right) return at;
    at = lower.indexOf(target, at + 1);
  }
  return -1;
};

function finishSentence(text, question = false) {
  let out = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!out) return out;
  out = out[0].toUpperCase() + out.slice(1);
  // A question ends with a question mark, never a full stop (Task 49 review).
  if (question) return /\?["'’”)]*$/.test(out) ? out : `${out.replace(/[.!]+(["'’”)]*)$/, '$1')}?`;
  if (!/[.!?]["'’”)]*$/.test(out)) out = `${out}.`;
  return out;
}

/** The answer must read as one well-formed sentence. Returns a reason or null. */
export function cardSentenceProblem(text) {
  const s = String(text ?? '').trim();
  if (!s) return 'empty';
  if (!/^["'‘“]?[A-Z0-9]/.test(s) || !/[.!?]["'’”)]*$/.test(s)) return 'not-a-sentence';
  if (/\b(\w{2,})\s+\1\b/i.test(s.replace(/\b(that that|had had)\b/gi, ''))) return 'doubled-word';
  if (/\b(?:the|a|an|to|of|and|my|your|in|on|at|for|with)[.!?]\s/i.test(s)) return 'broken-sentence';
  if (/[.!?]\s+[a-z]/.test(s)) return 'broken-sentence';
  if (looksLikeQuestion(s) && !/\?["'’”)]*$/.test(s)) return 'question-without-question-mark';
  // A wrong article before a British swap: "an flat", "a elevator" never ships.
  for (const word of BRITISH_OUTPUTS) {
    const pattern = new RegExp(`\\b(a|an)\\s+${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi');
    for (const match of s.matchAll(pattern)) {
      if (match[1].toLowerCase() !== articleFor(word)) return 'wrong-article';
    }
  }
  return null;
}

/**
 * @param {{ sentence: string, target: { original: string, corrected: string }, others?: { original: string, corrected: string }[] }} input
 * @returns {{ ok: true, promptSentence: string, correctedSentence: string } | { ok: false, reason: string }}
 */
export function buildSingleErrorCard({ sentence, target, others = [] }) {
  const source = String(sentence ?? '').replace(/\s+/g, ' ').trim();
  const original = String(target?.original ?? '').trim();
  const corrected = String(target?.corrected ?? '').trim();
  if (!source || !original || !corrected) return { ok: false, reason: 'missing' };
  if (slipKind(original, corrected)) return { ok: false, reason: 'slip' };
  // The learner's sentence decides the end mark: a question keeps its "?".
  const question = looksLikeQuestion(source);
  const at = indexOfWhole(source, original);
  if (at < 0) return { ok: false, reason: 'not_found' };

  // Correct every other reported mistake in the same sentence, right to left,
  // skipping any that overlaps the target span.
  const edits = [];
  for (const other of others) {
    const from = String(other?.original ?? '').trim();
    const to = String(other?.corrected ?? '').trim();
    if (!from || !to || (from === original && to === corrected)) continue;
    const start = indexOfWhole(source, from);
    if (start < 0) continue;
    const end = start + from.length;
    if (start < at + original.length && at < end) continue;
    if (edits.some((edit) => start < edit.end && edit.start < end)) continue;
    // A correction that would itself break the sentence is not applied.
    if (cardSentenceProblem(finishSentence(source.slice(0, start) + to + source.slice(end), question))) continue;
    edits.push({ start, end, to });
  }
  let cleaned = source;
  let targetAt = at;
  for (const edit of edits.sort((x, y) => y.start - x.start)) {
    cleaned = cleaned.slice(0, edit.start) + edit.to + cleaned.slice(edit.end);
    if (edit.start < at) targetAt += edit.to.length - (edit.end - edit.start);
  }

  const fixed = cleaned.slice(0, targetAt) + corrected + cleaned.slice(targetAt + original.length);
  // "Where you do live" only reads as a question once corrected.
  const asked = question || looksLikeQuestion(fixed);
  // British English on both sides, unless that would remove the target
  // mistake itself (the card is then about the American word).
  const britishPrompt = britishSentence(cleaned);
  const answer = finishSentence(britishSentence(fixed), asked);
  let prompt = finishSentence(bare(britishPrompt) === bare(answer) ? cleaned : britishPrompt, asked);
  if (prompt.replace(/\W+/g, ' ').trim().toLowerCase() === answer.replace(/\W+/g, ' ').trim().toLowerCase()) {
    return { ok: false, reason: 'no_change' };
  }
  // A slip inside the target correction is fixed on both sides.
  const real = withoutSlips(prompt, answer);
  if (!real) return { ok: false, reason: 'slip' };
  prompt = finishSentence(real, asked);
  const problem = cardSentenceProblem(answer);
  if (problem) return { ok: false, reason: `answer_${problem}` };
  return { ok: true, promptSentence: prompt, correctedSentence: answer };
}
