/**
 * Task 48a · B: what a learner reads after a speaking recording.
 *
 *   - no um/uh/er and no American spelling (the transcriber writes both);
 *   - no fix that sounds the same as what was said ("everyday" / "every day");
 *   - "One thing to try next time" is a tip, not a sentence said again.
 *
 * Plain `.mjs` so unit tests import it with no build step.
 */
import { britishSpelling, isFormatOnlyChange } from './format-only-change.mjs';

const FILLER = /(?<![\w'’-])(?:er+|erm+|u+m+|u+h+|uhm+|h+m+|mm+|mhm)(?![\w'’-])(?:\.{2,}|…)?[,\s]*/gi;

/** The text without fillers. A sentence that was only a filler goes too. */
export function withoutFillers(text) {
  const source = String(text ?? '');
  // "10 mm" is a length, not a sound.
  const out = source.replace(FILLER, (match, offset) => (/\d\s*$/.test(source.slice(0, offset)) ? match : ''));
  if (out === source) return source;
  return out
    .replace(/^[\s.,;…]+/, '')
    .replace(/([.!?…])(?:\s+[.,;!?…]+)+(?=\s|$)/g, '$1')
    .replace(/\s+([,.!?])/g, '$1')
    .replace(/,\s*([.!?])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

/** A word said twice by mistake. Only words that are never doubled in correct
 * English: "had had", "that that", "very very", "the man I talked to to get"
 * keep both. */
const SAID_TWICE = /(?<![\p{L}\p{N}'’-])(i|we|they|she|a|an|the|my|our|and|because|if|when|then|am|want|know|think|[a-z]{2,}ing)(?:\s+\1)+(?![\p{L}\p{N}'’-])/giu;
const CLAUSE_OPENER = /\b(?:when|whenever|while|if|because|as|since|after|before|until|once|unless|although|though|who|what|where|which|that|how)\b/i;
const VERB_NEXT = /^\s*(?:is|are|was|were|isn't|wasn't|has|have|had|can|could|will|would|should|must|may|might|makes?|made|helps?|helped|gives?|takes?|feels?|seems?|sounds?)\b/i;
/** True when the second word starts a new clause: "When I'm swimming swimming is
 * fun", "who I am am I", "the people I know know me". A word said twice and two
 * clauses can look alike, so in doubt both words stay. */
function startsNewClause(word, before, after) {
  const key = word.toLowerCase();
  const stretch = before.split(/[.!?,;:\n]/).at(-1).trim(), next = after.split(/[.!?,;:\n]|\b(?:and|but|so)\b/i)[0].replace(/’/g, "'");
  if (/^(?:am|want|know|think)$/.test(key)) return !/(?:^|\b(?:and|but|so|because|when|while|if|well|yes|no)\s+)i$/i.test(stretch);
  if (/^(?:i|we|they|he|she)$/.test(key)) return /\b(?:is|was|were|be)$/i.test(stretch);
  if (key === 'then') return /\b(?:by|until|till|since|before|from)$/i.test(stretch);
  // "vitamin A a day"
  if (/^an?$/.test(key)) return word === 'A' && stretch !== '';
  if (!/ing$/.test(key) || !stretch) return false;
  return VERB_NEXT.test(next) || CLAUSE_OPENER.test(stretch) && /\b(?:is|are|was|were|has|have|can|will|would|make|help|[a-z]+(?:s|ed))\b/i.test(next);
}
export function withoutRepeatedWords(text) {
  const source = String(text ?? '');
  return source.replace(SAID_TWICE, (double, word, at) => (startsNewClause(word, source.slice(0, at), source.slice(at + double.length)) ? double : word));
}

const SMALL_WORD = /^(?:an?|the|my|our|your|his|her|their|and|but|because|if|when|i|we|they|he|she|it|then)$/i;
/** The same for "tea, tea with milk". In "When I'm swimming, swimming is fun"
 * and "If you want to go, go now" the comma stands between two clauses. */
export function commaJoinsClauses(word, before, after) {
  if (SMALL_WORD.test(word) || /ing$/i.test(word)) return startsNewClause(word, before, after);
  return CLAUSE_OPENER.test(before.split(/[.!?,;:\n]/).at(-1));
}

const consonants = (word) => word.toLowerCase().replace(/(?!^)[aeiou']/g, '');
/**
 * "it was loan- feeling lonely" → "it was feeling lonely": a start that breaks
 * off. A hyphen can also be a dash ("I was tired- so I left") or belong to the
 * words ("two- or three-day"), so one of the next three words must be the word
 * that the learner then said in full.
 */
export function withoutBrokenStarts(text) {
  return String(text ?? '').replace(/(?<![\p{L}\p{N}'’-])([a-z]+)-,?\s+(?=((?:[\p{L}'’]+\s*){1,3}))/gu, (broken, start, following) => {
    const next = following.match(/[\p{L}'’]+/gu) ?? [];
    if (/^(?:and|or|to)$/i.test(next[0])) return broken;
    const whole = next.some((word, index) => {
      const full = word.toLowerCase();
      if (full.length <= start.length) return false;
      if (start.length < 3) return index === 0 && full.startsWith(start) && !/^(?:a|i|it|is|in|so|no|to|do|go|he|we|me|be|my|up|on|us|at|by|or|as|an|am|of|if|oh|ok)$/.test(start);
      return full.startsWith(start) || full.slice(0, 2) === start.slice(0, 2) && consonants(start).length > 1 && consonants(full).startsWith(consonants(start));
    });
    return whole ? '' : broken;
  });
}

/** Fillers out, British spelling in. Nothing else changes. */
export function spokenDisplayText(text) {
  return britishSpelling(withoutFillers(text));
}

/** The Better text and its highlighted changes, cleaned in the same way, so
 * every highlight can still be found in the text. */
export function displayBetter(wordsToBetter) {
  if (!wordsToBetter?.text) return wordsToBetter ?? null;
  return {
    ...wordsToBetter,
    text: spokenDisplayText(wordsToBetter.text),
    changes: (wordsToBetter.changes ?? []).map((change) => ({ ...change, after: withoutRepeatedWords(withoutBrokenStarts(spokenDisplayText(change.after))) || change.after })),
  };
}

const SAME_SOUND = new Map([
  ["it's", 'its'], ["you're", 'your'], ["who's", 'whose'], ["they're", 'their'], ['there', 'their'], ['too', 'to'],
]);

/** How the words sound, near enough: no spaces, hyphens, capitals or
 * punctuation, British spelling, and one form for words that sound the same. */
function soundKey(text) {
  return britishSpelling(String(text ?? '').toLowerCase().replace(/[’‘`]/g, "'"))
    .replace(/[a-z]+(?:'[a-z]+)?/g, (word) => SAME_SOUND.get(word) ?? word)
    // "my friend's house" / "my friends' house" / "my friends house"
    .replace(/([a-z])'s\b/g, '$1s').replace(/s'(?![a-z])/g, 's')
    .replace(/[^a-z0-9']+/g, '');
}

/** True when the fix only changes how the words are written down. */
export function isSpellingOnlyChange(before, after) {
  const left = String(before ?? '').trim(), right = String(after ?? '').trim();
  if (!left || !right) return false;
  return soundKey(left) === soundKey(right) || isFormatOnlyChange(left, right);
}

/** The corrections that a speaking task can teach from or score. */
export function spokenFixesOnly(fixes) {
  return (Array.isArray(fixes) ? fixes : []).filter((fix) => fix
    && !['punctuation', 'spelling'].includes(fix.error_category)
    && !isSpellingOnlyChange(fix.original ?? fix.before, fix.corrected_sentence ?? fix.after));
}

export const DEFAULT_SPEAKING_TIP = 'Say one more example for each idea, using your own words.';

/** One tip as a clean sentence: closed quotes and one full stop. */
export function tidyTip(text) {
  let out = spokenDisplayText(text).replace(/\s+/g, ' ').trim();
  if (!out) return '';
  if ((out.match(/“/g) ?? []).length > (out.match(/”/g) ?? []).length) out += '”';
  if ((out.match(/"/g) ?? []).length % 2 === 1) out += '"';
  return out
    .replace(/([.!?])(["”])\s*[.]+$/, '$1$2')
    .replace(/(?<!\.)\.{2}(?!\.)/g, '.')
    .replace(/([!?])\.+$/, '$1')
    .replace(/\s+([.!?])$/, '$1')
    .replace(/^[\s.,;]+/, '')
    .replace(/([\p{L}\p{N})’'])$/u, '$1.');
}

const plain = (value) => ` ${String(value ?? '').toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9']+/g, ' ').trim()} `;

/** A "tip" that only gives the learner a sentence to say again. */
export function repeatsASentence(tip, texts = []) {
  const text = String(tip ?? '').trim();
  if (/^(?:try|say|repeat|record)\s+(?:it\s+|this\s+)?again\s*:?\s*["“]/i.test(text)) return true;
  const own = texts.map(plain).filter((item) => item.trim());
  const repeated = (part) => part.trim().split(' ').length >= 5 && own.some((item) => item.includes(part));
  if (repeated(plain(text))) return true;
  return [...text.matchAll(/["“]([^"”]+)["”]/g)].some((quote) => repeated(plain(quote[1])));
}

/**
 * "One thing to try next time": the first candidate that is a real tip.
 * Spelling is never a speaking tip.
 */
export function speakingTip(candidates, { transcript = '', better = '' } = {}) {
  for (const candidate of Array.isArray(candidates) ? candidates : []) {
    const tip = tidyTip(candidate);
    if (tip.split(' ').length < 3 || /\bspell(?:ed|ing|t)?\b/i.test(tip)) continue;
    if (!repeatsASentence(tip, [transcript, better, spokenDisplayText(transcript)])) return tip;
  }
  return DEFAULT_SPEAKING_TIP;
}
