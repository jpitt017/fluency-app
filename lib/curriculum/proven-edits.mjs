/**
 * Small edits that prove themselves. The model sometimes corrects a real
 * mistake but explains it badly. For these edits the learner's own words next
 * to the change show that it was a mistake, so the change can be shown with our
 * own short explanation. Anything that could be a choice returns null.
 */
import { baseFromForm, thirdPersonOf } from './learner-error-repairs.mjs';
import { isBaseVerb } from './grammar-use-it-target-check.mjs';
import { participleFor, regularPastForm } from './past-participles.mjs';

const clean = (word) => String(word ?? '').toLowerCase().replace(/’/g, "'").replace(/[^\p{L}\p{N}']/gu, '');
const ADVERB = /^(?:always|usually|often|never|sometimes|also|still|really|normally)$/;
const WEEKDAY = /^(?:mon|tues|wednes|thurs|fri|satur|sun)days?$/;
const MONTH = /^(?:january|february|march|april|may|june|july|august|september|october|november|december)$/;
/** Before the subject these take a base verb: "does she go", "let him go". */
const TAKES_BASE = /^(?:do|does|did|don't|doesn't|didn't|can|can't|could|couldn't|will|won't|would|wouldn't|should|shouldn't|must|may|might|let|lets|make|makes|made|help|helps|helped|see|saw|hear|heard|watch|watched|have|has|had|and|or|nor|if|of|than)$/;
const ASKS_FOR = /\b(?:suggest|recommend|insist|demand|request|propose|important|essential|necessary|vital)/i;
const pastOf = (base) => String(participleFor(base)?.past ?? regularPastForm(base)).split(' / ')[0];
const startsWithVowelSound = (word) => /^(?:hour|honest|honour|heir)/.test(word)
  || /^[aeiou]/.test(word) && !/^(?:uni(?!n|m)|us(?:e|u)|eu|ewe|one|once|ut|ur(?:anium|ine))/.test(word);

/** @returns {string | null} a short explanation, or null when nothing is proven */
export function provenEditPoint({ answer, tokenAt, removed, added }) {
  if (removed.length !== 1 || added.length !== 1) return null;
  const tokens = String(answer ?? '').match(/\S+/gu) ?? [];
  const from = clean(removed[0]), to = clean(added[0]);
  if (!from || !to || from === to) return null;
  // Only this sentence: a full stop closes it.
  let start = tokenAt;
  while (start > 0 && !/[.!?]["”']?$/.test(tokens[start - 1])) start -= 1;
  const before = tokens.slice(start, tokenAt).map(clean);
  const closed = /[.!?,;:]$/.test(removed[0]);
  const rawNext = closed ? '' : tokens[tokenAt + 1] ?? '', next = clean(rawNext), afterNext = clean(tokens[tokenAt + 2]);
  const sentence = tokens.slice(start).join(' ').split(/(?<=[.!?])\s/)[0];

  // "she didn't went" → "go"
  let last = before.length - 1;
  while (ADVERB.test(before[last] ?? '')) last -= 1;
  const helper = before[last] === 'not' ? `${before[last - 1]} not` : before[last];
  if (/^(?:don't|doesn't|didn't|(?:do|does|did) not)$/.test(helper ?? '') && isBaseVerb(to) && !isBaseVerb(from) && (baseFromForm(from) === to || pastOf(to) === from || thirdPersonOf(to) === from)) {
    return `After ${helper}, use the base verb: ${helper} ${to}.`;
  }
  const subject = before[last], lead = before[last - 1] ?? '';
  // "she work" → "she works"
  if (/^(?:he|she|it)$/.test(subject ?? '') && isBaseVerb(from) && thirdPersonOf(from) === to && !TAKES_BASE.test(lead) && !ASKS_FOR.test(sentence)) {
    return `After ${subject}, the verb ends in -s: ${subject} ${to}.`;
  }
  // "I works" → "I work"
  if (/^(?:i|we|you|they)$/.test(subject ?? '') && isBaseVerb(to) && !isBaseVerb(from) && thirdPersonOf(to) === from && lead !== 'of') {
    return `After ${subject === 'i' ? 'I' : subject}, use the verb with no -s: ${subject === 'i' ? 'I' : subject} ${to}.`;
  }
  // "Since I start my new job, I have met …" → "started". "Since I start early,
  // I have time" gives a reason, so the thing that started must be there.
  if (/^(?:i|we|they)$/.test(subject ?? '') && lead === 'since' && isBaseVerb(from) && pastOf(from) === to && /^(?:my|this|our|a|an|the|to|here)$/.test(next)
      && /^(?:start|begin|move|join|change|finish|leave|get|buy|meet|come)$/.test(from) && /(?:\b(?:have|has)|'ve)\s+(?:(?:also|never|already|just|really)\s+)?(?:[a-z]+ed|been|made|met|become|got|found|seen|had|gone|felt|learnt|lost|spent|bought|done|taken|written|read|begun|known|slept)\b/i.test(sentence.replace(/’/g, "'"))) {
    return `Since shows when it began, so use the past simple after it: since ${subject === 'i' ? 'I' : subject} ${to}.`;
  }
  // "in Monday", "on June", "on 2019"
  if (/^(?:in|on|at)$/.test(from) && next) {
    if (to === 'on' && WEEKDAY.test(next)) return `Use on with days: on ${rawNext.replace(/[^\p{L}]/gu, '')}.`;
    if (to === 'in' && MONTH.test(next) && /^\p{Lu}/u.test(rawNext) && !/^\d/.test(afterNext) && afterNext !== 'the') return `Use in with months: in ${rawNext.replace(/[^\p{L}]/gu, '')}.`;
    if (to === 'in' && /^(?:19|20)\d\d$/.test(next)) return `Use in with years: in ${next}.`;
  }
  // "a apple", "an dog"
  if (/^an?$/.test(from) && /^an?$/.test(to) && /^\p{Ll}{2,}/u.test(rawNext)) {
    const vowel = startsWithVowelSound(next);
    if (vowel === (to === 'an')) return `Use ${to} before ${vowel ? 'a vowel sound' : 'a consonant sound'}: ${to} ${next}.`;
  }
  return null;
}
