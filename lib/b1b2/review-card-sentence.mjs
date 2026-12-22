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

/** Card-only British vocabulary: whole words a Spanish learner meets in US media. */
const BRITISH_WORDS = new Map(Object.entries({
  movie: 'film', movies: 'films', apartment: 'flat', apartments: 'flats',
  vacation: 'holiday', vacations: 'holidays', cellphone: 'mobile phone',
  candy: 'sweets', soccer: 'football',
}));

function britishWords(text) {
  return String(text ?? '').replace(/\b[A-Za-z]+\b/g, (word) => {
    const swap = BRITISH_WORDS.get(word.toLowerCase());
    if (!swap) return word;
    return word[0] === word[0].toUpperCase() ? swap[0].toUpperCase() + swap.slice(1) : swap;
  });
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

function finishSentence(text) {
  let out = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!out) return out;
  out = out[0].toUpperCase() + out.slice(1);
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
    if (cardSentenceProblem(finishSentence(source.slice(0, start) + to + source.slice(end)))) continue;
    edits.push({ start, end, to });
  }
  let cleaned = source;
  let targetAt = at;
  for (const edit of edits.sort((x, y) => y.start - x.start)) {
    cleaned = cleaned.slice(0, edit.start) + edit.to + cleaned.slice(edit.end);
    if (edit.start < at) targetAt += edit.to.length - (edit.end - edit.start);
  }

  const fixed = cleaned.slice(0, targetAt) + corrected + cleaned.slice(targetAt + original.length);
  // British English on both sides, unless that would remove the target
  // mistake itself (the card is then about the American word).
  const britishPrompt = britishSentence(cleaned);
  const answer = finishSentence(britishSentence(fixed));
  let prompt = finishSentence(bare(britishPrompt) === bare(answer) ? cleaned : britishPrompt);
  if (prompt.replace(/\W+/g, ' ').trim().toLowerCase() === answer.replace(/\W+/g, ' ').trim().toLowerCase()) {
    return { ok: false, reason: 'no_change' };
  }
  // A slip inside the target correction is fixed on both sides.
  const real = withoutSlips(prompt, answer);
  if (!real) return { ok: false, reason: 'slip' };
  prompt = finishSentence(real);
  const problem = cardSentenceProblem(answer);
  if (problem) return { ok: false, reason: `answer_${problem}` };
  return { ok: true, promptSentence: prompt, correctedSentence: answer };
}
