/**
 * The tense after said and told.
 *
 * "She said she is ill" and "She said she was ill" are both correct: the speaker
 * chooses. So a present verb after said or told is never moved to the past only
 * because said is a past verb, or because a past time says when she said it
 * ("Yesterday she said she is ill"). The past is needed only when the past time
 * belongs to the fact itself: "She said she is at the cinema last night".
 *
 * Pure functions on one sentence. When the sentence is not clear, the learner's
 * tense stays.
 */
const PRONOUN = 'i|you|he|she|it|we|they|there|this|these|those|everyone|everybody|someone|somebody|nobody|people';
const OWNER = 'my|your|his|her|its|our|their|the|an?';
const PAST_TIME = "(?:the day before )?yesterday(?: (?:morning|afternoon|evening))?|last (?:night|week|weekend|month|year|time|spring|summer|autumn|winter|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|(?:a|an|one|two|three|four|five|six|seven|eight|nine|ten|a few|many|\\d+) (?:minutes?|hours?|days?|weeks?|months?|years?) ago|(?:in|on) (?:19|20)\\d\\d|in the past|at that time|back then";
const OTHER_TIME = 'this morning|earlier|just now|today|on (?:mon|tues|wednes|thurs|fri|satur|sun)day';
const HELPERS = "am|is|are|has|have|isn't|aren't|hasn't|haven't|can|can't|cannot|will|won't|must|mustn't|doesn't|don't";

// said (also "said me", a mistake) / told me / told my brother / told Marta, then when, then that.
// "she say that she is ill" is said with a mistake in it, so it counts too.
const REPORT = new RegExp(`\\b(?:(?:said|(?<=\\b(?:he|she|it) )say)(?: (?:me|him|her|us|them|you))?|(?:told|(?<=\\b(?:he|she|it) )tell)(?: (?!that\\b)(?:(?:${OWNER}) [a-z']+(?: [a-z']+)??|[a-z']+(?: and [a-z']+)?))??)(?: (?:${PAST_TIME}|${OTHER_TIME}))?(?: that (?=[a-z])| (?=(?:${PRONOUN}|${OWNER})\\b|[a-z]+ (?:${HELPERS})\\b))`, 'g');
const ADVERB = /^(?:always|usually|often|never|sometimes|also|really|still|just|already|probably|now|only)$/;
// Where the reported words end and the story can go on.
const STORY_GOES_ON = /[;\n]|,?\s+(?:and\s+)?then\b|,?\s+(?:so|but)\s/;
const OWN_CLAUSE = /,|\b(?:because|since|although|though|when|while|if|who|which|where|that|and|but|or|so|after|before|until)\b/;

/** he is, they are: only a present verb that fits its subject is correct. */
function fitsSubject(subject, verb) {
  if (/^(?:he|she|it)$/.test(subject)) return /^(?:is|has|does|isn't|hasn't|doesn't|can|can't|cannot|will|won't|must|mustn't)$/.test(verb) || /[a-z]s$/.test(verb);
  if (/^(?:i|you|we|they)$/.test(subject)) return subject === 'i' ? !/^(?:is|are|isn't|aren't|has|hasn't|does|doesn't)$/.test(verb) : !/^(?:am|is|isn't|has|hasn't|does|doesn't)$/.test(verb);
  return true;
}

/**
 * True when the present verb at `at` stands in words reported with said or told
 * and nothing in the sentence makes the present impossible.
 *
 * @param {string} sentence one sentence
 * @param {number} at the place of the verb in it
 * @param {string} verb the verb, as written ("is", "works", "can't")
 */
export function keepsReportedPresent(sentence, at, verb) {
  const text = String(sentence ?? '').toLowerCase().replace(/[’‘]/g, "'").replace(/\s/g, ' ');
  const report = [...text.matchAll(REPORT)].filter((m) => m.index + m[0].length <= at).at(-1);
  if (!report) return false;
  const start = report.index + report[0].length;
  const between = text.slice(start, at);
  if (STORY_GOES_ON.test(between)) return false;
  // "She said she is ill and we go home": a new subject after and is the story.
  const first = new RegExp(`^(?:${PRONOUN})\\b`).exec(between)?.[0];
  for (const [, next] of between.matchAll(new RegExp(`(?:,|\\band)\\s+(${PRONOUN})\\b`, 'g'))) if (next !== first) return false;
  const subject = (between.match(/[a-z']+/g) ?? []).filter((word) => !ADVERB.test(word)).at(-1) ?? '';
  if (!fitsSubject(subject, String(verb).toLowerCase().replace(/[’‘]/g, "'"))) return false;
  // A past time in the verb's own part belongs to the fact.
  const ownBefore = between.split(OWN_CLAUSE).at(-1);
  const ownAfter = text.slice(at + String(verb).length).split(OWN_CLAUSE)[0].split(/[.!?]/)[0];
  const own = new RegExp(`(?<!\\b(?:than|as|from|of|about|since|like|until|till|for)\\s)\\b(?:${PAST_TIME})\\b(?!')`);
  return !own.test(ownBefore) && !own.test(ownAfter);
}
