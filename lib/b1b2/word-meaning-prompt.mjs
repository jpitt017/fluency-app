/**
 * The short meaning and the Spanish for a saved word (task 49 · 6.2–6.3).
 *
 * The sentence always comes from the course text, never from the browser. The
 * model names the phrase the word belongs to; `readWordMeaning` accepts it only
 * when that phrase really stands around the word in the sentence.
 */
import { simplifyToB1B2 } from './level-guard.mjs';
import { textTokens } from '../curriculum/word-text.mjs';

export const WORD_MEANING_MODEL = 'openai/gpt-oss-20b';

export const WORD_MEANING_SYSTEM_PROMPT = `You explain one word from a course text to a Spanish adult who is learning English (CEFR B1-B2).
The word is between [[ and ]] in the sentence.

1. Is the word the name of a person or a place? Then return {"name": true} and nothing else.
2. Look at the words before and after it. Does the word belong to a phrase here? Then explain the whole phrase, not the word. A phrase can be:
   - a phrasal verb, or a verb or adjective with its preposition: in "It took time to get [[used]] to it" the phrase is "get used to";
   - a linking phrase: in "She came in [[spite]] of the rain" the phrase is "in spite of";
   - a fixed phrase for a place, a time or a way of doing something: in "We met by [[chance]]" the phrase is "by chance".
   Test it: put the meaning of the single word into the sentence. If the sentence is then wrong or strange, the word belongs to a phrase.
   If the word has its normal meaning on its own, explain only the word. Do not add words that are not part of a fixed phrase.
3. "text": the word or phrase exactly as it stands in the sentence, without the brackets. It must include the word in brackets.
4. "card": the same word or phrase in its dictionary form: verbs in the infinitive without "to", nouns in the singular ("gave up" is "give up").
5. "kind": what "card" is in this sentence: "verb" (also a phrasal verb or a phrase that starts with a verb), "noun", "adjective", "adverb" or "other".
6. "meaning": what it means in THIS sentence, in simple British English, at most 12 words. Use only common words that a B1 learner knows. Do not use the word itself. No full stop.
   The meaning must be the same kind of word as "card", so that it can take its place:
   - a verb gets a verb: "whisper" is "speak very quietly", not "when you speak very quietly" and not "a quiet way of speaking";
   - a noun gets a noun: "a neighbour" is "a person who lives near you";
   - an adjective gets an adjective or "that..." or "feeling...": "crowded" is "full of people";
   - an adverb says how, when or where: "suddenly" is "quickly and without warning".
   Never start with "when", "if" or "it means".
7. "spanish": the natural translation for this sentence, in Spanish from Spain, at most 6 words, and the same kind of word: a verb in the infinitive.

Return strictly valid JSON with no markdown:
{"name": false, "text": "get used to", "card": "get used to", "kind": "verb", "meaning": "become familiar with something new", "spanish": "acostumbrarse a"}`;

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

export const WORD_KINDS = ['verb', 'noun', 'adjective', 'adverb', 'other'];

/** A Spanish verb in the infinitive somewhere in the translation: "llover", "acostumbrarse a". */
const SPANISH_INFINITIVE = /(?<!\p{L})\p{L}*[aeií]r(?:se|me|te|nos|os|l[aeo]s?)?(?!\p{L})/iu;

/** What the app and the check on the real model both send. */
export const WORD_MEANING_SETTINGS = Object.freeze({ model: WORD_MEANING_MODEL, temperature: 0, maxCompletionTokens: 2048, reasoningEffort: 'medium' });

/** "as long as" is no meaning for "long": the word must not explain itself. */
function explainsItself(card, meaning) {
  const words = (value) => ` ${textTokens(value).map((token) => token.text.toLocaleLowerCase('en-GB')).join(' ')} `;
  return words(meaning).includes(words(card));
}

/** Is the meaning the same kind of word as the card? "When water falls" is not a verb. */
export function meaningFitsKind(kind, meaning, spanish) {
  if (!WORD_KINDS.includes(kind) || /^(?:when|if|it means|it is|it's)\b/i.test(meaning)) return false;
  if (kind === 'verb') {
    return !/^(?:a|an|the|something|someone|somebody|this|that|these|those|used|\w+ing)\b/i.test(meaning) && SPANISH_INFINITIVE.test(spanish);
  }
  if (kind === 'adjective' || kind === 'adverb') return !/^(?:a person|someone|somebody|something|to)\b/i.test(meaning);
  return kind !== 'noun' || !/^to\b/i.test(meaning);
}

/**
 * Check the model's answer. Returns { name: true }, the meaning with the
 * phrase's place in the sentence, or null when it cannot be trusted.
 */
export function readWordMeaning(parsed, sentence, word) {
  if (parsed?.name === true) return { name: true };
  const card = clean(parsed?.card, 60);
  const kind = String(parsed?.kind ?? '').trim().toLowerCase();
  let meaning = clean(simplifyToB1B2(clean(parsed?.meaning, 200) ?? '') || null, 200);
  // "to fall" and "fall" are both right for a verb; the cards leave "to" out.
  if (kind === 'verb' && meaning) meaning = meaning.replace(/^to\s+/i, '');
  const spanish = clean(parsed?.spanish, 120);
  const phrase = textTokens(clean(parsed?.text, 80) ?? '').map((token) => token.text);
  if (!card || !meaning || !spanish || !phrase.length || phrase.length > 7) return null;
  if (textTokens(card).length > 8 || explainsItself(card, meaning) || !meaningFitsKind(kind, meaning, spanish)) return null;
  const tokens = textTokens(sentence);
  for (let start = Math.max(0, word - phrase.length + 1); start <= word; start += 1) {
    if (phrase.every((text, offset) => tokens[start + offset] && same(tokens[start + offset].text, text))) {
      return { name: false, card, kind, meaning, spanish, start, end: start + phrase.length - 1 };
    }
  }
  return null;
}
