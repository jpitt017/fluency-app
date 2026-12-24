/**
 * Task 50: an opening that still needs its main clause: "Ever since I moved to
 * Lleida, …", "Now that I live here, …", "The day I arrived, …". Its comma is
 * right, and a full stop there makes a fragment.
 *
 * Only at the start of a sentence, with its own subject, and only while no main
 * clause has come: "I have lived here since May, I like it" is still two
 * sentences. No imports: the writing rules and the guard both use it.
 */
const SUBJECT = "(?:i|you|he|she|it|we|they|there|my|your|our|his|her|their|the|this|these|those|everyone|everything|people)(?:'(?:m|re|ve|s|d|ll))?\\b";
const INTRO = /^[^\p{L}]*(?:(?:and|but|so|also|well|yes|no)[\s,]+)*/iu;
const OPENS = new RegExp(`^(?:(?:ever\\s+)?since|now\\s+that|as\\s+soon\\s+as|even\\s+(?:though|if)|in\\s+case|given\\s+that|by\\s+the\\s+time|once|as|whereas|when(?:ever)?|wherever|while|although|though|because|if|unless|until|after|before|the\\s+(?:first\\s+|last\\s+|next\\s+)?(?:day|night|morning|week|month|year|summer|winter|time|moment|minute)(?:\\s+(?:that|when))?|(?:every|each)\\s+time)\\s+${SUBJECT}`, 'i');
/** A second subject that no joining word explains starts the main clause. */
const MAIN_SUBJECT = /(?<!\b(?:and|or|but|that|when|because|if|where|while|who|what|how|why)\s)\b(?:i|he|she|we|they|there)\b/gi;

export function isOpeningClause(text) {
  const value = String(text ?? '').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim().replace(INTRO, '');
  const opens = OPENS.exec(value);
  return Boolean(opens) && !/[,;:.!?]/.test(value) && !value.slice(opens[0].length).match(MAIN_SUBJECT);
}

const sentences = (text) => text.replace(/\s+/g, ' ').split(/[.!?]+(?=\s|$)/).map((part) => part.trim()).filter(Boolean);

/** True when an edit puts a full stop where the comma after an opening was. */
export function splitsOpeningClause(before, after, context = '') {
  const source = String(context || before), at = source.toLowerCase().indexOf(String(before).toLowerCase());
  const [old, changed] = at < 0 ? [String(before), String(after)] : [source, source.slice(0, at) + after + source.slice(at + String(before).length)];
  const had = old.replace(/\s+/g, ' ').toLowerCase();
  return sentences(changed).slice(0, -1).some((part) => had.includes(`${part.toLowerCase()},`) && isOpeningClause(part));
}
