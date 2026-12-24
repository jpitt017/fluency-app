/** Source-offset protections for correct learner text that must not be rewritten.
 *
 * The guard compares each changed word hunk with the original source offsets,
 * rather than looking only for a whole protected phrase inside a proposal. This
 * catches split edits (for example "20 years" and "old" changed separately)
 * while allowing an unrelated fix elsewhere in the same sentence.
 */
import { isShortComparative } from '../curriculum/learner-error-repairs.mjs';

const WORD = /[\p{L}\p{N}]+(?:['’][\p{L}]+)*/gu;
const normalWord = value => String(value ?? '').toLowerCase().replace(/[’]/g, "'");
const diffWord = value => String(value ?? '').replace(/[’]/g, "'");

function wordTokens(value) {
  return [...String(value ?? '').matchAll(WORD)].map(match => ({
    text: match[0],
    key: diffWord(match[0]),
    lookup: normalWord(match[0]),
    start: match.index,
    end: match.index + match[0].length,
  }));
}

function sourceOccurrences(sourceTokens, needleTokens) {
  if (!needleTokens.length) return [];
  const matches = [];
  for (let start = 0; start <= sourceTokens.length - needleTokens.length; start++) {
    if (needleTokens.every((token, offset) => sourceTokens[start + offset].lookup === token.lookup)) matches.push(start);
  }
  return matches;
}

function tokenChanges(before, after) {
  const rows = before.length + 1;
  const cols = after.length + 1;
  const dp = Array.from({ length: rows }, () => new Uint16Array(cols));
  for (let i = before.length - 1; i >= 0; i--) {
    for (let j = after.length - 1; j >= 0; j--) {
      dp[i][j] = before[i].key === after[j].key
        ? dp[i + 1][j + 1] + 1
        : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const changes = [];
  let i = 0, j = 0, current = null;
  const flush = () => {
    if (current) changes.push(current);
    current = null;
  };
  while (i < before.length || j < after.length) {
    if (i < before.length && j < after.length && before[i].key === after[j].key) {
      flush();
      i++;
      j++;
      continue;
    }
    current ??= { start: i, end: i };
    if (j < after.length && (i === before.length || dp[i][j + 1] > dp[i + 1][j])) j++;
    else if (i < before.length) {
      i++;
      current.end = i;
    } else j++;
  }
  flush();
  return changes;
}

function firstConditionalRanges(source) {
  const ranges = [];
  for (const match of String(source).matchAll(/[^.!?\n]+(?:[.!?]+|$)/g)) {
    const raw = match[0];
    const leading = raw.length - raw.trimStart().length;
    const sentence = raw.trim();
    const start = (match.index ?? 0) + leading;
    if (isFirstConditional(sentence)) ranges.push({ kind: 'first_conditional', start, end: start + sentence.length });
  }
  return ranges;
}

function isFirstConditional(sentence) {
  const body = String(sentence ?? '').trim().replace(/[.!?]+$/, '').trim();
  const comma = body.indexOf(',');
  if (comma < 0) return false;
  const condition = body.slice(0, comma).trim();
  let result = body.slice(comma + 1).trim().replace(/^then\s+/i, '');
  if (!/^if\b/i.test(condition)) return false;
  const conditionBody = condition.replace(/^if\s+/i, '');
  const subjectMatch = /^(i|you|we|they|he|she|it)\s+(.+)$/i.exec(conditionBody);
  if (!subjectMatch) return false;
  const subject = subjectMatch[1].toLowerCase();
  const predicate = subjectMatch[2];
  // Bare "not" is not present-simple negation ("If I not get ..."). Do not
  // treat the malformed learner clause as protected first-conditional text;
  // the correction that adds do-support is a valid grammar repair.
  if (/^not\b/i.test(predicate)) return false;
  const negative = /^(do\s+not|does\s+not|don't|doesn't)\s+([a-z]+)\b/i.exec(predicate);
  let verb;
  if (negative) {
    const usesDoes = /^(?:does\s+not|doesn't)$/i.test(negative[1]);
    if (usesDoes !== ['he', 'she', 'it'].includes(subject)) return false;
    verb = negative[2].toLowerCase();
  } else {
    verb = /^([a-z]+)\b/i.exec(predicate)?.[1]?.toLowerCase() ?? '';
    if (!verb) return false;
    // The if-clause must be present simple, with the right subject form.
    if (/(?:ed)$/.test(verb) || /^(?:had|was|were|did|would|could|might|went|saw|made|took|came|got|left|found|thought|knew|felt|said|gave|bought|caught|kept|lost|met|paid|ran|spoke|wrote|ate|drank|drove|broke|chose|fell|heard|held|slept|stood|told|won|began|became|built|read)$/.test(verb)) return false;
    if (/^(?:will|would|had|was|were|did|could|might)$/.test(verb)) return false;
    const thirdPerson = ['he', 'she', 'it'].includes(subject);
    if (verb === 'am' && subject !== 'i') return false;
    if (verb === 'is' && !thirdPerson) return false;
    if (verb === 'are' && (subject === 'i' || thirdPerson)) return false;
    if (verb === 'have' && thirdPerson || verb === 'has' && !thirdPerson) return false;
    if (verb === 'do' && thirdPerson || verb === 'does' && !thirdPerson) return false;
    if (['am', 'is', 'are', 'have', 'has', 'do', 'does'].includes(verb)) {
      // The irregular present forms above are already checked.
    } else if (thirdPerson !== /(?:s|es|ies)$/.test(verb)) return false;
  }

  result = result.replace(/^["'“‘(]+/, '');
  const resultMatch = /^(?:(?:i|you|we|they|he|she|it)\s+(?:(?:will|can|could|may|might|should|must|shall)(?:\s+not)?|won't|can't|cannot|couldn't|mightn't|shouldn't|mustn't|shan't)\s+|(?:i|you|we|they|he|she|it)'ll\s+)([a-z]+)\b/i.exec(result);
  if (!resultMatch) return false;
  const resultVerb = resultMatch[1].toLowerCase();
  if (/(?:ing|ed)$/.test(resultVerb)) return false;
  if (/(?:s|es|ies)$/.test(resultVerb) && !/^(?:pass|miss|kiss|cross|guess|discuss|address|focus|press|dress|stress|express|bless|access|process)$/.test(resultVerb)) return false;
  return true;
}

function protectedRanges(source) {
  const ranges = [];
  const age = /\bat\s+(?:\d+|[a-z]+(?:-[a-z]+)?)\s+years?\s+old\b/gi;
  for (const match of String(source).matchAll(age)) {
    ranges.push({ kind: 'age_tip', start: match.index ?? 0, end: (match.index ?? 0) + match[0].length });
  }
  ranges.push(...firstConditionalRanges(source));
  return ranges;
}

function intersects(start, end, range) {
  return start < range.end && range.start < end;
}

/** Task 50: "more better" → "better" is safe inside a correct if-sentence. "We
 * need more younger people" can be right, so a noun for people stops it. */
function onlyDropsDoubleComparative(changes, beforeTokens, afterTokens, next) {
  if (!changes.length || beforeTokens.length - afterTokens.length !== changes.length) return false;
  return changes.every(({ start, end }) => {
    const [comparative, noun] = [beforeTokens[start + 1], beforeTokens[start + 2] ?? next].map((token) => token?.lookup ?? '');
    return end === start + 1 && beforeTokens[start].lookup === 'more' && isShortComparative(comparative)
      && (/^(?:better|worse)$/.test(comparative) || !/^(?:people|men|women|children|[a-z]+[^s]s)$/.test(noun));
  });
}

/** Return the type of protected source text changed by a proposal, or null. */
export function protectedTextChangeKind(before, after, context = '') {
  const original = String(before ?? '');
  const corrected = String(after ?? '');
  if (!original || !corrected || original === corrected) return null;
  const source = String(context || original);
  const ranges = protectedRanges(source);
  if (!ranges.length) return null;

  const beforeTokens = wordTokens(original);
  const afterTokens = wordTokens(corrected);
  if (!beforeTokens.length || !afterTokens.length) return null;
  const sourceTokens = wordTokens(source);
  const occurrences = sourceOccurrences(sourceTokens, beforeTokens);
  if (!occurrences.length) return null;
  const changes = tokenChanges(beforeTokens, afterTokens);

  for (const occurrence of occurrences) {
    const spanStart = sourceTokens[occurrence].start;
    const spanEnd = sourceTokens[occurrence + beforeTokens.length - 1].end;
    const doubleComparative = onlyDropsDoubleComparative(changes, beforeTokens, afterTokens, sourceTokens[occurrence + beforeTokens.length]);
    for (const range of ranges) {
      if (doubleComparative && range.kind === 'first_conditional') continue;
      if (!changes.length) {
        // Punctuation-only changes do not alter word tokens. Fail closed when
        // the changed source span itself overlaps protected text.
        if (original.replace(/\s+/g, ' ') !== corrected.replace(/\s+/g, ' ')
            && intersects(spanStart, spanEnd, range)) return range.kind;
        continue;
      }
      for (const change of changes) {
        if (change.end > change.start) {
          const changedStart = sourceTokens[occurrence + change.start].start;
          const changedEnd = sourceTokens[occurrence + change.end - 1].end;
          if (intersects(changedStart, changedEnd, range)) return range.kind;
        } else {
          const insertionAt = change.start < beforeTokens.length
            ? sourceTokens[occurrence + change.start].start
            : spanEnd;
          if (insertionAt >= range.start && insertionAt <= range.end) return range.kind;
        }
      }
    }
  }
  return null;
}
