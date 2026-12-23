/**
 * Task 49 (4.1, 4.2): words the transcript probably misheard.
 *
 * The model names a word that fits neither the context nor the learner's other
 * words. The server then never teaches from that word: no "Fix these" item, no
 * card and no sound tip. The word stays in the learner's own words, because the
 * app does not know what was really said.
 */
export const MAX_MISHEARD_WORDS = 3;

/** For the speaking prompt. */
export const MISHEARD_WORD_RULES = `- MISHEARD WORDS: the transcript can contain a real English word the learner never said. If a word fits neither the context nor the learner's other words (for example "Every morning I read the pigeon on my phone"), it is a likely transcription error. List it in "misheardWords", leave it out of "corrections", "areas", "nextStep" and "tips", and keep it unchanged in "improvedResponse". Never guess what the learner meant.
- Only a word that makes NO sense there is misheard. A wrong form (tense, plural, article, preposition) and a wrong word that is close in meaning ("I assisted to a class", "I made a photo") are learner errors: correct them and do not list them.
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

/** True when the correction replaces or removes a misheard word. */
export function correctsMisheardWord(original, corrected, misheard) {
  const count = (list, word) => list.filter((item) => item === word).length;
  const before = tokens(original);
  const after = tokens(corrected);
  return misheard.some((word) => count(before, word) > count(after, word));
}
