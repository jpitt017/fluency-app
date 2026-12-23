/**
 * Task 49 (4.1, 4.2): words the transcript probably misheard.
 *
 * The model names a word that fits neither the context nor the learner's other
 * words. The server then never teaches from that word: no "Fix these" item, no
 * card and no sound tip. The word stays in the learner's own words, because the
 * app does not know what was really said.
 */
import { soundsLike, withUnclearWordsKept } from './unclear-words.mjs';
import { isKnownWord, isSpellingPair } from './spelling-check.mjs';
import { irregularVerbForOverRegularPast } from '../curriculum/past-participles.mjs';

export const MAX_MISHEARD_WORDS = 3;

/** For the speaking prompt. */
export const MISHEARD_WORD_RULES = `- MISHEARD WORDS: the transcript can contain a real English word the learner never said. If a word fits neither the context nor the learner's other words (for example "Every morning I read the pigeon on my phone"), it is a likely transcription error. List it in "misheardWords", leave it out of "corrections", "areas", "nextStep" and "tips", and keep it unchanged in "improvedResponse". Never guess what the learner meant.
- Only a word that makes NO sense there is misheard. A wrong form (tense, plural, article, preposition) and a wrong word that is close in meaning ("I assisted to a class", "I made a photo") are learner errors: correct them and do not list them.
- NEVER GUESS between words that sound alike (berry / very, estreet / street, know / now / no, leave / live, want / won't, then / than): the machine may have chosen the wrong one. Put the learner's word in "misheardWords" if it makes no sense, keep it unchanged and do not correct it. In particular leave "I know have …" as it is: it can mean "I now have" or "I don't have".
- Never report a word as a pronunciation problem, and never comment on the learner's accent, first language or how a word sounded.`;

const tokens = (value) => String(value ?? '').replace(/[’]/g, "'").toLowerCase().match(/[a-z]+(?:'[a-z]+)?/g) ?? [];

/** Grammar words are never "misheard": a wrong one is a learner error. */
const GRAMMAR_WORDS = new Set(`a an the this that these those i you he she it we they me him her us them my your his its our their
  am is are was were be been being do does did done have has had having will would can could may might must shall should
  in on at to of for from by with about into onto over under after before since until during between and or but so because if when
  while although as than then there here where who which what how why not no yes much many more most some any every all each both
  very too also just only used going get got go went gone make made take took`.split(/\s+/));

/** The model's list, kept only where it can be trusted. */
export function likelyMisheardWords(raw, transcript) {
  if (!Array.isArray(raw)) return [];
  const said = new Set(tokens(transcript));
  const words = [];
  for (const item of raw) {
    const word = tokens(item);
    if (word.length !== 1 || word[0].length < 3 || GRAMMAR_WORDS.has(word[0])) continue;
    if (!said.has(word[0]) || words.includes(word[0])) continue;
    words.push(word[0]);
  }
  // More than three "misheard" words is a model that is guessing.
  return words.length > MAX_MISHEARD_WORDS ? [] : words;
}

/** "informations", "goed", "childs": a wrong form of a real word is the learner's. */
const wrongForm = (word) => Boolean(irregularVerbForOverRegularPast(word))
  || [/s$/, /es$/, /ed$/, /d$/, /ing$/, /er$/, /est$/, /ly$/].some((ending) => ending.test(word) && isKnownWord(word.replace(ending, '')));

/** A real word that is only the machine's spelling of "very". */
const BERRY = /\bberry(?=\s+(?:good|bad|cold|hot|warm|nice|big|small|happy|tired|important|interesting|expensive|cheap|busy|quiet|noisy|difficult|easy|beautiful|friendly|different|fast|slow|late|early|long|short|old|young|new|well|much|often|nervous|excited|boring|funny|clean|dirty|far|high|low)\b)/gi;

/**
 * Task 48b: words that show the machine wrote down a sound and not a word:
 * "estreet" (street), "bery" (very), "berry cold". No model has to notice them.
 */
export function transcriptionErrorWords(transcript) {
  const words = new Set([...String(transcript ?? '').matchAll(BERRY)].map((match) => match[0].toLowerCase()));
  for (const word of new Set(tokens(transcript))) {
    if (word.length < 4 || isKnownWord(word) || wrongForm(word)) continue;
    const others = [/^es[bcdfgklmnpqtvwz]/.test(word) ? word.slice(1) : '', word.replace(/b/g, 'v'), word.replace(/v/g, 'b'), word.replace(/be/, 've').replace(/r+y$/, 'ry')];
    if (others.some((other) => other && other !== word && isKnownWord(other) && soundsLike(word, other))) words.add(word);
  }
  return [...words];
}

/** Words that the model's own corrections show to be the machine's: a word
 * that sounds like the "right" one, or one that is no English word at all. */
export function guessedWords(corrections, transcript) {
  const words = new Set();
  for (const item of Array.isArray(corrections) ? corrections : []) {
    const before = String(item?.original ?? ''), after = String(item?.corrected_sentence ?? '');
    for (const word of withUnclearWordsKept(before, after).words) words.add(word);
    const kept = new Set(tokens(after)), said = new Set(tokens(before));
    for (const word of said) {
      if (word.length < 4 || kept.has(word) || isKnownWord(word) || wrongForm(word)) continue;
      if ([...kept].some((other) => !said.has(other) && isSpellingPair(word, other))) words.add(word);
    }
  }
  const all = new Set(tokens(transcript));
  return [...words].filter((word) => all.has(word));
}

/** A comment that names one of these words would teach from a guess. */
export function mentionsMisheardWord(text, misheard) {
  const said = new Set(tokens(text));
  return misheard.some((word) => word.length > 3 && !GRAMMAR_WORDS.has(word) && word !== 'know' && said.has(word));
}
