/** Compare words, not punctuation, spacing, case or curly apostrophes. */
export function sentenceWords(value) {
  return (String(value ?? '')
    .normalize('NFKC')
    .replace(/[‘’]/g, "'")
    .toLocaleLowerCase('en-GB')
    .match(/[\p{L}\p{N}]+(?:'[\p{L}\p{N}]+)*/gu) ?? []).join(' ');
}

/** The second answer is the first one again. An apostrophe inside a word counts
 * as a change, because "its" and "it's" are two words. */
export function sameSentenceWords(first, second) {
  const words = sentenceWords(first);
  return Boolean(words) && words === sentenceWords(second);
}

export function copiesExample(answer, examples) {
  const words = sentenceWords(answer);
  if (!words) return false;

  // Match the whole example at word boundaries, even when it was pasted with
  // its heading or an extra sentence. Do not reject a learner just for using
  // a starter or a few words that also appear in the example.
  const paddedAnswer = ` ${words} `;
  return examples.some((example) => {
    const exampleWords = sentenceWords(example);
    return Boolean(exampleWords) && paddedAnswer.includes(` ${exampleWords} `);
  });
}

/** Count complete thoughts separated by sentence punctuation or line breaks. */
export function grammarSentenceCount(answer) {
  const text = String(answer ?? '').trim()
    // A full stop in a familiar title is not the end of the learner's sentence.
    .replace(/\b(?:Mr|Mrs|Ms|Dr|Prof|St)\./gi, (title) => title.replace('.', '\uFFF0'));
  if (!text) return 0;
  return text.split(/(?<=[.!?])\s+|\n+/u).filter((part) => /[\p{L}\p{N}]/u.test(part)).length;
}

/** An authored sentence-count range; invalid/missing data fails closed. */
export function isSentenceCountValid(count, range) {
  return Number.isInteger(count)
    && Number.isInteger(range?.min)
    && Number.isInteger(range?.max)
    && range.min >= 1
    && range.max >= range.min
    && count >= range.min
    && count <= range.max;
}

/** British-English wording shared by task prompts, the checker and AI prompts. */
export function sentenceCountLabel(range) {
  if (!Number.isInteger(range?.min) || !Number.isInteger(range?.max) || range.min < 1 || range.max < range.min) return '';
  if (range.min === range.max) return `${range.min} ${range.min === 1 ? 'sentence' : 'sentences'}`;
  return `${range.min}–${range.max} sentences`;
}

/**
 * Why a sentence count was refused, in the learner's own terms.
 *
 * Naming both the number the task asks for and the number they wrote tells them
 * exactly what to change; "then press Check" told them to retry but not how.
 */
export function sentenceCountMessage(range, count) {
  const label = sentenceCountLabel(range);
  if (!label) return 'Follow the sentence number shown in the task.';
  const wrote = Number.isInteger(count) && count > 0
    ? ` You wrote ${count}.`
    : '';
  return `Write ${label}.${wrote}`;
}

export function hasUnfilledStarter(answer) {
  return /_{2,}/u.test(String(answer ?? ''));
}
