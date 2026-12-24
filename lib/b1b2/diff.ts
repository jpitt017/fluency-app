import { answersEquivalent, normalizeDiffWord, tokenizeForMarking, tokensEquivalent } from './contractions.mjs';

export interface DiffToken {
  type: 'same' | 'removed' | 'added';
  text: string;
}

function tokenizeWords(input: string): string[] {
  return input.trim().split(/\s+/).filter(Boolean);
}

type ComparableWord = { key: string; text: string; group: number };

/**
 * One comparison unit per spoken word. A contraction such as "I'm" becomes the
 * two comparable words "I" + "am", so "i am" and "I'm" are the same words and
 * never appear as a removal plus an addition. Every unit remembers the word
 * it came from (`group`), and the diff always shows that whole word exactly
 * as written: "It's", never "it 's" (Task 49, 7.14c).
 */
function comparableWords(input: string): ComparableWord[] {
  const result: ComparableWord[] = [];
  tokenizeWords(input).forEach((raw, group) => {
    const keys = tokenizeForMarking(raw);
    if (keys.length <= 1) {
      result.push({ key: keys[0] ?? normalizeDiffWord(raw), text: raw, group });
      return;
    }
    for (const key of keys) result.push({ key, text: raw, group });
  });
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

type DiffStep = { type: DiffToken['type']; i?: number; j?: number };

function diffSteps(original: string, revised: string): { a: ComparableWord[]; b: ComparableWord[]; steps: DiffStep[] } {
  const a = comparableWords(original);
  const b = comparableWords(revised);
  const n = a.length;
  const m = b.length;

  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      dp[i][j] = sameWord(a[i], b[j])
        ? 1 + dp[i + 1][j + 1]
        : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  // Walk the LCS once, unit by unit.
  const steps: DiffStep[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (sameWord(a[i], b[j])) {
      steps.push({ type: 'same', i, j });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      steps.push({ type: 'removed', i });
      i += 1;
    } else {
      steps.push({ type: 'added', j });
      j += 1;
    }
  }
  while (i < n) steps.push({ type: 'removed', i: i++ });
  while (j < m) steps.push({ type: 'added', j: j++ });
  return { a, b, steps };
}

/**
 * The revised sentence exactly as it is written, with the words that differ
 * from the original marked as added. A contraction is one word here: "We're"
 * and "It's" keep their capital letter and are never split.
 */
export function markChangedWords(original: string, revised: string): DiffToken[] {
  const { b, steps } = diffSteps(original, revised);
  const changed = new Set<number>();
  for (const step of steps) if (step.type === 'added') changed.add(b[step.j as number].group);
  return tokenizeWords(revised).map((text, group) => ({ type: changed.has(group) ? 'added' : 'same', text }));
}

/**
 * Word-level LCS diff. Capitals, final punctuation and contractions are
 * equivalent. Output text uses the revised wording, so the changes shown to a
 * learner are the words they need to write.
 */
export function computeWordDiff(original: string, revised: string): DiffToken[] {
  const { a, b, steps } = diffSteps(original, revised);

  // A written word whose every unit matched is shown once, exactly as the
  // revised text writes it ("It's", never "it 's"). A contraction that only
  // partly changed keeps the unit view, so "I will" → "I'm" adds just "am".
  const changedB = new Set<number>();
  for (const step of steps) if (step.type === 'added') changedB.add(b[step.j as number].group);
  const unit = (word: ComparableWord, starts = false) => {
    if (word.key === 'i') return 'I';
    // "We're" → "We" + "are": the first part keeps the capital letter.
    return starts && /^\p{Lu}/u.test(word.text) ? word.key.charAt(0).toUpperCase() + word.key.slice(1) : word.key;
  };
  const starts = (words: ComparableWord[], index: number) => index === 0 || words[index - 1].group !== words[index].group;
  // "'s" may be is or has, so it has no full form to show: the whole word is
  // marked instead ("It will → It's", never "it 's").
  const wholeB = new Set<number>();
  for (const word of b) if (changedB.has(word.group) && /^['’]/.test(word.key)) wholeB.add(word.group);
  const multiA = new Set<number>();
  const multiB = new Set<number>();
  const countGroups = (words: ComparableWord[], into: Set<number>) => {
    const seen = new Map<number, number>();
    for (const word of words) seen.set(word.group, (seen.get(word.group) ?? 0) + 1);
    for (const [group, count] of seen) if (count > 1) into.add(group);
  };
  countGroups(a, multiA);
  countGroups(b, multiB);
  const tokens: DiffToken[] = [];
  const shownB = new Set<number>();
  for (const step of steps) {
    if (step.type === 'removed') {
      const index = step.i as number;
      const word = a[index];
      tokens.push({ type: 'removed', text: multiA.has(word.group) ? unit(word, starts(a, index)) : word.text });
      continue;
    }
    const index = step.j as number;
    const word = b[index];
    const { group } = word;
    if (wholeB.has(group)) {
      if (step.type === 'same') {
        const old = a[step.i as number];
        tokens.push({ type: 'removed', text: multiA.has(old.group) ? unit(old, starts(a, step.i as number)) : old.text });
      }
      if (!shownB.has(group)) tokens.push({ type: 'added', text: word.text });
      shownB.add(group);
    } else if (!multiB.has(group)) tokens.push({ type: step.type, text: word.text });
    else if (step.type === 'added' || changedB.has(group)) tokens.push({ type: step.type, text: unit(word, starts(b, index)) });
    else if (!shownB.has(group)) {
      tokens.push({ type: 'same', text: word.text });
      shownB.add(group);
    }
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
