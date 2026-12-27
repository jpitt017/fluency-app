/**
 * "hadnt slept": the form is right and only the apostrophe is missing or in the
 * wrong place ("had'nt"). A hint about the tense would send the learner the
 * wrong way, so the hint names the apostrophe instead.
 *
 * Nothing here decides that a word is wrong. The caller passes its own marker,
 * and the hint appears only when that marker refuses the answer as typed and
 * accepts it with the apostrophe put right. So "were", "well" and "its" are
 * never questioned when they are the right words.
 */
export const APOSTROPHE_HINT = 'Your words are right. Check the apostrophe.';
export const APOSTROPHE_REASON = 'Your words are right, but the apostrophe is missing or in the wrong place.';

const NEGATIVES = ['do', 'does', 'did', 'is', 'are', 'was', 'were', 'have', 'has', 'had', 'would', 'could', 'should', 'must', 'might', 'need', 'ca', 'wo', 'sha']
  .map((verb) => `${verb}n't`);
const OTHERS = [
  "i'm", "i've", "i'd", "i'll", "you're", "you've", "you'd", "you'll", "he's", "he'd", "he'll", "she's", "she'd", "she'll",
  "it's", "it'd", "it'll", "we're", "we've", "we'd", "we'll", "they're", "they've", "they'd", "they'll",
  "that's", "there's", "here's", "what's", "who's", "where's", "let's",
];
// A gap can start with the ending on its own: "I ___ (see)" takes "'m seeing".
const ENDINGS = ["'m", "'re", "'ve", "'ll", "'d", "'s"];
const WITH_APOSTROPHE = new Map([...NEGATIVES, ...OTHERS, ...ENDINGS].map((word) => [word.replace("'", ''), word]));

/** Each version is marked, so a long sentence never makes a long list. */
const MAX_WORDS = 4;

/** The text with one or more apostrophes put right, for every sensible combination. */
function correctedVersions(text) {
  const parts = text.replace(/[’‘`]/g, "'").split(/([A-Za-z']+)/);
  const places = [];
  parts.forEach((part, index) => {
    const right = WITH_APOSTROPHE.get(part.toLowerCase().replace(/'/g, ''));
    if (right && right !== part.toLowerCase()) places.push([index, right]);
  });
  if (!places.length || places.length > MAX_WORDS) return [];
  return Array.from({ length: 2 ** places.length - 1 }, (_, set) => {
    const version = [...parts];
    places.forEach(([index, right], bit) => { if ((set + 1) & (1 << bit)) version[index] = right; });
    return version.join('');
  });
}

/**
 * True when only an apostrophe stands between this answer and a right one.
 * @param {unknown} answer one string, or one string for each gap
 * @param {(answer: any) => boolean} isRight the marker for this question
 */
export function onlyApostropheWrong(answer, isRight) {
  const right = (value) => {
    try { return isRight(value) === true; } catch { return false; }
  };
  const gaps = Array.isArray(answer) ? answer : [answer];
  if (!gaps.every((gap) => typeof gap === 'string') || right(answer)) return false;
  // A line break never appears in an answer, so it can hold the gaps apart.
  return correctedVersions(gaps.join('\n')).some((version) => right(Array.isArray(answer) ? version.split('\n') : version));
}
