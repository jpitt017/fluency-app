/**
 * must for a strong guess ("It must know my name") and must for a rule ("I must
 * go to the doctor"). A rule in the past needs had to; a guess does not.
 */
/** Verbs for a state. "It must know" and "they must think" are guesses. */
const STATE = 'know|need|want|like|love|hate|think|believe|mean|seem|feel|belong|cost|contain|own|prefer';
const RULE_PLACE = /\b(?:schools?|class(?:es)?|lessons?|exams?|tests?|teachers?|jobs?|work|boss|uniforms?|rules?|always|every|by heart)\b/i;

/**
 * True when "<subject> must <verb>" is clearly a guess.
 * I and we + must are read as a rule, and so is a sentence about school or work.
 */
export function mustIsGuess(subject, verb, sentence = '') {
  if (!new RegExp(`^(?:${STATE})$`, 'i').test(verb)) return false;
  if (/^it$/i.test(subject)) return true;
  return /^(?:he|she|they|you)$/i.test(subject) && !RULE_PLACE.test(sentence);
}

/** need ends in -ed but is a base verb: "It must need a new battery". */
export const NOT_ED_FORM = '(?!need\\b)';
