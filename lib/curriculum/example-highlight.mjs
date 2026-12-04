/**
 * Work out which words in a vocabulary example should be bold.
 *
 * The key is the answer the learner has just seen, so an exact phrase match is
 * preferred. If the example uses an inflected or separated form ("made a lot
 * of progress" for "make progress"), each meaningful key word is highlighted
 * instead. The text itself is never changed, only the bold ranges.
 *
 * Pure and client-safe: the same helper renders the example and is exercised
 * in CI.
 */

const WORD_PATTERN = /[\p{L}]+(?:['’\-][\p{L}]+)*/gu;

// Words that do not identify the vocabulary item on their own. Prepositions
// and particles (to, on, with, up, round…) stay meaningful because they are
// often the point of the phrase.
const SKIP_WORDS = new Set([
  'a', 'an', 'the', 'my', 'your', 'our', 'their', 'his', 'her', 'its',
  'this', 'that', 'these', 'those', 'i', 'you', 'he', 'she', 'we', 'they',
  'me', 'him', 'us', 'them', 'and', 'or', 'but', 'so', 'because',
  'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'do', 'does', 'did', 'have', 'has', 'had',
]);

const IRREGULAR_FORMS = {
  be: ['am', 'is', 'are', 'was', 'were', 'been', 'being'],
  have: ['has', 'had', 'having'],
  do: ['does', 'did', 'done', 'doing'],
  make: ['made', 'making'],
  take: ['took', 'taken', 'taking'],
  get: ['got', 'gotten', 'getting'],
  go: ['went', 'gone', 'going'],
  come: ['came', 'coming'],
  leave: ['left', 'leaving'],
  buy: ['bought', 'buying'],
  bring: ['brought', 'bringing'],
  teach: ['taught', 'teaching'],
  think: ['thought', 'thinking'],
  say: ['said', 'saying'],
  see: ['saw', 'seen', 'seeing'],
  eat: ['ate', 'eaten', 'eating'],
  drink: ['drank', 'drunk', 'drinking'],
  write: ['wrote', 'written', 'writing'],
  speak: ['spoke', 'spoken', 'speaking'],
  know: ['knew', 'known', 'knowing'],
  find: ['found', 'finding'],
};

function wordsIn(value) {
  return [...String(value ?? '').matchAll(WORD_PATTERN)].map((match) => match[0]);
}

function normalize(word) {
  return String(word ?? '').toLocaleLowerCase('en-GB').replace(/[’‘]/g, "'");
}

function formsFor(word) {
  const base = normalize(word);
  const forms = new Set([base]);
  for (const form of IRREGULAR_FORMS[base] ?? []) forms.add(form);
  if (base.length > 2) {
    forms.add(`${base}s`);
    forms.add(`${base}es`);
    if (base.endsWith('e')) {
      forms.add(`${base}d`);
      forms.add(`${base.slice(0, -1)}ing`);
    } else {
      forms.add(`${base}ed`);
      forms.add(`${base}ing`);
    }
    if (/[^aeiou]y$/.test(base)) {
      forms.add(`${base.slice(0, -1)}ied`);
      forms.add(`${base.slice(0, -1)}ies`);
    }
    if (/^[^aeiou][aeiou][^aeiou]$/.test(base)) {
      const doubled = `${base}${base.at(-1)}`;
      forms.add(`${doubled}ed`);
      forms.add(`${doubled}ing`);
    }
  }
  return forms;
}

/** True when the example's word is the key word or one of its usual forms. */
export function wordsMatch(exampleWord, keyWord) {
  const example = normalize(exampleWord);
  const key = normalize(keyWord);
  if (!example || !key) return false;
  if (example === key) return true;
  return formsFor(key).has(example) || formsFor(example).has(key);
}

function markedWordIndexes(example, phrase) {
  const words = [...String(example ?? '').matchAll(WORD_PATTERN)].map((match) => ({
    text: match[0],
    start: match.index,
    end: match.index + match[0].length,
  }));
  const cleanPhrase = String(phrase ?? '').replace(/\s*\([^)]*\)/g, ' ').trim();
  const keyWords = wordsIn(cleanPhrase);
  const marked = new Set();
  if (!words.length || !keyWords.length) return { words, marked };

  // Prefer the whole phrase, so "a" or "the" inside it is bold too.
  for (let start = 0; start + keyWords.length <= words.length; start += 1) {
    if (keyWords.every((word, offset) => wordsMatch(words[start + offset].text, word))) {
      for (let offset = 0; offset < keyWords.length; offset += 1) marked.add(start + offset);
      return { words, marked };
    }
  }

  // Otherwise highlight each meaningful key word wherever it appears.
  for (const keyWord of keyWords) {
    if (SKIP_WORDS.has(normalize(keyWord))) continue;
    for (let index = 0; index < words.length; index += 1) {
      if (wordsMatch(words[index].text, keyWord)) marked.add(index);
    }
  }
  return { words, marked };
}

/** The example words that will be bold, in reading order. */
export function highlightedWords(example, phrase) {
  const { words, marked } = markedWordIndexes(example, phrase);
  return [...marked].sort((a, b) => a - b).map((index) => words[index].text);
}

/**
 * The example as plain and bold ranges. Joining the ranges reproduces the
 * original string exactly, so highlighting never rewrites the author's text.
 */
export function highlightSegments(example, phrase) {
  const text = String(example ?? '');
  const { words, marked } = markedWordIndexes(text, phrase);
  if (!marked.size) return [{ text, bold: false }];

  const ranges = [];
  for (const index of [...marked].sort((a, b) => a - b)) {
    const word = words[index];
    const previous = ranges.at(-1);
    if (previous && index === previous.lastIndex + 1) {
      previous.end = word.end;
      previous.lastIndex = index;
    } else {
      ranges.push({ start: word.start, end: word.end, lastIndex: index });
    }
  }

  const segments = [];
  let cursor = 0;
  for (const range of ranges) {
    if (range.start > cursor) segments.push({ text: text.slice(cursor, range.start), bold: false });
    segments.push({ text: text.slice(range.start, range.end), bold: true });
    cursor = range.end;
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor), bold: false });
  return segments;
}
