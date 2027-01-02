/**
 * Three kinds of correct English that the AI sometimes changes:
 * - "tired but very happy": one verb covers both adjectives;
 * - "in hospital", "at school": these places need no article;
 * - "Had I known, …": this means the same as "If I had known, …".
 *
 * Each check is narrow. It says nothing when it is not sure, and then the other
 * checks decide. A correction that also fixes a real mistake is read part by
 * part, so the real fix stays.
 */
import { verbForParticiple } from '../curriculum/past-participles.mjs';
import { isBaseVerb } from '../curriculum/grammar-use-it-target-check.mjs';
import { isAdjective, repeatsSharedBe, sentencePairs, SHARED_ADJECTIVE, tokens } from './shared-adjective-guard.mjs';

export const PLACE_WITHOUT_ARTICLE = 'place_without_article';
export const INVERTED_CONDITIONAL = 'inverted_conditional';

/** Each change: the learner's words from `from` to `to` became `added`. */
function changes(source, changed) {
  const a = source.map(({ word }) => word), b = changed.map(({ word }) => word);
  const same = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i -= 1) for (let j = b.length - 1; j >= 0; j -= 1) {
    same[i][j] = a[i] === b[j] ? same[i + 1][j + 1] + 1 : Math.max(same[i + 1][j], same[i][j + 1]);
  }
  const list = [];
  let i = 0, j = 0, open = null;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { open = null; i += 1; j += 1; continue; }
    if (!open) list.push(open = { from: i, to: i, added: [] });
    if (j < b.length && (i === a.length || same[i][j + 1] >= same[i + 1][j])) { open.added.push(b[j]); j += 1; } else { i += 1; open.to = i; }
  }
  return list;
}

/** Every place where the change could stand must give the same answer. */
function everyPlace(before, after, context, at, test) {
  const pairs = sentencePairs(before, after, context, at);
  return pairs.length > 0 && pairs.every((pair) => changes(pair.source, pair.changed).some((change) => test(change, pair)));
}

const PLACES = { hospital: ['in', 'to'], school: ['at', 'to'], university: ['at', 'to'], prison: ['in', 'to'], bed: ['in', 'to'], work: ['at', 'to'], home: ['at'] };
const MONTH_OR_SEASON = /^(?:january|february|march|april|may|june|july|august|september|october|november|december|spring|summer|autumn|winter|\d{4})$/;
const DAY = /^(?:mondays?|tuesdays?|wednesdays?|thursdays?|fridays?|saturdays?|sundays?|weekdays?|weekends?|\d{1,2}(?:st|nd|rd|th)?)$/;
const DAY_PART = /^(?:morning|afternoon|evening|night|day|week|weekend|month|year|moment|time|end|beginning|past|summer|winter|spring|autumn|holidays)s?$/;
/** Words that can follow the place and do not say which one it is. */
const FOLLOWS = new Set(['and', 'but', 'or', 'because', 'when', 'while', 'if', 'although', 'so', 'as', 'than', 'for', 'with', 'without', 'after', 'before', 'during', 'until', 'since', 'from', 'to', 'about',
  'every', 'all', 'again', 'today', 'yesterday', 'tomorrow', 'tonight', 'now', 'then', 'early', 'late', 'later', 'alone', 'together', 'too', 'once', 'twice', 'last', 'this', 'most', 'always', 'usually', 'sometimes', 'often', 'very', 'straight',
  'is', 'was', 'are', 'were', 'has', 'had', 'i', 'he', 'she', 'it', 'we', 'they', 'you', 'there', 'here', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'several', 'many', 'some']);

function saysWhichPlace(list, index) {
  const [first, second, third] = [1, 2, 3].map((step) => list[index + step]?.word ?? '');
  if (!first || !/^[\p{L}\p{N}]/u.test(first)) return false;
  if (first === 'in') return !(MONTH_OR_SEASON.test(second) || (/^(?:the|early|late)$/.test(second) && (DAY_PART.test(third) || MONTH_OR_SEASON.test(third))));
  if (first === 'on') return !(DAY.test(second) || (second === 'time') || (second === 'my' && third === 'own'));
  if (first === 'at') return !(/^(?:\d+|night|noon|midnight|lunchtime|first|last|weekends|christmas|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)$/.test(second) || (second === 'the' && DAY_PART.test(third)));
  if (first === 'that') return !DAY_PART.test(second);
  if (first === 'by') return !/^(?:bus|car|train|bike|taxi|metro|tram|myself|himself|herself|\d+)$/.test(second);
  if (first === 'next') return !/^(?:week|month|year|time|day|morning)$/.test(second);
  return !FOLLOWS.has(first) && !/[a-z]{3}ly$/.test(first);
}

/** "in hospital" → "in the hospital", when nothing says which hospital. */
export function addsArticleToPlace(before, after, context = '', at = null) {
  if (!/\bthe\b/i.test(String(after ?? ''))) return false;
  return everyPlace(before, after, context, at, ({ from, to, added }, { source }) => {
    const place = source[from]?.word, link = source[from - 1]?.word;
    if (from !== to || added.length !== 1 || added[0] !== 'the' || !PLACES[place]?.includes(link)) return false;
    // "I work in hospital" is about a job in one building, so it needs an article.
    if (/^work(?:s|ed|ing)?$/.test(source[from - 2]?.word ?? '')) return false;
    return !saysWhichPlace(source, from);
  });
}

const PRONOUN = /^(?:i|you|he|she|it|we|they)$/;
const OPENS_NOUN = /^(?:the|a|an|my|your|his|her|our|their|this|that|these|those|someone|somebody|anyone|anybody|people)$/;
const MAIN_VERB = /^(?:would|could|might|may|will|should|can|must|wouldn't|couldn't|mightn't|won't|shouldn't|can't|(?:i|you|he|she|it|we|they|there)'(?:d|ll)|please)$/;
const QUESTION_WORD = /^(?:what|when|where|who|whom|whose|which|why|how|if|whether|that)$/;
const MIDDLE = /^(?:not|never|ever|only|just|already|really|also|always|even|still|happen)$/;

/** Where a correct "Had I known" starts and ends, or null. */
function invertedHead(list, end) {
  for (let i = 0; i < list.length - 2; i += 1) {
    const helper = list[i].word;
    if (!/^(?:had|were|should)$/.test(helper)) continue;
    const later = list.slice(i + 2), comma = later.findIndex(({ word }) => word === ',');
    const main = later.findIndex(({ word }) => MAIN_VERB.test(word));
    const previous = list[i - 1]?.word;
    const first = !previous || /^(?:,|and|but|so|;|:|—|–)$/.test(previous);
    // "I would have called had I known."
    const last = !first && !QUESTION_WORD.test(previous) && list.slice(0, i - 1).some(({ word }) => MAIN_VERB.test(word));
    if (!first && !last) continue;
    if (first && end === '?' && !(comma >= 0 && /^(?:would|could|can|will|what|who|where|how|please)$/.test(later[comma + 1]?.word ?? ''))) continue;
    if (first && main < 0 && (helper === 'were' || comma < 0 || comma === later.length - 1)) continue;
    const subject = list[i + 1];
    const pronoun = PRONOUN.test(subject.word);
    if (!pronoun && !OPENS_NOUN.test(subject.word) && !subject.up) continue;
    // The verb comes straight after a pronoun, and a little later after a noun.
    let verb = i + 2;
    const fits = (word = '') => (helper === 'had' ? Boolean(verbForParticiple(word)) || /^(?:been|had)$/.test(word) || /[a-z]{2}ed$/.test(word)
      : helper === 'should' ? isBaseVerb(word) || /^(?:be|have|do|need|want)$/.test(word)
        : /^(?:to|in|at|on|a|an|the|my|your|more|less|able|very|so)$/.test(word) || isAdjective(word));
    while (verb < list.length && MIDDLE.test(list[verb].word)) verb += 1;
    if (!pronoun) while (verb < Math.min(list.length, i + 6) && list[verb].word !== ',' && !fits(list[verb].word)) verb += 1;
    if (!fits(list[verb]?.word)) continue;
    // Where the second half starts: up to its would/will, or after the comma.
    const join = !first ? -1 : main >= 0 ? i + 2 + main : comma >= 0 ? i + 3 + comma : -1;
    return { from: i, to: verb, helper, join };
  }
  return null;
}

/** "Had I known" → "If I had known". The form after Had, Were or Should must be right. */
export function rewritesInvertedConditional(before, after, context = '', at = null) {
  if (!/\b(?:had|were|should)\b/i.test(String(context || before))) return false;
  return everyPlace(before, after, context, at, ({ from, to, added }, { source, end }) => {
    const head = invertedHead(source, end);
    if (!head || from > head.to || (to > from ? to <= head.from : from < head.from)) return false;
    return (from <= head.from && to > head.from) || added.some((word) => /^(?:if|had|were|was|should)$/.test(word));
  });
}

/** "Had he seen me, he would …" is one sentence, so no full stop goes between its two halves. */
export function splitsInvertedConditional(before, after, context = '', at = null) {
  const [half, rest] = String(after ?? '').split(/[.!?]\s+(?=\S)/);
  if (!rest || /[.!?]\s+\S/.test(String(before ?? '').trim())) return false;
  const pairs = sentencePairs(before, after, context, at);
  return pairs.length > 0 && pairs.every(({ source, end, first }) => {
    const head = invertedHead(source, end), stop = first + tokens(half).length;
    return Boolean(head) && stop > head.to && stop <= head.join;
  });
}

/**
 * "Had I caught it, none of this would happen" → "would have happened" is a real
 * fix: "would happen" is not a past habit here. With "now" or "today" the
 * learner's words can be right ("Had I studied, I would be a doctor now").
 */
export function fixesPastResult(before, after, context = '') {
  if (!/\bwould (?:not |never )?have [a-z]+/i.test(String(after ?? ''))) return false;
  const pairs = sentencePairs(before, after, context);
  return pairs.length > 0 && pairs.every(({ source, end }) => invertedHead(source, end)?.helper === 'had'
    && !source.some(({ word }) => /^(?:now|today|still|nowadays)$/.test(word)));
}

/** Why the learner's words are right, or null. */
export function correctFormReason(before, after, context = '', at = null) {
  if (repeatsSharedBe(before, after, context, at)) return SHARED_ADJECTIVE;
  if (addsArticleToPlace(before, after, context, at)) return PLACE_WITHOUT_ARTICLE;
  if (rewritesInvertedConditional(before, after, context, at) || splitsInvertedConditional(before, after, context, at)) return INVERTED_CONDITIONAL;
  return null;
}
