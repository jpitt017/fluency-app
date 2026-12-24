/**
 * The short meaning and the Spanish for a saved word (task 49 · 6.2–6.3).
 *
 * The sentence always comes from the course text, never from the browser. The
 * model names the phrase the word belongs to; `readWordMeaning` accepts it only
 * when that phrase really stands around the word in the sentence.
 */
import { simplifyToB1B2 } from './level-guard.mjs';
import { textTokens } from '../curriculum/word-text.mjs';
import { regularPastForm, verbForParticiple, verbForPast } from '../curriculum/past-participles.mjs';

export const WORD_MEANING_MODEL = 'openai/gpt-oss-120b';
/** The small model answers only when the large one has failed twice (task 50). */
export const WORD_MEANING_MODELS = Object.freeze([WORD_MEANING_MODEL, WORD_MEANING_MODEL, 'openai/gpt-oss-20b']);

export const WORD_MEANING_SYSTEM_PROMPT = `You explain one word from a course text to a Spanish adult who is learning English (CEFR B1-B2).
The word is between [[ and ]] in the sentence.

1. Is the word the name of a person or a place? Then return {"name": true} and nothing else.
2. Look at the words before and after it. Does the word belong to a phrase here? Then explain the whole phrase, not the word. A phrase can be:
   - a phrasal verb, or a verb or adjective with its preposition: in "It took time to get [[used]] to it" the phrase is "get used to";
   - a linking phrase: in "She came in [[spite]] of the rain" the phrase is "in spite of";
   - a fixed phrase for a place, a time or a way of doing something: in "We met by [[chance]]" the phrase is "by chance".
   - a verb with a time or a noun that together name one thing people do: in "She often works [[weekends]]" the phrase is "work weekends": the meaning of "weekend" alone does not explain it. "Work nights" is a phrase in the same way.
   Test it: put the meaning of the single word into the sentence. If the sentence is then wrong or strange, the word belongs to a phrase.
   If the word has its normal meaning on its own, explain only the word. Do not add words that are not part of a fixed phrase:
   - in "Hand it in before the [[deadline]]" the card is "deadline", not "before the deadline";
   - in "Soup is [[served]] with bread" the card is "serve", not "serve with": the word after "with" can change. Keep the preposition only when the verb needs it for this meaning ("get used to", "apply for").
3. "text": the word or phrase exactly as it stands in the sentence, without the brackets. It must include the word in brackets.
4. "card": the same word or phrase in its dictionary form: verbs in the infinitive without "to", nouns in the singular ("gave up" is "give up"). A noun inside a fixed phrase keeps its plural: "they took turns" is "take turns", never "take turn".
5. "kind": what "card" is in this sentence: "verb" (also a phrasal verb or a phrase that starts with a verb), "noun", "adjective", "adverb" or "other".
6. "meaning": what it means in THIS sentence, in simple British English, at most 12 words. Use only common words that a B1 learner knows, easier than the word itself. Do not use the word itself. No full stop.
   The meaning must be the same kind of word as "card", so that it can take its place:
   - a verb gets a verb: "whisper" is "speak very quietly", not "when you speak very quietly" and not "a quiet way of speaking". "card" is a base verb, so the meaning is a base verb too, also when the sentence is in the past or the passive: for "whispered" it is still "speak very quietly", never "spoke very quietly"; for "is locked" it is "close with a key", never "closed with a key";
   - a noun gets a noun: "a neighbour" is "a person who lives near you";
   - an adjective gets an adjective or "that..." or "feeling...": "crowded" is "full of people";
   - an adverb, or a phrase for a place or a time, says how, when or where: "suddenly" is "quickly and without warning", "round the corner" is "very near here".
   Say what this thing or action really is here, not a wider idea: a "timetable" is "a list of times", not "a plan".
   Never start with "when", "if" or "it means".
7. "spanish": what a person in Spain would really say in this sentence, at most 6 words. Not word for word, and not Latin American Spanish: "miss someone" is "echar de menos", not "extrañar"; "computer" is "ordenador".
   It must be the same kind of word as "card", and mean the same as "meaning":
   - a verb is a verb in the infinitive, with its preposition if it needs one: "face a problem" is "enfrentarse a";
   - a noun is a noun for the same thing: "timetable" is "horario". Name the whole thing, not one part of it: a "rota" (a list of who does what and when) is "cuadro de turnos", not "turno", which is only one person's turn;
   - an adjective is an adjective;
   - an adverb or a phrase for a place or a time is never a verb: "round the corner" is "a la vuelta de la esquina", not "estar cerca".
Before you answer, put "card" and then "spanish" into the sentence. Both must fit there and say the same thing.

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
export const WORD_MEANING_SETTINGS = Object.freeze({ model: WORD_MEANING_MODEL, models: WORD_MEANING_MODELS, temperature: 0, maxCompletionTokens: 2048, reasoningEffort: 'medium' });

/** "as long as" is no meaning for "long": the word must not explain itself. */
function explainsItself(card, meaning) {
  const words = (value) => ` ${textTokens(value).map((token) => token.text.toLocaleLowerCase('en-GB')).join(' ')} `;
  return words(meaning).includes(words(card));
}

/** Words that people in Spain do not use for these things. */
const NOT_FROM_SPAIN = /(?<!\p{L})(?:extrañar(?:se|l[aeo]s?)?|computadoras?|platicar|rentar|jugos?|boletos?|elevador(?:es)?)(?!\p{L})/iu;
/** "estar cerca", "acercarse": a verb cannot stand for an adverb or a linking phrase. */
const STARTS_WITH_INFINITIVE = /^(?!ayer(?!\p{L}))\p{L}+[aeií]r(?:se)?(?!\p{L})/iu;

/** Is the Spanish from Spain, and the same kind of word as the card? */
export function spanishFitsKind(kind, spanish) {
  if (NOT_FROM_SPAIN.test(spanish)) return false;
  return !(kind === 'adverb' || kind === 'other') || !STARTS_WITH_INFINITIVE.test(spanish);
}

const DETERMINER = /^(?:a|an|the|my|your|his|her|its|our|their|this|that|these|those)$/;
/** "before the deadline" is no noun, and "take turns" has no singular. */
export function cardFitsText(kind, card, text) {
  const words = (value) => textTokens(value).map((token) => token.text.toLocaleLowerCase('en-GB'));
  const inCard = words(card), inText = words(text);
  if (kind === 'noun') return inCard.length < 2 || !(DETERMINER.test(inCard[0]) || /^(?:in|on|at|by|before|after|for|with|from|to|of|until|during)$/.test(inCard[0]));
  return kind !== 'verb' || !inCard.some((word, i) => i > 0 && !inText.includes(word) && !DETERMINER.test(inCard[i - 1])
    && (inText.includes(`${word}s`) || inText.includes(`${word}es`)));
}

/** "face" is "deal with", never "dealt with"; "serve" is never "given to eat". */
export function meaningIsPast(meaning) {
  const first = textTokens(meaning)[0]?.text.toLocaleLowerCase('en-GB') ?? '';
  const irregular = [verbForPast(first), verbForParticiple(first)].filter(Boolean);
  if (irregular.length) return irregular.every((verb) => verb.base !== first);
  // Past forms that the course's own verb list does not have.
  if (/^(?:was|were|had|did|went|dealt|laid|bent|bound|hung|lit|rose|shook|struck|swept|threw|thrown|wept|wound)$/.test(first)) return true;
  return /[^e]ed$/.test(first) && [first.slice(0, -1), first.slice(0, -2), first.slice(0, -3), first.replace(/ied$/, 'y')]
    .some((base) => base.length > 1 && base !== first && regularPastForm(base) === first);
}

/** A "turno" is one person's turn; the list on the wall is a "cuadro de turnos". */
export function spanishNamesPart(meaning, spanish) {
  return /\b(?:list|schedule|timetable|table|chart|plan)\b/i.test(meaning) && /^(?:(?:el|los|un|unos)\s+)?turnos?$/i.test(spanish);
}

/** "I work nights" is one phrase: "night" alone says nothing about the work. */
const WORK_TIMES = /^(?:nights|days|weekends|evenings|mornings|shifts)$/i;
function splitsWorkTimes(card, sentence, word) {
  const tokens = textTokens(sentence).map((token) => token.text);
  const works = (text) => /^work(?:s|ed|ing)?$/i.test(text ?? '');
  const inPhrase = WORK_TIMES.test(tokens[word] ?? '') && works(tokens[word - 1]) || works(tokens[word]) && WORK_TIMES.test(tokens[word + 1] ?? '');
  return inPhrase && !/^work (?:nights|days|weekends|evenings|mornings|shifts)$/i.test(card);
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
  if (textTokens(card).length > 8 || explainsItself(card, meaning) || !meaningFitsKind(kind, meaning, spanish)
    || !spanishFitsKind(kind, spanish) || !cardFitsText(kind, card, parsed.text)
    || kind === 'verb' && meaningIsPast(meaning) || spanishNamesPart(meaning, spanish) || splitsWorkTimes(card, sentence, word)) return null;
  const tokens = textTokens(sentence);
  for (let start = Math.max(0, word - phrase.length + 1); start <= word; start += 1) {
    if (phrase.every((text, offset) => tokens[start + offset] && same(tokens[start + offset].text, text))) {
      return { name: false, card, kind, meaning, spanish, start, end: start + phrase.length - 1 };
    }
  }
  return null;
}
