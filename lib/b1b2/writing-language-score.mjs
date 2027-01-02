/**
 * The AI gives the Language mark before the app checks its corrections, so a
 * false correction can keep a good text one mark too low. This rule runs after
 * the second AI check. It can add one mark; it never takes one away.
 */
import { phraseSpans } from './writing-edits.mjs';
import { leavesDoubt } from './possible-mistake.mjs';
import { writingLines } from './writing-feedback-quality.mjs';

const MIN_WORDS = 80;
/** 3 → 4: at most one sentence in four may have a mistake. */
const MAX_MISTAKE_SHARE = 1 / 4;
const SENTENCE_END = /(?<!\b(?:Mr|Mrs|Ms|Dr|St|e\.g|i\.e|etc|a\.m|p\.m))[.!?…]+["'”’)\]]*(?=\s|$)/gu;

/** Where each sentence starts and ends. A greeting, a name or a title is not one. */
export function sentenceRanges(text) {
  const ranges = [];
  for (const line of writingLines(text)) {
    if (line.frame) continue;
    let start = line.start;
    const ends = [...line.text.matchAll(SENTENCE_END)].map((match) => line.start + match.index + match[0].length);
    for (const end of [...ends, line.end]) {
      if (/[\p{L}\p{N}]/u.test(text.slice(start, end))) ranges.push({ start, end });
      start = end;
    }
  }
  return ranges;
}

/**
 * How many sentences have a mistake, or may have one.
 * @param {string} text
 * @param {{ original: string, at?: number, end?: number }[]} mistakes
 */
export function sentencesWithMistakes(text, mistakes) {
  const ranges = sentenceRanges(text);
  const found = new Set();
  mistakes.forEach((item, index) => {
    const span = Number.isInteger(item.at) ? { at: item.at, end: item.end ?? item.at + item.original.length } : phraseSpans(text, item.original)[0];
    const hit = span ? ranges.filter(({ start, end }) => span.at < end && span.end > start) : [];
    // A mistake with no clear place still counts, as a sentence of its own.
    if (hit.length) hit.forEach(({ start }) => found.add(start)); else found.add(`other-${index}`);
  });
  return { wrong: found.size, total: ranges.length };
}

/**
 * @param {number | null} score the Language mark after the app's other limits
 * @param {object} evidence
 * @param {string} evidence.text
 * @param {number} evidence.wordCount
 * @param {boolean} evidence.everyCheckFinished false when any AI check failed or gave no full answer
 * @param {{ original: string, at?: number, end?: number }[]} evidence.shown corrections the learner sees
 * @param {{ original: string, at?: number, end?: number }[]} evidence.doubted corrections the second AI check did not clear
 * @param {{ reason: string, original: string, corrected?: string, at?: number, end?: number }[]} evidence.refused corrections a fixed check removed
 * @param {boolean} evidence.possibleMistake
 * @param {boolean} evidence.knownErrorLeft
 * @param {number} evidence.highest the top mark that the other areas allow
 */
export function consistentWritingLanguageScore(score, { text, wordCount, everyCheckFinished, shown, doubted, refused, possibleMistake, knownErrorLeft, highest }) {
  if ((score !== 3 && score !== 4) || !everyCheckFinished || wordCount < MIN_WORDS || score + 1 > highest) return score;
  if (score === 4) return !shown.length && !possibleMistake && !knownErrorLeft ? 5 : 4;
  const { wrong, total } = sentencesWithMistakes(text, [...shown, ...doubted, ...refused.filter(leavesDoubt)]);
  return wrong <= total * MAX_MISTAKE_SHARE ? 4 : 3;
}
