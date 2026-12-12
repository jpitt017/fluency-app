/** Pure projection/helpers for the week 1–4 speaking support pilot. */
export function publicSpeakingSupport(week) {
  const content = week && typeof week === 'object' ? week : null;
  if (!content) return null;
  const { planNotes } = content;
  return { planNotes: [...planNotes] };
}

/** Compare words, not punctuation or the choice of contracted/full forms. */
function phraseWords(value) {
  return String(value ?? '').toLocaleLowerCase('en-GB').replace(/[’]/g, "'")
    .replace(/\bwon't\b/g, 'will not').replace(/\bcan't\b/g, 'cannot')
    .replace(/\b([a-z]+)n't\b/g, '$1 not')
    .replace(/\b([a-z]+)'(m|re|ve|ll|d)\b/g, (_, word, suffix) => `${word} ${{ m: 'am', re: 'are', ve: 'have', ll: 'will', d: 'would' }[suffix]}`)
    .replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
}

/**
 * Words that fill an open slot in an authored phrase, so
 * "It took me a while to get used to…" also matches "It took me a few weeks
 * to get used to…" (task 34c · C1). They are skipped on the phrase side: the
 * other words still have to appear, in order.
 */
const SLOT_WORDS = new Set([
  'while', 'few', 'couple', 'days', 'day', 'weeks', 'week', 'months', 'month', 'years', 'year',
  'time', 'ages', 'long', 'moment', 'some', 'really', 'very', 'much', 'just', 'quite', 'about',
  'little', 'lot', 'again', 'still', 'maybe', 'probably',
  // Quantifiers in a time slot: "It took me a few weeks" and "It took me two
  // months" are the same phrase.
  'a', 'an', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'half',
  // A time expression is an open slot too: "this spring", "next summer",
  // "in August", "on Monday" all fill the same slot (task 34c · C1, and the
  // standing F6 rule that the time in "If I don't get a place …" is not a
  // required date).
  'this', 'next', 'last', 'coming',
  'spring', 'summer', 'autumn', 'fall', 'winter',
  'january', 'february', 'march', 'april', 'may', 'june', 'july', 'august',
  'september', 'october', 'november', 'december',
  'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday',
  'morning', 'afternoon', 'evening', 'night', 'noon', 'midnight',
  'today', 'tomorrow', 'yesterday', 'tonight', 'weekend',
]);

/** A word pair matches when they are the same word or one is a stem of the
 *  other ("study"/"studying", "get"/"getting", "used"/"use"). */
function sameWord(a, b) {
  if (a === b) return true;
  const short = Math.min(a.length, b.length);
  if (short < 3) return false;
  return a.startsWith(b) || b.startsWith(a);
}

/** Phrase words without the "…ing" placeholder: the -ing form is part of the
 *  open slot, so "I've been …ing for…" checks "I've been … for". */
function phraseTokens(phrase) {
  return phraseWords(String(phrase).replace(/…\s*ing\b/g, '…'))
    .split(' ')
    .filter(Boolean);
}

/**
 * Word-order-tolerant phrase evidence.
 *
 * A phrase matches when its first and last non-slot words appear in the text
 * in order, the words in between appear in order, and at least 60% of the
 * phrase's words are found. Ellipses ("…") and the slot words above are
 * treated as open, so contractions, -ing forms and a time or object inside a
 * slot do not hide a phrase the learner really used.
 */
export function matchesPhrase(text, phrase) {
  const tokens = phraseTokens(phrase);
  if (!tokens.length) return false;
  const haystack = phraseWords(text).split(' ').filter(Boolean);
  if (!haystack.length) return false;
  // Fast path: the exact words, ignoring punctuation and contractions.
  const exact = ` ${tokens.join(' ')} `;
  if (` ${haystack.join(' ')} `.includes(exact)) return true;
  // Every word that is not an open slot has to appear, in order. Slot words,
  // ellipses and time expressions may be skipped or filled with the learner's
  // own time word or object, which is what the authored phrase allows — but a
  // different content word still means a different phrase ("a place" is not
  // "a job").
  let from = 0;
  let requiredWords = 0;
  for (const token of tokens) {
    if (SLOT_WORDS.has(token)) continue;
    requiredWords += 1;
    const at = haystack.findIndex((word, index) => index >= from && sameWord(word, token));
    if (at < 0) return false;
    from = at + 1;
  }
  return requiredWords > 0;
}

/** Recognise listed phrases even when punctuation, contractions, -ing forms or
 *  a word inside an open slot differ. */
export function phrasesUsed(text, phrases) {
  return (Array.isArray(phrases) ? phrases : []).filter((phrase) => matchesPhrase(text, phrase));
}

/** Match only supplied phrase strings, longest-first, without losing other text. */
export function splitHighlightedText(text, phrases) {
  if (!text) return [];
  const ordered = [...(Array.isArray(phrases) ? phrases : [])].filter(Boolean).sort((a, b) => b.length - a.length);
  if (!ordered.length) return [{ text, highlighted: false }];
  const escaped = ordered.map((phrase) => String(phrase).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const expression = new RegExp(`(${escaped.join('|')})`, 'gi');
  return text.split(expression).filter(Boolean).map((part) => ({
    text: part,
    highlighted: ordered.some((phrase) => String(phrase).toLocaleLowerCase('en-GB') === part.toLocaleLowerCase('en-GB')),
  }));
}

export function validSupportNotes(input, labels) {
  if (!Array.isArray(input) || input.length !== labels.length) return null;
  return labels.map((label, index) => {
    const item = input[index];
    if (!item || item.label !== label || typeof item.note !== 'string') return null;
    return { label, note: item.note.slice(0, 600) };
  }).every(Boolean) ? labels.map((label, index) => ({ label, note: input[index].note.slice(0, 600) })) : null;
}
