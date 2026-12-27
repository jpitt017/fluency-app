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

const SENTENCE_END = /[.!?…\n]/;

/**
 * One changed place, cut at the sentence ends and new lines in it, so that
 * added words stay on the side where the proposal has them: "Leeds. Is" →
 * "Leeds. It is", never "Leeds It. Is".
 *
 * Words `from`–`to` of the source become words `newFrom`–`newTo` of the target.
 * Each part says whether a sentence end stands just before it (`afterEnd`).
 * Returns null when the added words have no safe place.
 *
 * @param {{ text: string, words: { start: number, end: number }[], from: number, to: number }} source
 * @param {{ text: string, words: { start: number, end: number }[], from: number, to: number }} target
 */
export function sentenceParts(source, target) {
  const whole = [{ from: source.from, to: source.to, newFrom: target.from, newTo: target.to, afterEnd: false }];
  if (target.from === target.to) return whole;
  // The gaps between two words that hold a sentence end. The end of the text is one too.
  const ends = ({ text, words, from, to }) => {
    const found = [];
    for (let k = Math.max(from, 1); k <= to; k += 1) {
      if (k === words.length || SENTENCE_END.test(text.slice(words[k - 1].end, words[k].start))) found.push(k);
    }
    return found;
  };
  const old = ends(source), next = ends(target);
  if (old.length !== next.length) return target.to - target.from > source.to - source.from ? null : whole;
  const parts = [];
  let from = source.from, newFrom = target.from, afterEnd = false;
  for (let k = 0; k <= old.length; k += 1) {
    const to = old[k] ?? source.to, newTo = next[k] ?? target.to;
    if (from < to || newFrom < newTo) parts.push({ from, to, newFrom, newTo, afterEnd });
    from = to; newFrom = newTo; afterEnd = true;
  }
  return parts;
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
  const addEdit = ({ from, to, newFrom, newTo, afterEnd }) => {
    const removed = a.slice(from, to).map(t => t.word), added = b.slice(newFrom, newTo).map(t => t.word);
    let original, replacement, start, end;
    if (removed.length) {
      start = a[from].start; end = a[to - 1].end;
      original = source.slice(start, end);
      replacement = added.length ? target.slice(b[newFrom].start, b[newTo - 1].end) : '';
      if (!replacement) {
        if (from > 0 && a[from - 1].end <= start) { replacement = source.slice(a[from - 1].start, a[from - 1].end); start = a[from - 1].start; original = source.slice(start, end); }
        else if (to < n) { replacement = source.slice(a[to].start, a[to].end); end = a[to].end; original = source.slice(start, end); }
        else { rejected.push({ reason: 'empty_result' }); return; }
      }
    } else {
      // An article belongs to the following noun, not the preceding verb.
      // Keeping that anchor makes the grammar independently checkable.
      // After a sentence end the added words belong to the word that follows.
      // Its first letter is as in the proposal: "Love this city" → "I love this city".
      if (afterEnd && to < n) {
        start = a[to].start; end = a[to].end; original = source.slice(start, end);
        const next = target.charAt(b[newTo].start) === original.charAt(0).toLowerCase() ? original.charAt(0).toLowerCase() + original.slice(1) : original;
        replacement = `${target.slice(b[newFrom].start, b[newTo - 1].end)} ${next}`;
      }
      else if (added.length === 1 && /^(?:a|an|the)$/.test(added[0]) && from < n) { start = a[from].start; end = a[from].end; original = source.slice(start, end); replacement = `${target.slice(b[newFrom].start, b[newTo - 1].end)} ${original}`; }
      else if (from > 0) { start = a[from - 1].start; end = a[from - 1].end; original = source.slice(start, end); replacement = `${original} ${target.slice(b[newFrom].start, b[newTo - 1].end)}`; }
      else if (from < n) { start = a[from].start; end = a[from].end; original = source.slice(start, end); replacement = `${target.slice(b[newFrom].start, b[newTo - 1].end)} ${original}`; }
      else { rejected.push({ reason: 'empty_source' }); return; }
    }
    // Existing consumers apply by string, not by offset. Expand the anchor
    // until it is unique in the learner text; never change every occurrence of
    // a common word by accident.
    const text = String(learnerText).toLowerCase();
    const startsSentence = afterEnd && !removed.length;
    while (text.indexOf(original.toLowerCase()) !== text.lastIndexOf(original.toLowerCase())) {
      const left = [...a].reverse().find(t => t.end <= start);
      const right = a.find(t => t.start >= end);
      if (left && !(right && startsSentence)) { const prefix = source.slice(left.start, start); start = left.start; original = prefix + original; replacement = prefix + replacement; }
      else if (right) { const suffix = source.slice(end, right.end); end = right.end; original += suffix; replacement += suffix; }
      else break;
    }
    if (text.indexOf(original.toLowerCase()) !== text.lastIndexOf(original.toLowerCase())) { rejected.push({ reason: 'ambiguous_source' }); return; }
    const type = classify(removed, added, a[from - 1]?.word, a[to]?.word);
    edits.push({ original, corrected_sentence: replacement, explanation: templates[type], error_category: type === 'article' ? 'article' : type === 'preposition' ? 'preposition' : type === 'agreement' ? 'subject_verb' : 'tense', severity: proposal?.severity ?? 'moderate', edit_type: type, removed, added });
  };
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
    const parts = sentenceParts({ text: source, words: a, from: ai, to: i }, { text: target, words: b, from: bj, to: j });
    if (!parts) { rejected.push({ reason: 'sentence_end' }); continue; }
    for (const part of parts) addEdit(part);
  }
  return { edits, rejected };
}
