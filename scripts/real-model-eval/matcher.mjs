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
// span is reported separately; all other edits are candidates for human review.
export function outsideExpectedEdits(original, better, expected) {
  if (!better) return [];
  const tokenize = s => [...String(s).matchAll(/[\p{L}\p{N}]+(?:['’][\p{L}]+)*/gu)].flatMap(m => normalize(m[0]).split(' ').filter(Boolean).map(key => ({ text: key, start: m.index, end: m.index + m[0].length, key })));
  const a = tokenize(original), b = tokenize(better);
  const spans = expected.flatMap(({ wrong }) => {
    const escaped = wrong.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    return [...original.matchAll(new RegExp(escaped, 'gi'))].map(m => [m.index, m.index + m[0].length]);
  });
  const dp = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) dp[i][j] = a[i].key === b[j].key ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const edits = []; let i = 0, j = 0, current = null;
  const flush = () => { if (current) { edits.push(current); current = null; } };
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i].key === b[j].key) { flush(); i++; j++; continue; }
    current ??= { before: [], after: [], start: i < a.length ? a[i].start : original.length, end: i < a.length ? a[i].start : original.length };
    if (j < b.length && (i === a.length || dp[i][j + 1] > dp[i + 1][j])) current.after.push(b[j++].text);
    else if (i < a.length) { current.before.push(a[i].text); current.end = a[i].end; i++; }
  }
  flush();
  return edits.filter(e => !spans.some(([start, end]) => e.start <= end && e.end >= start)).map(e => ({ before: e.before.join(' '), after: e.after.join(' ') }));
}
