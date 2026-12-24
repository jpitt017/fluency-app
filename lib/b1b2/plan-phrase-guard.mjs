/**
 * Task 43 (F28): a model edit must not reword a correct phrase the learner
 * took from the course. Two kinds of phrase are protected, in every week:
 *
 * 1. Plan chunks, from every week's plan (weeks 1–32: speaking routes, lab
 *    topics and writing-lab starters): the step labels ("Something
 *    optional"), plan sentences with no open slot ("If you go, set off
 *    early"), and comma-ended openers ("All in all,", "Gradually,"), plus a
 *    list of discourse markers. Frames with a slot ("I'm going to…", "It
 *    started in…") are not protected: learners' errors sit in and around
 *    them. When the learner says a chunk exactly, an edit may add words or
 *    inflect a word ("look" → "looking") but must not remove or replace one
 *    ("Something optional is" → "An optional activity is").
 * 2. Step signposts: a sentence opener of up to four words before a comma
 *    that names a plan step ("For the rule,", "For a comparison,"). The
 *    learner is labelling the step; "As a rule" or "According to the rule"
 *    says something else.
 *
 * Articles never count, so "a advice" → "advice" stays possible. An edit that
 * produces a plan chunk or discourse marker from a one-word near miss
 * ("On my opinion" → "In my opinion") is a repair, not a rewording.
 */
// Finished lists, never the course files: browser code imports this module, and
// the writing bank holds the model answers. Built by scripts/build-browser-content.mjs.
import planPhrases from './plan-phrases.json' with { type: 'json' };

const ARTICLES = new Set(['a', 'an', 'the']);
const FILLERS = new Set(['er', 'erm', 'um', 'umm', 'uh', 'uhm', 'hmm', 'mm']);
// Words that alone do not make a phrase the learner chose: a chunk needs at
// least one word outside this set ("I have" and "Could you" are not chunks).
export const FUNCTION_WORDS = new Set([
  'a', 'an', 'the', 'i', 'you', 'he', 'she', 'it', 'we', 'they', 'me', 'him', 'her', 'us', 'them',
  'my', 'your', 'his', 'its', 'our', 'their', 'this', 'that', 'these', 'those', 'there', 'here',
  'am', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had', 'do', 'does', 'did',
  'can', 'could', 'will', 'would', 'shall', 'should', 'may', 'might', 'must', "i'm", "it's", "i'd",
  "i've", "i'll", "you're", "we're", "they're", "don't", "doesn't", "didn't", "isn't", "aren't",
  'to', 'of', 'in', 'on', 'at', 'for', 'with', 'by', 'from', 'about', 'into', 'up', 'out', 'as',
  'and', 'or', 'but', 'if', 'when', 'so', 'because', 'than', 'not', 'no', 'what', 'who', 'why',
  'how', 'where', 'which', 'some', 'any', 'all', 'one', 'it',
]);
// Discourse markers the course teaches across weeks; single words count.
export const DISCOURSE_MARKERS = [
  'First', 'Firstly', 'Second', 'Secondly', 'Third', 'Thirdly', 'Finally', 'Lastly', 'However',
  'Overall', 'Gradually', 'Also', 'Besides', 'Meanwhile', 'Moreover', 'Therefore', 'Instead',
  'First of all', 'After that', 'Apart from that', 'All in all', 'In my opinion', 'In my view',
  'In my experience', 'For example', 'For instance', 'On the one hand', 'On the other hand',
  'In conclusion', 'To sum up', 'As a result', 'Since then', 'In the end', 'At first', 'To be honest',
];

const wordsWithOffsets = (value) => [...String(value ?? '').toLowerCase().replace(/[’]/g, "'")
  .matchAll(/[\p{L}\d]+(?:'[\p{L}]+)?/gu)].map((m) => ({ word: m[0], start: m.index, end: m.index + m[0].length }));
export const wordsOf = (value) => wordsWithOffsets(value).map((w) => w.word);

// A signpost opens like a label, not a clause: "For the rule,", "As for the
// rules,", "My advice,", "Another fact,". "She don't like flying," is a clause.
const SIGNPOST_START = new Set(['for', 'as', 'about', 'regarding', 'concerning', 'on', 'in', 'my', 'our', 'the',
  'a', 'an', 'one', 'another', 'and', 'then', 'now', 'next', 'first', 'second', 'third', 'finally', 'lastly']);

// Forms of one word: "look"/"looking", "get"/"got", "don't"/"doesn't".
const IRREGULAR_FAMILIES = [
  ['be', 'am', 'is', 'are', 'was', 'were', 'been', 'being', "i'm", "it's", "'s"],
  ['have', 'has', 'had', 'having', "i've"], ['do', 'does', 'did', 'done', 'doing', "don't", "doesn't", "didn't"],
  ['get', 'gets', 'got', 'gotten', 'getting'], ['go', 'goes', 'went', 'gone', 'going'],
  ['make', 'made'], ['take', 'took', 'taken'], ['find', 'found'], ['feel', 'felt'], ['tell', 'told'],
];
function sameWord(a, b) {
  if (a === b) return true;
  if (IRREGULAR_FAMILIES.some((family) => family.includes(a) && family.includes(b))) return true;
  const short = a.length <= b.length ? a : b, long = a.length <= b.length ? b : a;
  return short.length >= 3 && long.startsWith(short.replace(/e$/, '')) && /^(?:s|es|ed|d|ing|er|est|ly)?$/.test(long.slice(short.replace(/e$/, '').length));
}

let cache = null;
function tables() {
  if (!cache) {
    const chunks = planPhrases.chunks.map(({ text, needsComma }) => ({ words: text.split(' '), needsComma }));
    cache = { chunks, chunkKeys: new Set(planPhrases.chunks.map((chunk) => chunk.text)), stepWords: new Set(planPhrases.stepWords) };
  }
  return cache;
}

/** The protected chunks, for tests and the audit. */
export function protectedPlanChunks() {
  return tables().chunks.map((chunk) => chunk.words.join(' '));
}

/** Protected word ranges [first, last] (inclusive word indexes) in the source. */
function protectedRanges(source, words) {
  const { chunks, stepWords } = tables();
  const ranges = [];
  for (const { words: chunk, needsComma } of chunks) {
    for (let i = 0; i + chunk.length <= words.length; i += 1) {
      if (words[i].word !== chunk[0]) continue;
      if (!chunk.every((w, k) => words[i + k].word === w)) continue;
      const last = i + chunk.length - 1;
      if (needsComma && !/^\s*,/.test(source.slice(words[last].end))) continue;
      ranges.push({ first: i, last, kind: 'plan' });
    }
  }
  // Step signposts: a sentence opener of up to four words, ended by a comma.
  for (let i = 0; i < words.length; i += 1) {
    // A sentence start, or a word after opening fillers ("Er, the second question,").
    let k = i;
    while (k > 0 && FILLERS.has(words[k - 1].word) && /^[\s,]*$/.test(source.slice(words[k - 1].end, words[k].start))) k -= 1;
    const startsSentence = k === 0 || /[.!?]\s*$/.test(source.slice(words[k - 1].end, words[k].start));
    if (!startsSentence || FILLERS.has(words[i].word)) continue;
    for (let last = i; last < Math.min(words.length, i + 4); last += 1) {
      const gap = source.slice(words[last].end, words[last + 1]?.start ?? source.length);
      if (/[.!?]/.test(gap)) break;
      if (gap.includes(',')) {
        const opener = words.slice(i, last + 1);
        if (SIGNPOST_START.has(opener[0].word) && opener.some((w) => stepWords.has(w.word))) ranges.push({ first: i, last, kind: 'signpost' });
        break;
      }
    }
  }
  return ranges;
}

/** How many times `needle` occurs contiguously in `haystack` (word forms count). */
function occurrences(needle, haystack) {
  let count = 0;
  for (let i = 0; i + needle.length <= haystack.length; i += 1) {
    if (needle.every((w, k) => sameWord(haystack[i + k], w))) count += 1;
  }
  return count;
}

const withoutArticles = (list) => list.filter((w) => !ARTICLES.has(w) && !FILLERS.has(w));

/**
 * True when the edit rewords a plan chunk or step signpost the learner said:
 * applied to the learner's text, it removes or replaces one of the phrase's
 * words, or pushes a word in straight after it ("Something optional is" →
 * "Something optional activity is"). Adding words before the phrase or
 * changing a word's form ("look" → "looking") is not rewording; articles
 * never count. `context` is the learner's whole text.
 */
export function rewordsPlanPhrase(before, after, context) {
  const beforeText = String(before ?? '');
  const afterText = String(after ?? '');
  let source = String(context ?? '');
  let at = source.toLowerCase().replace(/[’]/g, "'").indexOf(beforeText.toLowerCase().replace(/[’]/g, "'"));
  if (at < 0 || !beforeText.trim()) { source = beforeText; at = 0; }
  const spanStart = at, spanEnd = at + beforeText.length;
  const words = wordsWithOffsets(source);
  const oldWords = withoutArticles(words.map((w) => w.word));
  const newWords = withoutArticles(wordsOf(source.slice(0, spanStart) + afterText + source.slice(spanEnd)));
  const beforeWords = wordsOf(beforeText);
  const afterWords = wordsOf(afterText);
  const { chunkKeys } = tables();
  for (const range of protectedRanges(source, words)) {
    // After a comma ("Since then, I am living") the next word is the
    // learner's own sentence and may be repaired; otherwise it must stay.
    const closed = !/^\s*,/.test(source.slice(words[range.last].end));
    const next = closed ? words.slice(range.last + 1).find((w) => !FILLERS.has(w.word)) : undefined;
    const touchEnd = words[range.last + 1]?.start ?? source.length;
    if (!(spanStart < touchEnd && spanEnd > words[range.first].start)) continue;
    // The phrase, plus the word after it when there is one: both must survive.
    const phrase = words.slice(range.first, range.last + 1).map((w) => w.word);
    const withNext = withoutArticles(next ? [...phrase, next.word] : phrase);
    if (!withNext.length || occurrences(withNext, newWords) >= occurrences(withNext, oldWords)) continue;
    // A one-word near miss repaired into a course phrase is a repair
    // ("On my opinion," → "In my opinion,").
    const removed = withoutArticles(beforeWords.filter((w) => !afterWords.includes(w)));
    const padded = (list) => ` ${list.join(' ')} `;
    const producesChunk = [...chunkKeys].some((key) => padded(afterWords).includes(` ${key} `) && !padded(beforeWords).includes(` ${key} `));
    if (removed.length <= 1 && producesChunk
      && (range.kind === 'plan' || DISCOURSE_MARKERS.some((m) => padded(afterWords).includes(` ${wordsOf(m).join(' ')} `)))) continue;
    return true;
  }
  return false;
}
