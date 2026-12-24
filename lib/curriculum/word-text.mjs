/**
 * The words of a course text, for "Tap a word to save it" (task 49 · Phase 6).
 *
 * Browser-safe and shared: the page numbers the words of a text exactly as the
 * server does, so a tap sends only a number. The server finds the word and its
 * sentence in its own copy of the text.
 */

/** Every word of a text with its place: [{ index, text, start, end }]. */
export function textTokens(text) {
  return [...String(text ?? '').matchAll(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu)]
    .map((match, index) => ({ index, text: match[0], start: match.index, end: match.index + match[0].length }));
}

/**
 * The speaker of a script line ("Ellie: …"). A speaker comes back; a label that
 * stands once, such as "Bills:" or "Subject:", is ordinary text.
 */
function speakerOf(source, line) {
  const match = line.match(/^\s*(\p{Lu}[\p{L}' ]{0,30}):\s+/u);
  return match && `\n${source}`.split(`\n${match[1]}:`).length > 2 ? { name: match[1], length: match[0].length } : null;
}

/** The sentences of a text with their places, without speaker names. */
export function sentenceRanges(text) {
  const source = String(text ?? '');
  const ranges = [];
  for (const line of source.matchAll(/[^\n]+/g)) {
    const skip = speakerOf(source, line[0])?.length ?? 0;
    for (const match of line[0].slice(skip).matchAll(/(?:[^.!?…]|\.(?=\d))+(?:[.!?…]+["”’']?|$)/gu)) {
      const sentence = match[0].replace(/\s+/g, ' ').trim();
      if (sentence) ranges.push({ start: line.index + skip + match.index, end: line.index + skip + match.index + match[0].length, sentence });
    }
  }
  return ranges;
}

/** The sentence a word stands in, or '' for a speaker name. */
export function sentenceOf(text, token) {
  return sentenceRanges(text).find((range) => token.start >= range.start && token.end <= range.end)?.sentence ?? '';
}

const baseName = (word) => word.replace(/['’]s$/u, '').toLocaleLowerCase('en-GB');

/** Words with a capital letter inside a sentence that are not names of people or places. */
const NOT_NAMES = new Set((
  'i dear english spanish british french german italian european american roman romans christmas easter unesco hr uk-based '
  + 'monday tuesday wednesday thursday friday saturday sunday mondays tuesdays wednesdays thursdays fridays saturdays sundays '
  + 'january february march april may june july august september october november december'
).split(' '));
/** Names in the course texts that only ever stand first in a sentence. */
const FIRST_WORD_NAMES = ['lucía', 'priya'];

/**
 * The numbers of the words that name a person or a place: they cannot be saved.
 * A capital letter inside a sentence, or a speaker's name, marks a name; the
 * same word is then a name at the start of a sentence too.
 */
export function nameTokens(text) {
  const source = String(text ?? '');
  const tokens = textTokens(source);
  const names = new Set(FIRST_WORD_NAMES);
  for (const line of source.matchAll(/[^\n]+/g)) {
    const speaker = speakerOf(source, line[0]);
    if (speaker) names.add(baseName(speaker.name));
  }
  const capital = (token) => /^\p{Lu}/u.test(token.text);
  for (const token of tokens) {
    if (!capital(token) || /^I(?:['’]|$)/u.test(token.text) || NOT_NAMES.has(baseName(token.text))) continue;
    const before = source.slice(0, token.start).trimEnd();
    const first = !before || /[.!?…:“”"'‘—]$/u.test(before) || /\n\s*$/.test(source.slice(0, token.start));
    if (!first) names.add(baseName(token.text));
  }
  return new Set(tokens.filter((token) => capital(token) && names.has(baseName(token.text))).map((token) => token.index));
}

/** Can this word be saved at all? A number on its own cannot. */
export const isWord = (token) => /\p{L}/u.test(token?.text ?? '');

/** What the panel and the server call the word: no capital at the start of a sentence. */
export function plainWord(text, token) {
  const first = sentenceRanges(text).some((range) => textTokens(String(text).slice(range.start, range.end))[0]?.start === token.start - range.start);
  return first && !/^(?:I(?:['’]|$)|\p{Lu}{2})/u.test(token.text) ? token.text[0].toLocaleLowerCase('en-GB') + token.text.slice(1) : token.text;
}
