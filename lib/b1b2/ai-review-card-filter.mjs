import { answersEquivalent, normalizeDiffWord } from './contractions.mjs';

/**
 * Filter and narrow AI writing/speaking corrections before creating Review cards.
 *
 * Rules:
 * - Only create a card for a correction fixing ONE grammar or vocabulary point:
 *   changed part <= 4 words (by word diff), original <= 25 words, and category
 *   not coherence, organisation, or style.
 * - For a long sentence, show only the clause with the mistake, with the rest
 *   as context.
 */

export const MAX_CARD_ORIGINAL_WORDS = 25;
export const MAX_CARD_CHANGED_WORDS = 4;
export const LONG_SENTENCE_CLAUSE_THRESHOLD = 14;

export const EXCLUDED_CARD_CATEGORIES = new Set([
  'coherence',
  'organisation',
  'organization',
  'style',
]);

export function wordCount(text) {
  if (typeof text !== 'string') return 0;
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).filter(Boolean).length : 0;
}

/** LCS word diff ignoring case and leading/trailing punctuation. */
export function computeNormalizedWordDiff(original, corrected) {
  const a = String(original ?? '').trim().split(/\s+/).filter(Boolean);
  const b = String(corrected ?? '').trim().split(/\s+/).filter(Boolean);
  const m = a.length;
  const n = b.length;

  const normA = a.map(normalizeDiffWord);
  const normB = b.map(normalizeDiffWord);

  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      if (normA[i - 1] && normA[i - 1] === normB[j - 1]) {
        dp[i][j] = dp[i - 1][j - 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
      }
    }
  }

  const tokens = [];
  let i = m;
  let j = n;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && normA[i - 1] && normA[i - 1] === normB[j - 1]) {
      tokens.push({ type: 'same', text: b[j - 1], origIndex: i - 1, corrIndex: j - 1 });
      i -= 1;
      j -= 1;
    } else if (j > 0 && (i === 0 || dp[i][j - 1] >= dp[i - 1][j])) {
      tokens.push({ type: 'added', text: b[j - 1], corrIndex: j - 1 });
      j -= 1;
    } else {
      tokens.push({ type: 'removed', text: a[i - 1], origIndex: i - 1 });
      i -= 1;
    }
  }

  const ordered = tokens.reverse();
  const grouped = [];
  let removed = [];
  let added = [];
  const flush = () => {
    if (removed.length) grouped.push(...removed);
    if (added.length) grouped.push(...added);
    removed = [];
    added = [];
  };
  for (const token of ordered) {
    if (token.type === 'same') {
      flush();
      grouped.push(token);
    } else if (token.type === 'removed') {
      removed.push(token);
    } else {
      added.push(token);
    }
  }
  flush();
  return grouped;
}

const GRAMMAR_FUNCTION_WORDS = new Set([
  'a', 'an', 'the',
  'am', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'have', 'has', 'had', 'having',
  'do', 'does', 'did',
  'will', 'would', 'shall', 'should', 'can', 'could', 'may', 'might', 'must', 'need', 'ought',
  'in', 'on', 'at', 'to', 'for', 'of', 'with', 'by', 'from', 'about', 'into', 'onto',
  'over', 'under', 'after', 'before', 'since', 'until', 'till', 'during', 'through',
  'around', 'between', 'among', 'without', 'against', 'across', 'along', 'behind', 'beside',
  'i', 'you', 'he', 'she', 'it', 'we', 'they',
  'me', 'him', 'her', 'us', 'them',
  'my', 'your', 'his', 'its', 'our', 'their',
  'mine', 'yours', 'hers', 'ours', 'theirs',
  'this', 'that', 'these', 'those',
  'who', 'whom', 'whose', 'which', 'what', 'where', 'when', 'why', 'how',
  'and', 'but', 'or', 'so', 'nor', 'yet', 'because', 'although', 'though', 'while', 'if', 'unless', 'than', 'as',
  'there', 'here', 'not', 'no', 'never', 'ever', 'already', 'just', 'still', 'always', 'often', 'usually',
  'some', 'any', 'much', 'many', 'more', 'most', 'few', 'little', 'all', 'both', 'each', 'every', 'other', 'another',
  's', 't', 'nt', 'd', 'll', 've', 're', 'm',
]);

export function isGrammarFunctionWord(word) {
  return GRAMMAR_FUNCTION_WORDS.has(String(word ?? '').toLowerCase());
}

/**
 * Reject corrections that add brand-new content words or rewrite meaning/style
 * (e.g. "the job was difficult" -> "finding a new job was difficult").
 */
export function hasMeaningOrStyleAddition(diff) {
  if (!diff || diff.isPureWordMove) return false;
  for (const hunk of diff.hunks ?? []) {
    const removedContent = hunk.removed.filter((w) => w && !isGrammarFunctionWord(w));
    const addedContent = hunk.added.filter((w) => w && !isGrammarFunctionWord(w));
    // Inserting new content words when none were replaced, or adding more
    // content words than were removed (e.g. "the" -> "finding a new"), adds
    // new ideas/meaning rather than fixing an existing mistake.
    if (addedContent.length > removedContent.length) return true;
  }
  return false;
}

const GENERIC_NON_RULE_PATTERNS = [
  /^use the target form here\b/i,
  /^read (?:your|the) sentence again\b/i,
  /^keep it (?:short|clear|simple)\b/i,
  /^compare your answer\b/i,
  /^(?:this )?sounds? more natural\b/i,
  /^(?:more natural|better wording|clearer phrasing|style improvement|stylistic choice|optional improvement)\b/i,
  /^(?:already correct|no (?:grammatical )?error|both are correct|simplify(?: and remove repetition)?)\b/i,
];

const STYLE_ONLY_HINT = /\b(?:sounds? more natural|more natural|sounds? better|better flow|stylistic|for style|for clarity|more polite|more formal|clearer here|is clearer|remove repetition|avoid repeating|just a suggestion)\b/i;
const SPECIFIC_RULE_SIGNAL = /\b(use|after|before|with|without|instead of|means|mean|past|present|future|perfect|continuous|simple|passive|modal|participle|plural|singular|countable|uncountable|article|preposition|verb|noun|adjective|adverb|pronoun|tense|infinitive|-ing|ing|subject|order|question|negative|missing|need|needs|take|takes|followed by|spell|spelled|misspelled|say|don't say|do not say|should|must|have to|would|could|since|for|when|while|if|a\/an|the|contraction|auxiliary|clause|link|conjunction)\b/i;
const PUNCTUATION_OR_CAPS_ONLY = /\b(capital(?:s|i[sz]ed?)?|upper\s*case|lower\s*case|full[ -]?stop|period|punctuation|comma|question mark|exclamation mark)\b/i;

/**
 * Validate that an AI explanation names a specific language rule in plain B1
 * words (not style/naturalness advice, generic boilerplate, or surface punctuation).
 */
export function hasSpecificB1Rule(explanation) {
  const text = String(explanation ?? '').trim();
  if (text.length < 10) return false;
  if (GENERIC_NON_RULE_PATTERNS.some((pattern) => pattern.test(text))) return false;
  // Punctuation/capitals alone are never a Review rule.
  const sentences = text.split(/(?<=[.!?])\s+/).filter(Boolean);
  if (sentences.every((s) => PUNCTUATION_OR_CAPS_ONLY.test(s) && !/\b(tense|verb|article|preposition|noun|plural|singular|modal|participle|spelling|word)\b/i.test(s))) {
    return false;
  }
  if (STYLE_ONLY_HINT.test(text) && !/\b(past|present|future|perfect|continuous|passive|modal|participle|plural|singular|countable|uncountable|article|preposition|tense|infinitive|-ing|after|instead of|means|mean)\b/i.test(text)) {
    return false;
  }
  return SPECIFIC_RULE_SIGNAL.test(text);
}

/** Summarise contiguous diff hunks between original and corrected text. */
export function analyzeCorrectionDiff(original, corrected) {
  const tokens = computeNormalizedWordDiff(original, corrected);
  const hunks = [];
  let current = null;

  for (const token of tokens) {
    if (token.type === 'same') {
      if (current) {
        hunks.push(current);
        current = null;
      }
      continue;
    }
    if (!current) current = { removed: [], added: [] };
    if (token.type === 'removed') current.removed.push(normalizeDiffWord(token.text));
    if (token.type === 'added') current.added.push(normalizeDiffWord(token.text));
  }
  if (current) hunks.push(current);

  const changedWords = hunks.reduce(
    (sum, hunk) => sum + Math.max(hunk.removed.length, hunk.added.length),
    0,
  );

  // Detect a pure word-order move (e.g. "always I go" -> "I always go"):
  // 2 hunks whose removed and added words are the exact same small multiset.
  let isPureWordMove = false;
  if (hunks.length === 2) {
    const removed = [...hunks[0].removed, ...hunks[1].removed].filter(Boolean).sort();
    const added = [...hunks[0].added, ...hunks[1].added].filter(Boolean).sort();
    if (
      removed.length > 0
      && removed.length <= 2
      && removed.length === added.length
      && removed.every((word, idx) => word === added[idx])
    ) {
      isPureWordMove = true;
    }
  }

  return {
    tokens,
    hunks,
    hunkCount: hunks.length,
    changedWords,
    isPureWordMove,
  };
}

function splitClauses(sentence) {
  const parts = sentence
    .split(/(?<=[,;—–])\s+|(?=\s+(?:and|but|so|because|while|although|though|when|which)\s+)/i)
    .map((part) => part.trim())
    .filter(Boolean);
  return parts;
}

function capitaliseClause(clause) {
  const trimmed = clause.replace(/^[,;—–\s]+/, '').trim();
  if (!trimmed) return trimmed;
  return trimmed[0].toUpperCase() + trimmed.slice(1);
}

/**
 * For a long multi-clause sentence, isolate the single clause containing the
 * mistake so the card stays short and keeps the full sentence as context.
 */
export function extractErrorClause(original, corrected) {
  const origClean = String(original ?? '').trim();
  const corrClean = String(corrected ?? '').trim();
  if (wordCount(origClean) < LONG_SENTENCE_CLAUSE_THRESHOLD) {
    return { promptClause: origClean, correctedClause: corrClean, contextSentence: null };
  }

  // Split primarily on strong punctuation boundaries (", ", "; ", " — ") first
  // so clauses remain grammatically intact.
  const punctPartsOrig = origClean.split(/(?<=[,;—–])\s+/).map((p) => p.trim()).filter(Boolean);
  const punctPartsCorr = corrClean.split(/(?<=[,;—–])\s+/).map((p) => p.trim()).filter(Boolean);

  const pairs = punctPartsOrig.length >= 2 && punctPartsOrig.length === punctPartsCorr.length
    ? punctPartsOrig.map((part, index) => [part, punctPartsCorr[index]])
    : (() => {
        const a = splitClauses(origClean);
        const b = splitClauses(corrClean);
        return a.length >= 2 && a.length === b.length ? a.map((part, index) => [part, b[index]]) : [];
      })();

  if (pairs.length < 2) {
    return { promptClause: origClean, correctedClause: corrClean, contextSentence: null };
  }

  const changedIndices = [];
  for (let i = 0; i < pairs.length; i += 1) {
    if (!answersEquivalent(pairs[i][0], pairs[i][1])) {
      changedIndices.push(i);
    }
  }

  if (changedIndices.length !== 1) {
    return { promptClause: origClean, correctedClause: corrClean, contextSentence: null };
  }

  const [origClause, corrClause] = pairs[changedIndices[0]];
  let cleanOrigClause = origClause.replace(/[,;—–]+$/, '').trim();
  let cleanCorrClause = corrClause.replace(/[,;—–]+$/, '').trim();
  const lead = /^(and|but|so)\s+/i.exec(cleanOrigClause);
  if (lead && new RegExp(`^${lead[1]}\\s+`, 'i').test(cleanCorrClause)) {
    const trimmedOrig = cleanOrigClause.slice(lead[0].length).trim();
    const trimmedCorr = cleanCorrClause.slice(lead[0].length).trim();
    if (wordCount(trimmedOrig) >= 3 && wordCount(trimmedCorr) >= 3) {
      cleanOrigClause = trimmedOrig;
      cleanCorrClause = trimmedCorr;
    }
  }
  if (wordCount(cleanOrigClause) < 3 || wordCount(cleanCorrClause) < 3) {
    return { promptClause: origClean, correctedClause: corrClean, contextSentence: null };
  }

  return {
    promptClause: capitaliseClause(cleanOrigClause),
    correctedClause: capitaliseClause(cleanCorrClause),
    contextSentence: origClean,
  };
}

function isExcludedCategory(category, otherLabel) {
  const cat = String(category ?? '').trim().toLowerCase();
  if (EXCLUDED_CARD_CATEGORIES.has(cat)) return true;
  if (cat === 'other' && otherLabel) {
    const label = String(otherLabel).trim().toLowerCase();
    for (const banned of EXCLUDED_CARD_CATEGORIES) {
      if (label.includes(banned)) return true;
    }
  }
  return false;
}

/**
 * Decide whether an AI writing/speaking correction should become a Review card.
 * Returns `{ ok: true, promptSentence, correctedSentence, contextSentence }` or
 * `{ ok: false, reason }` (in which case the correction stays in feedback only).
 *
 * `wholeSentence` (Task 49, 7.14): the card was built from the learner's
 * whole sentence with every other mistake already corrected, so it is shown
 * whole — no clause narrowing and no repeated Context — up to the 25-word cap.
 *
 * @param {{ original: string, corrected: string, category: string, otherLabel?: string | null, contextSentence?: string | null, explanation?: string | null, requireExplanation?: boolean, wholeSentence?: boolean }} params
 */
export function evaluateAiCorrectionForCard({
  original,
  corrected,
  category,
  otherLabel = null,
  contextSentence = null,
  explanation = undefined,
  requireExplanation = false,
  wholeSentence = false,
}) {
  const origClean = String(original ?? '').trim();
  const corrClean = String(corrected ?? '').trim();

  if (isExcludedCategory(category, otherLabel)) {
    return { ok: false, reason: 'excluded_category' };
  }
  if (!origClean || !corrClean || wordCount(origClean) < 3 || wordCount(corrClean) < 2) {
    return { ok: false, reason: 'too_short' };
  }
  if (answersEquivalent(origClean, corrClean)) {
    return { ok: false, reason: 'no_change' };
  }
  const diff = analyzeCorrectionDiff(origClean, corrClean);
  if (diff.hunkCount === 0) {
    return { ok: false, reason: 'no_change' };
  }
  if (diff.hunkCount > 1 && !diff.isPureWordMove) {
    return { ok: false, reason: 'multi_point' };
  }
  const effectiveChanged = diff.isPureWordMove ? Math.ceil(diff.changedWords / 2) : diff.changedWords;
  if (effectiveChanged > MAX_CARD_CHANGED_WORDS) {
    return { ok: false, reason: 'too_many_words' };
  }
  if (hasMeaningOrStyleAddition(diff)) {
    return { ok: false, reason: 'meaning_changed' };
  }
  if ((requireExplanation || explanation !== undefined) && !hasSpecificB1Rule(explanation)) {
    return { ok: false, reason: 'missing_rule' };
  }

  // Requirement 7b: for a long sentence, narrow to just the clause with the
  // mistake and keep the full sentence as context; reject if still > 25 words.
  const extracted = wholeSentence
    ? { promptClause: origClean, correctedClause: corrClean, contextSentence: null }
    : extractErrorClause(origClean, corrClean);
  if (wordCount(extracted.promptClause) > MAX_CARD_ORIGINAL_WORDS) {
    return { ok: false, reason: 'too_long' };
  }

  const rawContext = wholeSentence ? null : extracted.contextSentence ?? contextSentence ?? null;
  const finalContext = rawContext && !answersEquivalent(rawContext, extracted.promptClause)
    ? rawContext
    : null;

  return {
    ok: true,
    promptSentence: extracted.promptClause,
    correctedSentence: extracted.correctedClause,
    contextSentence: finalContext,
    changedWords: effectiveChanged,
    hunkCount: diff.hunkCount,
  };
}
