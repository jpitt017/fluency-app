/**
 * Task 50b: one part of a longer suggestion that needs no reason from the model.
 *
 * Speaking lost "He like football and I buyed a ball": the model corrected both
 * mistakes but explained only one, so only that one was kept, and the second
 * opinion then refused a sentence that still had the other mistake in it. These
 * parts prove themselves from the learner's own words, so they are kept with
 * our own reason:
 * - the -s of a verb straight after its subject (he like, it rain, places becomes);
 * - a missing that/which/who after "there is a bus".
 * The part must come from the model, and passes every other check first.
 */
import { baseFromForm, thereWithVerb, thirdPersonOf } from './learner-error-repairs.mjs';
import { participleFor } from './past-participles.mjs';

const ADVERBS = '(?:(?:also|always|often|never|usually|sometimes|really|just|still|only)\\s+)?';
const ONE = new RegExp(`(?:^|\\s)(he|she|it|nobody|no one|everybody|everyone|somebody|someone|anybody|anyone)\\s+${ADVERBS}$`);
const MANY = new RegExp(`(?:^|\\s)(i|you|we|they|(?:some|many|these|those|several|few|most|both|all|other|two|three|four|five|my|your|our|their|the)\\s+(?:[a-z]+\\s+)?(?:[a-z]+[^s\\W]s|people|children|men|women))\\s+${ADVERBS}$`);
const LOOKS_PLURAL = /(?:^|\s)(?:news|maths|physics|politics|economics|athletics|gymnastics|series|always|perhaps|this|is|was|has|does)$/;
/** "Does he like", "it can make it rain", "you and he": no -s here. */
const NO_S_BEFORE = /\b(?:do|does|did|don't|doesn't|didn't|will|won't|would|wouldn't|can|can't|could|couldn't|should|shouldn't|shall|may|might|must|let|make|makes|made|making|help|helps|helped|see|saw|hear|heard|watch|watched|have|had|and|or|nor)\s+$/;
const NOT_THE_SUBJECT = /\b(?:of|in|on|at|for|with|to|from|about|near|by|between|and|or|nor|like|than)\s+$/;
const words = (text) => [...String(text).toLowerCase().replace(/[’‘]/g, "'").matchAll(/[a-z]+(?:'[a-z]+)*/g)].map((m) => m[0]);

/** The reason for a part that proves itself, or null. */
export function provenPart(before, after, transcript) {
  const source = String(transcript ?? '').toLowerCase().replace(/[’‘]/g, "'"), needle = String(before ?? '').toLowerCase().replace(/[’‘]/g, "'");
  const at = needle ? source.indexOf(needle) : -1;
  if (at < 0 || source.indexOf(needle, at + 1) >= 0) return null;
  const a = words(before), b = words(after);
  let from = 0;
  while (from < a.length && a[from] === b[from]) from += 1;
  const added = b.length - a.length;
  if (added < 0 || added > 1 || a.slice(from + 1 - added).join(' ') !== b.slice(from + 1).join(' ') || !b[from]) return null;
  const open = Math.max(...['.', '!', '?', '\n', ',', ';'].map((mark) => source.lastIndexOf(mark, at - 1))) + 1;
  const start = [...needle.matchAll(/[a-z]+(?:'[a-z]+)*/g)][from]?.index ?? needle.length;
  const lead = `${source.slice(at ? open : 0, at)}${needle.slice(0, start)}`.replace(/\s+/g, ' ').replace(/^.*[.!?;,]/, '');
  if (added) {
    // "There is a bus goes to the beach": the verb needs its own subject.
    const there = thereWithVerb(`${lead.trim()} ${needle.slice(start)} ${source.slice(at + needle.length)}`);
    return /^(?:that|which|who)$/.test(b[from]) && there?.kind === 'missing' && lead.trim().endsWith(there.noun)
      ? { category: 'other', explanation: `Use ${b[from]} to join the two parts: ${there.noun} ${b[from]} ${there.verb}.` } : null;
  }
  const verb = a[from], fixed = b[from];
  if (/\b(?:suggest|recommend|insist|important|essential)/.test(lead)) return null;
  const one = ONE.exec(lead);
  if (one && fixed === thirdPersonOf(verb) && !/s$/.test(verb) && verb !== 'be' && !NO_S_BEFORE.test(lead.slice(0, lead.lastIndexOf(one[1])))) {
    return { category: 'agreement', explanation: `After ${one[1]}, the verb needs -s: ${one[1]} ${fixed}.` };
  }
  const many = MANY.exec(lead);
  if (many && verb === thirdPersonOf(fixed) && (baseFromForm(verb) === fixed || participleFor(fixed)) && !LOOKS_PLURAL.test(many[1]) && !NOT_THE_SUBJECT.test(lead.slice(0, lead.lastIndexOf(many[1])))) {
    const subject = many[1] === 'i' ? 'I' : many[1];
    return { category: 'agreement', explanation: `With ${subject}, use the verb without -s: ${subject} ${fixed}.` };
  }
  return null;
}
