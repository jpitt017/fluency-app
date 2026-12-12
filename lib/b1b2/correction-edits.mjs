/** Align model proposals into independently checkable local edits. This module
 * never decides that a change is correct: callers must still validate it. */
const contractions = {
  "i'm": ['i', 'am'], "you're": ['you', 'are'], "we're": ['we', 'are'], "they're": ['they', 'are'],
  "i've": ['i', 'have'], "you've": ['you', 'have'], "we've": ['we', 'have'], "they've": ['they', 'have'],
  "i'll": ['i', 'will'], "you'll": ['you', 'will'], "we'll": ['we', 'will'], "they'll": ['they', 'will'],
  "can't": ['can', 'not'], "won't": ['will', 'not'], "don't": ['do', 'not'], "doesn't": ['does', 'not'], "didn't": ['did', 'not'],
};
function tokens(text) {
  return [...String(text).matchAll(/[\p{L}\p{N}]+(?:['’][\p{L}]+)*/gu)].flatMap((m, index) => {
    const key = m[0].toLowerCase().replace(/’/g, "'");
    return (contractions[key] ?? [key]).map(word => ({ word, start: m.index, end: m.index + m[0].length, index }));
  });
}
const templates = {
  article: 'Use an article with this noun.',
  verb_form: 'Use this verb form here.',
  preposition: 'Use this preposition with these words.',
  word_form: 'Use this form of the word here.',
  agreement: 'Make the verb agree with its subject.',
  word_order: 'Put these words in this order.',
  spelling: 'Check the spelling of this word.',
  british_spelling: 'British English usually spells this word this way.',
  collocation: 'These words are usually used together.',
  repeated_word: 'Remove the repeated word.',
};

function classify(removed, added, before, after) {
  const r = removed.join(' '), a = added.join(' ');
  if (!a && removed.length === 1 && (before === r || after === r || before && r === `${before}ing`)) return 'repeated_word';
  if ([...removed, ...added].some(w => /^(a|an|the)$/.test(w))) return 'article';
  if ([...removed, ...added].some(w => /^(in|on|at|of|to|for|with|from)$/.test(w))) return 'preposition';
  if ([...removed, ...added].some(w => /^(am|is|are|was|were|be|been|being|do|does|did|have|has|had|will|would|can|could|should|must)$/.test(w))) return 'verb_form';
  if (removed.length === 1 && added.length === 1 && (removed[0] === `${added[0]}s` || added[0] === `${removed[0]}s`)) return 'agreement';
  return 'word_form';
}

/** Return a list of source-anchored candidate edits and extraction rejections.
 * Insertions/deletions include an adjacent unchanged word so they can be
 * applied without an empty source span. Punctuation/case-only edits are not
 * inferred. Unsupported contraction-boundary edits fail closed. */
export function extractCorrectionEdits(proposal, learnerText) {
  const source = String(proposal?.original ?? ''), target = String(proposal?.corrected_sentence ?? '');
  const rejected = [], edits = [];
  if (!source || !target || !String(learnerText).toLowerCase().includes(source.toLowerCase())) return { edits, rejected: [{ reason: 'not_in_transcript' }] };
  const a = tokens(source), b = tokens(target), n = a.length, m = b.length;
  if (n > 100 || m > 100) return { edits, rejected: [{ reason: 'too_long' }] };
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i].word === b[j].word ? 1 + dp[i + 1][j + 1] : Math.max(dp[i + 1][j], dp[i][j + 1]);
  let i = 0, j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i].word === b[j].word) { i++; j++; continue; }
    const ai = i, bj = j;
    while (i < n || j < m) {
      if (i < n && j < m && a[i].word === b[j].word) break;
      if (j < m && (i === n || dp[i][j + 1] > dp[i + 1][j])) j++;
      else if (i < n) i++;
    }
    const removed = a.slice(ai, i).map(t => t.word), added = b.slice(bj, j).map(t => t.word);
    if (removed.length > 3 || added.length > 3) { rejected.push({ reason: 'too_many_words' }); continue; }
    // A changed piece of a contraction cannot safely be patched on its own.
    if ((ai > 0 && ai < n && a[ai-1].index === a[ai].index) || (i > 0 && i < n && a[i-1].index === a[i].index)
      || (bj > 0 && bj < m && b[bj-1].index === b[bj].index) || (j > 0 && j < m && b[j-1].index === b[j].index)) {
      rejected.push({ reason: 'contraction_boundary' }); continue;
    }
    let original, replacement, start, end;
    if (removed.length) {
      start = a[ai].start; end = a[i - 1].end;
      original = source.slice(start, end);
      replacement = added.length ? target.slice(b[bj].start, b[j - 1].end) : '';
      if (!replacement) {
        if (ai > 0 && a[ai - 1].end <= start) { replacement = source.slice(a[ai - 1].start, a[ai - 1].end); start = a[ai - 1].start; original = source.slice(start, end); }
        else if (i < n) { replacement = source.slice(a[i].start, a[i].end); end = a[i].end; original = source.slice(start, end); }
        else { rejected.push({ reason: 'empty_result' }); continue; }
      }
    } else {
      // An article belongs to the following noun, not the preceding verb.
      // Keeping that anchor makes the grammar independently checkable.
      if (added.length === 1 && /^(?:a|an|the)$/.test(added[0]) && ai < n) { start = a[ai].start; end = a[ai].end; original = source.slice(start, end); replacement = `${target.slice(b[bj].start, b[j - 1].end)} ${original}`; }
      else if (ai > 0) { start = a[ai - 1].start; end = a[ai - 1].end; original = source.slice(start, end); replacement = `${original} ${target.slice(b[bj].start, b[j - 1].end)}`; }
      else if (ai < n) { start = a[ai].start; end = a[ai].end; original = source.slice(start, end); replacement = `${target.slice(b[bj].start, b[j - 1].end)} ${original}`; }
      else { rejected.push({ reason: 'empty_source' }); continue; }
    }
    // Existing consumers apply by string, not by offset. Expand the anchor
    // until it is unique in the learner text; never change every occurrence of
    // a common word by accident.
    const text = String(learnerText).toLowerCase();
    while (text.indexOf(original.toLowerCase()) !== text.lastIndexOf(original.toLowerCase())) {
      const left = [...a].reverse().find(t => t.end <= start);
      const right = a.find(t => t.start >= end);
      if (left) { const prefix = source.slice(left.start, start); start = left.start; original = prefix + original; replacement = prefix + replacement; }
      else if (right) { const suffix = source.slice(end, right.end); end = right.end; original += suffix; replacement += suffix; }
      else break;
    }
    if (text.indexOf(original.toLowerCase()) !== text.lastIndexOf(original.toLowerCase())) { rejected.push({ reason: 'ambiguous_source' }); continue; }
    const type = classify(removed, added, a[ai - 1]?.word, a[i]?.word);
    edits.push({ original, corrected_sentence: replacement, explanation: templates[type], error_category: type === 'article' ? 'article' : type === 'preposition' ? 'preposition' : type === 'agreement' ? 'subject_verb' : 'tense', severity: proposal?.severity ?? 'moderate', edit_type: type, removed, added });
  }
  return { edits, rejected };
}
