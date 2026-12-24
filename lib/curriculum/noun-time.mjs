/**
 * Task 50: a time that belongs to a noun does not date the verbs around it.
 *
 * "Thank you for your help last week. There are two questions I want to ask."
 * is correct: last week says which help, not when the questions are. The same
 * is true of "I am writing about your advert last month" and of "After our
 * meeting yesterday, I have a better idea of the plan".
 *
 * There is no list of nouns. The grammar decides: what stands before "my/your/
 * our/the + noun + time", and the verb of the clause. When that verb is the
 * event itself, the time dates the verb, so "I go to your party last week",
 * "we talk about our trip last week" and "after our meeting yesterday, I go
 * home" are still mistakes. No imports: the rules and the guards both use it.
 */
const TIME = "(?:yesterday(?:\\s+(?:morning|afternoon|evening))?|last\\s+(?:night|week|weekend|month|year|time|spring|summer|autumn|fall|winter|(?:mon|tues|wednes|thurs|fri|satur|sun)day)|(?:a|an|one|two|three|four|five|six|seven|ten|\\d+|a few)\\s+(?:days?|weeks?|months?|years?)\\s+ago)\\b(?!['’])";
// A subject between the noun and the time has a verb of its own, and the time
// dates that verb: "Thanks for the flowers you give me yesterday".
const WORD = "(?!(?:i|you|he|she|it|we|they|who|that|which|when|where|because|and|but|so|if|am|is|are|was|were|have|has|had)\\b)[a-z][a-z'’-]*";
const DETERMINER = '(?:my|your|our|his|her|their|the|this|that|these|those)';
const NOUN_PHRASE = `${DETERMINER}\\s+(?:${WORD}\\s+){1,5}?`;

/** Verbs that can still be true now. Every other verb is an event or action. */
export const STATE_VERBS = new Set('be have live love like know work need want prefer hate own remember think believe understand mean seem feel deserve enjoy miss wish agree belong contain cost matter'.split(' '));
/** have + a meal, drink or event is an action ("we have coffee together"). */
export const HAVE_ACTION = /^\s+(?:(?:a|an|some|our|my|the)\s+)?(?:(?:quick|big|nice|great|long|lovely|good)\s+)?(?:coffee|tea|lunch|dinner|breakfast|brunch|a? ?drink|drinks|meal|snack|picnic|barbecue|party|shower|bath|swim|walk|rest|nap|chat|look|go|try|fun|time|argument|fight|lesson|class|meeting|exam|test)\b/i;

const ADVERB = "(?:(?:still|just|also|only|now|already|really|always|often|usually|sometimes|never|even|[a-z]+ly)\\s+)*";
const HELPER = /^(?:am|is|are|can|could|may|might|will|would|shall|should|must|can't|cannot|won't|isn't|aren't|been)$/;
const NOT_A_VERB = /^(?:to|about|for|with|at|in|on|from|of|and|or|but|so|a|an|the|my|your|our|after|before|because|yesterday|last|too|all|both)$/;
const SUBJECT_AND_VERB = new RegExp(`(?:\\b(can|could|may|might|shall|should|will|would|must|do|does)\\s+)?\\b(?:(?:i|you|he|she|it|we|they|there)|${DETERMINER}\\s+${WORD}(?=\\s+(?:is|are|has|have|needs?|wants?|feels?|seems?|looks?)\\b))\\s+${ADVERB}([a-z']+)`, 'g');

/** The subjects of a stretch of text, each with its kind of verb. */
function verbKinds(text) {
  const plain = text.toLowerCase().replace(/[’‘]/g, "'").replace(/\b(i|you|he|she|it|we|they|there)'(m|re|ve|ll|d|s)\b/g, (_, who, part) => `${who} ${{ m: 'am', re: 'are', ve: 'have', ll: 'will', d: 'would', s: 'is' }[part]}`);
  return [...plain.matchAll(SUBJECT_AND_VERB)].filter((m) => !NOT_A_VERB.test(m[2])).map((m) => {
    let verb = m[2], after = plain.slice(m.index + m[0].length);
    if (/^(?:do|does|don't|doesn't)$/.test(verb)) { verb = /^\s+([a-z]+)/.exec(after)?.[1] ?? verb; after = after.replace(/^\s+[a-z]+/, ''); }
    if (m[1] || HELPER.test(verb)) return 'state';
    if (/^(?:have|has)$/.test(verb)) return HAVE_ACTION.test(after) ? 'event' : 'state';
    return [verb, verb.replace(/s$/, ''), verb.replace(/es$/, '')].some((base) => STATE_VERBS.has(base) || /^(?:look|sound|hope)$/.test(base)) ? 'state' : 'event';
  });
}

const before = (words) => new RegExp(`(${words}(?:\\s+))${NOUN_PHRASE}$`, 'i');
/** "thanks for the lovely dinner": always about the thing, with any words. */
const THANKS = new RegExp(`\\b(?:thanks|thank\\s+you|grateful(?:\\s+to\\s+you)?|sorry|apologi[sz]e)(?:\\s+(?:very\\s+much|so\\s+much|a\\s+lot|again))?\\s+for\\s+(?:me\\s+)?(?:${WORD}\\s+){1,7}?$`, 'i');
/** "photos of our trip", "a reply to your post", "since the storm". */
const NAMED = before('\\b(?:(?:photos?|pictures?|videos?|notes|memories|cop(?:y|ies)|details)\\s+(?:of|from)|(?:repl(?:y|ies|ying)|answers?|response|responding|reference|thanks)\\s+to|(?:questions?|problems?)\\s+with|answering|interested\\s+in|since)');
/** "apply for the job in your advert": the time says which advert. */
const APPLY = new RegExp(`\\bapply\\s+for\\s+${NOUN_PHRASE}(?:in|on|from)\\s+${NOUN_PHRASE}$`, 'i');
const ABOUT = before('\\b(?:about|regarding|concerning)');
const AFTER = before('\\b(?:after|following|because\\s+of|due\\s+to|despite|in\\s+spite\\s+of)');
/** "Your email yesterday says …": the text still says it. */
const SUBJECT = new RegExp(`^\\W*(?:(?:and|but|so|also)\\s+)?${NOUN_PHRASE}$`, 'i');
const STILL_SAYS = /^\s+(?:says?|shows?|mentions?|explains?|helps?|means?|(?:is|are) about)\b/i;
/** "since my brother arrives last week": a person and a verb, not one noun. */
const PERSON_AND_VERB = /\b(?:brother|sister|mother|father|mum|dad|parents?|friends?|son|daughter|children|kids|husband|wife|partner|boyfriend|girlfriend|teacher|boss|neighbours?|flatmates?|colleagues?|cousins?|people|man|woman|family)\s+(?!with\b|at\b|in\b|from\b|to\b|of\b)[a-z]+\s+$/i;

function belongsToNoun(lead, rest) {
  if (THANKS.test(lead) || APPLY.test(lead)) return true;
  if (SUBJECT.test(lead) && STILL_SAYS.test(rest)) return true;
  if (PERSON_AND_VERB.test(lead)) return false;
  if (NAMED.test(lead)) return true;
  // "I am writing / have a question / want to ask about …", but not "we talk
  // about our trip last week": there the talk is the event.
  const about = ABOUT.exec(lead);
  if (about) return verbKinds(lead.slice(0, about.index)).at(-1) !== 'event';
  // "After our meeting yesterday, I have …" is true now; "…, I go home" is not.
  const after = AFTER.exec(lead);
  if (!after) return false;
  const told = verbKinds(lead.slice(0, after.index)).at(-1);
  return (told ?? verbKinds(rest)[0]) === 'state';
}

/** Where the times that belong to a noun stand: [start, end] pairs. */
export function nounTimeSpans(text) {
  const source = String(text ?? '');
  return [...source.matchAll(new RegExp(`\\b${TIME}`, 'gi'))].flatMap((m) => {
    const end = m.index + m[0].length;
    const open = Math.max(...['.', '!', '?', '\n'].map((mark) => source.lastIndexOf(mark, m.index - 1))) + 1;
    const stop = source.slice(end).search(/[.!?\n]/);
    // The nearest 300 characters are enough, and keep a long text quick.
    const lead = source.slice(m.index ? Math.max(open, m.index - 300) : 0, m.index);
    return belongsToNoun(lead, source.slice(end, stop < 0 ? end + 300 : Math.min(end + stop, end + 300))) ? [[m.index, end]] : [];
  });
}

/** The same text, with those times made unreadable. Every place stays the same. */
export function withoutNounTimes(text) {
  let source = String(text ?? '');
  for (const [start, end] of nounTimeSpans(source)) source = source.slice(0, start) + source.slice(start, end).replace(/\S/g, '~') + source.slice(end);
  return source;
}
