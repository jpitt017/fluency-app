/**
 * The short meaning and the Spanish for a saved word (task 49 · 6.2–6.3).
 *
 * The sentence always comes from the course text, never from the browser. The
 * model names the phrase the word belongs to; `readWordMeaning` accepts it only
 * when that phrase really stands around the word in the sentence.
 */
import { simplifyToB1B2 } from './level-guard.mjs';
import { textTokens } from '../curriculum/word-text.mjs';

export const WORD_MEANING_SYSTEM_PROMPT = `You explain one word from a course text to a Spanish adult who is learning English (CEFR B1-B2).
The word is between [[ and ]] in the sentence.

1. Is the word the name of a person or a place? Then return {"name": true} and nothing else.
2. Does the word belong to a phrase here (a phrasal verb, a fixed expression, or a verb or adjective with its preposition)? Then explain the whole phrase, not the word. In "It took time to get [[used]] to it" the phrase is "get used to".
   If the word has its normal meaning on its own, explain only the word. Do not add words that are not part of a fixed phrase.
3. "text": the word or phrase exactly as it stands in the sentence, without the brackets. It must include the word in brackets.
4. "card": the same word or phrase in its dictionary form: verbs in the infinitive without "to", nouns in the singular ("gave up" is "give up").
5. "meaning": what it means in THIS sentence, in simple British English, at most 12 words. Do not use the word itself. No full stop.
6. "spanish": the natural translation for this sentence, in Spanish from Spain, at most 6 words.

Return strictly valid JSON with no markdown:
{"name": false, "text": "get used to", "card": "get used to", "meaning": "become familiar with something new", "spanish": "acostumbrarse a"}`;

/** The sentence with the tapped word marked. `word` is its place in the sentence. */
export function wordMeaningMessages(sentence, word) {
  const token = textTokens(sentence)[word];
  if (!token) throw new Error('The word is not in the sentence.');
  const marked = `${sentence.slice(0, token.start)}[[${token.text}]]${sentence.slice(token.end)}`;
  return [
    { role: 'system', content: WORD_MEANING_SYSTEM_PROMPT },
    { role: 'user', content: `Sentence: ${marked}` },
  ];
}

const clean = (value, max) => {
  const line = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().replace(/[.;,]+$/, '') : '';
  return line && line.length <= max ? line : null;
};
const same = (a, b) => a.toLocaleLowerCase('en-GB').replace(/’/g, "'") === b.toLocaleLowerCase('en-GB').replace(/’/g, "'");

/**
 * Check the model's answer. Returns { name: true }, the meaning with the
 * phrase's place in the sentence, or null when it cannot be trusted.
 */
export function readWordMeaning(parsed, sentence, word) {
  if (parsed?.name === true) return { name: true };
  const card = clean(parsed?.card, 60);
  const meaning = clean(simplifyToB1B2(clean(parsed?.meaning, 200) ?? '') || null, 200);
  const spanish = clean(parsed?.spanish, 120);
  const phrase = textTokens(clean(parsed?.text, 80) ?? '').map((token) => token.text);
  if (!card || !meaning || !spanish || !phrase.length || phrase.length > 7) return null;
  if (textTokens(card).length > 8 || same(meaning, card)) return null;
  const tokens = textTokens(sentence);
  for (let start = Math.max(0, word - phrase.length + 1); start <= word; start += 1) {
    if (phrase.every((text, offset) => tokens[start + offset] && same(tokens[start + offset].text, text))) {
      return { name: false, card, meaning, spanish, start, end: start + phrase.length - 1 };
    }
  }
  return null;
}
