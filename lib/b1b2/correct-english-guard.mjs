/**
 * Task 50: correct English that the model, or our own rules, changed.
 *
 * Each check reads one changed place inside the learner's whole sentence, so it
 * works for a short edit ("find" → "found") and for a rewritten sentence. Each
 * one is narrow: next to every correct sentence, tests/fixtures/task50-rules.mjs
 * has real mistakes of the same kind that must still be corrected.
 */
import { nounTimeSpans, STATE_VERBS, withoutNounTimes } from '../curriculum/noun-time.mjs';
import { splitsOpeningClause } from '../curriculum/opening-clause.mjs';
import { becauseOfFix } from '../curriculum/because-of.mjs';
import { PAST_FRAME_MARKER, tellsPast, thereWithVerb, thirdPersonOf } from '../curriculum/learner-error-repairs.mjs';
import { keepsReportedPresent } from '../curriculum/reported-statements.mjs';
import { mustIsGuess } from '../curriculum/must-guess.mjs';
import { ingForm, participleFor, pastForms, regularPastForm, verbForParticiple, verbForPast } from '../curriculum/past-participles.mjs';

const plain = (value) => String(value ?? '').toLowerCase().replace(/[’‘]/g, "'");
const PARTS = { "'ve": 'have', "'ll": 'will', "'re": 'are', "'m": 'am' };

/** Words with their places; "I've" is "I" and "have" at one place. */
function tokens(text) {
  return [...plain(text).matchAll(/[\p{L}\p{N}]+(?:'[\p{L}]+)*/gu)].flatMap((m) => {
    const at = { start: m.index, end: m.index + m[0].length };
    const short = /^(\p{L}+)('ve|'ll|'re|'m)$/u.exec(m[0]);
    return short ? [{ word: short[1], ...at }, { word: PARTS[short[2]], ...at }] : [{ word: m[0], ...at }];
  });
}

/** Each changed place: the words taken out and put in, and what stands around. */
function changes(before, after, context) {
  const source = String(context || before);
  const lower = plain(source), needle = plain(before).trim();
  const lead = plain(before).indexOf(needle);
  const places = [];
  for (let at = lower.indexOf(needle); needle && at >= 0; at = lower.indexOf(needle, at + 1)) {
    if (!/[\p{L}\p{N}]$/u.test(lower.slice(0, at)) && !/^[\p{L}\p{N}]/u.test(lower.slice(at + needle.length))) places.push(at - lead);
  }
  const text = places.length ? source : String(before);
  const a = tokens(before), b = tokens(after);
  if (a.length > 150 || b.length > 150) return [];
  const same = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i -= 1) for (let j = b.length - 1; j >= 0; j -= 1) same[i][j] = a[i].word === b[j].word ? same[i + 1][j + 1] + 1 : Math.max(same[i + 1][j], same[i][j + 1]);
  const found = [];
  for (let i = 0, j = 0; i < a.length || j < b.length;) {
    if (i < a.length && j < b.length && a[i].word === b[j].word) { i += 1; j += 1; continue; }
    const from = i, to = j;
    while ((i < a.length || j < b.length) && !(i < a.length && j < b.length && a[i].word === b[j].word)) {
      if (j < b.length && (i === a.length || same[i][j + 1] >= same[i + 1][j])) j += 1; else i += 1;
    }
    const start = from < a.length ? a[from].start : a.at(-1)?.end ?? 0;
    const end = i > from ? a[i - 1].end : from ? a[from - 1].end : 0;
    found.push({ removed: a.slice(from, i).map((token) => token.word), added: b.slice(to, j).map((token) => token.word), start, end });
  }
  return (places.length ? places : [0]).flatMap((at) => found.map((change) => {
    const start = at + change.start, end = Math.max(at + change.end, 0);
    // The end of the word before an added word is where its sentence is read.
    const anchor = change.removed.length ? start : Math.max(0, Math.min(end, start) - 1);
    const open = Math.max(...['.', '!', '?', '\n'].map((mark) => text.lastIndexOf(mark, anchor))) + 1;
    const stop = text.slice(Math.max(end, start)).search(/[.!?\n]/);
    const close = stop < 0 ? text.length : Math.max(end, start) + stop;
    const earlier = text.slice(0, open).split(/[.!?\n]+/).map((part) => part.trim()).filter(Boolean);
    return { ...change, sentence: plain(text.slice(open, close)), lead: plain(text.slice(open, start)), rest: plain(text.slice(change.removed.length ? end : start, close)), previous: plain(earlier.at(-1) ?? '') };
  }));
}

const PAST_OF = { am: 'was', is: 'was', are: 'were', have: 'had', has: 'had', do: 'did', does: 'did', "don't": "didn't", "doesn't": "didn't", can: 'could', "can't": "couldn't" };
function isPastOf(past, present) {
  if (PAST_OF[present]) return PAST_OF[present] === past || present === 'are' && past === 'was';
  if (present === past) return false;
  const bases = [present, present.replace(/s$/, ''), present.replace(/es$/, ''), present.replace(/ies$/, 'y')];
  return bases.some((base) => (base === present || thirdPersonOf(base) === present)
    && (participleFor(base) ? pastForms(participleFor(base)).includes(past) : regularPastForm(base) === past));
}
const movesToPast = ({ removed, added }) => removed.some((word) => added.some((past) => isPastOf(past, word)));

/** "I am happy it happened": the word that is only a choice before a subject. */
const SUBJECT = /^\W*(?:i|you|he|she|it|we|they|there|this|these|those|my|your|his|her|our|their|the|people|everyone|everybody|someone|somebody|nobody)\b/;
function addsOptionalThat({ removed, added, rest }) {
  return !removed.length && added.join(' ') === 'that' && SUBJECT.test(rest);
}

/** "She is taller than last year" needs no second verb. */
const AFTER_THAN = /^\W*(?:last|yesterday|before|usual|ever|(?:a|an|one|two|three|four|five|ten|\d+|a few) (?:days?|weeks?|months?|years?) ago)\b/;
function addsVerbAfterThan({ removed, added, lead, rest }) {
  return !removed.length && /^(?:i|you|he|she|it|we|they|there) (?:was|were|did|had)(?: been)?$/.test(added.join(' '))
    && /\b(?:than|as)\W*$/.test(lead) && AFTER_THAN.test(rest);
}

/** "We have cleaned" → "We have been cleaning": both are correct. */
function makesPerfectContinuous({ removed, added, lead }) {
  const [participle] = removed;
  if (removed.length !== 1 || added.length !== 2 || added[0] !== 'been') return false;
  if (!/(?:\b(?:have|has|haven't|hasn't)|'ve|'s)(?:\s+(?:always|also|just|already|never|not|only|really|recently))*\s*$/.test(lead)) return false;
  const known = verbForParticiple(participle);
  if (known) return ingForm(known.base) === added[1];
  return [participle.slice(0, -1), participle.slice(0, -2), participle.slice(0, -3), participle.replace(/ied$/, 'y')]
    .some((base) => base.length > 1 && !participleFor(base) && regularPastForm(base) === participle && ingForm(base) === added[1]);
}

/** "We have book club every Monday": a regular activity or class has no article. */
const REGULAR_ACTIVITY = /^\W*(?:[a-z]+ ){0,2}?(?:club|practice|training|class|classes|choir|rehearsals?|yoga|pilates|karate|judo|ballet)\b(?! (?:that|which|with (?:a|an|the)|of)\b)/;
const REGULAR_TIME = /\b(?:every|each|once a|twice a|(?:two|three|four|five) times a|after (?:school|work)|at (?:the )?weekends?|on (?:(?:mon|tues|wednes|thurs|fri|satur|sun)days|[a-z]+ (?:mornings|afternoons|evenings)))\b/;
function addsArticleToActivity({ removed, added, lead, rest }) {
  return !removed.length && /^an?$/.test(added.join(' ')) && /\b(?:have|has|had|having|have got|has got)\W*$|'(?:ve|s) got\W*$/.test(lead)
    && REGULAR_ACTIVITY.test(rest) && REGULAR_TIME.test(rest);
}

/** "At first, I find new places difficult": this happens every time. */
const FIRST = /^\W*(?:(?:and|but|so|also|well|yes|no|actually)\W+)?at first\b/;
const EVERY_TIME = /(?<!\b(?:my|the|these|those|our|his|her|their|some|two|three|many) )\b(?:new|strange|other|different|unknown) (?:people|[a-z]+s)\b|\b(?:always|usually|normally|often|sometimes|every|whenever|when i (?:meet|start|visit|go|try|arrive))\b/;
function movesHabitToPast(change) {
  return movesToPast(change) && FIRST.test(change.sentence) && EVERY_TIME.test(change.sentence)
    && !PAST_FRAME_MARKER.test(change.sentence) && !tellsPast(change.sentence.replace(FIRST, ' ').replace(/\bget (?:used to|lost|bored|tired|stressed|married)\b|\bgets (?:used to|lost|bored|tired|stressed)\b/g, ' '));
}

/** "Eventually, I have to find a better flat": a need that is true now. */
const NEED_NOW = /^\W*(?:(?:and|but|so)\W+)?(?:eventually|in the end)\W+(?:i|we|you|they|he|she) (?:have|has|need|needs) to\b/;
/** One finished event ("we missed the bus"), not only a state ("it was hard"). */
const tellsEvent = (value) => tellsPast(value.replace(/\b(?:was|were|wasn't|weren't|had|hadn't|used to)\b/g, ' '));
function movesPresentNeed({ removed, added, sentence, previous }) {
  if (!NEED_NOW.test(sentence) || tellsPast(sentence)) return false;
  if (added.includes('will')) return true;
  return removed.some((word) => /^(?:have|has|needs?)$/.test(word)) && added.some((word) => /^(?:had|needed)$/.test(word)) && !tellsEvent(previous);
}

/** "Thank you for your help last week. There are two questions I want to ask." */
const isState = (word) => /^(?:am|is|are|has|would)$/.test(word) || STATE_VERBS.has(word) || STATE_VERBS.has(word.replace(/s$/, ''));
/** "I am writing" → "I wrote", "I'm calling" → "I called". */
const dropsNow = ({ removed, added }) => removed.some((word) => /^(?:am|is|are)$/.test(word)) && removed.some((word) => /ing$/.test(word) && added.some((past) => {
  const base = verbForPast(past)?.base;
  return base ? ingForm(base) === word : /ed$/.test(past) && [past.slice(0, -1), past.slice(0, -2), past.slice(0, -3)].some((form) => regularPastForm(form) === past && ingForm(form) === word);
}));
function datesVerbByNoun(change) {
  const { removed, added, lead, sentence, previous } = change;
  const toPast = movesToPast(change) || dropsNow(change) || removed.some((word) => /^(?:have|has)$/.test(word)) && added.some((word) => /^(?:was|were|did)$/.test(word) || verbForPast(word)?.past === word);
  if (!toPast) return false;
  const past = (value) => { const without = withoutNounTimes(value); return PAST_FRAME_MARKER.test(without) || tellsPast(without) || /\b(?:then|that (?:day|night|time|week))\b/.test(without); };
  if (past(sentence)) return false;
  const states = removed.some(isState);
  // "Since our chat last week, I feel calmer", then the verb that the topic
  // belongs to: "I have been thinking about our conversation last weekend".
  if (nounTimeSpans(sentence).length) return states || !nounTimeSpans(lead).length;
  return nounTimeSpans(previous).length > 0 && states && !past(withoutNounTimes(previous).replace(/^.*\bfor\b/, ' '));
}

/** Task 50b: "my order last week" needs no "from": the time already says which one. */
function addsWordBeforeNounTime({ removed, added, sentence, lead, rest }) {
  if (removed.length || !/^(?:from|of|in|on|at|during)$/.test(added.join(' '))) return false;
  const start = lead.length + rest.search(/\S/);
  return nounTimeSpans(sentence).some(([from]) => Math.abs(from - start) <= 1);
}

/** "Ever since, we have been close friends" needs no "then". */
function completesEverSince({ removed, added, sentence }) {
  return /^\W*(?:(?:and|but|so)\W+)?ever since,/.test(sentence) && added.includes('then') && added.length <= 2
    && [...removed, ...added].every((word) => /^(?:ever|since|then)$/.test(word));
}

/** "Since I moved here, I have more friends": a comparison with before, true now. */
const SINCE_CLAUSE = /^\W*(?:(?:and|but|so)\W+)?(?:ever )?since (?:i|you|he|she|it|we|they|my|our|the)\b[^,]*,/;
const COMPARES = /^\W*(?:(?:have|has|had|am|is|are|been|feel|feels|felt)\W+)?(?:(?:a|an|much|many|a lot|far|a bit|even)\s+)*(?:more|fewer|less|better|worse|(?!never|other|under|over|after|water|paper|dinner|summer|winter|computer|number|either|rather)[a-z]{3,}er)\b/;
function makesComparisonPerfect({ removed, added, sentence, rest }) {
  const text = sentence.replace(/\b(i|we|you|they)'(ve|m|re)\b/g, '$1 have');
  if (!SINCE_CLAUSE.test(text) || !tellsPast(text.slice(0, text.indexOf(',')))) return false;
  const now = removed.length === 0 && added.join(' ') === 'had' || removed.length === 1 && /^(?:have|has|am|is|are|feel|feels)$/.test(removed[0]) && /^(?:have|has) (?:had|been|felt)$/.test(added.join(' '));
  return now && COMPARES.test(rest);
}

/** "My son has choir every Thursday", "She has yoga every Friday morning": the
 * bare noun is the activity. No noun to add, and has is as good as does. */
const BARE_ACTIVITY = new RegExp(`^\\W*(?!(?:to|a|an|the|my|some|been|got|not|no|homework|exercises?|shopping|cleaning|jogging|running|fishing|walk|shower|party|bath|swim)\\b)[a-z]+ (?:[a-z]+ )?${REGULAR_TIME.source}`);
const HAVE_BEFORE = /\b(?:have|has|had|having)\W*$/;
function renamesRegularActivity({ removed, added, lead, rest }) {
  if (removed.length === 1 && added.length === 1) {
    return /^(?:have|has)$/.test(removed[0]) && /^(?:do|does|go|goes|practi[sc]es?)$/.test(added[0]) && BARE_ACTIVITY.test(rest.replace(/^\W*(?:have|has)\b/, ''));
  }
  const activity = /\b(?:have|has|had) ([a-z]+)\W*$/.exec(lead)?.[1];
  return !removed.length && /^(?:practice|lessons?|class|classes|training|rehearsals?|sessions?)$/.test(added.join(' '))
    && Boolean(activity) && HAVE_BEFORE.test(lead.replace(/[a-z]+\W*$/, '')) && BARE_ACTIVITY.test(`${activity} ${rest.trim()}`);
}

/** "There is a bus goes …" → "There was a bus goes …" repairs nothing, and
 * "There is a bus that goes …" tells what is true now, also after a past story. */
function movesThereToPast({ removed, added, sentence }) {
  if (!/^(?:is|are)$/.test(removed.join(' ')) || !/^(?:was|were)$/.test(added.join(' '))) return false;
  const now = thereWithVerb(sentence);
  return now?.kind === 'missing' || Boolean(now) && !PAST_FRAME_MARKER.test(sentence);
}

/** "I looked for a flat for three months": finished, unless something says now. */
const FOR_A_TIME = /\bfor (?:about |almost |nearly |over |more than )?(?:a|an|one|two|three|four|five|six|seven|eight|nine|ten|\d+|many|several|a few|a couple of|a long) (?:seconds?|minutes?|hours?|days?|nights?|weeks?|months?|years?|time)\b/;
const UP_TO_NOW = /\b(?:now|still|since|so far|already|yet|today|currently|at the moment|until now|and counting)\b/;
function reopensFinishedTime({ removed, added, sentence, rest }) {
  if (!/^(?:have|has)$/.test(added[0] ?? '') || !FOR_A_TIME.test(sentence) || UP_TO_NOW.test(sentence)) return false;
  const verb = removed[0] ?? /^\W*(?:\w+ly )?([a-z]+)/.exec(rest)?.[1] ?? '';
  return removed.length <= 1 && tellsPast(verb);
}

/** "She said she is ill" → "was": both tenses are correct after said or told. */
function movesReportedToPast({ removed, added, sentence, lead }) {
  return removed.some((word) => {
    const [, subject, short] = /^([a-z]+)'(s)$/.exec(word) ?? [];
    const verb = short && added.includes(subject) ? 'is' : word;
    if (!added.some((past) => isPastOf(past, verb) || verb === 'will' && past === 'would' || verb === "won't" && past === "wouldn't")) return false;
    const at = sentence.indexOf(word, lead.length) + (verb === word ? 0 : subject.length);
    const text = verb === word ? sentence : `${sentence.slice(0, at)} is${sentence.slice(at + 2)}`;
    return keepsReportedPresent(text, verb === word ? at : at + 1, verb);
  });
}

/** "It must know my name" is a guess, also in a story about the past. */
function movesGuessToPast({ removed, added, sentence, lead }) {
  if (removed.includes('to') || !removed.includes('must') && !added.some((word) => /^ha(?:ve|d)$/.test(word))) return false;
  const at = lead.length, end = at + removed.join(' ').length;
  return [...sentence.matchAll(/\b([a-z]+) must ([a-z]+)\b/g)].some((m) => m.index <= end && at <= m.index + m[0].length && mustIsGuess(m[1], m[2], sentence));
}

/** "I'm loving this course", "I'm loving it here": enjoying something now, so
 * the -ing form is right. "I am loving nature" is not decided here. */
const keepsLovingNow = ({ removed, added, rest }) => removed.at(-1) === 'loving' && /^loves?$/.test(added.at(-1) ?? '') && /^\s*(?:it|this|these)\b/i.test(rest);

/** "I am becoming" → "I've been becoming": become is a change, so this is never the repair. */
const beenBecoming = ({ removed, added, rest }) => added.includes('been') && !removed.includes('been') && (added.at(-1) === 'becoming' || /^\s*becoming\b/i.test(rest));

const CHECKS = [keepsLovingNow, beenBecoming, movesReportedToPast, movesGuessToPast, addsWordBeforeNounTime, completesEverSince, makesComparisonPerfect, renamesRegularActivity, movesThereToPast, reopensFinishedTime, addsOptionalThat, addsVerbAfterThan, makesPerfectContinuous, addsArticleToActivity, movesHabitToPast, movesPresentNeed, datesVerbByNoun];

const SAY_FORMS = 'say|says|said|saying';
/** "She said me too many things" is a real mistake, so the words end here. */
const ME_TOO_END = "(?=\\s*(?:[.,;:!?\"'”’\\n]|$)|\\s+(?:and|but|so|because|when|then)\\b)";
const ME_TOO_NEXT = new RegExp(`^\\s*["'“‘]?me (?:too|neither)${ME_TOO_END}`, 'i');
const SAY_BEFORE = new RegExp(`\\b(?:${SAY_FORMS}),?\\s*["'“‘]?$`, 'i');
const isSay = (word) => new RegExp(`^(?:${SAY_FORMS})$`).test(word);
/** "He said me neither" → "He said to me neither", "She said me too" → "She told
 * me too": me too and me neither are the words that the person said. */
export function changesMeToo(before, after, context = '') {
  return changes(before, after, context).some(({ removed, added, lead, rest }) => ME_TOO_NEXT.test(rest) && added.length > 0 && !isSay(added.at(-1))
    && (removed.length ? isSay(removed.at(-1)) : SAY_BEFORE.test(lead)));
}

/** True when an edit changes one of these kinds of correct English. */
export function changesCorrectEnglish(before, after, context = '') {
  // "because the rain was heavy" has a verb, so because is right.
  return becauseOfFix(before, after, context) === 'clause' || splitsOpeningClause(before, after, context) || changesMeToo(before, after, context) || changes(before, after, context).some((change) => CHECKS.some((check) => check(change)));
}

/** "He said to me neither" → "He said me neither", in an AI version of a typed answer. */
export function withMeTooKept(answer, corrected) {
  const own = new RegExp(`\\b(${SAY_FORMS}),?\\s+["'“‘]?me (too|neither)${ME_TOO_END}`, 'i').exec(String(answer ?? ''));
  if (!own) return corrected;
  return String(corrected ?? '').replace(new RegExp(`\\b(?:(${SAY_FORMS})(?:\\s+(?:it|that|to|with|for))+|(?:tell|tells|told|telling)(?:\\s+(?:it|that|to))*)\\s+me ${own[2]}${ME_TOO_END}`, 'gi'),
    (_all, say) => `${say ?? own[1]} me ${own[2]}`);
}

/** True when an edit only moves the tense after said or told ("she is" → "she was"). */
export function changesTenseAfterSaid(before, after, context = '') {
  const found = changes(before, after, context);
  return found.length > 0 && found.every(movesReportedToPast);
}

/**
 * An AI version of a typed answer with the learner's own tense after said or
 * told put back: "She said she is tired" is never changed to "was tired".
 */
export function withTenseAfterSaidKept(answer, corrected) {
  const own = String(answer ?? '').trim().split(/(\s+)/), next = String(corrected ?? '').trim().split(/(\s+)/);
  if (own.length !== next.length) return corrected;
  return next.map((word, i) => {
    if (plain(word) === plain(own[i])) return word;
    const swapped = own.map((part, k) => (k === i ? word : part)).join('');
    return changesTenseAfterSaid(own.join(''), swapped, own.join('')) ? own[i] : word;
  }).join('');
}
