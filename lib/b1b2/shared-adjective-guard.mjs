/**
 * "I feel sorry for him, and very grateful to you" is correct: one subject and
 * one verb cover both adjectives. Changing it to "and I am very grateful" fixes
 * nothing. "I went home and very tired" has no be or feel to share, so that one
 * is still corrected. "but was very happy", with no new subject, is the same case.
 *
 * The check is narrow on purpose. When the two parts may not share the verb
 * (another person, another time, another verb between them), it says nothing
 * and the other checks decide.
 */
import { verbForPast } from '../curriculum/past-participles.mjs';
import { isBaseVerb } from '../curriculum/grammar-use-it-target-check.mjs';

export const SHARED_ADJECTIVE = 'shared_be_adjective';

const ADJECTIVES = new Set(`afraid alone amazed amazing amused angry annoyed annoying anxious ashamed asleep awake aware awful bad beautiful better big bored boring brave bright brilliant brown busy calm
  certain charming cheap cheerful clean clear clever close cold comfortable common confident confused cool crazy crowded curious cute dangerous dark dead deep delicious depressed different difficult dirty
  disappointed disappointing dry early easy elegant embarrassed embarrassing empty excellent excited exciting exhausted exhausting expensive familiar famous fantastic far fast fat fine fit free fresh friendly
  frightened frightening frustrated full fun funny generous gentle glad good great green grey guilty happy hard healthy heavy high homesick honest hot huge hungry ill important impressed impressive independent
  intelligent interested interesting jealous kind large late lazy light lonely long loud lovely low lucky mad messy modern narrow naughty necessary nervous new nice noisy normal old open optimistic patient perfect
  pleasant pleased polite poor popular positive pretty proud quick quiet ready red relaxed relaxing relieved responsible rich rude sad safe satisfied scared scary serious shocked short shy sick similar simple sleepy slim slow
  small smart soft sorry special strange stressed stressful strict strong stupid sunny sure surprised surprising sweet tall tasty terrible terrified thin thirsty tidy tired tiring ugly unhappy upset useful
  useless warm weak well wet white wide windy wonderful worried worse wrong young`.split(/\s+/));
export const isAdjective = (word) => ADJECTIVES.has(word) || /^[a-z]{2,}(?:ful|ous|less|able|ible)$/.test(word);

const ADVERBS = new Set(['very', 'really', 'so', 'quite', 'too', 'also', 'still', 'always', 'often', 'never', 'not', 'extremely', 'incredibly', 'rather', 'pretty', 'a', 'bit', 'little', 'more', 'less', 'much', 'even', 'just', 'now', 'then', 'finally', 'suddenly', 'completely', 'absolutely', 'usually', 'sometimes']);
const PRONOUNS = new Set(['i', 'he', 'she', 'it', 'we', 'you', 'they']);
const PRESENT = new Set(['am', 'is', 'are', "'m", "'s", "'re", 'feel', 'feels']);
const PAST = new Set(['was', 'were', 'felt']);
const FIRST_PRESENT = new Set([...PRESENT, 'look', 'looks', 'seem', 'seems', 'become', 'becomes']);
const FIRST_PAST = new Set([...PAST, 'looked', 'seemed', 'became']);
/** A word that starts another clause, so the two adjectives no longer share a verb. */
const NEW_CLAUSE = new Set(['because', 'when', 'while', 'if', 'although', 'though', 'who', 'which', 'where', 'so', 'unless', 'whereas', ...[...PRONOUNS].filter((word) => word !== 'it' && word !== 'you')]);
const DETERMINERS = new Set(['a', 'an', 'the', 'my', 'your', 'his', 'her', 'our', 'their', 'this', 'that', 'some', 'very', 'to']);
const PEOPLE = new Set(['brother', 'sister', 'mother', 'father', 'mum', 'dad', 'son', 'daughter', 'husband', 'wife', 'partner', 'boyfriend', 'girlfriend', 'friend', 'grandmother', 'grandfather', 'grandma', 'grandpa',
  'uncle', 'aunt', 'cousin', 'boy', 'girl', 'man', 'woman', 'child', 'baby', 'teacher', 'boss', 'manager', 'neighbour', 'neighbor', 'doctor', 'nurse', 'colleague', 'student', 'flatmate']);

/** What can follow the second adjective. A noun ("very good food") cannot share the verb. */
const AFTER_ADJECTIVE = new Set(['to', 'for', 'of', 'with', 'about', 'at', 'in', 'on', 'by', 'from', 'after', 'before', 'during', 'until', 'since', 'and', 'but', 'or', 'because', 'when', 'while', 'if', 'although', 'so', 'as', 'than', 'that',
  'there', 'here', 'now', 'then', 'today', 'yesterday', 'again', 'too', 'later', 'afterwards', 'all', 'every', 'this', 'last', 'these', 'most', 'sometimes', 'always', 'enough', 'inside', 'outside', 'together', 'i', 'we', 'he', 'she', 'they']);

/** Words and commas, lower case; "I'm" becomes "i" and "'m". `up` marks a capital. */
export function tokens(text) {
  return [...String(text).replace(/[’‘]/g, "'").matchAll(/[\p{L}\p{N}]+(?:'[\p{L}]+)*|[,;:—–()]/gu)].flatMap((match) => {
    const word = match[0].toLowerCase(), up = /^\p{Lu}/u.test(match[0]);
    const short = /^(i|he|she|it|we|you|they)('m|'s|'re)$/.exec(word);
    return short ? [{ word: short[1], up, at: match.index }, { word: short[2], up: false, at: match.index + short[1].length }] : [{ word, up, at: match.index }];
  });
}

/** From `from`: optional adverbs and then an adjective. Gives the adjective's place, or -1. */
function adjectiveAt(list, from, { negative = true } = {}) {
  let i = from;
  while (i < list.length && ADVERBS.has(list[i].word) && !(isAdjective(list[i].word) && !isAdjective(list[i + 1]?.word))) {
    if (!negative && /^(?:not|never)$/.test(list[i].word)) return -1;
    i += 1;
  }
  return i < list.length && isAdjective(list[i].word) ? i : -1;
}

function sameSubject(list, verb, added) {
  const own = list[verb - 1];
  if (!own) return false;
  if (added === null) return true;
  if (PRONOUNS.has(own.word)) return own.word === added;
  if (!/^\p{L}/u.test(own.word) || ADVERBS.has(own.word)) return false;
  const plural = /^(?:are|were|feel|look|seem|become)$/.test(list[verb].word);
  if (added === 'they') return plural || !/^(?:is|was)$/.test(list[verb].word) && !/s$/.test(list[verb].word) && !PEOPLE.has(own.word);
  if (plural) return false;
  const person = PEOPLE.has(own.word) || (own.up && verb > 0);
  return added === 'it' ? !PEOPLE.has(own.word) : /^(?:he|she)$/.test(added) && person;
}

/** Does the text before the link already hold a subject + verb + adjective to share? */
function canShare(list, link, added, verbs) {
  for (let verb = link - 2; verb > 0; verb -= 1) {
    if (!verbs.has(list[verb].word)) continue;
    const adjective = adjectiveAt(list, verb + 1, { negative: list[link].word === 'but' });
    if (adjective < 0 || adjective >= link || !sameSubject(list, verb, added)) return false;
    return !list.slice(adjective + 1, link).some(({ word }, index) => {
      if (isAdjective(word)) return false;
      const before = list[adjective + index].word;
      if (NEW_CLAUSE.has(word) || /^[;:—–]$/.test(word) || PRESENT.has(word) || PAST.has(word)) return true;
      if ((verbForPast(word) || /[a-z]{2}ed$/.test(word)) && !DETERMINERS.has(before)) return true;
      // "He is happy, lives in Leeds and very busy": another verb.
      return /^(?:,|and|but|or|it|you)$/.test(before) && (isBaseVerb(word) || (/s$/.test(word) && (isBaseVerb(word.slice(0, -1)) || isBaseVerb(word.slice(0, -2)))));
    });
  }
  return false;
}

/**
 * The learner's sentence before and after the correction, for each place where
 * the corrected words stand in the text.
 * @param {string} before the learner's words
 * @param {string} after the correction
 * @param {string} context the whole text
 * @param {number | null} at where `before` starts in the text, if known
 */
export function sentencePairs(before, after, context = '', at = null) {
  const quoted = String(before ?? '').trim(), next = String(after ?? '').trim();
  const text = String(context || quoted);
  if (!quoted || !next) return [];
  const places = [];
  if (Number.isInteger(at)) places.push(at);
  else for (let from = text.toLowerCase().indexOf(quoted.toLowerCase()); from >= 0; from = text.toLowerCase().indexOf(quoted.toLowerCase(), from + 1)) {
    // "had" is not a part of "hadn't", and "at" is not a part of "that".
    if (!/[\p{L}\p{N}]/u.test(text[from - 1] ?? '') && !/^['’]?[\p{L}\p{N}]/u.test(text.slice(from + quoted.length))) places.push(from);
  }
  return places.map((place) => {
    const end = place + quoted.length;
    const start = Math.max(...['.', '!', '?', '\n'].map((mark) => text.lastIndexOf(mark, place - 1))) + 1;
    const lead = place ? text.slice(start, place) : '';
    const rest = text.slice(end).split(/[.!?\n]/)[0];
    return {
      first: tokens(lead).length,
      source: tokens(lead + text.slice(place, end) + rest), changed: tokens(lead + next + rest),
      end: (/[.!?]$/.exec(quoted) ?? /[.!?\n]/.exec(text.slice(end)))?.[0] ?? '',
      inside: (token) => Boolean(token) && token.at >= lead.length && token.at < lead.length + next.length,
    };
  });
}

/** The same parameters as `sentencePairs`. */
export function repeatsSharedBe(before, after, context = '', at = null) {
  if (!/\b(?:am|is|are|was|were|feels?|felt|looks?|looked|seems?|seemed|becomes?|became|i['’]m|(?:he|she|it)['’]s|(?:we|you|they)['’]re)\b/i.test(String(after ?? ''))) return false;
  let found = false;
  for (const { source, changed, inside } of sentencePairs(before, after, context, at)) {
    for (let i = 0; i < changed.length; i += 1) {
      if (!/^(?:and|but|or)$/.test(changed[i].word)) continue;
      // "and I am very happy", or only "and am very happy".
      const subject = PRONOUNS.has(changed[i + 1]?.word) ? changed[i + 1] : null;
      const place = subject ? i + 2 : i + 1, verb = changed[place];
      if (!inside(verb) || (subject && !inside(subject))) continue;
      const verbs = (subject ? PAST : FIRST_PAST).has(verb.word) ? FIRST_PAST : (subject ? PRESENT : FIRST_PRESENT).has(verb.word) ? FIRST_PRESENT : null;
      const adjective = verbs ? adjectiveAt(changed, place + 1) : -1;
      if (adjective < 0) continue;
      const follows = changed[adjective + 1]?.word;
      if (follows && /^\p{L}/u.test(follows) && !AFTER_ADJECTIVE.has(follows)) return false;
      // The learner's words: the same link and adjective, without subject and verb.
      const words = [changed[i], ...changed.slice(place + 1, adjective + 1)].map(({ word }) => word);
      const link = source.findIndex((_, index) => words.every((word, offset) => source[index + offset]?.word === word));
      if (link < 0) continue;
      if (!canShare(source, link, subject?.word ?? null, verbs)) return false;
      found = true;
    }
  }
  return found;
}
