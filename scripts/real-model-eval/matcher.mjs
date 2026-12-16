/** Deterministic evidence checks only; candidate false edits need human review. */
export function normalize(text) {
  return String(text ?? '').toLowerCase().replace(/[’‘]/g, "'")
    .replace(/\b(can't|won't|shan't)\b/g, m => ({ "can't": 'cannot', "won't": 'will not', "shan't": 'shall not' })[m])
    .replace(/\b([\p{L}]+)n't\b/gu, '$1 not')
    .replace(/\b([\p{L}]+)'(re|ve|ll|m|d)\b/gu, (_, subject, suffix) => `${subject} ${{ re: 'are', ve: 'have', ll: 'will', m: 'am', d: 'would' }[suffix]}`)
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
}
export function containsPhrase(text, phrase) {
  const part = normalize(phrase);
  return Boolean(part && (` ${normalize(text)} `).includes(` ${part} `));
}
function phraseRanges(text, phrase) {
  const source = normalize(text);
  const target = normalize(phrase);
  if (!source || !target) return [];
  const ranges = [];
  let cursor = 0;
  while (cursor <= source.length - target.length) {
    const start = source.indexOf(target, cursor);
    if (start < 0) break;
    const end = start + target.length;
    if ((start === 0 || source[start - 1] === ' ') && (end === source.length || source[end] === ' ')) ranges.push({ start, end });
    cursor = start + 1;
  }
  return ranges;
}

export function matchExpected(better, expected) {
  return expected.map(({ wrong, accepted }) => {
    const acceptedRanges = (accepted ?? []).flatMap((form) => phraseRanges(better, form));
    const wrongRanges = phraseRanges(better, wrong);
    // A correction can add a word without removing the learner's original
    // phrase as a substring ("Alone is useful" → "Being alone is useful").
    // Count that wrong span as fixed when every occurrence is contained inside
    // an accepted target; a separate unchanged occurrence still fails.
    const uncorrectedWrong = wrongRanges.some((wrongRange) =>
      !acceptedRanges.some((acceptedRange) => acceptedRange.start <= wrongRange.start && acceptedRange.end >= wrongRange.end));
    return { wrong, accepted, found: Boolean(better && acceptedRanges.length > 0 && !uncorrectedWrong) };
  });
}

// LCS aligns words rather than trusting model candidates: this catches edits in
// Better even when they do not correspond to a proposal. Any touched expected
// span is not a separate review flag; all other edits are shown as full sentence
// transitions so a reviewer can judge the change in context.
function sentenceContaining(text, position) {
  const source = String(text ?? '');
  if (!source.trim()) return '';
  const at = Math.max(0, Math.min(Number(position) || 0, source.length));
  let start = 0, end = source.length;
  for (const match of source.matchAll(/(?:[.!?][”’"')\]]*|\n)(?=\s|$)/g)) {
    const boundaryEnd = match.index + match[0].length;
    if (boundaryEnd <= at) start = boundaryEnd;
    else { end = boundaryEnd; break; }
  }
  while (start < source.length && /\s/.test(source[start])) start++;
  return source.slice(start, end).trim();
}

export function outsideExpectedEdits(original, better, expected) {
  const source = String(original ?? '');
  const target = String(better ?? '');
  if (!target) return [];
  const tokenize = s => [...s.matchAll(/[\p{L}\p{N}]+(?:['’][\p{L}]+)*/gu)].flatMap(m => normalize(m[0]).split(' ').filter(Boolean).map(key => ({ text: key, start: m.index, end: m.index + m[0].length, key })));
  const a = tokenize(source), b = tokenize(target);
  const spans = (Array.isArray(expected) ? expected : []).flatMap(({ wrong }) => {
    const escaped = String(wrong ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    return escaped ? [...source.matchAll(new RegExp(escaped, 'gi'))].map(m => [m.index, m.index + m[0].length]) : [];
  });
  const insertionInsideExpected = position => spans.some(([start, end]) => start <= position && position <= end);
  const tokenInsideExpected = (start, end) => spans.some(([left, right]) => start < right && left < end);
  const dp = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) dp[i][j] = a[i].key === b[j].key ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const edits = new Map(); let i = 0, j = 0, current = null;
  const targetAnchor = index => index < b.length ? b[index].start : index > 0 ? b[index - 1].end : 0;
  const flush = () => {
    if (!current) return;
    if (current.outside) {
      const before = sentenceContaining(source, current.start);
      const after = sentenceContaining(target, current.afterAnchor);
      if (before || after) edits.set(`${before}\u0000${after}`, { before, after });
    }
    current = null;
  };
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i].key === b[j].key) { flush(); i++; j++; continue; }
    if (!current) {
      const anchor = i < a.length ? a[i].start : source.length;
      current = { start: anchor, end: anchor, afterAnchor: targetAnchor(j), outside: false };
    }
    if (j < b.length && (i === a.length || dp[i][j + 1] > dp[i + 1][j])) {
      const anchor = i < a.length ? a[i].start : source.length;
      current.start = Math.min(current.start, anchor);
      current.end = Math.max(current.end, anchor);
      if (current.afterAnchor == null) current.afterAnchor = b[j].start;
      if (!insertionInsideExpected(anchor)) current.outside = true;
      j++;
    } else if (i < a.length) {
      current.start = Math.min(current.start, a[i].start);
      current.end = Math.max(current.end, a[i].end);
      if (!tokenInsideExpected(a[i].start, a[i].end)) current.outside = true;
      i++;
    }
  }
  flush();
  return [...edits.values()];
}
