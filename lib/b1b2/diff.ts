import { answersEquivalent, normalizeDiffWord, tokenizeForMarking, tokensEquivalent } from './contractions.mjs';

export interface DiffToken {
  type: 'same' | 'removed' | 'added';
  text: string;
}

function tokenizeWords(input: string): string[] {
  return input.trim().split(/\s+/).filter(Boolean);
}

type ComparableWord = { key: string; text: string };

/**
 * One display unit per spoken word. A contraction such as "I'm" becomes the
 * two comparable words "I" + "am", so "i am" and "I'm" are the same words and
 * never appear as a removal plus an addition. Ordinary words keep their
 * original spelling and punctuation.
 */
function comparableWords(input: string): ComparableWord[] {
  const result: ComparableWord[] = [];
  for (const raw of tokenizeWords(input)) {
    const keys = tokenizeForMarking(raw);
    if (keys.length <= 1) {
      result.push({ key: keys[0] ?? normalizeDiffWord(raw), text: raw });
      continue;
    }
    for (const key of keys) {
      result.push({ key, text: key === 'i' ? 'I' : key });
    }
  }
  return result;
}

function sameWord(a: ComparableWord, b: ComparableWord): boolean {
  return tokensEquivalent([a.key], [b.key]);
}

/**
 * Ensure within every contiguous non-'same' hunk, all 'removed' tokens appear
 * before all 'added' tokens so old and new words are never mixed together.
 */
function groupHunkTokens(tokens: DiffToken[]): DiffToken[] {
  const result: DiffToken[] = [];
  let removed: DiffToken[] = [];
  let added: DiffToken[] = [];
  const flush = () => {
    if (removed.length) result.push(...removed);
    if (added.length) result.push(...added);
    removed = [];
    added = [];
  };
  for (const token of tokens) {
    if (token.type === 'same') {
      flush();
      result.push(token);
    } else if (token.type === 'removed') {
      removed.push(token);
    } else {
      added.push(token);
    }
  }
  flush();
  return result;
}

/**
 * Word-level LCS diff. Capitals, final punctuation and contractions are
 * equivalent. Output text uses the revised wording, so the changes shown to a
 * learner are the words they need to write.
 */
export function computeWordDiff(original: string, revised: string): DiffToken[] {
  const a = comparableWords(original);
  const b = comparableWords(revised);
  const n = a.length;
  const m = b.length;
  if (!n && !m) return [];

  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      dp[i][j] = sameWord(a[i], b[j])
        ? 1 + dp[i + 1][j + 1]
        : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const tokens: DiffToken[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (sameWord(a[i], b[j])) {
      tokens.push({ type: 'same', text: b[j].text });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      tokens.push({ type: 'removed', text: a[i].text });
      i += 1;
    } else {
      tokens.push({ type: 'added', text: b[j].text });
      j += 1;
    }
  }
  while (i < n) {
    tokens.push({ type: 'removed', text: a[i].text });
    i += 1;
  }
  while (j < m) {
    tokens.push({ type: 'added', text: b[j].text });
    j += 1;
  }
  return groupHunkTokens(tokens);
}

/** True only when the diff contains a real addition or removal. */
export function hasRealChanges(tokens: DiffToken[]): boolean {
  return tokens.some((token) => token.type !== 'same');
}

export function normalizeSentenceForCompare(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^a-z0-9'\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function sentencesEquivalentForReview(a: string, b: string): boolean {
  return answersEquivalent(a, b);
}

/** Kept for callers that need a word-level normalisation without diffing. */
export { normalizeDiffWord };
