/**
 * Task 42 · items 4, 6–12 and part F: deterministic, rule-backed repairs for
 * the errors the correction model keeps missing — failed attempts at the
 * week's own structures, near-misses of the plan phrases, and very common
 * Spanish-speaker errors. Shared by every week (1–32).
 *
 * Each rule FINDS a span in the learner's own words and proposes the smallest
 * edit. A proposal is not trusted because it exists: it goes through the same
 * validators (`checkedSpeakingCorrections`), the protected-text and
 * stranded-preposition guards and the independent verifier as any model edit.
 * `learnerErrorRuleFor` is the authorisation side: an edit — from the model
 * or from here — is rule-backed only when the same rule, run on the same
 * learner text, produces exactly that pair.
 *
 * Rules are clause-scoped and fail closed: when a pattern cannot be told
 * apart from correct English ("I have come", "I love travel", "two hours is
 * enough"), it does nothing. Every rule has a two-clause test (an error beside
 * a correct clause) in tests/unit/task42-*.test.mjs.
 *
 * Pure functions, no I/O.
 */
import wordlist from '../b1b2/b1b2-wordlist.json' with { type: 'json' };
import { acceptedParticipleForms, ingForm, irregularVerbForOverRegularPast, participleFor, pastForms, regularPastForm, verbForParticiple, verbForPast } from './past-participles.mjs';
import { clauseSpans } from './atomic-grammar-repairs.mjs';
import { HAVE_ACTION, STATE_VERBS, withoutNounTimes } from './noun-time.mjs';
import { keepsReportedPresent } from './reported-statements.mjs';
import { mustIsGuess } from './must-guess.mjs';
import { WEEK5_RULES } from './week5-grammar-rules.mjs';

const WORDS = new Set(wordlist.map((word) => String(word).toLowerCase()));

// ---------------------------------------------------------------------------
// Small word helpers
// ---------------------------------------------------------------------------

const ruleKey = (text) => String(text ?? '').toLowerCase().replace(/[’‘]/g, "'").replace(/[^\p{L}\p{N}'\s]/gu, '').replace(/\s+/g, ' ').trim();

const AUXILIARIES = new Set(['am', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'do', 'does', 'did', 'have', 'has', 'had', 'will', 'would', 'can', 'could', 'should', 'must', 'may', 'might', 'shall']);
const THIRD = new Set(['he', 'she', 'it']);
const OBJECT_PRONOUN = { i: 'me', you: 'you', he: 'him', she: 'her', it: 'it', we: 'us', they: 'them' };

/** Base verbs learners use often; enough to tell a verb from a noun. */
// Words that can follow a passive verb: a preposition, a time word or a
// linking word (never a direct object).
const PASSIVE_FOLLOWERS = new Set('by in on at every each for from to with during since until before after and but or so because here there yesterday today last next this every once twice annually again now still also always often'.split(' '));
const SUBJECT_IS_TO = /\b(?:goal|aim|plan|dream|idea|ambition|objective|intention|task|priority|solution|tradition|challenge)\s+(?:is|was)$/i;
// Irregular verbs whose base form is rarely a noun after have ("I have
// make" is never English), plus "went" ("has went" → "has gone").
const PERFECT_IRREGULAR = new Set('make see eat go went write take give know speak break choose drive forget begin swim sing fly grow throw wear steal ride hide bite shake become do buy bring teach catch think leave lose find meet send spend tell understand sell feel'.split(' '));
// Regular verbs that are also nouns or adjectives: only with an adverb.
const PERFECT_REGULAR = new Set('live visit finish travel try decide learn move start work play watch study stay arrive enjoy want need use open close clean change call help walk cook wait'.split(' '));
const PERFECT_SIGNAL = /\b(?:now|yet|so far|since|for (?:a |an |two |three |four |five |six |many |several |\d+ )?(?:years?|months?|weeks?|days?|hours?|ages|a long time)|before|recently|many times|this (?:year|month|week|morning)|in my life)\b/i;
const COMMON_VERBS = new Set(('be have do go get make take come see know think say tell ask give find use work call try feel leave put keep let begin seem help show hear play run move live believe bring happen write sit stand lose pay meet include continue set learn change lead understand watch follow stop create speak read spend grow open walk win offer remember love consider appear buy wait serve die send expect build stay fall cut reach kill remain suggest raise pass sell require report decide pull listen clean cook wash wear wake share tidy relax swim travel visit eat drink sleep sing dance study ride prepare enjoy prefer hate like want need hope plan book finish arrive return drive choose teach catch fly pick check join miss save rent borrow lend fix paint draw explain agree describe discuss celebrate organise organize hold carry break forget start talk look sound smell taste worry chat shop jog climb cycle surf ski skate fish camp hike explore improve practise practice repeat rest close turn bake order complain apologise apologize thank invite').split(' '));

/** Verbs that can follow "have" with a missing "to" and never read as a noun object. */
const VERBS_AFTER_HAVE = new Set(('clean wash tidy pay bring wear wake leave buy share ask book finish stay wait tell say follow use go take make do get keep switch turn close open lock check sign arrive register call text tell walk feed empty sweep hoover vacuum cook prepare respect knock remember speak study listen').split(' '));
/** Task 44b: some of them are nouns too: "we have book club", "they have
 * respect for him", "I don't have use for it". The verb needs its object. */
const NOUN_AFTER_HAVE = new Set('wash pay wear book finish stay wait use make turn check sign register call text walk feed respect study share order buy keep switch lock answer'.split(' '));
/** Task 44c: a particle makes it the verb again ("I don't have pay for it",
 * "you have sign up first"), except after the true nouns "use for" and
 * "respect for". */
const NOUN_WITH_FOR = new Set(['use', 'respect']);
const isNounAfterHave = (verb, after) => NOUN_AFTER_HAVE.has(verb)
  && !/^\s+(?:the|a|an|my|your|his|her|its|our|their|this|that|these|those|it|them|me|us|him|everything|everyone|all|some|any)\b/i.test(after)
  && !(!NOUN_WITH_FOR.has(verb) && /^\s+(?:for|up|in|on|off|out|back|down|away)\b/i.test(after));
/** …except where the base is also the participle ("I have come"): those stay. */
const BASE_IS_PARTICIPLE = new Set(['come', 'become', 'run', 'put', 'cut', 'hit', 'set', 'let', 'shut', 'cost', 'hurt', 'read', 'spread', 'quit', 'bet', 'burst']);

/** Short adjectives with their -er/-est forms (comparatives and superlatives). */
const SHORT_ADJECTIVES = {
  big: ['bigger', 'biggest'], cheap: ['cheaper', 'cheapest'], clean: ['cleaner', 'cleanest'], cold: ['colder', 'coldest'],
  cool: ['cooler', 'coolest'], dark: ['darker', 'darkest'], easy: ['easier', 'easiest'], fast: ['faster', 'fastest'],
  hard: ['harder', 'hardest'], happy: ['happier', 'happiest'], high: ['higher', 'highest'], hot: ['hotter', 'hottest'],
  large: ['larger', 'largest'], long: ['longer', 'longest'], loud: ['louder', 'loudest'], nice: ['nicer', 'nicest'],
  old: ['older', 'oldest'], poor: ['poorer', 'poorest'], pretty: ['prettier', 'prettiest'], quiet: ['quieter', 'quietest'],
  rich: ['richer', 'richest'], safe: ['safer', 'safest'], short: ['shorter', 'shortest'], slow: ['slower', 'slowest'],
  small: ['smaller', 'smallest'], strong: ['stronger', 'strongest'], warm: ['warmer', 'warmest'], young: ['younger', 'youngest'],
  busy: ['busier', 'busiest'], close: ['closer', 'closest'], friendly: ['friendlier', 'friendliest'], great: ['greater', 'greatest'],
  near: ['nearer', 'nearest'], new: ['newer', 'newest'], late: ['later', 'latest'], early: ['earlier', 'earliest'],
  cheerful: null, good: ['better', 'best'], bad: ['worse', 'worst'], tall: ['taller', 'tallest'], wide: ['wider', 'widest'],
  calm: ['calmer', 'calmest'], fresh: ['fresher', 'freshest'], green: ['greener', 'greenest'], lively: ['livelier', 'liveliest'],
};
const COMPARATIVE_TO_BASE = new Map(Object.entries(SHORT_ADJECTIVES).filter(([, forms]) => forms).map(([base, [er]]) => [er, base]));
/** "better", "bigger", "earlier": already comparative without more. */
export const isShortComparative = (word) => COMPARATIVE_TO_BASE.has(String(word ?? '').toLowerCase());
const SUPERLATIVE_TO_BASE = new Map(Object.entries(SHORT_ADJECTIVES).filter(([, forms]) => forms).map(([base, [, est]]) => [est, base]));

/** Countable nouns learners leave singular after all the / numbers. */
const COUNTABLE_NOUNS = {
  student: 'students', friend: 'friends', classmate: 'classmates', teacher: 'teachers', neighbour: 'neighbours',
  tourist: 'tourists', visitor: 'visitors', child: 'children', person: 'people', place: 'places', shop: 'shops',
  restaurant: 'restaurants', city: 'cities', country: 'countries', thing: 'things', option: 'options', idea: 'ideas',
  room: 'rooms', book: 'books', game: 'games', photo: 'photos', picture: 'pictures', flatmate: 'flatmates',
  colleague: 'colleagues', worker: 'workers', parent: 'parents', brother: 'brothers', sister: 'sisters', cousin: 'cousins',
  street: 'streets', museum: 'museums', beach: 'beaches', plate: 'plates', rule: 'rules', week: 'weeks', month: 'months',
  year: 'years', hour: 'hours', minute: 'minutes', euro: 'euros', kilometre: 'kilometres', member: 'members', guest: 'guests',
};

const NUMBER_WORDS = 'two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|several|many|both|these|those|few|a few';

/** Plural nouns that are really singular or uncountable ("news is", "physics is"). */
const NOT_PLURAL = /^(?:news|means|series|species|always|perhaps|sometimes|this|is|was|has|does|bus|gas|plus|thus|yes|us|its|his|hers|ours|yours|theirs|as|less|unless|across|chess|wales|paris|glasses|lens|maths|athletics|gymnastics|politics|economics|physics|mathematics|ethics|statistics|electronics|aerobics|crisis|analysis|basis)$/i;

function isPluralNoun(word) {
  const w = String(word ?? '');
  if (!/^[a-z]+s$/.test(w) || w.length < 4) return false;
  if (NOT_PLURAL.test(w) || /(?:ss|us|is|ics|ous)$/.test(w)) return false;
  // The singular must be a word: rules → rule, clothes → clothe/cloth, hours → hour.
  const singular = w.replace(/ies$/, 'y').replace(/(?:ches|shes|xes|ses)$/, (m) => m.slice(0, -2)).replace(/s$/, '');
  return WORDS.has(singular) || WORDS.has(w.slice(0, -1)) || ['clothes', 'people', 'rules', 'hours'].includes(w);
}

/** The base verb of an -ing form, if it is a real verb. */
export function baseFromIng(word) {
  const w = String(word ?? '').toLowerCase();
  if (!w.endsWith('ing') || w.length < 5) return null;
  if (w === 'being') return 'be';
  if (w === 'having') return 'have';
  const stem = w.slice(0, -3);
  const candidates = [];
  if (w.endsWith('ying')) candidates.push(`${w.slice(0, -4)}ie`);
  if (/(.)\1$/.test(stem)) candidates.push(stem.slice(0, -1));
  candidates.push(`${stem}e`, stem);
  const real = candidates.filter((base) => ingForm(base) === w && (COMMON_VERBS.has(base) || participleFor(base)));
  if (real.length) return real[0];
  const known = candidates.filter((base) => ingForm(base) === w && WORDS.has(base));
  return known.length === 1 ? known[0] : null;
}

/** The base verb of a present (-s) or past form, if known. */
export function baseFromForm(word) {
  const w = String(word ?? '').toLowerCase();
  if (COMMON_VERBS.has(w)) return w;
  const past = verbForPast(w);
  if (past) return past.base;
  if (/ied$/.test(w) && COMMON_VERBS.has(`${w.slice(0, -3)}y`)) return `${w.slice(0, -3)}y`;
  if (/ed$/.test(w)) {
    for (const base of [w.slice(0, -1), w.slice(0, -2), w.slice(0, -3)]) if (COMMON_VERBS.has(base) && regularPastForm(base) === w) return base;
  }
  if (/ies$/.test(w) && COMMON_VERBS.has(`${w.slice(0, -3)}y`)) return `${w.slice(0, -3)}y`;
  if (/(?:ch|sh|x|ss|o)es$/.test(w) && COMMON_VERBS.has(w.slice(0, -2))) return w.slice(0, -2);
  if (/s$/.test(w) && COMMON_VERBS.has(w.slice(0, -1))) return w.slice(0, -1);
  return null;
}

export function thirdPersonOf(base) {
  const word = String(base ?? '').toLowerCase();
  if (word === 'have') return 'has';
  if (word === 'be') return 'is';
  if (word === 'do' || word === 'go') return `${word}es`;
  if (/(?:s|sh|ch|x|z)$/.test(word)) return `${word}es`;
  if (/[^aeiou]y$/.test(word)) return `${word.slice(0, -1)}ies`;
  return `${word}s`;
}

/** Nouns that look like a verb with -s: "there is a bus stops here" stays open. */
const NOUN_OR_VERB = new Set('stops shops plays walks changes plans drinks talks calls visits cooks offers dances studies shows works classes rests hopes needs looks sets'.split(' '));
const DESCRIBES = /^(?:a|an|the|one|no|any|some|many|lot|lots|of|two|three|four|five|big|small|new|old|good|bad|nice|great|long|little|different|other|beautiful|few|more|very|really)$/;
/**
 * Task 50b: the present verb after "there is a bus": 'relative' with that/which/
 * who, 'missing' without it. Either way the sentence tells what is true now.
 */
export function thereWithVerb(sentence) {
  const text = String(sentence ?? '').toLowerCase().replace(/[’‘]/g, "'");
  const m = /\bthere(?:\s+(is|are|was|were)|'s)\s+((?:[a-z'-]+\s+){1,5})([a-z]+)\b/.exec(text);
  if (!m) return null;
  const many = /^(?:are|were)$/.test(m[1] ?? '');
  const following = text.slice(m.index).replace(/^there(?:\s+(?:is|are|was|were)|'s)\s+/, '').match(/[a-z'-]+|[^a-z'\s-]+/g) ?? [];
  for (let i = 1; i < following.length && i < 7; i += 1) {
    const verb = following[i], noun = following[i - 1];
    if (!/^[a-z]/.test(verb)) return null;
    const joined = /^(?:that|which|who)$/.test(noun);
    const isVerb = many ? COMMON_VERBS.has(verb) || verb === 'are' && joined : verb !== baseFromForm(verb) && COMMON_VERBS.has(baseFromForm(verb) ?? '') && thirdPersonOf(baseFromForm(verb)) === verb || verb === 'is' && joined;
    if (joined) return isVerb ? { kind: 'relative', noun: following[i - 2], verb } : null;
    if (isVerb && !NOUN_OR_VERB.has(verb) && !DESCRIBES.test(noun) && (!many || /(?:[^s]s|people|children|men|women)$/.test(noun))) return { kind: 'missing', noun, verb };
  }
  return null;
}

function pastOf(base) {
  const known = participleFor(base);
  if (known) return String(known.past).split(' / ')[0];
  return regularPastForm(base);
}

function participleOf(base) {
  const known = participleFor(base);
  if (known) return String(known.participle).split(' / ')[0];
  return regularPastForm(base);
}

function matchCase(original, replacement) {
  const first = String(original ?? '').charAt(0);
  if (first && first === first.toUpperCase() && first !== first.toLowerCase()) {
    return replacement.charAt(0).toUpperCase() + replacement.slice(1);
  }
  return replacement;
}

function sentenceSpans(text) {
  const source = String(text ?? '');
  const spans = [];
  const pattern = /[^.!?]+[.!?]*/g;
  for (const match of source.matchAll(pattern)) {
    if (!match[0].trim()) continue;
    spans.push({ start: match.index, end: match.index + match[0].length, text: match[0] });
  }
  return spans;
}

function clauseOf(text, index) {
  for (const [start, end] of clauseSpans(text)) if (index >= start && index < end) return { start, end, text: text.slice(start, end) };
  return { start: 0, end: text.length, text };
}

function sentenceOf(text, index) {
  return sentenceSpans(text).find((span) => index >= span.start && index < span.end) ?? { start: 0, end: text.length, text };
}

// ---------------------------------------------------------------------------
// Context: past-time frames (item 10) and opinion clauses
// ---------------------------------------------------------------------------

/** A finished past time — including "at my old school" and childhood. */
export const PAST_FRAME_MARKER = /\b(?:last (?:spring|summer|autumn|fall|winter|year|month|week|weekend|night|time)|(?:two|three|four|five|six|seven|eight|nine|ten|many|a few|\d+) (?:days|weeks|months|years) ago|yesterday|(?:at|in) (?:my|our|his|her|their) (?:old|first|last|previous|primary|secondary) (?:school|job|flat|house|town|university|college|company|office|workplace|class)|(?:at|in) (?:primary|secondary|high) school|when (?:I|we|he|she|they) (?:was|were) (?:a child|children|kids?|young|younger|little|small|a teenager|teenagers|at school|in school|at university|a student|students)|as a (?:child|kid|teenager)|in the past|back then|in those days|at that time)\b/i;
const NOW_MARKER = /\b(?:now|nowadays|today|these days|at the moment|currently|still)\b/i;
/** A present opinion about the past ("I think that rule was too much") is not past. */
const OPINION_CLAUSE = /\b(?:I|we)\s+(?:think|believe|feel|guess|agree|know|remember|hope|reckon|mean|suppose)\b/i;
const CONTINUATION = /^\s*(?:for example|for instance|also|and|there|plus)\b/i;
// "There are …" describes a place as it is now unless the frame before it is
// the learner's own past ("at my old school", "when I was a child"). A single
// historical fact ("The town was built many years ago") does not carry
// (eval 50170237864, F20: "There are many restaurants near the sea").
const PERSONAL_PAST_FRAME = /\b(?:(?:at|in) (?:my|our|his|her|their) (?:old|first|last|previous|primary|secondary) [a-z]+|(?:at|in) (?:primary|secondary|high) school|when (?:I|we|he|she|they) (?:was|were)|as a (?:child|kid|teenager)|yesterday|last (?:spring|summer|autumn|fall|winter|year|month|week|weekend|night|time))\b/i;

const ROUTINE_MARKER = /\b(?:every\s+(?:day|morning|evening|night|week|weekend|month|year|summer)|each\s+day|usually|always|normally|generally|often|sometimes|on\s+(?:mon|tues|wednes|thurs|fri|satur|sun)days)\b/i;
/** One finished event in a story. State and habit verbs ("I feel at home",
 * "I work from home") can be true now, so they prove nothing. */
const STORY_EVENT = /^(?:finds?|meets?|sees?|buys?|loses?|wins?|chooses?|receives?|joins?|discovers?|rents?|hears?)$/i;
/** A count, a finished time or a later event in the same sentence. */
const FINISHED_IN_SENTENCE = /\b(?:once|twice|(?:two|three|four|five|six|several|many|a few|a couple of|\d+) times|ago|yesterday|last (?:night|week|weekend|month|year|spring|summer|autumn|winter|[a-z]+day)|(?:in|by|until|before|after) (?:the )?(?:(?:19|20)\d\d|january|february|march|april|may|june|july|august|september|october|november|december|spring|summer|autumn|winter)|on [a-z]+day|for (?:a|an|one|two|three|four|five|six|several|many|a few|\d+) (?:days?|weeks?|months?|years?)|until|till|when|while|before|after|since)\b/i;
const FRONTED_ONLY = /^\s*(?:yes|no|well|so|and|but)?[,\s]*(?:for example|for instance|also|then)?[,\s]*(?:[^,]{0,40})[,:]?\s*$/i;

/**
 * Character ranges of the learner text that are inside a finished-past frame.
 * Clause-scoped like hotfix 41: the clause that carries the marker, the
 * clause right after a fronted marker ("At my old school, we …"), and a
 * coordinated clause ("…, and we …") — never a clause with its own routine
 * or now marker, an opinion ("I think that rule was too much") or an if-clause.
 * A sentence that starts "For example, …" continues the frame of the one
 * before it.
 */
// The words between a verb and a later past-time marker belong to another
// clause or verb: a subordinator, or a past verb such as "helped", "held",
// "completed" (which the marker then dates instead).
const MARKER_OWNER_SUBORDINATOR = /\b(?:because|although|though|when|while|if|unless|until|since|before|after|as soon as|so that)\b/i;
const NOT_PAST_ED = new Set(['need', 'feed', 'seed', 'speed', 'bed', 'red', 'indeed', 'shed', 'weed', 'reed', 'breed', 'bleed', 'proceed', 'succeed', 'exceed', 'hundred', 'interested', 'excited', 'bored', 'tired', 'worried', 'married', 'crowded', 'talented', 'detailed', 'related']);
function ownsMarkerElsewhere(between) {
  if (MARKER_OWNER_SUBORDINATOR.test(between)) return true;
  return (between.toLowerCase().match(/[a-z]+/g) ?? []).some((word) => (word.length > 4 && /ed$/.test(word) && !NOT_PAST_ED.has(word))
    || Boolean(verbForPast(word)) && verbForPast(word).past === word && verbForPast(word).base !== word);
}

const NOUN_ING = new Set(['thing', 'something', 'anything', 'nothing', 'everything', 'morning', 'evening', 'ceiling', 'king', 'ring', 'spring', 'wedding', 'during', 'string', 'wing', 'sibling', 'pudding', 'clothing', 'feeling', 'ending', 'beginning']);

export function pastFrameRanges(text, { question = '' } = {}) {
  const source = String(text ?? '');
  const sentences = sentenceSpans(source);
  const pastQuestion = /^\s*(?:did|was|were|what did|where did|when did|how did|why did|what was|what were)\b/i.test(String(question ?? ''))
    && !NOW_MARKER.test(String(question ?? ''));
  const ranges = [];
  let carried = false;
  let carriedPersonal = false;
  sentences.forEach((sentence, index) => {
    const clauses = clauseSpans(sentence.text).map(([start, end]) => ({ start, end, text: sentence.text.slice(start, end) }));
    const blocked = (clause) => NOW_MARKER.test(clause.text) || ROUTINE_MARKER.test(clause.text) || OPINION_CLAUSE.test(clause.text) || /\bif\b/i.test(clause.text);
    const flags = clauses.map((clause) => PAST_FRAME_MARKER.test(clause.text));
    const own = flags.some(Boolean);
    const answersPastQuestion = pastQuestion && index === 0 && /^\s*(?:yes|no)\b/i.test(sentence.text);
    const thereOpening = /^\s*there\b/i.test(sentence.text);
    const inherits = carried && CONTINUATION.test(sentence.text) && !NOW_MARKER.test(sentence.text)
      && (!thereOpening || carriedPersonal);
    if (answersPastQuestion || inherits) flags.fill(true);
    for (let i = 1; i < clauses.length; i += 1) {
      if (flags[i] || !flags[i - 1]) continue;
      const fronted = FRONTED_ONLY.test(clauses[i - 1].text) && clauses[i - 1].text.split(/\s+/).filter(Boolean).length <= 6;
      const coordinated = /^\s*(?:and|or|but|so)\b/i.test(clauses[i].text);
      if (fronted || coordinated) flags[i] = true;
    }
    clauses.forEach((clause, i) => {
      if (flags[i] && !blocked(clause)) ranges.push([sentence.start + clause.start, sentence.start + clause.end]);
    });
    carried = own || answersPastQuestion;
    carriedPersonal = answersPastQuestion || clauses.some((clause, i) => flags[i] && PERSONAL_PAST_FRAME.test(clause.text))
      || (inherits && carriedPersonal);
  });
  return ranges;
}

/** A finite past verb: "visited", "was", "didn't", "went". */
export function tellsPast(value) {
  return /\b(?:was|were|wasn't|weren't|did|didn't|had|hadn't|couldn't|used to)\b/i.test(value)
    || (value.toLowerCase().match(/[a-z]+/g) ?? []).some((word) => (word.length > 4 && /ed$/.test(word) && !NOT_PAST_ED.has(word) && Boolean(baseFromForm(word)))
      || Boolean(verbForPast(word)) && verbForPast(word).past === word && verbForPast(word).base !== word);
}

/** Task 44c: verbs that can still be true now ("it is my favourite city",
 * "she loves it", "I need it for my job"). Every other lexical verb is an
 * event or action ("I miss the bus", "we visit Rome"). The list is
 * STATE_VERBS in noun-time.mjs. */
/** "miss" is an event only with a thing you can be late for. */
const MISSED_THING = /^\s+(?:the|my|our|his|her|their|a|an)\s+(?:bus|train|tram|flight|plane|boat|ferry|class|lesson|meeting|start|beginning|appointment|connection|deadline|stop|match|game|concert|film|show|party|wedding)\b/i;
/** A past step in the verb's own stretch: "at first", "then", "that day". */
const OWN_PAST_CUE = /\b(?:at first|at the start|at the beginning|then|after that|afterwards|later|suddenly|the next (?:day|morning|week)|the day after|that (?:day|night|morning|evening|afternoon|week|weekend|year|summer|winter|time))\b/i;
/** A sign that the verb is true now or habitual: these keep the present. */
const OWN_PRESENT_CUE = /\b(?:now|nowadays|today|these days|at the moment|currently|still|any ?more|every|each|usually|always|normally|generally|often|sometimes|eventually|in the end|one day|in general|once a|twice a|times a|since|on (?:mon|tues|wednes|thurs|fri|satur|sun)days)\b/i;
/** A frame that sets every later verb in the past: "at my old school", "when I was a child". */
const LASTING_FRAME = /\b(?:(?:at|in) (?:my|our|his|her|their) (?:old|first|last|previous|primary|secondary) (?:school|job|flat|house|town|university|college|company|office|workplace|class)|(?:at|in) (?:primary|secondary|high) school|when (?:I|we|he|she|they) (?:was|were) (?:a child|children|kids?|young|younger|little|small|a teenager|teenagers|at school|in school|at university|a student|students)|as a (?:child|kid|teenager)|in those days|back then|at that time)\b/i;
const STRETCH_BREAK = /(?:[,;:]|\b(?:and|but|so|because|although|though|or|while|when)\b)/gi;
const MODAL_SPAN = /\b(?:mustn't|must not|must|can't|cannot|can not|have to|has to)\b/i;

/** What kind of present verb the span holds: a state, a modal or an event. */
function framedVerbKind(span, after) {
  const words = span.toLowerCase().replace(/[’]/g, "'").split(/\s+/).filter(Boolean);
  if (MODAL_SPAN.test(span)) return 'modal';
  // The last word decides: "I don't like", "we usually visit", "it is".
  const verb = words.at(-1) ?? '';
  // "we have coffee", "we have a party": have as an action, not a possession.
  if (/^(?:have|has)$/.test(verb)) return HAVE_ACTION.test(after) ? 'event' : 'state';
  if (/^(?:am|is|are)$/.test(verb)) return 'state';
  const base = COMMON_VERBS.has(verb) ? verb : baseFromForm(verb) ?? verb;
  if (base === 'miss') return MISSED_THING.test(after) ? 'event' : 'state';
  return STATE_VERBS.has(base) ? 'state' : 'event';
}

/**
 * Task 44b/44c: does the past time really date the present verb at `at`?
 * `'yes'` (propose the past), `'maybe'` (propose it as contextual, so the
 * verifier's "original correct" can stop it) or `'no'` (leave it).
 *
 * Never when the time is only compared with or belongs to a noun ("than last
 * year", "a photo from last summer", "last week's meeting"). After a clause
 * that has already told the past, a state that can be true now stays ("Last
 * year I visited Girona, and it is my favourite city"); an event or action
 * still moves to the past ("Yesterday I woke up late and I miss the bus"),
 * and so does anything with a past step of its own ("at first", "then") or
 * under a lasting frame ("at my old school … we have to be quiet").
 */
function framedPresentIsWrong(text, at, sentence, length = 0) {
  const marks = (value) => [...value.matchAll(new RegExp(PAST_FRAME_MARKER.source, 'gi'))];
  const noun = (value, m) => /\b(?:than|as|from|of|about|since|like|to)\s+$/i.test(value.slice(0, m.index)) || /^['’]s?\b/.test(value.slice(m.index + m[0].length))
    || /^['’]/.test(value.slice(m.index + m[0].length));
  const dates = marks(sentence.text).filter((m) => !(noun(sentence.text, m) && !/^as a /i.test(m[0])));
  if (marks(sentence.text).length && !dates.length) return 'no';
  const before = text.slice(sentence.start, at);
  const told = before.replace(new RegExp(PAST_FRAME_MARKER.source, 'gi'), ' ');
  // "There are …" or "Also, I am …" after a sentence that already told it.
  const previous = sentenceSpans(text).filter((span) => span.end <= sentence.start).at(-1);
  const toldHere = tellsPast(told);
  const toldBefore = !dates.length && previous && tellsPast(previous.text.replace(new RegExp(PAST_FRAME_MARKER.source, 'gi'), ' '));
  if (!toldHere && !toldBefore) return 'yes';
  const span = text.slice(at, at + length);
  const after = text.slice(at + length, sentence.end);
  const kind = framedVerbKind(span, after);
  // The verb's own stretch: from the last break or told-past verb before it
  // to the next break after it (a transcript may have no commas at all).
  let breakAt = 0;
  for (const m of before.matchAll(STRETCH_BREAK)) breakAt = m.index;
  let pastVerbEnd = 0;
  for (const m of before.matchAll(/[a-z']+/gi)) if (tellsPast(m[0])) pastVerbEnd = m.index + m[0].length;
  const from = Math.max(breakAt, pastVerbEnd);
  const nextBreak = new RegExp(STRETCH_BREAK.source, 'i').exec(after);
  const rest = nextBreak ? after.slice(0, nextBreak.index) : after;
  const stretch = before.slice(from) + span + rest;
  // A now or habit word anywhere since the told verb ("… last year.
  // Eventually, I get a headache") keeps the present.
  if (OWN_PRESENT_CUE.test(before.slice(pastVerbEnd) + span + rest)) return 'no';
  // A past time in its own stretch, after a break ("…, and last year I
  // start"); right after a told verb it belongs to that verb ("She moved to
  // Leeds last year she loves it").
  const ownMarker = breakAt >= pastVerbEnd && PAST_FRAME_MARKER.test(stretch);
  if (OWN_PAST_CUE.test(stretch) || ownMarker) return 'yes';
  const lasting = LASTING_FRAME.test(before) || (toldBefore && previous && LASTING_FRAME.test(previous.text));
  // "…, but I need it for my job", "…, so I am confident": a contrast or
  // result is about now.
  const contrast = /\b(?:but|so|because|although|though)\s+(?:[a-z']+\s+){0,2}$/i.test(before);
  if (kind === 'event') return lasting ? 'yes' : 'maybe';
  if (lasting && !contrast) return kind === 'modal' ? 'yes' : 'maybe';
  return 'no';
}

const inRanges = (ranges, index) => ranges.some(([start, end]) => index >= start && index < end);

// ---------------------------------------------------------------------------
// Task 48a: word lists and helpers for the `channel: 'speaking'` rules
// ---------------------------------------------------------------------------

/** What may follow a noun phrase that is complete: the end, or a word that
 * starts something else. Any other word may be a second noun ("a homework
 * task", "two bedroom flat"), so the rule does nothing. */
const PHRASE_END = "(?=\\s*(?:[.,;:!?]|$)|\\s+(?:and|or|but|so|because|if|when|while|that|which|for|from|to|in|on|at|with|about|of|before|after|every|today|yesterday|tomorrow|now|then|please|i|you|he|she|it|we|they|is|are|was|were|can|could|will|would)\\b(?!-))";
/** "an information and advice service", "two bus and train tickets": the noun
 * after and/or belongs to a longer name. */
const JOINED_NOUN = /^\s+(?:and|or)\s+(?!(?:a|an|the|my|your|his|her|our|their|some|one|two|three|four|five|this|that|i|you|he|she|it|we|they|then|also|there|because|if|when|so|not|is|are|was|were|can|will|have|has|had)\b)[a-z]/i;

const WEEKDAY = '(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)';
const DETERMINER = /^(?:the|a|an|my|your|his|her|its|our|their|this|that|these|those)$/i;

/** A subject pronoun opens its clause here; in "the food I eat always comes
 * from the market" it does not. `sub` marks a when/if clause. */
function clauseStarter(before) {
  if (/(?:^|[.!?,;:\n])\s*$/.test(before)) return 'main';
  if (/\b(?:and|but|so|because|also|then|do|does|did|yes|no|well|think|now|usually|maybe|although)\s+$/i.test(before)) return 'main';
  if (/\b(?:when|if|before|after|while|until)\s+$/i.test(before)) return 'sub';
  return null;
}
/** Verbs with a correct "always/never to …" or "never" of their own. */
const ADVERB_TO_VERBS = new Set('try hope want decide promise agree prefer plan learn like love hate need seem choose mean wish expect offer refuse say tell know leave ask remember use'.split(' '));
const OPINION_VERBS = new Set('think say know believe mean guess feel hope suppose understand'.split(' '));
/** "I have always breakfast at eight": have + a thing, not a perfect. */
const HAVE_THING = /^\s+(?:a|an|the|my|our|breakfast|lunch|dinner|coffee|tea|time)\b/i;
const AFTER_MOVED_ADVERB = /^\s+(?:to|at|in|on|with|for|from|about|by|the|a|an|my|your|his|her|our|their|this|that|it|them|him|us|me|home|there|here|early|late|breakfast|lunch|dinner|coffee|tea|meat|fish|english)\b/i;

const UNCOUNTABLE_THINGS = 'advice|information|homework|housework|furniture|luggage|baggage|equipment|news';
const THING_ADJECTIVES = '(?:(?:very|really|so)\\s+)?(?:good|great|bad|nice|useful|important|interesting|new|old|extra|big|small|little|different|heavy|expensive|cheap|helpful|personal|general|practical|difficult|easy|modern|beautiful|special)';

/** Short adjectives whose "more …" is always a mistake when no noun follows. */
const MORE_TO_ER = {
  easy: 'easier', safe: 'safer', cheap: 'cheaper', quick: 'quicker', fast: 'faster', slow: 'slower', big: 'bigger', small: 'smaller',
  hard: 'harder', nice: 'nicer', tall: 'taller', short: 'shorter', long: 'longer', high: 'higher', low: 'lower', old: 'older', young: 'younger',
  clean: 'cleaner', strong: 'stronger', busy: 'busier', near: 'nearer', close: 'closer', large: 'larger', late: 'later', hot: 'hotter', cold: 'colder', warm: 'warmer',
};
/** These can be things ("more quiet", "more cold"), so they need be/feel/get. */
const MORE_NEEDS_VERB = new Set(['clean', 'hot', 'cold', 'warm', 'old', 'young', 'low', 'high', 'long', 'short', 'large', 'late', 'close', 'near']);
const LINKING_BEFORE = /(?:\b(?:is|are|was|were|be|been|being|am|feels?|felt|gets?|got|becomes?|became|seems?|looks?|looked|makes? it|made it|isn't|aren't|wasn't)|'s|'re|'m)\s+(?:(?:much|even|far|a bit|a little|a lot|always|also|usually|often|not)\s+)?$/i;

/** Countable nouns for "two suitcase": the shared list and more daily things. */
const SPOKEN_COUNTABLES = {
  suitcase: 'suitcases', bag: 'bags', ticket: 'tickets', hotel: 'hotels', train: 'trains', bus: 'buses', car: 'cars', bike: 'bikes', dog: 'dogs', cat: 'cats',
  house: 'houses', language: 'languages', course: 'courses', lesson: 'lessons', exam: 'exams', meal: 'meals', table: 'tables', chair: 'chairs', phone: 'phones',
  computer: 'computers', film: 'films', song: 'songs', day: 'days', night: 'nights', boy: 'boys', girl: 'girls', kid: 'kids', man: 'men', woman: 'women', bed: 'beds',
  bedroom: 'bedrooms', bathroom: 'bathrooms', trip: 'trips', email: 'emails', message: 'messages', question: 'questions', problem: 'problems', mistake: 'mistakes',
  park: 'parks', company: 'companies', job: 'jobs', word: 'words', party: 'parties', shirt: 'shirts', jacket: 'jackets', bottle: 'bottles', apple: 'apples',
};

/** Verbs that cannot be a noun after "for" ("for meet people"). */
const PURPOSE_VERBS = new Set('meet learn see buy eat get speak improve find make have go know practise relax enjoy take bring keep be become do choose earn celebrate discover explore understand listen sit spend write read forget prepare arrive send tell ask save pay'.split(' '));
/** Verbs that are nouns too ("for work"): only with their object. */
const PURPOSE_NOUN_VERBS = new Set('visit study cook help play watch drink change clean call start open travel walk work live stay save pay read ask'.split(' '));
const VERB_OBJECT = /^\s+(?:the|a|an|my|your|his|her|our|their|some|more|new|people|friends|english|spanish|dinner|lunch|breakfast|football|tennis|music|in\s+(?:a|an|the|spain|england|london|barcelona)|with|abroad|here|there)\b/i;
/** "thank you for", "good for", "looking for": the preposition is right, so
 * "to + verb" would be the wrong repair. */
const FOR_IS_RIGHT = /\b(?:thanks|thank you|thank|sorry|responsible|famous|known|good|bad|useful|perfect|ideal|great|excellent|important|best|reason|apologi[sz]e|look|looks|looking|looked|search|searching|wait|waiting|waited|pay|paid|care|except|as|ask|asked|asking)\s+(?:(?:very|so)\s+much\s+)?$/i;

const JOIN_VERBS = new Set('join learn eat meet speak make buy find take keep choose write read listen spend get go have do start visit cook practise study live travel move share save help play'.split(' '));

/** Where the subject of "where is the supermarket" ends: the whole of a short
 * noun phrase, up to the end or a word that starts something else. */
const SUBJECT_STOP = /^(?:and|but|because|so|or|if|please|now)$/i;
const TIME_STOP = /^(?:today|tomorrow|tonight|on|this|next)$/i;
const NOT_IN_SUBJECT = /^(?:to|in|at|on|for|from|with|that|which|who|where|when|i|you|we|they|he|she|it|is|are|was|were|will|can|do|does|did|near|like|about|than|not|there|here)$/i;
function subjectAfter(text, from, timeQuestion) {
  const rest = /^[^.,;:!?\n]*/.exec(text.slice(from))[0];
  const tokens = [...rest.matchAll(/[\p{L}\p{N}'’-]+/gu)].map((m) => ({ word: m[0], start: from + m.index, end: from + m.index + m[0].length }));
  const stop = tokens.findIndex(({ word }, i) => i > 0 && (SUBJECT_STOP.test(word) || (timeQuestion && TIME_STOP.test(word))));
  const own = stop < 0 ? tokens : tokens.slice(0, stop);
  if (!own.length) return null;
  if (own.length === 1 && /^(?:it|he|she|they|this|that)$/i.test(own[0].word)) return { tokens: own, participleAt: -1 };
  const named = own.every(({ word }) => /^\p{Lu}/u.test(word));
  if (!named && (!DETERMINER.test(own[0].word) || own.length < 2) || own.length > 6) return null;
  if (own.slice(1).some(({ word }) => NOT_IN_SUBJECT.test(word))) return null;
  const last = own.at(-1).word.toLowerCase();
  const participle = own.length > 2 && !NOUN_ING.has(last) && (/^(?:open|closed|ready|free|busy|available)$/.test(last) || /ing$/.test(last) && Boolean(baseFromIng(last)) || Boolean(verbForParticiple(last)) || /ed$/.test(last) && Boolean(baseFromForm(last)));
  return { tokens: own, participleAt: participle ? own.length - 1 : -1 };
}

// ---------------------------------------------------------------------------
// One repair that changes two places ("am relaxing at home and cooking")
// ---------------------------------------------------------------------------

/** Verbs that take an -ing object, or whose list may hold activities: "enjoy
 * music and dancing", "do yoga and swimming" are right. */
const TAKES_ACTIVITY = new Set('enjoy like love hate prefer do go start stop finish avoid keep practise practice mind miss imagine consider suggest recommend try need want look teach learn study discuss'.split(' '));
/** Words between the two verbs that give the second one another owner. */
const OTHER_OWNER = /\b(?:i|you|he|she|we|they|who|that|which|when|while|if|because|so|but|than|am|is|are|was|were|be|been|have|has|had|do|does|did|can|could|will|would|should|must|about|of|like|for|by|without|from|as(?!\s+an?\b)|used)\b|[a-z]'(?:m|re|s|ve|ll|d)\b/i;
const PLACE_ONLY = /^(?:\s+(?:(?:at|in|on)\s+(?:(?:the|a|my|our|his|her|their)\s+)?(?:[a-z]+|\d+)(?:\s+(?:room|centre))?|up|out|down|home|here|there|outside|early|late|alone|together|again))*\s*,?\s*$/i;
const ING_COMPOUND = /^\s+(?:class(?:es)?|lessons?|courses?|clubs?|centres?|schools?|pools?|books?|bags?|time|skills?|clothes|shoes|rooms?|machines?|competitions?|equipment|games?|shows?|programmes?|videos?|trips?)\b/i;
const ING_IS_SUBJECT = /^(?:(?!\b(?:and|but|because|so|when|while|if|then|i|we|he|she|they)\b)[^.!?,;])*\b(?:is|are|was|were|isn't|has|have|can|will|would|makes?|helps?|takes?|gives?|seems?)\b/i;

/**
 * The -ing verbs joined to a verb that ends at `from` ("relaxing at home and
 * COOKING dinner", "getting up, EATING and RUNNING"), which need the same new
 * form. A joined -ing word that may be a noun or belong to another verb
 * ("enjoying reading and cooking") is left. So is a comma with no and after
 * it: "relaxing at home, watching TV" can be one action.
 */
function joinedIngVerbs(text, from, base, form) {
  const out = [], listed = [];
  let at = from, owner = base;
  for (;;) {
    const m = new RegExp(`^([^.!?;:]{0,60}?)${NEXT_IN_LIST}((?:then|also|sometimes)\\s+)?([a-z]+ing)\\b(?!-)`, 'i').exec(text.slice(at));
    if (!m) return out;
    const gap = m[1], word = m[4].toLowerCase(), next = text.slice(at + m[0].length);
    const own = baseFromIng(word);
    if (!own || own === 'be' || NOUN_ING.has(word) && !(word === 'feeling' && /^\s+[a-z]/i.test(next))) return out;
    if (TAKES_ACTIVITY.has(owner) && !/^\s+to\s+[a-z]/i.test(gap) && !(owner === 'go' && /^\s+(?:home|to|out|back|up|down)\b/i.test(gap)) && !(owner === 'do' && /^\s+(?:the|a|my|our|some|dinner|lunch|breakfast)\b/i.test(next))) return out;
    if (OTHER_OWNER.test(gap) || /,\s*\S/.test(gap)) return out;
    if ((gap.match(/[a-z]+ing\b/gi) ?? []).some((item) => !/^(?:morning|evening|something|everything|anything)$/i.test(item))) return out;
    if (ING_COMPOUND.test(next) || ING_IS_SUBJECT.test(next) || word === 'going' && /^\s+to\s+(?!the\b|a\b|my\b|bed\b|work\b|school\b)/i.test(next)) return out;
    // "studying English and cooking." may be two subjects: something must show a verb.
    if (!PLACE_ONLY.test(gap) && !/^\s+[a-z]/i.test(next)) return out;
    if (!PLACE_ONLY.test(gap) && /^\s+(?:and|or|but|because|so|when|if|every|on|i|we)\b/i.test(next)) return out;
    const end = at + m[0].length, start = at + gap.length + (m[2] ? 0 : beforeWord(m));
    const relaxed = feelRelaxed(text, end, own);
    listed.push({ start, end: relaxed.end, replacement: `${text.slice(start, end - m[4].length)}${form(own)}${relaxed.text}`, form: form(own) });
    if (m[2]) out.push(...listed.splice(0));
    at = relaxed.end; owner = own;
  }
}

/** "feeling relax" next to a repair of "feeling": the same edit fixes both. */
const FEEL_RELAX = /^(\s+(?:(?:very|so|really|more|quite|too|completely|totally|much)\s+)*)relax\b(?!-)(?!\s+(?:is|are|was|were|isn't|time|times|area|room|music|class|zone|day|days|the|a|an|my|your)\b)/;
function feelRelaxed(text, end, base) {
  const m = base === 'feel' ? FEEL_RELAX.exec(text.slice(end)) : null;
  return m ? { end: end + m[0].length, text: `${m[1]}relaxed` } : { end, text: '' };
}

/** Verbs for something that began in the past and is still true. */
const SINCE_VERBS = 'am|is|are|live|lives|work|works|study|studies|know|knows|stay|stays|wait|waits|play|plays|teach|teaches|own|owns|have|has';
const SINCE_NUMBER = '(?:\\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty)';
// "three, five years", "two or three years", "three, no, five years": one length of time.
const NEXT_NUMBER = `(?:(?:\\s*,\\s*|\\s+)(?:(?:or|to|no|maybe|er|erm|um|uh)\\b,?\\s+)?|\\s*[-–]\\s*)${SINCE_NUMBER}`;
const SINCE_PERIOD = `(?:(?:about|almost|nearly|around|over|more than)\\s+)?(?:${SINCE_NUMBER}(?:${NEXT_NUMBER}){0,2}|a|an|many|several|a few|a couple of)\\s+(?:minutes?|hours?|days?|weeks?|months?|years?)`;
/** The words between the verb and since hold no second verb or clause. */
function sinceGapIsSafe(verb, gap) {
  const list = gap.toLowerCase().replace(/[’]/g, "'").match(/[a-z']+/g) ?? [];
  const be = /^(?:am|is|are)$/.test(verb);
  if (be && (!list.length || /^(?:always|also|still)$/.test(list[0]) || /^(?:going|born|used|gone|done)$/.test(list[0]) && !/^\s+going\s+to\s+(?:the|this|a|my|an|our)\b/i.test(gap))) return false;
  if (/^(?:have|has)$/.test(verb) && (!/^(?:a|an|the|this|that|my|our|his|her|their|one|two|three|some|many)$/.test(list[0] ?? '') || list.length > 5)) return false;
  return list.every((word, index) => {
    if (/^(?:and|but|or|so|because|if|when|while|that|who|which|what|where|how|than|as|i|he|she|we|they|am|is|are|was|were|be|been|have|has|had|do|does|did|can|could|will|would|should|must|not|never|year|years|month|months|week|weeks|day|days|time|ago)$/.test(word)) {
      // "since that", "as a nurse" and "this year" read differently.
      return word === 'as' && /^(?:a|an|the)$/.test(list[index + 1] ?? '') || word === 'that' && index === 0;
    }
    if (word === 'to') return /^(?:the|this|a|an|my|our|music|english)$/.test(list[index + 1] ?? '');
    if (word.includes("'")) return /'s$/.test(word);
    if (/^(?:close|open|free|clean)$/.test(word) || word === 'work' && /^(?:at|from|near|of)$/.test(list[index - 1] ?? '')) return true;
    const owned = [list[index - 1], list[index - 2]].some((before) => /^(?:the|a|an|this|that|my|our|your|his|her|their)$/.test(before ?? ''));
    if (/ing$/.test(word) && baseFromIng(word)) return be && index === 0 || owned || /^(?:for|in|of|with)$/.test(list[index - 1] ?? '') && !/^(?:have|has)$/.test(verb);
    return owned && !(verb.startsWith('know') && thirdPersonOf(baseFromForm(word) ?? '') === word) || !baseFromForm(word);
  });
}

/** "I usually am sitting at home when she calls", "As the sun sets, I usually
 * am walking home": an action in progress at that moment, so the -ing form is
 * right. "as a cook", "as usual" name no moment. */
const AT_A_MOMENT = /\b(?:when|whenever|while)\b|\bas\s+(?:i|you|he|she|it|we|they|people|everyone|everybody|someone|the|my|our|your|his|her|their|this|these)(?![\p{L}'’-])/iu;
const AS_NAME = /\b[Aa]s\s+\p{Lu}\p{Ll}+\s+[a-z]+/u;
const inProgressAtMoment = (text, index) => { const { text: sentence } = sentenceOf(text, index); return AT_A_MOMENT.test(sentence) || AS_NAME.test(sentence); };

/** One hit for changes in two or more places. `parts` holds each change alone,
 * for when another correction stands between them (`separatedByOthers`). */
function oneHit(text, parts, explanation) {
  const start = parts[0].start, end = parts.at(-1).end;
  let replacement = '', at = start;
  for (const part of parts) { replacement += text.slice(at, part.start) + part.replacement; at = part.end; }
  return { start, end, replacement, explanation, ...(parts.length > 1 ? { parts } : {}) };
}

/** What stands before the next verb of a list: and/or, a comma, or, in speech
 * without commas, only a space ("get up EAT and run"). */
const NEXT_IN_LIST = '(?:\\b(and|or)\\s+|,\\s*(?!(?:and|or)\\b)|(?<=\\b(?:up|out|early|late|home))\\s+(?=(?:eat|have|has|having|go|make|making|take|taking|get|drink|watch|clean|listen|walk|run|cook|do|see|meet|sit|read|brush|shower)(?:s|es|n?ing|ting)?\\b))';
const beforeWord = (found) => /^[,\s]*/.exec(found[0].slice(found[1].length))[0].length;

/** "get, eat and run" */
const listOf = (words) => (words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : words[0]);

// ---------------------------------------------------------------------------
// The other verbs of one subject: "wake up late AND WATCH TV", "get up, EAT and RUN"
// ---------------------------------------------------------------------------

const PERSON_NOUN = '(?:mother|father|mum|dad|parents|son|daughter|children|kids|brother|sister|husband|wife|partner|boyfriend|girlfriend|friend|friends|family|flatmate|flatmates|boss|colleagues|students|neighbours|grandparents|grandmother|grandfather)';
const PEOPLE = '(?:parents|grandparents|friends|children|kids|colleagues|students|neighbours|brothers|sisters|sons|daughters|flatmates|cousins|uncles|aunts|teachers|nurses|doctors|workers|people|men|women|teenagers|babies|boys|girls|guests|customers|tourists)';

/** Verbs that are nouns too: "I'm used to change", "used to help from my mum". */
const USED_TO_NOUN = /^(?:work|travel|change|study|help|run|walk|rest|sleep|drink|love|hope|plan|report|return|play|show|answer|call|visit|stay|move|order|design|dance|cook|look|sound|smell|taste|drive|ride|swim|surf|climb|talk|chat|use|start|stop|finish|fall|cut|share|paint|book|break|fish|camp|hike|ski|skate|cycle|practice|repeat|worry|complain|need|offer|win|hold|turn|end|set|watch|dress|feed|fight|stress|noise|rain|snow|water|heat|train|park|shop|guess|cost|buy|read|pay|pass|wait|wash|wear|tell|experience|respect|support|touch|check|control)$/;
const NOUN_VERB_OBJECT = /^\s+(?:the|a|an|my|your|our|their|his|this|that|these|those|it|them|you|him|her|us|me|everything|everyone)\b/i;
const MOVING_VERB = /^(?:work|travel|study|run|walk|sleep|drive|ride|swim|stay|talk|chat|play|cycle|shop|cook|dance)$/;
const MOVING_NEXT = /^\s+(?:up|early|late|here|there|alone|home|abroad|in|at|on|with|to|by|from|until)\b/i;
/** Verbs that are adjectives or nouns as well ("and live music", "and clean clothes"). */
const OTHER_WORD_TOO = /^(?:live|open|clean|close|like|lead|tidy|save|draw|mean|fly|catch|fix|join|brush|shower|exercise|pack|text|smoke|skip|rush|iron)$/;
/** Everyday verbs that the shared list does not have. */
const DAILY_VERB = /^(?:feed|brush|shower|exercise|pack|text|smoke|skip|rush|iron|check|ski|surf|shop|climb|camp)$/;
const isVerbWord = (word) => COMMON_VERBS.has(word) || DAILY_VERB.test(word) || Boolean(participleFor(word));
/** The object that shows a verb where no article does: "and watch TV". */
const VERB_WITH_OBJECT = {
  watch: 'tv|television|telly|films?|movies?|series|netflix|videos|youtube|sports?|football|cartoons|documentaries', drink: 'coffee|tea|water|beer|wine|juice|milk|hot chocolate',
  play: 'football|tennis|basketball|padel|chess|cards|games|video games|videogames|music|guitar|sports?|outside', read: 'books|novels|magazines|newspapers|comics|stories|emails|messages',
  cook: 'dinner|lunch|breakfast|food|meals|pasta', study: 'english|spanish|french|german|maths|history|music|hard', visit: 'friends|family|museums|new places|places', call: 'friends|people',
  help: 'people|others|children|customers|patients|friends', pay: 'bills|rent|for', wear: 'clothes|jeans|trainers|a', buy: 'food|clothes|books|things|presents|some', wash: 'dishes|clothes', share: 'food|things|ideas', answer: 'emails|calls|messages|questions',
  start: 'work|school|working', finish: 'work|school|late', change: 'trains|clothes|jobs|buses', wait: 'for', look: 'for|at|after', talk: 'about', take: '', turn: 'on|off', clean: 'houses', live: 'in|with|alone|here|there|near', open: 'presents', move: 'house|home|flat|away|to', catch: 'buses', save: 'money|time', tell: 'people|stories|jokes', run: 'fast', walk: 'fast', work: 'hard', sleep: 'badly|well', rest: 'a', ride: 'horses', drive: 'fast', need: 'help|to', love: 'her|him',
};
const SHOWS_VERB = Object.fromEntries(Object.entries(VERB_WITH_OBJECT).filter(([, next]) => next).map(([verb, next]) => [verb, new RegExp(`^\\s+(?:${next})\\b`, 'i')]));
/** Hardly ever nouns: any word after them that is not a preposition is their object. */
const MOSTLY_VERB = /^(?:buy|tell|read|wear)$/;
const NO_OBJECT = /^\s*(?:$|[^\sa-z]|(?:and|or|but|for|in|on|at|to|of|from|with|by|is|are|was|were|so|because|when|if)\b)/i;
/** Only these words between: nothing that a noun could be joined to. */
const ADVERB_ONLY = /^(?:\s+(?:up|out|down|early|earlier|late|later|alone|together|again|there|here|abroad|outside|well|quickly|slowly|home))*\s*,?\s*$/i;
const ACTION = /^(?:shower|exercise|work|study|run|walk|rest|sleep|dance|cook|relax|swim|chat|talk|travel|shop|read)$/;
/** After these verbs a last action word is a verb: "watch TV and sleep". */
const THEN_ACTION = /^(?:watch|eat|read|listen|wake|get up|go|come|arrive|finish|leave|sit|play|drive|return)$/;

/** Is this word, which can be a verb, the next verb of the same subject? */
function isJoinedVerb(base, { gap, next, owner, listed }) {
  if (/^\s*['’-]/.test(next) || !USED_TO_NOUN.test(base) && !OTHER_WORD_TOO.test(base)) return !/^['’-]/.test(next);
  if (ADVERB_ONLY.test(gap) && !(base === 'live' && /^\s+[a-z]+s?\b/i.test(next) && !SHOWS_VERB.live.test(next)) && !TAKES_ACTIVITY.has(owner)) return true;
  if (NOUN_VERB_OBJECT.test(next) || SHOWS_VERB[base]?.test(next) || MOVING_VERB.test(base) && MOVING_NEXT.test(next)) return true;
  if (MOSTLY_VERB.test(base) && !NO_OBJECT.test(next)) return true;
  return ACTION.test(base) && /^\s*(?:$|[.!?,;:]|(?:and|or|but|every|all|until|before|after|then)\b)/i.test(next) && !/\bbetween\b/i.test(gap) && (listed || THEN_ACTION.test(owner));
}

/** "let my son STAY", "see him GET up", "help CLEAN": the next verb has another
 * owner, or is part of this one. */
const LETS_ANOTHER = new Set(['let', 'make', 'help', 'see', 'hear', 'watch', 'have', 'feel', 'notice']);
const ANOTHER_PERSON = /^(?:me|you|him|her|it|us|them|everyone|everybody|someone|somebody|anyone|people|kids|children|others|friends)$/i;
const A_PERSON_OR_ANIMAL = new RegExp(`^(?:${PERSON_NOUN}|${PEOPLE}|man|woman|boy|girl|baby|child|person|teacher|student|doctor|nurse|neighbour|colleague|cousin|uncle|aunt|guest|dog|dogs|cat|cats|horse|horses|bird|birds)$`, 'i');
const IS_DETERMINER = /^(?:the|a|an|my|your|our|their|his|her|its|this|that|these|those|some|any|no|another|one|two|three)$/i;
/** Going somewhere: "go to work", "go to sleep" name a place or a state. */
const GOES_TO = new Set('go come get drive walk travel cycle ride run return move fly arrive take bring'.split(' '));
/** Verbs that take to + verb, so an unknown word after to is a verb as well. */
const TAKES_TO_VERB = new Set('want need decide try plan hope like love prefer start begin ask tell agree learn promise offer refuse forget remember manage choose arrange expect invite teach help continue stop seem'.split(' '));
const NOT_A_VERB = /^(?:the|a|an|my|your|our|their|his|her|its|this|that|these|those|me|you|him|it|us|them|some|any|all|every|each|one|two|three|bed|school|church|town|university|college|class|lunch|dinner|breakfast|people|friends|everyone|someone|music|english)$/i;

/**
 * Does an infinitive or another person's verb stand between a verb (`owner`)
 * and the one joined after `between`? "want TO GO out and see", "let my son
 * STAY up and watch": the joined verb then has the base form already.
 */
function belongsToAnotherVerb(owner, between) {
  for (const m of between.matchAll(/\bto\s+(?:(?:not|just|also|always|never|really|[a-z]+ly)\s+)?([\p{L}]+)/giu)) {
    const word = m[1].toLowerCase();
    if (/^\p{Lu}/u.test(m[1]) || NOT_A_VERB.test(word) || /^(?:work|sleep)$/.test(word) && GOES_TO.has(owner)) continue;
    if (isVerbWord(word) || TAKES_TO_VERB.has(owner) && baseFromForm(word) !== null || TAKES_TO_VERB.has(owner) && !/(?:s|ing)$/.test(word)) return true;
  }
  const words = between.match(/[\p{L}'’]+/gu) ?? [];
  // "go buy bread", "help clean the house"
  if (/^(?:go|come|help)$/.test(owner) && words[0] && isVerbWord(words[0].toLowerCase()) && !USED_TO_NOUN.test(words[0].toLowerCase())) return true;
  return [owner, ...words.map((word) => word.toLowerCase())].some((cause, at) => {
    if (!LETS_ANOTHER.has(at ? baseFromForm(cause) ?? cause : cause)) return false;
    return words.slice(at).some((word, index, rest) => {
      const verb = word.toLowerCase(), before = rest[index - 1] ?? '';
      if (!index || !isVerbWord(verb) || IS_DETERMINER.test(before) && !/^her$/i.test(before)) return false;
      if (ANOTHER_PERSON.test(before) || A_PERSON_OR_ANIMAL.test(before) || /^\p{Lu}/u.test(before)) return true;
      // "see a film and GO": and joins it. "a long WALK" is a noun.
      return !/^(?:and|or|to|then|at|in|on|for|with|of)$/i.test(before) && cause !== 'have' && !USED_TO_NOUN.test(verb) && !OTHER_WORD_TOO.test(verb);
    });
  });
}

/** How the joined word is written now, and the base verb it shows. */
const WRITTEN_AS = {
  base: (word) => (isVerbWord(word) && !AUXILIARIES.has(word) || word === 'have' || word === 'do' ? word : null),
  third: (word) => { const base = baseFromForm(word); return base && base !== word && isVerbWord(base) && thirdPersonOf(base) === word ? base : null; },
  // Only where the participle and the past differ: "and bought" needs no change.
  participle: (word) => { const verb = verbForParticiple(word); return verb && !pastForms(verb).includes(word) ? verb.base : null; },
  past: (word) => { const verb = verbForPast(word); return verb && verb.base !== word && !acceptedParticipleForms(verb).includes(word) ? verb.base : null; },
};
/** Participles that describe a noun too: "written and spoken English". */
const PARTICIPLE_DESCRIBES = /^(?:broken|known|written|spoken|hidden|frozen|drunk|driven|chosen|forgotten|fallen|grown|given|stolen|worn|torn|gone|done|run|come|become)$/;
/** True now, whatever the first verb says: "used to living alone and like it". */
const STATE_VERB = /^(?:like|love|hate|want|need|know|think|believe|mean|prefer|understand|hope|remember|agree|seem|feel|enjoy|consider|expect|wish|thank)$/;
const HAVE_MEAL = /^\s+(?:breakfast|lunch|dinner|(?:a|an|my|our|some)\s+(?:[a-z]+\s+)?(?:coffee|tea|shower|bath|snack|nap|rest|walk|chat|drink|breakfast|lunch|dinner))\b/i;

/**
 * The verbs joined to the one that ends at `from`, as parts of one repair.
 * `as` is the form they have now, `form(base)` the form they need. A comma
 * counts only in a list that ends with and/or + a verb. `habit`: the new form
 * is an -ing form, so a verb that is true by itself ("and like it", "and work
 * for a bank") may belong to the subject and stays.
 */
function joinedVerbs(text, from, { as, form, owner = '', end = text.length, habit = false }) {
  const out = [], listed = [];
  for (let at = from, last = owner, lastEnd = from; ;) {
    const m = new RegExp(`^([^.!?;:\\n]{0,60}?)${NEXT_IN_LIST}((?:then|also|sometimes)\\s+)?([a-z]+)\\b`, 'i').exec(text.slice(at, end));
    if (!m || OTHER_OWNER.test(m[1])) return out;
    const word = m[4].toLowerCase(), wordEnd = at + m[0].length, next = text.slice(wordEnd, end);
    const base = WRITTEN_AS[as](word);
    const verb = Boolean(base) && isJoinedVerb(base, { gap: m[1], next, owner: last, listed: listed.length > 0 })
      && !(as === 'participle' && PARTICIPLE_DESCRIBES.test(word) && !NOUN_VERB_OBJECT.test(next) && !/^\s+(?:to|with|about|in|on|at|home|back|away|out|up|for|by|there|here)\b/i.test(next));
    // "I changed jobs, MOVED and begun …": right in both forms, so the list goes on.
    if (!verb && /^(?:participle|past)$/.test(as) && (/ed$/.test(word) && baseFromForm(word) || verbForParticiple(word) && verbForPast(word))) { at = wordEnd; last = baseFromForm(word) ?? word; lastEnd = wordEnd; continue; }
    if (!verb) {
      // A noun list goes on ("bread and cheese and watch TV"); after a comma
      // another clause may begin.
      if (!m[2] || /^(?:i|you|he|she|we|they|it|that|my|our|his|her|their|now|so|if|when|because)$/.test(word)) return out;
      at = wordEnd - word.length; listed.length = 0;
      continue;
    }
    if (habit && (STATE_VERB.test(base) || base === 'have' && !HAVE_MEAL.test(next) || /^(?:live|work|study)$/.test(base) && (!ADVERB_ONLY.test(m[1]) || last === 'live' && m[1].trim()))) return out;
    if (as === 'base' && belongsToAnotherVerb(last, text.slice(lastEnd, at + m[1].length))) return [...out, ...(m[2] ? listed : [])];
    const start = at + m[1].length + (m[2] ? 0 : beforeWord(m));
    listed.push({ start, end: wordEnd, replacement: `${text.slice(start, wordEnd - word.length)}${form(base)}`, form: form(base) });
    if (m[2]) out.push(...listed.splice(0));
    at = wordEnd; last = base; lastEnd = wordEnd;
  }
}

// ---------------------------------------------------------------------------
// "I am used to get up early" and "Before I start my new job, I always wake …"
// ---------------------------------------------------------------------------

const PERSON = `(?:I|you|we|he|she|people|everyone|everybody|(?:my|your|our|his|her|their)\\s+${PERSON_NOUN})`;
const USED_ADVERB = '(?:(?:not|now|quite|still|also|already|just|really|slowly|finally|never|always|completely|more)\\s+)*';
/** A person is or gets used to something. "It is used to cut paper" is a passive:
 * a thing has no habits. "They" can be things too: see `theyArePeople`. */
const USED_TO_FORMS = new RegExp([
  `\\b(?:${PERSON}\\s+(?:am|is|are|was|were|isn't|aren't|wasn't|weren't)|(?:I'm|you're|we're|he's|she's)|${PERSON}(?:\\s+(?:have|has)|'ve|'s)\\s+(?:never\\s+|always\\s+)?been|am)\\s+${USED_ADVERB}(used)\\s+to\\s+([a-z]+)\\b`,
  `\\b(?:am|is|are|was|were|isn't|aren't|wasn't|weren't)\\s+${PERSON}\\s+${USED_ADVERB}(used)\\s+to\\s+([a-z]+)\\b`,
  `\\b(?:get|gets|got|getting|become|becomes|became)\\s+${USED_ADVERB}(used)\\s+to\\s+([a-z]+)\\b`,
  `\\b(?:they(?:\\s+(?:are|were|aren't|weren't)|'re))\\s+${USED_ADVERB}(used)\\s+to\\s+([a-z]+)\\b`,
].join('|'), 'gi');
const VERB_ONLY_NEXT = /^(?:\s|[.!?,;:]|$)/;

/** The text may mean "used to" for a past habit, so -ing is only likely. */
const MAY_MEAN_PAST_HABIT = /\b(?:when (?:I|we|he|she|they) (?:was|were)|(?:in|during) the past|years ago|any ?more)\b/i;

/** A change that happens once, so "before I start my new job" names one time.
 * "Before I start work" and "before I start a new project" happen again. */
const NEW_THING = '(?:my|this|our|his|her|their)\\s+(?:new|current|present|first)\\s+(?:job|course|role|position|school|career|degree|company|studies)';
const ONE_TIME_EVENT = new RegExp(`\\b(before)\\s+(I|we|he|she|they)\\s+(?:${[
  `(starts?|started|begins?|began|gets?|got|finds?|found)\\s+(?:${NEW_THING}|this\\s+(?:job|course|degree))`,
  '(starts?|started|begins?|began)\\s+(?:university|college|(?:my|his|her|our|their)\\s+(?:degree|studies|career))',
  '(moves?|moved)\\s+(?:here|abroad|to\\s+(?:the\\s+(?:city|country|uk|coast)|this\\s+[a-z]+|another\\s+(?:city|country|town)|england|scotland|wales|ireland|london|spain|madrid|barcelona|(?:my|our)\\s+(?:new|current)\\s+[a-z]+)|(?:in)?to\\s+(?:my|our|this)\\s+(?:new\\s+)?(?:flat|house))',
  '(meets?|met)\\s+(?:my|his|her)\\s+(?:husband|wife|partner|boyfriend|girlfriend)',
  '(has|have|had)\\s+(?:children|kids|a\\s+baby|a\\s+dog|(?:my|our)\\s+first\\s+child)',
  '(learns?|learned|learnt)\\s+(?:to\\s+(?:drive|cook|swim)|english)',
].join('|')})\\b`, 'gi');
const HAPPENS_AGAIN = /\b(?:each|every time|again|in the (?:morning|evening|afternoon)|at night|tomorrow|next|shift|o'clock|at \d+|today)\b/i;
const THEN_NOW = /(?:^|[,;]?\s+)(?:(?:but|and)\s+)?(?:now|nowadays|these days),?\s+(?:I|we|he|she|they|it|my|our|everything)\b/i;
const HABIT_WORD = '(?:always|usually|often|never|sometimes|normally|rarely)';
/** "I think", "I want": said now, whatever time the rest is about. */
const SAID_NOW = /^(?:think|know|believe|remember|guess|hope|want|need|say|mean|suppose|feel|understand|agree|wish|promise|recommend|suggest|imagine|must|let)$/;

/** The past of the verb that stands at the start of `rest`, after its subject. */
function pastInClause(subject, rest, habit) {
  const third = /^(?:he|she|it)$/i.test(subject);
  const m = /^((?:\s+(?:always|usually|often|never|sometimes|normally|rarely|also|only|still))*)\s+(am|is|are|don't|doesn't|do not|does not|can't|cannot|can|[a-z]+)\b(?!')/i.exec(rest);
  if (!m || habit && !new RegExp(`\\b${HABIT_WORD}\\b`, 'i').test(m[1]) && !/\bevery\s+(?:day|morning|evening|night|week|weekend|month|year)\b/i.test(rest.split(/[.!?;]/)[0])) return null;
  const word = m[2].toLowerCase(), after = rest.slice(m[0].length);
  const next = /^\s+(?:(?:never|always|already|just|also)\s+)*([a-z]+)/i.exec(after)?.[1]?.toLowerCase() ?? '';
  const made = (past) => ({ length: m[0].length, text: `${m[1]} ${past}`, past, word });
  if (/^(?:am|is|are)$/.test(word)) return next === 'going' || next === 'sure' ? null : made(/^(?:we|they)$/i.test(subject) ? 'were' : 'was');
  if (/^(?:don't|doesn't|do not|does not)$/.test(word)) return SAID_NOW.test(next) ? null : made(/not$/.test(word) ? 'did not' : "didn't");
  if (/^can/.test(word)) return made(word === 'can' ? 'could' : "couldn't");
  const base = third ? (COMMON_VERBS.has(word) ? null : baseFromForm(word)) : isVerbWord(word) ? word : null;
  if (!base || thirdPersonOf(base) !== word && third || SAID_NOW.test(base)) return null;
  if (base === 'have' && (next === 'been' || /ed$/.test(next) || verbForParticiple(next))) return null;
  if (AUXILIARIES.has(base) && !/^(?:have|do)$/.test(base)) return null;
  const past = pastOf(base);
  return past && past !== word ? made(past) : null;
}

/** "… wake up late, MISS the bus and WATCH TV": the other verbs of the same
 * subject, in the past too. `repeated`: "and I miss the bus" counts as well. */
function joinedPastVerbs(text, from, end, subject, { owner = '', repeated = true } = {}) {
  const out = [], listed = [];
  for (let at = from, last = owner, lastEnd = from; ;) {
    const m = new RegExp(`^([^.!?;:\\n]{0,60}?)${NEXT_IN_LIST}((?:then|also|sometimes)\\s+)?((?:I|we|he|she|they)\\s+)?([a-z]+)\\b`, 'i').exec(text.slice(at, end));
    if (!m || OTHER_OWNER.test(m[1]) || m[4] && (!repeated || !m[2] || m[4].trim().toLowerCase() !== subject.toLowerCase())) return out;
    const wordAt = at + m[0].length - m[5].length;
    const past = pastInClause(subject, ` ${text.slice(wordAt, end)}`, false);
    const base = baseFromForm(m[5]) ?? m[5].toLowerCase(), wordEnd = past ? wordAt + past.length - 1 : wordAt + m[5].length;
    if (!past || !m[4] && !isJoinedVerb(base, { gap: m[1], next: text.slice(wordEnd, end), owner: last, listed: listed.length > 0 })) {
      if (m[4] || !m[2] || /^(?:it|that|my|our|his|her|their|now|so|if|when|because|you)$/i.test(m[5])) return out;
      at = wordAt; listed.length = 0;
      continue;
    }
    // "want to go out and see", "let my son stay up and watch". "She wants to go
    // out and sees" is her own verb: the ending shows it.
    if (!m[4] && m[5].toLowerCase() === base && belongsToAnotherVerb(last, text.slice(lastEnd, at + m[1].length))) return [...out, ...(m[2] ? listed : [])];
    const start = m[4] || !m[2] ? wordAt : at + m[1].length;
    listed.push({ start, end: wordEnd, replacement: text.slice(start, wordAt) + past.text.slice(1), past: past.past });
    if (m[2]) out.push(...listed.splice(0));
    at = wordEnd; last = base; lastEnd = wordEnd;
  }
}

const HELPING_VERB = "(?:did|do|does|could|would|should|can|will|shall|may|might|must)(?:n['’]t)?|can['’]t|won['’]t|shan['’]t";
const ASKS = new RegExp(`\\b(?:${HELPING_VERB})\\s+(?:not\\s+)?(?:(?:[\\p{L}'’]+\\s+){1,4}(?:and|or)\\s+)?$`, 'iu');
/** After "did you …?" and "I saw you …" the verb keeps its base form. `before`
 * is the sentence up to the subject, `clause` the subject and its verb. */
function baseFormIsRight(before, clause) {
  const asked = ASKS.exec(before);
  // "Did my friend and I go": one subject. "Did you eat and I go": two clauses.
  if (asked && !(asked[0].match(/[\p{L}'’]+/gu) ?? []).slice(1, -1).some((word, index) => index > 0 && isVerbWord(word.toLowerCase()))) return true;
  return /^(?:you|it)\b/i.test(clause) && /\b(?:let|lets|letting|make|makes|made|making|help|helps|helped|helping|see|saw|seen|seeing|hear|heard|hearing|watch|watched|watching)\s+$/i.test(before);
}

/** Who "they", "these", "it" or a plural noun is. A thing can be "used to wake
 * people up", so only people named just before, with no plural thing after
 * them, prove that "they" are people. */
const NOT_A_PLURAL = /^(?:is|was|has|does|his|its|this|always|sometimes|as|us|yes|perhaps|besides|lives|works|goes|likes|loves|lots)$/;
const things = (words) => (words.match(/\b[a-z]+s\b/gi) ?? []).some((word) => !NOT_A_PLURAL.test(word.toLowerCase()));
function theyArePeople(before) {
  const near = sentenceSpans(before).slice(-2).map((sentence) => sentence.text).join(' ');
  const named = [...near.matchAll(new RegExp(`\\b${PEOPLE}\\b(?!['’])`, 'gi'))].at(-1);
  if (!named) return false;
  // People must be the subject: "alarms for my friends", "I bought my kids two alarms".
  if (!/(?:^|[.!?,;:]|\b(?:and|but|so|because|that|think))\s*(?:(?:most|many|some|all|all of|a lot of)\s+)?(?:(?:my|our|your|his|her|their|the|these|those)\s+)?(?:(?:[a-z]+)\s+)?$/i.test(near.slice(0, named.index))) return false;
  if (/\b(?:for|with|to|of|from|by|about|like|[a-z]+s)\s+(?:my|our|your|his|her|their|the)?\s*$/i.test(near.slice(0, named.index))) return false;
  // "My parents are farmers." names the same people again.
  const after = near.slice(named.index + named[0].length).replace(/\b(?:are|were)\s+(?:[a-z]+\s+)?[a-z]+(?:ers|ors|ists|ants|nurses)\b/gi, '');
  return !/\b(?:and|or)\s+(?:a|an|the|my|our|their|some)\b|\b(?:some|many|several|two|three|four|five|these|those|few|furniture|equipment|machine|app|alarm|phone|them|it|ones?)\b/i.test(after)
    && !/\b(?:sheep|fish|cattle|mice|geese)\b/i.test(near)
    && !things(near.slice(0, named.index))
    && !things(after);
}

// ---------------------------------------------------------------------------
// The rules
// ---------------------------------------------------------------------------

/**
 * Each rule: id, category, explanation (or a function of the match), an
 * optional `gate({ weekNumber, structures, planLines })`, and `find(text, ctx)`
 * returning `{ start, end, replacement, explanation? }` on the source.
 * `intentRepair` marks a repair the verifier may call a meaning change while
 * it restores what the learner was clearly trying to say (a failed "have to",
 * a past rule told in the present). A hit marked `contextual` is likely, not
 * proven, from the text: the verifier's "original correct" stops it, in
 * writing and in speaking (Task 44c).
 */
export const LEARNER_ERROR_RULES = [
  // — Item 7: present continuous for a habit ("I always am doing") —
  {
    id: 'habit-present-simple', category: 'tense',
    find(text) {
      const out = [];
      for (const m of text.matchAll(/\b(I|you|we|they|he|she|it)\s+(always|usually|often|normally|generally|sometimes|never|rarely)\s+(am|is|are)\s+([a-z]+ing)\b(?!\s+to\b)/gi)) {
        const base = baseFromIng(m[4]);
        if (inProgressAtMoment(text, m.index)) continue;
        if (!base || base === 'be' || base === 'go' && /^going$/i.test(m[4]) && /\s+to\s/i.test(text.slice(m.index + m[0].length, m.index + m[0].length + 4))) continue;
        const subject = m[1];
        const form = (verb) => (THIRD.has(subject.toLowerCase()) ? thirdPersonOf(verb) : verb);
        const verb = form(base);
        // "… am relaxing at home and cooking": every verb after am changes.
        const relaxed = feelRelaxed(text, m.index + m[0].length, base);
        const joined = joinedIngVerbs(text, relaxed.end, base, form);
        out.push(oneHit(text, [{ start: m.index, end: relaxed.end, replacement: `${subject} ${m[2]} ${verb}${relaxed.text}` }, ...joined],
          `Use the present simple for a habit: ${subject.toLowerCase() === 'i' ? 'I' : subject.toLowerCase()} ${m[2].toLowerCase()} ${listOf([verb, ...joined.map((item) => item.form)])}, not ${m[2].toLowerCase()} ${m[3].toLowerCase()} ${m[4].toLowerCase()}.`));
      }
      // "we already are having a group chat": a state, not an action in progress.
      for (const m of text.matchAll(/\b(I|you|we|they|he|she|it)\s+(already|still)\s+(am|is|are)\s+(having|needing|knowing|owning|wanting)\b/gi)) {
        const base = baseFromIng(m[4]);
        if (!base || inProgressAtMoment(text, m.index)) continue;
        const verb = THIRD.has(m[1].toLowerCase()) ? thirdPersonOf(base) : base;
        out.push({ start: m.index, end: m.index + m[0].length, replacement: `${m[1]} ${m[2]} ${verb}`,
          explanation: `Use the present simple for a state: ${m[2].toLowerCase()} ${verb}, not ${m[2].toLowerCase()} ${m[3].toLowerCase()} ${m[4].toLowerCase()}.` });
      }
      return out;
    },
  },
  // — "I live here since three years" → "I have lived here for three years":
  // the verb and since are one mistake, so they are one repair —
  {
    id: 'since-period-perfect', category: 'tense',
    find(text) {
      const out = [];
      const pattern = new RegExp(`\\b(?:(I|you|we|they|he|she|it)(?:\\s+(${SINCE_VERBS})|('m|'re|’m|’re))|((?:my|our|your|his|her|their)\\s+[a-z]+)\\s+(${SINCE_VERBS}))\\b([^.!?,;:]{0,60}?)\\s+(since)\\s+(${SINCE_PERIOD})\\b(?!\\s+(?:ago|before|earlier|after|later)\\b)`, 'gi');
      for (let m = pattern.exec(text); m; m = pattern.exec(text)) {
        // "My name is Ana and I live here since …": look again after the first words.
        pattern.lastIndex = m.index + 1;
        const subject = m[1] ?? m[4], verb = (m[2] ?? m[5] ?? 'am').toLowerCase(), gap = m[6];
        // "Do you live here …", "I can live here …": another verb stands first.
        if (/\b(?:do|does|did|don't|doesn't|didn't|can|could|will|would|should|must|may|might|let|to|if|when|until|before|after|than)\s+$/i.test(text.slice(0, m.index))) continue;
        if (!sinceGapIsSafe(verb, gap)) continue;
        // "since three months is too short" gives a reason, not a length of time.
        const end = m.index + m[0].length, after = /^[^.!?,;:]*/.exec(text.slice(end))[0].split(/\b(?:and|but|so|because)\b(?!\s+(?:a|an|one|two|three|four|five|six|half)\b)/i)[0];
        if (/\b(?:am|is|are|was|were|isn't|wasn't|will|would|can|could|has|have|had|costs?|seems?|feels?|felt|means?|takes?|goes|went|passed|gives?|makes?)\b/i.test(after)) continue;
        const third = /^(?:he|she|it)$/i.test(subject) || verb === 'is' || verb !== 'am' && verb !== 'are' && verb !== (baseFromForm(verb) ?? verb);
        // "my brother live here": the verb does not fit its subject, so it stays open.
        if (m[4] && !third && !/(?:[^s]s|people|children|men|women)$/i.test(subject)) continue;
        const have = third ? 'has' : 'have';
        const perfect = /^(?:am|is|are)$/.test(verb) ? 'been' : participleOf(baseFromForm(verb) ?? verb);
        const sinceAt = end - m[8].length - /since\s+$/i.exec(text.slice(m.index, end - m[8].length))[0].length;
        const verbEnd = sinceAt - /\s+$/.exec(text.slice(0, sinceAt))[0].length - gap.length;
        out.push(oneHit(text, [
          { start: m.index, end: verbEnd, replacement: `${subject} ${have} ${perfect}` },
          { start: sinceAt, end, replacement: `for ${m[8]}` },
        ], `Say how long with the present perfect and for: ${/^i$/i.test(subject) ? 'I' : subject.toLowerCase()} ${have} ${perfect} … for ${m[8].toLowerCase()}.`));
      }
      return out;
    },
  },
  // — "I am used to get up early" → "getting up": be/get used to + -ing. "I used
  // to get up early" and "it is used to cut paper" are right. —
  {
    id: 'used-to-ing', category: 'tense',
    find(learnerText) {
      const text = learnerText.replace(/’/g, "'"), out = [];
      for (const m of text.matchAll(USED_TO_FORMS)) {
        const verb = m.slice(1).filter(Boolean).at(-1).toLowerCase();
        const before = text.slice(0, m.index), next = text.slice(m.index + m[0].length);
        if (!COMMON_VERBS.has(verb) || AUXILIARIES.has(verb) && !/^(?:be|have|do)$/.test(verb) || !VERB_ONLY_NEXT.test(next)) continue;
        if (USED_TO_NOUN.test(verb) && !NOUN_VERB_OBJECT.test(next) && !(MOVING_VERB.test(verb) && MOVING_NEXT.test(next))) continue;
        // "It gets used to cut paper", "the knives got used to open boxes".
        if (/^(?:get|got|becom|became)/i.test(m[0]) && !new RegExp(`(?:\\b(?:${PERSON}|they)|'(?:m|re|ve|ll)|\\b(?:to|can|can't|cannot|could|couldn't|will|won't|would|have|has|had|haven't|hasn't|never|didn't|don't|did|and|slowly|finally|soon|also|eventually|quickly|am|are))\\s+$`, 'i').test(before)) continue;
        // "The money I got used to pay my rent": a relative clause and a passive.
        const owner = /^(?:get|got|becom|became)/i.test(m[0]) ? new RegExp(`\\b${PERSON}\\s+$`, 'i').exec(before) : null;
        if (owner && !clauseStarter(before.slice(0, owner.index))) continue;
        // "They are used to wake people up" can be about alarms.
        if (/^they/i.test(m[0]) && !theyArePeople(before)) continue;
        if (/^(?:get|got|becom|became)/i.test(m[0]) && !owner) {
          const lead = before.slice(sentenceOf(text, m.index).start);
          const who = [...lead.matchAll(new RegExp(`\\b(?:${PERSON}|they|these|those|it|this|that|which)\\b`, 'gi'))].at(-1)?.[0].toLowerCase();
          const empty = who === 'it' && /\bit(?:'s|\s+(?:is|was|can be|takes?|took))\s[^.!?]*\bto\s+$/i.test(lead);
          if (who === 'they' ? !theyArePeople(text.slice(0, before.toLowerCase().lastIndexOf('they'))) : /^(?:these|those|it|this|that|which)$/.test(who ?? '') && !empty) continue;
          // "Old knives can get used to cut wood": no person in the sentence.
          if (!who && things(lead)) continue;
        }
        const { text: sentence, start } = sentenceOf(text, m.index), rest = sentence.slice(m.index - start);
        const unsure = /\b(?:was|were|wasn't|weren't)\b/i.test(m[0]) || MAY_MEAN_PAST_HABIT.test(sentence) || PAST_FRAME_MARKER.test(sentence) || /\b(?:but|and)\s+(?:now|then)\b/i.test(rest);
        const end = m.index + m[0].length, joined = joinedVerbs(text, end, { as: 'base', form: ingForm, owner: verb, end: start + sentence.length, habit: true });
        out.push({ ...(unsure ? { contextual: true } : {}), ...oneHit(learnerText, [{ start: m.index, end, replacement: learnerText.slice(m.index, end - verb.length) + ingForm(verb) }, ...joined],
          `After get used to and be used to, use the -ing form: used to ${listOf([ingForm(verb), ...joined.map((item) => item.form)])}.`) });
      }
      return out;
    },
  },
  // — "Before I start my new job, I always wake up late. Now I …" → "started …
  // woke". Only one change in life, with a habit that is now different, or a
  // before-clause that is already in the past, proves the past. —
  {
    id: 'before-change-past', category: 'tense', intentRepair: true,
    find(learnerText) {
      const text = learnerText.replace(/’/g, "'"), out = [];
      for (const event of text.matchAll(ONE_TIME_EVENT)) {
        const sentence = sentenceOf(text, event.index), subject = event[2];
        const word = event.slice(3).find(Boolean), verb = word.toLowerCase();
        const presentEvent = !(/ed$/.test(verb) || Boolean(verbForPast(verb)) && verbForPast(verb).base !== verb);
        const eventEnd = event.index + event[0].length, lead = text.slice(sentence.start, event.index);
        const following = text.slice(eventEnd, sentence.end), later = text.slice(sentence.end);
        const own = THEN_NOW.exec(following), nowAt = own ? eventEnd + own.index : sentence.end;
        const contrast = Boolean(own) || /^\s*(?:but\s+)?(?:now|nowadays|these days),?\s+(?:I|we|he|she|they|it|my|our|everything)\b/i.test(later);
        if (presentEvent && !contrast || /\b(?:will|'ll|going to|would|if)\b/i.test(text.slice(sentence.start, nowAt))) continue;
        let at, main, who;
        const also = [];
        if (/^\s*(?:(?:and|but|so|well|yes|no),?\s+)?$/i.test(lead)) {
          // "Before I start my new job (at the bank), I always …"
          const m = /^((?:\s+(?:at|in|with|as|for)\s+[a-z ]{1,30}?)?(\s+and\s+[a-z]+(?:\s+[a-z]+){0,4}?)?,?\s+)(I|we|he|she|they)\b/i.exec(text.slice(eventEnd, nowAt));
          if (!m || HAPPENS_AGAIN.test(m[1])) continue;
          at = eventEnd + m[0].length; who = m[3];
          // "Before I start my new job and move house, I …"
          if (m[2]) {
            if (presentEvent) also.push(...joinedPastVerbs(text, eventEnd, at - who.length, subject, { owner: 'start', repeated: false }));
            if (presentEvent && !also.length) continue;
          }
          main = pastInClause(who, text.slice(at, nowAt), presentEvent);
        } else {
          // "I always wake up late before I start my new job. Now …"
          const m = presentEvent ? /^\s*(?:(?:and|but|so),?\s+)?(I|we|he|she|they)(?=\s)/i.exec(lead) : null;
          if (!m || HAPPENS_AGAIN.test(text.slice(eventEnd, nowAt))) continue;
          at = sentence.start + m[0].length; who = m[1];
          main = pastInClause(who, text.slice(at, event.index), true);
        }
        if (!main) continue;
        const first = { start: at, end: at + main.length, replacement: main.text, past: main.past };
        const joined = joinedPastVerbs(text, first.end, at > eventEnd ? nowAt : event.index, who, { owner: baseFromForm(main.word) ?? main.word });
        const parts = [first, ...joined];
        if (presentEvent) {
          const start = event.index + event[0].toLowerCase().indexOf(` ${verb}`, event[1].length + 1 + subject.length) + 1;
          const base = COMMON_VERBS.has(verb) ? verb : baseFromForm(verb);
          const own = { start, end: start + word.length, replacement: pastOf(base), past: pastOf(base) };
          if (at > eventEnd) parts.unshift(own, ...also); else parts.push(own);
        }
        // The subject comes with its verb, so each edit can be read alone.
        for (const part of parts) {
          const owner = /\b(?:I|we|he|she|they)\s*$/i.exec(text.slice(0, part.start));
          if (owner) { part.replacement = text.slice(owner.index, part.start) + part.replacement; part.start = owner.index; }
        }
        out.push(oneHit(text, parts, `This was true before, but not now, so use the past simple: ${parts.map((part) => part.past).join(', ')}.`));
      }
      return out;
    },
  },
  // — Stative verbs in the continuous (plan line "If you need…, just ask") —
  {
    id: 'stative-not-continuous', category: 'tense',
    find(text) {
      const out = [];
      const pattern = /\b(I'm|I am|you're|you are|we're|we are|they're|they are|he's|he is|she's|she is|it's|it is)\s+(needing|wanting|knowing|preferring|believing|understanding|owning|meaning|belonging|seeming|remembering)\b/gi;
      for (const m of text.matchAll(pattern)) {
        const subject = m[1].split(/[\s']/)[0];
        const base = baseFromIng(m[2]);
        if (!base) continue;
        const verb = THIRD.has(subject.toLowerCase()) ? thirdPersonOf(base) : base;
        out.push({ start: m.index, end: m.index + m[0].length, replacement: `${subject} ${verb}`,
          explanation: `${base.charAt(0).toUpperCase()}${base.slice(1)} is a state verb, so use the present simple: ${subject.toLowerCase() === 'i' ? 'I' : subject.toLowerCase()} ${verb}.` });
      }
      return out;
    },
  },
  // — Item 8: want that + clause —
  {
    id: 'want-object-to', category: 'word_order',
    find(text) {
      const out = [];
      for (const m of text.matchAll(/\b(want|wants|wanted|would like|'d like)\s+that\s+(I|you|he|she|it|we|they)\s+([a-z]+)\b/gi)) {
        const verbWord = m[3].toLowerCase();
        if (AUXILIARIES.has(verbWord) || /^(?:not|never|also|always|don't|didn't|can't)$/.test(verbWord)) continue;
        const base = baseFromForm(verbWord);
        if (!base) continue;
        const object = OBJECT_PRONOUN[m[2].toLowerCase()];
        const end = m.index + m[0].length, joined = base === verbWord ? [] : joinedVerbs(text, end, { as: 'third', form: (verb) => verb, owner: base });
        out.push({ ...oneHit(text, [{ start: m.index, end, replacement: `${m[1]} ${object} to ${base}` }, ...joined]),
          explanation: `Use want + person + to + verb: ${m[1].toLowerCase()} ${object} to ${base}, not ${m[1].toLowerCase()} that ${m[2].toLowerCase()} ${verbWord}.` });
      }
      return out;
    },
  },
  // — "it helps me to feeling calm" → "it helps me to feel calm" —
  {
    id: 'help-to-base-verb', category: 'tense',
    find(text) {
      const out = [];
      for (const m of text.matchAll(/\b(help|helps|helped|helping)\s+(me|you|him|her|us|them|people|(?:my|your|our|his|her|their|the)\s+[a-z]+)\s+to\s+((?:really|also|always)\s+)?([a-z]+ing)\b(?!-)/gi)) {
        const word = m[4].toLowerCase(), base = baseFromIng(word), end = m.index + m[0].length, next = text.slice(end);
        if (!base || base === 'be' && !/^\s+[a-z]/i.test(next)) continue;
        // "the help you gave her to training": a noun after to is not a verb.
        if (word === 'feeling' ? !/^\s+(?!of\b|and\b|or\b|that\b)[a-z]/i.test(next) : NOUN_ING.has(word)) continue;
        if (/^(?:swimming|shopping|skiing|training|parking|building|meeting|housing|funding|lighting|heating)$/.test(word) && !/^\s+(?:a|an|the|my|your|our|their|his|her|for|with)\b/i.test(next)) continue;
        if (ING_COMPOUND.test(next)) continue;
        const relaxed = feelRelaxed(text, end, base);
        const joined = joinedIngVerbs(text, relaxed.end, base, (verb) => verb);
        const start = end - m[4].length;
        out.push(oneHit(text, [{ start: m.index, end: relaxed.end, replacement: `${text.slice(m.index, start)}${base}${relaxed.text}` }, ...joined],
          `After help + person + to, use the base verb: to ${listOf([base, ...joined.map((item) => item.form)])}, not to ${word}.`));
      }
      return out;
    },
  },
  // — "I feel relax" → "I feel relaxed" —
  {
    id: 'feel-relaxed', category: 'other',
    find(text) {
      const out = [];
      for (const m of text.matchAll(/\b(feel|feels|feeling|felt)(?=\s)/gi)) {
        const relaxed = feelRelaxed(text, m.index + m[0].length, 'feel');
        if (!relaxed.text) continue;
        out.push({ start: m.index, end: relaxed.end, replacement: `${m[1]}${relaxed.text}`,
          explanation: `Use the adjective relaxed after ${m[1].toLowerCase()}: ${m[1].toLowerCase()} relaxed, not ${m[1].toLowerCase()} relax.` });
      }
      return out;
    },
  },
  // — "it helped me saving time" → "it helped me save time". Only verbs that
  // name a result: "It helps me talking to friends" is right (talking helps).
  // "It helped me saving me an hour" has lost its comma, so it stays. —
  {
    id: 'help-person-verb', category: 'tense',
    find(text) {
      const out = [];
      for (const m of text.matchAll(/\b(help|helps|helped)\s+(me|you|him|us|them)\s+(saving|improving|understanding|finding|feeling|becoming|concentrating|solving|choosing|deciding|earning)\b(?!-)(?=\s+[a-z])/gi)) {
        const end = m.index + m[0].length, next = text.slice(end);
        if (/^\s+(?:me|you|him|us|them|myself|that|is|are|was|were|and|or)\b/i.test(next) || ING_IS_SUBJECT.test(next)) continue;
        const base = baseFromIng(m[3]);
        if (!base) continue;
        const relaxed = feelRelaxed(text, end, base);
        const joined = joinedIngVerbs(text, relaxed.end, base, (verb) => verb);
        // "It helped me, saving money every month" may have lost a comma: the verifier decides.
        out.push({ contextual: true, ...oneHit(text, [{ start: m.index, end: relaxed.end, replacement: `${m[1]} ${m[2]} ${base}${relaxed.text}` }, ...joined],
          `After help + person, use the base verb: ${m[1].toLowerCase()} ${m[2].toLowerCase()} ${base}, not ${m[3].toLowerCase()}.`) });
      }
      return out;
    },
  },
  // — "The problem started when I have changed jobs" → "when I changed jobs".
  // The first verb must be a finished event; "Call me when I have finished" and
  // "I feel better when I have slept well" are right. —
  {
    id: 'past-event-when', category: 'tense',
    find(text) {
      const out = [];
      const pattern = /(?<=^|[.!?,;\n]\s*|\b(?:and|but|so|because)\s)\s*((?:[a-z']+\s+){1,5}?)(started|began|happened|changed|appeared|ended|stopped|arrived|became|felt|was|were)\b((?:\s+[a-z']+){0,5}?)\s+(when\s+(I|you|we|they|he|she|it)(?:\s+(?:have|has)|['’](?:ve|s)))\s+([a-z]+)\b/gi;
      for (const m of text.matchAll(pattern)) {
        const other = /\b(?:that|which|who|what|if|whether|to|for|about|of|on|will|would|can|could|should|must|may|might|is|are|am|has|have|do|does|not|sure|told|said|asked|know|knew|remember|forgot|when|while|best|better|plan|idea|rule|aim|goal)\b|n't\b/i;
        if (other.test(m[1]) || other.test(m[3]) || /\b(?:starts|begins|ends|stops)\b/i.test(m[3]) || /^(?:the|a|an|my|our|this)\b.*\b(?:i|you|we|they|he|she)\b/i.test(m[1].trim())) continue;
        // "The film I started ends when …": another verb comes later.
        if ((m[3].match(/[a-z']+/gi) ?? []).some((word) => { const base = baseFromForm(word); return base && thirdPersonOf(base) === word.toLowerCase(); })) continue;
        const participle = m[6].toLowerCase(), verb = verbForParticiple(participle);
        const past = participle === 'been' ? (/^(?:I|he|she|it)$/i.test(m[5]) ? 'was' : 'were')
          : verb ? pastForms(verb)[0] : /[a-z]{2}ed$/.test(participle) && baseFromForm(participle) ? participle : null;
        if (!past || participle === 'got' || participle === 'had' && /^\s+to\b/i.test(text.slice(m.index + m[0].length))) continue;
        // "… when I have finished I will call you": that clause looks ahead.
        const after = /^[^.!?\n]*/.exec(text.slice(m.index + m[0].length))[0].split(/\b(?:and|but|because)\b/i)[0];
        if (/\b(?:will|can|could|should|must|going to)\b|['’]ll\b/i.test(after)) continue;
        const end = m.index + m[0].length, start = end - (m[0].length - m[0].lastIndexOf(m[4]));
        const joined = joinedVerbs(text, end, { as: 'participle', form: pastOf, owner: verb?.base });
        out.push(oneHit(text, [{ start, end, replacement: `${m[4].split(/\s+/)[0]} ${m[5]} ${past}` }, ...joined],
          `This happened at a finished time, so use the past simple after when: when ${/^i$/i.test(m[5]) ? 'I' : m[5].toLowerCase()} ${listOf([past, ...joined.map((item) => item.form)])}.`));
      }
      return out;
    },
  },
  // — "Since then, I am becoming more confident" → "I've become". Become is a
  // change with a result, so it is never "I've been becoming". —
  {
    id: 'since-then-become', category: 'tense',
    find(text) {
      const out = [];
      for (const m of text.matchAll(/(?<=\bsince then,?\s+)(I|you|we|they|he|she|it)(?:\s+(?:am|is|are)|['’](?:m|re|s))\s+((?:also|slowly|really)\s+)?becoming(?:,?\s+becoming)*\b/gi)) {
        const third = THIRD.has(m[1].toLowerCase());
        // "becoming more caring and loving" describes a person.
        const end = m.index + m[0].length, joined = joinedIngVerbs(text, end, 'become', participleOf)
          .filter((item) => !/(?:caring|loving|understanding|outgoing|welcoming|giving|willing)$/i.test(text.slice(item.start, item.end)));
        out.push(oneHit(text, [{ start: m.index, end, replacement: `${m[1]}${third ? ' has' : "'ve"} ${m[2] ?? ''}become` }, ...joined],
          `Since then means from that time until now, so use the present perfect: ${/^i$/i.test(m[1]) ? 'I' : m[1].toLowerCase()}${third ? ' has' : "'ve"} ${listOf(['become', ...joined.map((item) => item.form)])}.`));
      }
      return out;
    },
  },
  // — "many good advices" → "a lot of good advice"; "too many money" → "too
  // much money". The verb after the noun changes with it. —
  {
    id: 'uncountable-plural', category: 'countable_uncountable',
    find(text) {
      const out = [];
      const plural = 'advices|informations|furnitures|homeworks|luggages', single = 'advice|information|furniture|homework|luggage|money';
      const AGREE = { are: 'is', were: 'was', have: 'has', "aren't": "isn't", "weren't": "wasn't" };
      const pattern = new RegExp(`\\b(?:((?:too|so|how|not)\\s+)?(many)\\s+)?((?:(?:very|really)\\s+)?(?:good|great|bad|nice|useful|important|interesting|new|old|extra|big|different|heavy|expensive|cheap|helpful|personal|general|practical|difficult|modern|beautiful|special)\\s+)?(?:(${plural})|(${single}))\\b(?!-)(?:\\s+(are|were|have|aren't|weren't)\\b)?`, 'gi');
      for (const m of text.matchAll(pattern)) {
        const before = text.slice(0, m.index), next = text.slice(m.index + m[0].length);
        const noun = m[4] ? m[4].slice(0, -1) : m[5];
        // "My luggage were heavy" is wrong; "my bags and luggage were heavy" is right.
        const ownVerb = m[6] && /(?:^|[.!?,;\n]\s*|\b(?:because|but|so)\s+)(?:the|my|your|our|his|her|their|this)\s+$/i.test(before);
        if (!m[4] && !m[2] && !ownVerb) continue;
        // "too many money problems", "many information desks": the noun describes another noun.
        if (!m[6] && !new RegExp(`^${PHRASE_END}`, 'i').test(next) && !/^\s+(?:do|does|did)\b/i.test(next)) continue;
        if (m[5] && JOINED_NOUN.test(next)) continue;
        // "these advices", "two advices", "one of the best advices" need more than one word changed.
        if (!m[2] && /\b(?:these|those|few|fewer|several|both|one|two|three|four|five|six|ten|\d+|an?|each|every|another|many)\s+(?:of\s+)?(?:(?:the|my|your|his|her|our|their|best|most|more|[a-z]+est)\s+)*$/i.test(before)) continue;
        if (m[4] && !m[6] && /^\s+(?:[a-z]+\s+){1,4}(?:are|were|have)\b/i.test(next) && !/^\s+(?:and|but|so|because|if|when)\b/i.test(next)) continue;
        const negative = /(?:n['’]t|\bnot|\bnever|\bwithout)(?:\s+[a-z]+){0,2}\s*$/i.test(before);
        const lead = (m[1] ?? '').trim();
        const amount = !m[2] ? '' : lead ? `${lead} much ` : negative ? 'much ' : /\bas\s+$/i.test(before) ? 'much ' : 'a lot of ';
        const verb = m[6] ? ` ${AGREE[m[6].toLowerCase()]}` : '';
        const fixed = `${amount}${m[3] ?? ''}${noun.toLowerCase()}${verb}`;
        const Noun = noun.charAt(0).toUpperCase() + noun.slice(1).toLowerCase();
        out.push({ start: m.index, end: m.index + m[0].length, replacement: matchCase(m[0], fixed),
          explanation: m[2] ? `${Noun} is uncountable, so use ${amount.trim()}, not ${[lead, 'many'].filter(Boolean).join(' ').toLowerCase()}: ${fixed.toLowerCase()}.` : m[4] ? `${Noun} is uncountable, so it has no plural -s: ${fixed.toLowerCase()}.` : `${Noun} is uncountable, so use a singular verb: ${fixed.toLowerCase()}.` });
      }
      return out;
    },
  },
  // — "strange and quite at first" → "quiet". The two words are one letter
  // apart, so only a place where quite cannot stand is changed. Category
  // spelling: in speaking it may be the machine's mistake, so it is corrected in
  // the better version and is never a fix to practise or a lower mark. —
  {
    id: 'quiet-not-quite', category: 'spelling',
    find(text) {
      const out = [];
      const end = '(?=\\s*(?:[.!?]|$)|\\s+(?:at first|at night)\\s*(?:[.,!?]|$|\\b(?:and|but|because|so)\\b))';
      const be = "(?:is|are|was|were|it's|feels?|felt|seems?|seemed|looks?|looked)";
      const adjective = '(?:strange|calm|dark|cold|small|empty|peaceful|nice|beautiful|safe|clean|relaxing|pretty|lonely|slow|boring|green|lovely|warm)';
      for (const pattern of [
        new RegExp(`(?<=\\b${be}\\s+(?:(?:very|really|so|quite)\\s+)?${adjective}\\s+(?:and|but)\\s+(?:(?:very|really|so)\\s+)?)quite\\b${end}`, 'gi'),
        new RegExp(`(?<=\\b${be}\\s+(?:very|too)\\s+)quite\\b${end}`, 'gi'),
        /(?<=\ba\s)quite(?=\s+(?:place|street|area|town|village|room|neighbourhood|beach|evening|corner)\b(?!-))/gi,
      ]) for (const m of text.matchAll(pattern)) {
        out.push({ start: m.index, end: m.index + m[0].length, replacement: matchCase(m[0], 'quiet'), explanation: 'Quiet means without noise; quite means rather or very.' });
      }
      return out;
    },
  },
  // — Item 9: like / love / enjoy / hate + bare verb —
  {
    id: 'like-ing', category: 'tense',
    find(text) {
      const out = [];
      const nounToo = /^(?:travel|dance|work|study|walk|run|sleep|chat|shop|design|help|drink|swim|ride|rest|cook|change|plan|look|sound|taste|visit|surf|climb|camp|fish|order|book|paint|play|show|talk)$/;
      for (const m of text.matchAll(/\b(like|likes|love|loves|enjoy|enjoys|hate|hates|liked|loved|enjoyed|hated)\s+([a-z]+)(\s+and\s+([a-z]+ing))?\b/gi)) {
        const before = text.slice(Math.max(0, m.index - 8), m.index).toLowerCase();
        if (/(?:would|'d|to|you)\s*$/.test(before)) continue;
        const verb = m[2].toLowerCase();
        if (!COMMON_VERBS.has(verb) || AUXILIARIES.has(verb) || /^(?:to|it|that|this|my|the|a|an)$/.test(verb)) continue;
        // A noun-like verb ("I love travel") is left alone unless it is
        // coordinated with an -ing form ("like relax and preparing").
        if ((nounToo.test(verb) || !participleFor(verb) && !['relax', 'prepare', 'live', 'wake', 'get', 'go', 'meet', 'read', 'watch', 'listen', 'spend', 'stay', 'learn', 'write', 'sing', 'eat', 'see', 'make', 'take', 'do', 'try', 'sit', 'explore', 'celebrate', 'organise', 'practise'].includes(verb)) && !m[3]) continue;
        // "I love live music": live is an adjective here.
        if (verb === 'live' && !m[3] && !/^\s*(?:[.!?,;]|$|(?:in|here|there|with|without|near|by|at|on|abroad|alone|together|close|next|and|but|so|because)\b)/i.test(text.slice(m.index + m[0].length))) continue;
        const ing = ingForm(verb);
        const end = m.index + m[1].length + 1 + m[2].length, joined = joinedVerbs(text, end, { as: 'base', form: ingForm, owner: verb, habit: true });
        out.push(oneHit(text, [{ start: m.index, end, replacement: `${m[1]} ${ing}` }, ...joined],
          `After ${m[1].toLowerCase()}, use the -ing form: ${m[1].toLowerCase()} ${listOf([ing, ...joined.map((item) => item.form)])}.`));
      }
      return out;
    },
  },
  // — Item 10: present verbs inside a finished-past frame —
  {
    id: 'past-frame', category: 'tense', intentRepair: true,
    find(learnerText, ctx) {
      // Task 50: "your help last week" says which help; it dates no verb.
      const text = withoutNounTimes(learnerText);
      const ranges = pastFrameRanges(text, ctx);
      if (!ranges.length) return [];
      const out = [];
      const subject = '(I|you|we|they|he|she|it)';
      // A marker inside a relative clause ("the friend that I went on holiday
      // with when I was young") dates that clause only, not the main verb.
      const markers = [...text.matchAll(new RegExp(PAST_FRAME_MARKER.source, 'gi'))].map((m) => m.index);
      const add = (m, replacement, explanation, offset = 0, length = m[0].length, owner = '') => {
        const at = m.index + offset;
        if (!inRanges(ranges, at)) return;
        const sentence = sentenceOf(text, at);
        if (baseFormIsRight(text.slice(sentence.start, at), text.slice(at, at + length))) return;
        // "Yesterday she said she is ill": both tenses are correct after said.
        const verb = /^\S+\s+(?:(?:always|usually|often|never|sometimes)\s+)?/i.exec(text.slice(at, at + length))?.[0].length ?? 0;
        if (keepsReportedPresent(sentence.text, at + verb - sentence.start, text.slice(at + verb, at + length).split(/\s/)[0])) return;
        const later = markers.filter((index) => index > at && index < sentence.end);
        const earlier = markers.filter((index) => index >= sentence.start && index < at);
        if (!earlier.length && later.length && later.every((index) => /\b(?:that|who|which|where|whose)\b/i.test(text.slice(at + length, index)))) return;
        // Task 43 (practice-answer audit): a later marker dates the verb only
        // when nothing else claims it. "I have some experience … because I
        // helped … last year", "I am writing about the event held … last
        // weekend", "the course I completed last month": a subordinator or
        // another past verb in between owns the marker.
        if (!earlier.length && later.length && later.every((index) => ownsMarkerElsewhere(text.slice(at + length, index)))) return;
        // Task 44b/44c: "Last year I visited Girona, and it is my favourite
        // city" and "taller than last year" are correct, written or spoken.
        const verdict = framedPresentIsWrong(text, at, sentence, length);
        if (verdict === 'no') return;
        const first = { start: at, end: at + length, replacement };
        // "Yesterday I wake up late and miss the bus": both verbs are past.
        const joined = owner && !NOW_MARKER.test(text.slice(first.end, sentence.end)) && !ROUTINE_MARKER.test(text.slice(first.end, sentence.end))
          ? joinedPastVerbs(text, first.end, sentence.end, m[1], { owner, repeated: false }) : [];
        out.push({ ...(verdict === 'maybe' ? { contextual: true } : {}), ...oneHit(text, [first, ...joined], joined.length ? explanation.replace(/[^ ]+\.$/, `${listOf([/[^ ]+(?=\.$)/.exec(explanation)[0], ...joined.map((item) => item.past)])}.`) : explanation) });
      };
      const pastBe = (s) => (/^(?:I|he|she|it)$/i.test(s) ? 'was' : 'were');
      const why = 'This is about a finished time in the past, so use the past';
      for (const m of text.matchAll(new RegExp(`\\b${subject}\\s+(mustn't|must not)\\s+([a-z]+)\\b`, 'gi'))) {
        add(m, `${m[1]} ${pastBe(m[1])}n't allowed to ${m[3]}`, `${why}: ${pastBe(m[1])}n't allowed to (or couldn't) ${m[3].toLowerCase()}.`);
      }
      for (const m of text.matchAll(new RegExp(`\\b${subject}\\s+(can't|cannot|can not)\\s+([a-z]+)\\b`, 'gi'))) {
        add(m, `${m[1]} couldn't ${m[3]}`, `${why}: couldn't ${m[3].toLowerCase()}.`);
      }
      for (const m of text.matchAll(new RegExp(`\\b${subject}\\s+(must|have to|has to)\\s+([a-z]+)\\b`, 'gi'))) {
        if (/^(?:be|have)$/i.test(m[3]) && /must/i.test(m[2])) continue;
        // "It must know my name" is a guess about the story, not a rule in it.
        if (/must/i.test(m[2]) && mustIsGuess(m[1], m[3], sentenceOf(text, m.index).text)) continue;
        add(m, `${m[1]} had to ${m[3]}`, `${why}: had to ${m[3].toLowerCase()}.`);
      }
      for (const m of text.matchAll(new RegExp(`\\b${subject}\\s+(don't|doesn't|do not|does not)\\s+(have to\\s+)?([a-z]+)\\b`, 'gi'))) {
        add(m, `${m[1]} didn't ${m[3] ?? ''}${m[4]}`, `${why}: didn't ${(m[3] ?? '').toLowerCase()}${m[4].toLowerCase()}.`);
      }
      // have/has (possession): "we have many strict rules" → "we had". Never a
      // present perfect ("we have lived"), which has its own rules.
      for (const m of text.matchAll(new RegExp(`\\b${subject}\\s+(have|has)\\s+(?!to\\b|been\\b|got\\b)([a-z]+)\\b`, 'gi'))) {
        const next = m[3].toLowerCase();
        // "it has quickly become": an adverb before a participle is still a
        // present perfect (Task 43 practice-answer audit).
        const afterAdverb = /ly$|^(?:already|just|recently|never|always|often|also|now|since)$/.test(next)
          ? (text.slice(m.index + m[0].length).match(/^\s+([a-z]+)/i)?.[1] ?? '').toLowerCase() : '';
        if (afterAdverb && (/(?:ed|en)$/.test(afterAdverb) || verbForParticiple(afterAdverb))) continue;
        if (/(?:ed|en)$/.test(next) || verbForPast(next) || participleFor(next) && participleOf(next) === next && !/^(?:a|an|the|many|some|no|lots|lot|strict|two|three|four|five)$/.test(next)) continue;
        add(m, `${m[1]} had`, `${why}: had.`, 0, m[1].length + 1 + m[2].length, 'have');
      }
      for (const m of text.matchAll(new RegExp(`\\b${subject}\\s+(am|is|are)\\b(?!\\s+(?:going to|about to))`, 'gi'))) {
        add(m, `${m[1]} ${pastBe(m[1])}`, `${why}: ${pastBe(m[1])}.`, 0, m[0].length, 'be');
      }
      for (const m of text.matchAll(/\b(there)\s+(is|are)\b/gi)) {
        // Task 50b: "I heard about your offer last week. There is a bus (that)
        // goes to the beach": the present verb says that this is true now.
        const own = sentenceOf(text, m.index), now = thereWithVerb(text.slice(m.index, own.end));
        if (now?.kind === 'missing' || now && !PAST_FRAME_MARKER.test(own.text)) continue;
        add(m, `${m[1]} ${m[2].toLowerCase() === 'is' ? 'was' : 'were'}`, `${why}: there ${m[2].toLowerCase() === 'is' ? 'was' : 'were'}.`);
      }
      // A lexical verb: "we wear a uniform" (at my old school) → "we wore".
      for (const m of text.matchAll(new RegExp(`\\b${subject}\\s+(?:(always|usually|often|never|sometimes)\\s+)?([a-z]+)\\b`, 'gi'))) {
        const word = m[3].toLowerCase();
        if (AUXILIARIES.has(word) || /^(?:can|could|must|mustn't|can't|cannot|don't|doesn't|didn't|had|was|were|used|would|might|not|also|really|just|still|only)$/.test(word)) continue;
        const base = COMMON_VERBS.has(word) ? word : THIRD.has(m[1].toLowerCase()) ? baseFromForm(word) : null;
        if (!base || base === 'have' || base === 'be') continue;
        if (THIRD.has(m[1].toLowerCase()) && word === base) continue;
        if (!THIRD.has(m[1].toLowerCase()) && word !== base) continue;
        const past = pastOf(base);
        add(m, `${m[1]} ${m[2] ? `${m[2]} ` : ''}${past}`, `${why}: ${past}.`, 0, m[0].length, base);
      }
      return out;
    },
  },
  // — Item 11: British "at the weekend" —
  {
    id: 'at-the-weekend', category: 'preposition',
    find(text) {
      const out = [];
      for (const m of text.matchAll(/\b(on|in)\s+(the\s+)?(weekends?)\b(?!\s+(?:day|days|morning|mornings|evening|evenings|night|nights|before|after)\b)/gi)) {
        if (/^in$/i.test(m[1]) && m[2]) continue; // "in the weekend(s)" has its own 41c rule.
        out.push({ start: m.index, end: m.index + m[0].length, replacement: matchCase(m[0], 'at the weekend'),
          explanation: 'In British English, say at the weekend.' });
      }
      return out;
    },
  },
  // — "go for a walk in park" → "in the park". Lower case only, and the place
  // must end its phrase: "in Hyde Park", "in park areas" are never touched. —
  {
    id: 'walk-in-the-park', category: 'article',
    find(text) {
      const out = [];
      const pattern = /\b(?:[Ww]alk|[Rr]un|[Jj]og|[Ss]troll|[Pp]icnic|[Rr]ide)(?:s|ed|k?ing|n?ing|g?ing)?\s+(?:(?!(?:and|or|but|so|that|because|when|while|if|in|is|are|was|were|car|cars|van|bus|put|left|leave)\b)[A-Za-z']+\s+){0,4}(in\s+(park|forest|city centre|town centre|countryside))\b(?!-)(?=\s*(?:[.,;:!?]|$)|\s+(?:with|and|or|but|so|because|if|when|while|every|on|in|at|after|before|for|to|by|then|today|yesterday|tomorrow|together|alone|sometimes|usually|often|always|this|last|next|again|now|i|I|you|we|he|she|they|it)\b)/g;
      for (const m of text.matchAll(pattern)) {
        const end = m.index + m[0].length;
        out.push({ start: end - m[1].length, end, replacement: `in the ${m[2]}`,
          explanation: `Say in the ${m[2]}, not in ${m[2]}.` });
      }
      return out;
    },
  },
  // — Task 48b: "I made a photo" → "I took a photo". A real wrong word (hacer
  // una foto), not a misheard one. "Made a photo album", "made some photos
  // bigger" are right, so the photo must end its phrase.
  {
    id: 'take-a-photo', category: 'collocation',
    find(text) {
      const out = [];
      const take = { make: 'take', makes: 'takes', made: 'took', making: 'taking' };
      for (const m of text.matchAll(/\b(make|makes|made|making)(\s+(?:(?:an?|the|my|our|some|many|more|two|three|lots of|a lot of|a few)\s+)?(?:(?:nice|good|great|beautiful|funny|new)\s+)?(?:photos?|selfies?))\b(?!-)(?=\s*(?:[.,;:!?]|$)|\s+(?:of|in|at|on|with|and|but|because|so|for|when|while|there|here|together|every|from|to|yesterday|last)\b)/gi)) {
        // "The photos were made …" and "have made" keep their own forms.
        const before = text.slice(0, m.index);
        const perfect = /\b(?:have|has|had|[a-z]+'ve)\s+(?:(?:never|already|just|also|ever|not)\s+)?$/i.test(before);
        if (!perfect && /\b(?:was|were|is|are|been|be)\s+$/i.test(before) && /^made$/i.test(m[1])) continue;
        const verb = perfect && /^made$/i.test(m[1]) ? 'taken' : take[m[1].toLowerCase()];
        out.push({ start: m.index, end: m.index + m[0].length, replacement: `${verb}${m[2]}`,
          explanation: `Use take with photo, not make: ${verb}${m[2].toLowerCase()}.` });
      }
      return out;
    },
  },
  // Item 12 ("I know have" → "I now have") was removed in Task 48b: "I know
  // work is important" is correct, and an unclear "know" may stand for "don't".
  // — Item 4 (modal verbs): modal + to, modal + -ing —
  {
    id: 'modal-base-verb', category: 'modal_verb',
    find(text) {
      const out = [];
      const modals = "mustn't|must not|must|can't|cannot|can|couldn't|could|shouldn't|should|won't|will|wouldn't|would|may|might";
      for (const m of text.matchAll(new RegExp(`\\b(${modals})\\s+to\\s+([a-z]+)\\b`, 'gi'))) {
        if (/^would$/i.test(m[1]) || !(COMMON_VERBS.has(m[2].toLowerCase()) || participleFor(m[2].toLowerCase()))) continue;
        // "I can to swim and to run": the second to goes as well.
        const end = m.index + m[0].length, again = /^([^.!?,;:]{0,40}?\b(?:and|or)\s+)to\s+([a-z]+)\b/i.exec(text.slice(end));
        const second = again && COMMON_VERBS.has(again[2].toLowerCase()) && !OTHER_OWNER.test(again[1]) && !/\b(?:to|want|need|try|go|come|[a-z]+ing)\b/i.test(`${m[2]}${again[1]}`)
          ? [{ start: end + again[1].length, end: end + again[0].length, replacement: again[2] }] : [];
        out.push(oneHit(text, [{ start: m.index, end, replacement: `${m[1]} ${m[2]}` }, ...second],
          `After ${m[1].toLowerCase()}, use the verb without to: ${m[1].toLowerCase()} ${listOf([m[2].toLowerCase(), ...second.map((item) => item.replacement.toLowerCase())])}.`));
      }
      for (const m of text.matchAll(new RegExp(`\\b(${modals})\\s+([a-z]+ing)\\b`, 'gi'))) {
        const base = baseFromIng(m[2]);
        if (!base || /^(?:something|anything|nothing|everything|morning|evening|thing|king|ring|spring|sing|bring|ceiling|building)$/i.test(m[2])) continue;
        const end = m.index + m[0].length, joined = joinedIngVerbs(text, end, base, (verb) => verb);
        out.push(oneHit(text, [{ start: m.index, end, replacement: `${m[1]} ${base}` }, ...joined],
          `After ${m[1].toLowerCase()}, use the base verb: ${m[1].toLowerCase()} ${listOf([base, ...joined.map((item) => item.form)])}, not ${m[2].toLowerCase()}.`));
      }
      return out;
    },
  },
  // — Item 4 (have to): "don't have come", "we have clean …" —
  {
    id: 'have-to-missing-to', category: 'modal_verb', intentRepair: true,
    find(text, ctx) {
      const out = [];
      for (const m of text.matchAll(/\b(don't|doesn't|didn't|do not|does not|did not)\s+have\s+(?!to\b)([a-z]+)\b/gi)) {
        const verb = m[2].toLowerCase();
        if (!VERBS_AFTER_HAVE.has(verb) && !['come', 'become', 'put', 'cut', 'set', 'run'].includes(verb)) continue;
        if (isNounAfterHave(verb, text.slice(m.index + m[0].length))) continue;
        out.push({ start: m.index, end: m.index + m[0].length, replacement: `${m[1]} have to ${m[2]}`,
          explanation: `Use ${m[1].toLowerCase()} have to + verb for no obligation: ${m[1].toLowerCase()} have to ${verb}.` });
      }
      const teachesHaveTo = ctx.ungated || ctx.structureText.includes('have to') || ctx.planText.includes('have to');
      for (const m of text.matchAll(/\b(I|you|we|they|he|she|everyone|everybody)\s+(have|has)\s+([a-z]+)\b/gi)) {
        const verb = m[3].toLowerCase();
        if (!VERBS_AFTER_HAVE.has(verb) || BASE_IS_PARTICIPLE.has(verb) || participleOf(verb) === verb) continue;
        if (isNounAfterHave(verb, text.slice(m.index + m[0].length))) continue;
        const clause = clauseOf(text, m.index).text;
        if (!teachesHaveTo && !/\b(?:every|each|always|on (?:mon|tues|wednes|thurs|fri|satur|sun)days?|rule)\b/i.test(clause)) continue;
        out.push({ start: m.index, end: m.index + m[0].length, replacement: `${m[1]} ${m[2]} to ${m[3]}`,
          explanation: `Use ${m[2].toLowerCase()} to + verb for a rule: ${m[2].toLowerCase()} to ${verb}.` });
      }
      // A rule told as a present perfect: "we have cleaned the bathroom every
      // Saturday" (the week teaches have to). Only with a routine marker and
      // no for/since/ever/never/already/yet/before.
      if (teachesHaveTo) {
        for (const m of text.matchAll(/\b(I|you|we|they)\s+(have)\s+([a-z]+ed)\b/gi)) {
          const clause = clauseOf(text, m.index).text;
          if (!/\bevery\s+(?:day|morning|evening|night|week|weekend|month|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i.test(clause)) continue;
          if (/\b(?:for|since|ever|never|already|yet|before|just|times|twice|recently|lately)\b/i.test(clause)) continue;
          // "We have cleaned the kitchen every day this week" is correct.
          if (/\b(?:this|so far|all|lately|until now|up to now|these|past|in the last)\b/i.test(clause)) continue;
          const base = baseFromForm(m[3]);
          if (!base || !VERBS_AFTER_HAVE.has(base)) continue;
          out.push({ contextual: true, start: m.index, end: m.index + m[0].length, replacement: `${m[1]} have to ${base}`,
            explanation: `For a house rule, use have to + verb: have to ${base}.` });
        }
      }
      return out;
    },
  },
  // — Item 4 (question forms): auxiliary before the subject —
  {
    id: 'question-auxiliary', category: 'word_order',
    find(text) {
      const out = [];
      for (const sentence of sentenceSpans(text)) {
        if (!/\?\s*$/.test(sentence.text)) continue;
        const m = /(^|[,.]\s*|^\s*(?:finally|and|so|also|then|first|next|well|ok|okay|now),?\s+)(what time|what|where|when|why|how often|how long|how much|how many|how|which [a-z]+)\s+(you|we|they|he|she|it)\s+((?:usually|normally|often|always|generally|sometimes|ever)\s+)?([a-z]+)\b/i.exec(sentence.text);
        if (!m) continue;
        const verb = m[5].toLowerCase();
        if (AUXILIARIES.has(verb) || /^(?:can't|don't|doesn't|didn't|won't|not)$/.test(verb)) continue;
        const subject = m[3].toLowerCase();
        let aux = 'do';
        let base = COMMON_VERBS.has(verb) ? verb : null;
        if (THIRD.has(subject)) { aux = 'does'; base = verb.endsWith('s') ? baseFromForm(verb) : null; }
        if (!base && verbForPast(verb)) { aux = 'did'; base = verbForPast(verb).base; }
        if (!base && /ed$/.test(verb)) { const b = baseFromForm(verb); if (b) { aux = 'did'; base = b; } }
        if (!base) continue;
        const start = sentence.start + m.index + m[1].length;
        const end = sentence.start + m.index + m[0].length;
        const joined = aux === 'does' ? joinedVerbs(text, end, { as: 'third', form: (own) => own, owner: base }) : [];
        out.push({ ...oneHit(text, [{ start, end, replacement: `${m[2]} ${aux} ${m[3]} ${m[4] ?? ''}${base}` }, ...joined]),
          explanation: `In a question, put ${aux} before the subject: ${m[2].toLowerCase()} ${aux} ${subject} ${(m[4] ?? '').toLowerCase()}${base}?` });
      }
      return out;
    },
  },
  // — Subject–verb agreement: plural noun + is/has/-s, it don't, there is + plural —
  {
    id: 'plural-subject-verb', category: 'subject_verb',
    find(text) {
      const out = [];
      // Word by word, so "comfortable clothes makes" is seen even after an
      // earlier near-match.
      const tokens = [...text.matchAll(/[A-Za-z']+/g)];
      const map = { is: 'are', was: 'were', has: 'have', "doesn't": "don't", "isn't": "aren't", "wasn't": "weren't" };
      const blockers = /^(?:this|that|it|he|she|which|who|what|one|each|every|a|an|another|either|neither|there|here|where|its|his)$/i;
      for (let i = 0; i + 1 < tokens.length; i += 1) {
        const noun = tokens[i][0];
        const nounLower = noun.toLowerCase();
        if (!isPluralNoun(nounLower)) continue;
        const nounAt = tokens[i].index;
        const between = text.slice(nounAt + noun.length, tokens[i + 1].index);
        if (!/^\s+$/.test(between)) continue;
        const prevGap = i > 0 ? text.slice(tokens[i - 1].index + tokens[i - 1][0].length, nounAt) : '';
        const clauseStart = i === 0 || /[,.;:!?]/.test(prevGap);
        if (/^[A-Z]/.test(noun) && !clauseStart) continue;
        const prev = clauseStart ? '' : tokens[i - 1][0];
        if (prev && blockers.test(prev)) continue;
        if (prev && /'$/.test(prev)) continue;
        // "one of the rules is", "each of the rooms has": the subject is singular.
        const lead = text.slice(Math.max(0, nounAt - 30), nounAt).toLowerCase();
        if (/\b(?:one|each|none|every one|either|neither|any|the number|the rest)\s+of\s+(?:the\s+|my\s+|our\s+|their\s+|your\s+|these\s+|those\s+)?(?:[a-z]+\s+)?$/.test(lead)) continue;
        // "Planning meals does not…", "building more roads does not…": the
        // -ing word is the subject (Task 43 practice-answer audit). An
        // ambiguous "swimming pools is" is left alone too.
        const leadWords = lead.match(/[a-z']+/g) ?? [];
        if (leadWords.slice(-2).some((word) => /[a-z]{2,}ing$/.test(word) && !NOUN_ING.has(word))) continue;
        // "I think travelling to other countries is…": the activity is still the
        // subject when its noun follows a preposition.
        const activity = /(?:^|[.!?,;:]|\b(?:think|believe|feel|that|because|and|but|so))\s*([a-z]{2,}ing)\s+(?:to|in|with|for|about|from|at|on|around)\s+(?:[a-z']+\s+){0,2}$/i.exec(text.slice(Math.max(0, nounAt - 80), nounAt));
        if (activity && !NOUN_ING.has(activity[1].toLowerCase())) continue;
        // The same slip without -ing ("I think travel to other countries is…").
        const bare = /\b(?:think|believe|feel)\s+(?:that\s+)?([a-z]+)\s+(?:[a-z']+\s+){0,4}$/i.exec(text.slice(Math.max(0, nounAt - 80), nounAt));
        if (bare && JOIN_VERBS.has(bare[1].toLowerCase()) && !/^(?:play|help|share|save|move|start|visit|cook)$/i.test(bare[1])) continue;
        // "two hours is enough", "ten euros is a lot": a measure is singular.
        if (/\b(?:\d+|two|three|four|five|six|seven|eight|nine|ten|twenty|thirty|fifty|hundred|several|a few)\s+(?:[a-z]+\s+)?$/.test(lead)) continue;
        // A verb before the noun makes it an object ("I like rules, is…" aside).
        if (prev && (COMMON_VERBS.has(prev.toLowerCase()) || /^(?:of|in|on|at|to|for|with|by|from|about|than|as|like|into)$/i.test(prev))) continue;
        const verb = tokens[i + 1][0].toLowerCase();
        let replacementVerb = map[verb];
        if (!replacementVerb) {
          if (!/s$/.test(verb)) continue;
          const base = baseFromForm(verb);
          if (!base || base === verb || thirdPersonOf(base) !== verb || !COMMON_VERBS.has(base)) continue;
          replacementVerb = base;
        }
        const end = tokens[i + 1].index + tokens[i + 1][0].length;
        const joined = map[verb] ? [] : joinedVerbs(text, end, { as: 'third', form: (own) => own, owner: replacementVerb });
        out.push({ ...oneHit(text, [{ start: nounAt, end, replacement: `${noun} ${replacementVerb}` }, ...joined]),
          explanation: `Use ${listOf([replacementVerb, ...joined.map((item) => item.form)])} with a plural subject (${nounLower}), not ${verb}.` });
      }
      for (const m of text.matchAll(/\b(it|he|she|this|that)\s+(don't)\b/gi)) {
        out.push({ start: m.index, end: m.index + m[0].length, replacement: `${m[1]} doesn't`,
          explanation: `Use doesn't with ${m[1].toLowerCase()}, not don't.` });
      }
      for (const m of text.matchAll(/\b(there)(\s+is|'s)\s+(?:(?:always|usually|often|still|also|sometimes)\s+)?(?:a lot of|lots of|many|so many|plenty of|loads of|several|two|three|four|five)\s+([a-z]+)\b/gi)) {
        if (!isPluralNoun(m[3].toLowerCase()) && m[3].toLowerCase() !== 'people') continue;
        out.push({ start: m.index, end: m.index + m[1].length + m[2].length, replacement: `${m[1]} are`,
          explanation: `Use there are with a plural noun (${m[3].toLowerCase()}).` });
      }
      // "peoples" (not "the peoples of …") → "people".
      for (const m of text.matchAll(/\bpeoples\b(?!')/gi)) {
        // Nations are countable: "Indigenous peoples have …".
        if (/\b(?:indigenous|native|ancient|first|nomadic|tribal|celtic|iberian)\s+$/i.test(text.slice(0, m.index))) continue;
        if (/\bthe\s*$/i.test(text.slice(Math.max(0, m.index - 5), m.index)) && /^\s+of\b/i.test(text.slice(m.index + 7, m.index + 11))) continue;
        out.push({ start: m.index, end: m.index + m[0].length, replacement: matchCase(m[0], 'people'),
          explanation: 'People is already plural: say people, not peoples.' });
      }
      // "If you works", "they likes": I/you/we/they + verb-s.
      for (const m of text.matchAll(/(?<!\b(?:tell|told|give|gave|show|showed|thank|let|make|made|help|helped|see|saw|for|to|with|and)\s)\b(I|you|we|they)\s+(works|lives|likes|goes|has|does|wants|needs|thinks|says|makes|takes|comes|knows|feels|looks|plays|uses|helps|drives|loves|eats|wakes|gets|studies|tries|stays|travels|watches|prefers|enjoys|finds)\b/gi)) {
        const base = baseFromForm(m[2]);
        if (!base) continue;
        const end = m.index + m[0].length, joined = joinedVerbs(text, end, { as: 'third', form: (verb) => verb, owner: base });
        out.push({ ...oneHit(text, [{ start: m.index, end, replacement: `${m[1]} ${base}` }, ...joined]),
          explanation: `Use ${listOf([base, ...joined.map((item) => item.form)])} with ${m[1] === 'I' ? 'I' : m[1].toLowerCase()}, without -s.` });
      }
      return out;
    },
  },
  // — Relative clause agreement: "people who likes" (all plural nouns) —
  {
    id: 'relative-who-agreement', category: 'subject_verb',
    find(text) {
      const out = [];
      for (const m of text.matchAll(/\b(people|students|tourists|visitors|children|friends|families|those|travellers|kids|teenagers|parents|neighbours|flatmates|workers|families|couples)\s+(who|that)\s+([a-z]+s)\b/gi)) {
        const base = baseFromForm(m[3]);
        if (!base || base === m[3].toLowerCase() || thirdPersonOf(base) !== m[3].toLowerCase()) continue;
        const end = m.index + m[0].length, joined = joinedVerbs(text, end, { as: 'third', form: (verb) => verb, owner: base });
        out.push({ ...oneHit(text, [{ start: m.index, end, replacement: `${m[1]} ${m[2]} ${base}` }, ...joined]),
          explanation: `Use ${listOf([base, ...joined.map((item) => item.form)])} after ${m[1].toLowerCase()} ${m[2].toLowerCase()}: the verb agrees with ${m[1].toLowerCase()}.` });
      }
      return out;
    },
  },
  // — Comparatives and superlatives —
  {
    id: 'comparative-superlative-form', category: 'other',
    find(text) {
      const out = [];
      for (const m of text.matchAll(/\b(more)\s+([a-z]+er)\b/gi)) {
        if (!COMPARATIVE_TO_BASE.has(m[2].toLowerCase())) continue;
        out.push({ start: m.index, end: m.index + m[0].length, replacement: m[2],
          explanation: `${m[2].charAt(0).toUpperCase()}${m[2].slice(1).toLowerCase()} is already a comparative: say ${m[2].toLowerCase()}, not more ${m[2].toLowerCase()}.` });
      }
      for (const m of text.matchAll(/\b(the\s+)?most\s+([a-z]+est)\b/gi)) {
        if (!SUPERLATIVE_TO_BASE.has(m[2].toLowerCase())) continue;
        out.push({ start: m.index, end: m.index + m[0].length, replacement: `${m[1] ?? ''}${m[2]}`,
          explanation: `${m[2].charAt(0).toUpperCase()}${m[2].slice(1).toLowerCase()} is already a superlative: say the ${m[2].toLowerCase()}, not the most ${m[2].toLowerCase()}.` });
      }
      for (const m of text.matchAll(/\bmore\s+(quiet|cheap|nice|pretty|easy|happy|big|hot|busy|small|old|safe|warm|cold|clean|close|friendly|young|fast|slow|loud|calm|fresh|tall|wide)\s+than\b/gi)) {
        const er = SHORT_ADJECTIVES[m[1].toLowerCase()][0];
        out.push({ start: m.index, end: m.index + m[0].length, replacement: `${er} than`,
          explanation: `Use ${er} than with a short adjective, not more ${m[1].toLowerCase()} than.` });
      }
      // "the more comfortable choice" with no "than" and no "the more …, the
      // more …": a superlative was meant.
      for (const sentence of sentenceSpans(text)) {
        if (/\bthan\b/i.test(sentence.text) || (sentence.text.match(/\bthe more\b/gi) ?? []).length > 1) continue;
        for (const m of sentence.text.matchAll(/\b(the)\s+more\s+([a-z]+)((?:\s+and\s+[a-z]+)?\s+(?:choice|option|place|way|thing|idea|city|town|area|one|part|solution|activity|destination|plan))\b/gi)) {
          const adjective = m[2].toLowerCase();
          if (adjective === 'good' || adjective === 'bad' || !WORDS.has(adjective) || COMMON_VERBS.has(adjective) && !['clean', 'close', 'quiet'].includes(adjective)) continue;
          const superlative = SHORT_ADJECTIVES[adjective]?.[1];
          out.push({ start: sentence.start + m.index, end: sentence.start + m.index + m[0].length,
            replacement: superlative ? `${m[1]} ${superlative}${m[3]}` : `${m[1]} most ${m[2]}${m[3]}`,
            explanation: superlative ? `Use the ${superlative} to choose one from several.` : `Use the most ${adjective} to choose one from several; the more is for two.` });
        }
      }
      return out;
    },
  },
  // — The passive: "is hold", "was build", "X started in 1882 by …" —
  {
    id: 'passive-participle', category: 'tense',
    find(text) {
      const out = [];
      for (const m of text.matchAll(/\b(is|are|was|were|be|been|being)\s+(hold|build|make|know|give|take|write|find|call|show|keep|tell|choose|bring|buy|teach|send|sell|speak|break|steal|paint|design|found|open|celebrate|create|destroy|organise|organize|use|visit)\b(?!\s+(?:to|for|of)\s+(?:a|an|the|my|our|your|their|his|her|this|that)\b(?!\s*\d))/gi)) {
        const verb = m[2].toLowerCase();
        if (verb === 'found' || verb === 'open') continue; // "is open", "was found" are correct.
        // A passive takes no direct object: "tradition is make human towers"
        // is "is to make", not "is made" (eval 50170237864). Only fire when
        // the verb ends the clause or a preposition/time word follows.
        const next = (text.slice(m.index + m[0].length).match(/^\s*([A-Za-z']+|\d+|[^\sA-Za-z\d])/) ?? [])[1] ?? '';
        if (/^[a-z']+$/i.test(next) && !PASSIVE_FOLLOWERS.has(next.toLowerCase())) continue;
        if (SUBJECT_IS_TO.test(text.slice(Math.max(0, m.index - 40), m.index + m[1].length))) continue;
        const participle = participleOf(verb);
        if (!participle || participle === verb) continue;
        out.push({ start: m.index, end: m.index + m[0].length, replacement: `${m[1]} ${participle}`,
          explanation: `Use the past participle in the passive: ${m[1].toLowerCase()} ${participle}, not ${m[1].toLowerCase()} ${verb}.` });
      }
      for (const m of text.matchAll(/\b((?:[Tt]he\s+)?[A-Z][a-z]+(?:\s+[A-Z][a-z]+)*|[Ii]t|[Tt]his|[Tt]hat)\s+(started|began|built|founded|designed|opened|made|painted|written)(\s+in\s+\d{3,4})?\s+by\b/g)) {
        const verb = m[2].toLowerCase();
        const participle = verb === 'began' ? 'begun' : verb;
        const start = m.index + m[1].length + 1;
        out.push({ start, end: start + m[2].length, replacement: `was ${participle}`,
          explanation: `Someone else did it (by …), so use the passive: was ${participle}.` });
      }
      return out;
    },
  },
  // — "I've make friends" / "I never had live abroad" → have + past participle —
  // Every week: the perfect needs the participle. Irregular verbs that are
  // rarely nouns fire on their own; a regular verb (often also a noun: "I
  // have work tomorrow", "we had live music") only with never/already/just/
  // ever next to have. "'s" and "'d" are never read as has/had.
  {
    id: 'perfect-participle', category: 'tense',
    find(text) {
      const out = [];
      const adverb = '(?:never|already|just|ever|recently|not)';
      const pattern = new RegExp(`\\b(${adverb}\\s+)?(have|has|had|haven't|hasn't|hadn't|[A-Za-z]+'ve)\\s+(${adverb}\\s+)?([a-z]+)\\b`, 'gi');
      for (const m of text.replace(/’/g, "'").matchAll(pattern)) {
        const verb = m[4].toLowerCase();
        const hasAdverb = Boolean(m[1] || m[3]);
        const irregular = PERFECT_IRREGULAR.has(verb);
        if (!irregular && !(hasAdverb && PERFECT_REGULAR.has(verb))) continue;
        // "We have meet at six" may be a failed "have to": without an adverb,
        // a contraction or a perfect signal in the clause is needed.
        if (!hasAdverb && verb !== 'went' && !/'ve$|n't$/i.test(m[2])) {
          const clauseEnd = text.slice(m.index + m[0].length).search(/[.!?;]|,\s*(?:and|but|so|because)\b/);
          const clause = text.slice(m.index, clauseEnd < 0 ? text.length : m.index + m[0].length + clauseEnd);
          if (!PERFECT_SIGNAL.test(clause)) continue;
        }
        const participle = verb === 'went' ? 'gone' : participleOf(verb);
        if (!participle || participle === verb) continue;
        const end = m.index + m[0].length;
        // "never had live" → "had never lived": the adverb goes after have.
        const fronted = m[1] && !m[3] && !/^not$/i.test(m[1].trim()) && !/n't$/i.test(m[2]);
        const start = fronted ? m.index : m.index + (m[1]?.length ?? 0);
        const replacement = fronted
          ? matchCase(m[1], `${m[2].toLowerCase()} ${m[1].trim().toLowerCase()} ${participle}`)
          : `${text.slice(start, end - m[4].length)}${participle}`;
        const joined = joinedVerbs(text, end, { as: 'past', form: participleOf, owner: verb });
        out.push(oneHit(text, [{ start, end, replacement }, ...joined],
          `After ${m[2].toLowerCase().replace(/^[a-z]+'ve$/, 'have')}, use the past participle: ${listOf([participle, ...joined.map((item) => item.form)])}, not ${verb}.`));
      }
      return out;
    },
  },
  // — "My goal is run" / "One tradition is make towers" → "is to + verb" —
  // A plan-type noun + is + a bare verb is the infinitive of purpose. Every week.
  {
    id: 'noun-is-to-verb', category: 'other',
    find(text) {
      const out = [];
      for (const m of text.matchAll(/\b(?:goal|aim|plan|dream|idea|ambition|objective|intention|task|priority|solution|tradition|challenge)\s+(is|was)\s+([a-z]+)\b/gi)) {
        const verb = m[2].toLowerCase();
        if (!COMMON_VERBS.has(verb) || AUXILIARIES.has(verb) || verb === 'to') continue;
        const start = m.index + m[0].length - m[1].length - 1 - m[2].length;
        out.push({ start, end: m.index + m[0].length, replacement: `${m[1]} to ${m[2]}`,
          explanation: `After ${m[0].split(/\s+/)[0].toLowerCase()} ${m[1].toLowerCase()}, use to + verb: ${m[1].toLowerCase()} to ${verb}.` });
      }
      return out;
    },
  },
  // — recommend to + verb → recommend + -ing —
  {
    id: 'recommend-ing', category: 'other',
    find(text) {
      const out = [];
      for (const m of text.matchAll(/\b(recommend|recommends|recommended|suggest|suggests|suggested)\s+to\s+([a-z]+)\b/gi)) {
        const verb = m[2].toLowerCase();
        if (!COMMON_VERBS.has(verb) || AUXILIARIES.has(verb)) continue;
        const end = m.index + m[0].length, joined = joinedVerbs(text, end, { as: 'base', form: ingForm, owner: verb, habit: true });
        out.push(oneHit(text, [{ start: m.index, end, replacement: `${m[1]} ${ingForm(verb)}` }, ...joined],
          `${m[1].charAt(0).toUpperCase()}${m[1].slice(1).toLowerCase()} is followed by -ing: ${m[1].toLowerCase()} ${listOf([ingForm(verb), ...joined.map((item) => item.form)])}.`));
      }
      return out;
    },
  },
  // — Object pronouns: "help she" → "help her" —
  {
    id: 'object-pronoun', category: 'other',
    find(text) {
      const out = [];
      for (const m of text.matchAll(/\b(help|helps|helped|tell|told|ask|asked|call|called|meet|met|visit|visited|thank|thanked|invite|invited|with)\s+(she|he|they|we)(?=\s*[,.!?]|\s+(?:with|a lot|so|because|and|too|again|every|at|in|on)\b)/gi)) {
        const object = OBJECT_PRONOUN[m[2].toLowerCase()];
        out.push({ start: m.index, end: m.index + m[0].length, replacement: `${m[1]} ${object}`,
          explanation: `After ${m[1].toLowerCase()}, use the object form: ${m[1].toLowerCase()} ${object}, not ${m[2].toLowerCase()}.` });
      }
      return out;
    },
  },
  // — Small, frequent slips: every days, in night, until to eight, the our, a half an hour —
  {
    id: 'small-function-slips', category: 'preposition',
    find(text) {
      const out = [];
      const push = (m, replacement, explanation, offset = 0, length = m[0].length) => out.push({ start: m.index + offset, end: m.index + offset + length, replacement, explanation });
      for (const m of text.matchAll(/\b(every)\s+(days|weeks|months|years|mornings|evenings|nights|weekends|times)\b/gi)) {
        const singular = m[2].replace(/s$/i, '');
        push(m, `${m[1]} ${singular}`, `Use every with a singular noun: every ${singular.toLowerCase()}.`);
      }
      for (const m of text.matchAll(/\bin\s+night\b/gi)) push(m, matchCase(m[0], 'at night'), 'Say at night, not in night.');
      for (const m of text.matchAll(/\b(until|till)\s+to\s+(?=\d|one\b|two\b|three\b|four\b|five\b|six\b|seven\b|eight\b|nine\b|ten\b|eleven\b|twelve\b|midnight\b|noon\b)/gi)) {
        push(m, m[1], `Say ${m[1].toLowerCase()} + the time, without to.`, 0, m[0].trimEnd().length);
      }
      for (const m of text.matchAll(/\bthe\s+(my|your|our|their|his|her)\b/gi)) {
        push(m, matchCase(m[0], m[1].toLowerCase()), `Use ${m[1].toLowerCase()} on its own, without the.`);
      }
      for (const m of text.matchAll(/\b(for|in|about|around)\s+a\s+half\s+an\s+hour\b/gi)) {
        push(m, `${m[1]} half an hour`, 'Say half an hour, without a before it.');
      }
      for (const m of text.matchAll(new RegExp(`\\b(all (?:the|my|our|your|their)|${NUMBER_WORDS})\\s+(${Object.keys(COUNTABLE_NOUNS).join('|')})\\b(?!\\s+(?:${Object.keys(COUNTABLE_NOUNS).join('|')}|group|groups|trip|centre|area|card|cards)\\b)`, 'gi'))) {
        if (/^(?:these|those)$/i.test(m[1]) && /\b(?:of|one)\s*$/i.test(text.slice(Math.max(0, m.index - 4), m.index))) continue;
        // "a ten minute walk", "a two week holiday": a compound adjective is singular.
        if (/\b(?:a|an|the|my|our|their|your|his|her|this|that)\s+$/i.test(text.slice(Math.max(0, m.index - 6), m.index))) continue;
        if (/^\s+[a-z]+/i.test(text.slice(m.index + m[0].length)) && !/^\s+(?:in|on|at|to|for|with|and|or|but|who|that|from|of|are|were|have|had|will|can|could|should|would|must|do|did|live|work|come|go|said|say|think|like|love|want|need)\b/i.test(text.slice(m.index + m[0].length))) continue;
        const plural = COUNTABLE_NOUNS[m[2].toLowerCase()];
        push(m, `${m[1]} ${plural}`, `Use the plural after ${m[1].toLowerCase()}: ${m[1].toLowerCase()} ${plural}.`);
      }
      return out;
    },
  },
  // — Task 44 · 21: "the cleaning rota are" → "is". Only singular nouns that
  // can never be a group of people; "my family were" is correct British
  // English and is never touched.
  {
    id: 'singular-thing-agreement', category: 'subject_verb',
    find(text) {
      const out = [];
      const pattern = /\b(the|a|our|my|your|their|this|that|his|her)\s+((?:[a-z]+\s+){0,2})(rota|list|plan|schedule|budget|idea)\s+(are|were|have|aren't|weren't|haven't)\b/gi;
      for (const m of text.matchAll(pattern)) {
        // "the rooms on the list are", "the plan and the budget are", "the
        // people in our plan have": another noun may be the subject.
        const lead = clauseOf(text, m.index).text.slice(0, Math.max(0, m.index - clauseOf(text, m.index).start));
        if (!/^[\s,]*(?:(?:and|but|so|because|also|now|then|yes|no|well|sometimes|usually|at the moment|I think|we think|unfortunately)[\s,]+)*$/i.test(lead)) continue;
        if (/^\s*(?:and|or)\b/i.test(lead) && /\b(?:the|a|our|my|your|their|this|that|his|her)\s+[a-z]+\s*$/i.test(text.slice(Math.max(0, m.index - 30), m.index).trimEnd())) continue;
        if (/\b(?:and|or|of|in|on|for|with|people)\b/i.test(m[2])) continue;
        const verb = m[4].toLowerCase();
        const singular = { are: 'is', were: 'was', have: 'has', "aren't": "isn't", "weren't": "wasn't", "haven't": "hasn't" }[verb];
        const start = m.index + m[0].length - m[4].length - 1 - m[3].length;
        out.push({ start, end: m.index + m[0].length, replacement: `${m[3]} ${singular}`,
          explanation: `One ${m[3].toLowerCase()} is singular, so use ${singular}, not ${verb}.` });
      }
      return out;
    },
  },
  // ---------------------------------------------------------------------------
  // Task 44: written errors. `channel: 'writing'` rules are only proposed for a
  // written text (punctuation and paragraphs give them their context); an
  // exact pair is still rule-backed wherever it comes from.
  // ---------------------------------------------------------------------------
  // — "Since then, I made" → "I've made": the time runs up to now —
  {
    id: 'since-then-perfect', category: 'tense', channel: 'writing', intentRepair: true,
    find(text) {
      const out = [];
      // "Ever since I changed jobs" is a time clause and correct: "ever since"
      // counts only as an adverb, which needs its comma. Both must open the
      // clause ("I have been happier since then, I …" is another sentence).
      for (const m of text.matchAll(/(?<=(?:^|[.!?;,\n]|\b(?:and|but|so))\s*)\b(?:(?:ever )?since then,?|ever since,)\s+(I|you|we|they|he|she|it)\s+((?:never|always|already|also|really)\s+)?([a-z]+)\b/gi)) {
        const word = m[3].toLowerCase();
        // A finished count, time or later event can make the past right:
        // "Since then, I went back twice" with "but I have not returned since" (doubtful, left alone).
        const rest = sentenceOf(text, m.index + m[0].length - 1);
        if (FINISHED_IN_SENTENCE.test(text.slice(m.index + m[0].length, rest.end))) continue;
        if (AUXILIARIES.has(word) && word !== 'was' && word !== 'were' && word !== 'had') continue;
        if (/^(?:couldn't|didn't|can't|don't|used)$/.test(word)) continue;
        const known = verbForPast(word);
        const base = word === 'was' || word === 'were' ? 'be' : word === 'had' ? 'have'
          : known ? known.base : /ed$/.test(word) ? baseFromForm(word) : null;
        if (!base) continue;
        // "since then I had never been": already a perfect.
        const next = /^\s+([a-z]+)/i.exec(text.slice(m.index + m[0].length))?.[1]?.toLowerCase() ?? '';
        if (word === 'had' && (/^(?:never|already|always|just|been|[a-z]+ed)$/.test(next) || verbForParticiple(next))) continue;
        const participle = base === 'be' ? 'been' : participleOf(base);
        const have = THIRD.has(m[1].toLowerCase()) ? `${m[1]} has` : `${m[1]}'ve`;
        const start = m.index + m[0].search(new RegExp(`\\b${m[1]}\\s+(?:${m[2] ?? ''})${m[3]}\\b$`, 'i'));
        const end = m.index + m[0].length, joined = joinedVerbs(text, end, { as: 'past', form: participleOf, owner: base });
        out.push(oneHit(text, [{ start, end, replacement: `${have} ${m[2] ?? ''}${participle}` }, ...joined],
          `Since then means from that time until now, so use the present perfect: ${m[1] === 'I' ? 'I' : m[1].toLowerCase()}${THIRD.has(m[1].toLowerCase()) ? ' has' : "'ve"} ${listOf([participle, ...joined.map((item) => item.form)])}.`));
      }
      return out;
    },
  },
  // — A step in a past story told in the present: "Eventually, I find a flat" —
  {
    id: 'past-story-step', category: 'tense', channel: 'writing', intentRepair: true,
    find(text) {
      const out = [];
      const sentences = sentenceSpans(text);
      const pastEvidence = (value) => PAST_FRAME_MARKER.test(value) || /\b(?:was|were|did|didn't|had|went|used to|couldn't)\b/i.test(value)
        || [...value.matchAll(/\b(?:I|we|they|he|she|it)\s+(?:[a-z]+ly\s+)?([a-z]+)\b/gi)].some(([, verb]) => {
          const known = verbForPast(verb.toLowerCase());
          return Boolean(known && known.base !== verb.toLowerCase()) || (/ed$/.test(verb) && Boolean(baseFromForm(verb)));
        });
      sentences.forEach((sentence, index) => {
        const m = /^\s*(before that|at first|at the beginning|when I arrived|when we arrived|that day|the next day|the next morning|a few (?:days|weeks|months) later|after that|eventually|in the end|one day|suddenly|later),?\s+(I|we|they|he|she)\s+([a-z]+)\b/i.exec(sentence.text);
        if (!m || /\?\s*$/.test(sentence.text)) return;
        const rest = sentence.text;
        const after = sentence.text.slice(m.index + m[0].length);
        // "Finally, I have a job I like" and "Then I start on Monday" are true
        // now or soon, so "finally" and "then" prove nothing. "Before that" and
        // "when I arrived" can only be the past. The others need one finished
        // event: "Eventually, I find a good language exchange".
        const surelyPast = /^(?:before that|when)/i.test(m[1]);
        if (!surelyPast && !(STORY_EVENT.test(m[3]) && /^\s+(?:a|an)\s/i.test(after))) return;
        if (/\b(?:every|each|here|whenever|soon|so far|on [a-z]+days?|this (?:week|month|year|morning|afternoon|evening|spring|summer|autumn|winter|[a-z]+day)|in (?:january|february|march|april|may|june|july|august|september|october|november|december))\b/i.test(rest) || /\bwhen\b/i.test(after)) return;
        if (NOW_MARKER.test(rest) || ROUTINE_MARKER.test(rest) || /\b(?:if|when I (?:get|go|have|finish)|will|'ll|going to|tomorrow|next (?:week|month|year))\b/i.test(rest)) return;
        const verb = m[3].toLowerCase();
        const third = THIRD.has(m[2].toLowerCase());
        const base = third ? (baseFromForm(verb) !== verb ? baseFromForm(verb) : null) : COMMON_VERBS.has(verb) ? verb : null;
        if (!base || AUXILIARIES.has(base) && !/^(?:have|do)$/.test(base) || BASE_IS_PARTICIPLE.has(base) && pastOf(base) === base) return;
        if (/^(?:need|want|hope|think|plan|suggest|recommend|believe|agree|prefer|expect|know|mean|like|love|can)$/.test(base)) return;
        if (base === 'have' && (/^\s+to\b/i.test(after) || !/^\s+(?:a|an|the|to|some|no|many|two|three)\b/i.test(after))) return;
        if (base === 'get' && /^\s+(?:used|on)\b/i.test(after)) return;
        // The two sentences before it must be told in the past, and none of
        // them in the present: "Then I go to work" inside a routine is right.
        const story = sentences.slice(Math.max(0, index - 2), index).map((entry) => entry.text);
        if (!story.length || !pastEvidence(story.join(' '))) return;
        if (story.some((value) => ROUTINE_MARKER.test(value) && !/\bused to\b/i.test(value) && !pastEvidence(value))) return;
        if (/\b(?:I|we)\s+(?:will|'ll|am going to|are going to)\b/i.test(story.at(-1))) return;
        const past = pastOf(base);
        if (!past || past === verb) return;
        const start = sentence.start + m.index + m[0].length - m[3].length - m[2].length - 1;
        const end = sentence.start + m.index + m[0].length, joined = joinedPastVerbs(text, end, sentence.end, m[2], { owner: base, repeated: false });
        out.push({ contextual: !surelyPast, ...oneHit(text, [{ start, end, replacement: `${m[2]} ${past}` }, ...joined],
          `This step in your story is finished, so use the past simple: ${m[2] === 'I' ? 'I' : m[2].toLowerCase()} ${listOf([past, ...joined.map((item) => item.past)])}.`) });
      });
      return out;
    },
  },
  // — "the biggest challenge I face was" → "I faced" —
  {
    id: 'past-relative-main', category: 'tense', channel: 'writing', intentRepair: true,
    find(text) {
      const out = [];
      for (const m of text.matchAll(/\b(?:challenge|challenges|problem|problems|difficulty|difficulties|mistake|thing|surprise|obstacle|decision)\s+(?:that\s+|which\s+)?((I|we|they)\s+([a-z]+))\s+(?:was|were)\b(?!\s+(?:built|made|written|created|founded|designed)\b)/gi)) {
        const verb = m[3].toLowerCase();
        if (!COMMON_VERBS.has(verb) && verb !== 'face' || AUXILIARIES.has(verb)) continue;
        const past = pastOf(verb);
        if (!past || past === verb) continue;
        // "The problem I have was caused by …", "The challenge we face was the
        // topic of the talk": the main verb is past, the relative clause is not.
        if (/^(?:have|know|like|love|want|need|see|think|mean|remember|prefer|live|feel)$/.test(verb)) continue;
        const after = text.slice(m.index + m[0].length, sentenceOf(text, m.index).end);
        const next = /^\s+(?:(?:not|also|first|already|recently|[a-z]+ly)\s+)?([a-z]+)/i.exec(after)?.[1]?.toLowerCase() ?? '';
        if (/ed$/.test(next) || verbForParticiple(next) || /^\s+already\b/i.test(after) || /\b(?:topic|subject|theme|focus)\b/i.test(after)) continue;
        const start = m.index + m[0].indexOf(m[1]);
        out.push({ contextual: true, start, end: start + m[1].length, replacement: `${m[2]} ${past}`,
          explanation: `The main verb is in the past (was), so use the past here too: ${m[2] === 'I' ? 'I' : m[2].toLowerCase()} ${past}.` });
      }
      return out;
    },
  },
  // — "she telled us" → "told"; "I have choosed" → "chosen" —
  {
    id: 'irregular-past-form', category: 'tense', channel: 'writing',
    find(text) {
      const out = [];
      for (const m of text.matchAll(/\b[a-z]+ed\b/gi)) {
        const verb = irregularVerbForOverRegularPast(m[0]);
        if (!verb) continue;
        const perfect = /\b(?:have|has|had|having|be|been|being|is|are|was|were|'ve|'s|'d|haven't|hasn't|hadn't|isn't|aren't|wasn't|weren't)\s+(?:(?:not|never|just|already|also|always|often|[a-z]+ly)\s+)?$/i.test(text.slice(0, m.index));
        const form = (perfect ? acceptedParticipleForms(verb) : pastForms(verb))[0];
        if (!form) continue;
        out.push({ start: m.index, end: m.index + m[0].length, replacement: matchCase(m[0], form),
          explanation: `${verb.base[0].toUpperCase()}${verb.base.slice(1)} is irregular: ${perfect ? `after have or be, use ${form}` : `the past simple is ${form}`}.` });
      }
      return out;
    },
  },
  // — "everyday" (adjective) for "every day" (how often) —
  {
    id: 'every-day-adverb', category: 'other', channel: 'writing',
    find(text) {
      const out = [];
      for (const m of text.matchAll(/(?<!\b(?:my|our|your|their|his|her|the|an|in|of|for|an ordinary|this|these|some|more|most)\s)\beveryday\b(?=\s*(?:[.,;:!?)]|$)|\s+(?:and|but|because|so|or|with|at|in|to|for|when|while|after|before|from|on|by|I|we|he|she|they|it)\b)/gi)) {
        // "simple, everyday and cheap clothes": the adjective, in a list.
        if (/^\s+(?:and|or|but)\s+[a-z]+\s+[a-z]+/i.test(text.slice(m.index + m[0].length)) && /,\s*$|\b(?:very|is|are)\s+$/i.test(text.slice(0, m.index))) continue;
        out.push({ start: m.index, end: m.index + m[0].length, replacement: matchCase(m[0], 'every day'),
          explanation: 'Write every day as two words to say how often; everyday is an adjective.' });
      }
      return out;
    },
  },
  // — Task 50: "explained me the results" → "explained the results to me" —
  {
    id: 'explain-to-someone', category: 'word_order',
    find(text) {
      const out = [];
      // The thing explained: a short noun phrase that ends where its words end.
      const end = "(?=\\s*(?:[.,!?;:\\n]|$)|\\s+(?:yesterday|today|again|last|this|in|on|at|for|with|before|after|when|because|but|so|very|twice|[a-z]+ly|and\\s+(?:i|you|he|she|it|we|they))\\b)";
      const stop = "(?!(?:yesterday|today|again|last|in|on|at|for|with|before|after|when|because|but|so|very|and|or|to|of|that|which|who|i|you|he|she|it|we|they)\\b)";
      const thing = `(?:it|everything|(?:the|a|an|my|your|his|her|its|our|their|this|these|those|all the)(?:\\s+${stop}[a-z'-]+){1,3}?(?:\\s+of\\s+(?:the|my|your|his|her|our|their)\\s+${stop}[a-z'-]+)?)`;
      for (const m of text.matchAll(new RegExp(`\\b(explain(?:s|ed|ing)?)\\s+(me|you|him|her|us|them)\\s+(?:(how|what|why|when|where)\\b|(${thing})${end})`, 'gi'))) {
        const [, verb, person, question, object] = m;
        out.push({ start: m.index, end: m.index + m[0].length, replacement: question ? `${verb} to ${person} ${question}` : `${verb} ${object} to ${person}`,
          explanation: `Say explain something to someone: ${question ? `explain to ${person.toLowerCase()} ${question.toLowerCase()}` : `explain ${object} to ${person.toLowerCase()}`}.` });
      }
      return out;
    },
  },
  // — Double negative: "didn't understand nothing" → "anything" —
  {
    id: 'double-negative', category: 'other', channel: 'writing',
    find(text) {
      const out = [];
      const any = { nothing: 'anything', nobody: 'anybody', 'no one': 'anyone', nowhere: 'anywhere', never: 'ever' };
      for (const m of text.matchAll(/\b((?:didn't|don't|doesn't|can't|couldn't|won't|wouldn't|haven't|hasn't|hadn't|isn't|wasn't|weren't|aren't|did not|do not|does not|cannot|could not)\s+(?:(?:really|even|ever)\s+)?([a-z]+)(?:\s+(?:to|about|with|to\s+[a-z]+))?)\s+(nothing|nobody|no one|nowhere)\b/gi)) {
        const negative = m[3].toLowerCase();
        out.push({ start: m.index, end: m.index + m[0].length, replacement: `${m[1]} ${any[negative]}`,
          explanation: `Use only one negative: after ${m[1].split(/\s+/)[0].toLowerCase()}, say ${any[negative]}, not ${negative}.` });
      }
      return out;
    },
  },
  // — look forward to + -ing (get used to has its own rule) —
  {
    id: 'preposition-to-ing', category: 'tense', channel: 'writing',
    find(text) {
      const out = [];
      const noun = /^(?:work|travel|change|study|help|run|walk|rest|sleep|drink|love|hope|plan|report|return|play|show|answer|call|visit|stay|move|order|design|dance|cook|look|sound|taste|drive|ride|swim|surf|climb|talk|chat)$/;
      const object = /^\s+(?:a|an|the|my|your|our|their|his|her|its|this|that|these|those|it|them|you|him|us|me|in|at|on|with|up|early|late|here|there|alone|home|abroad|more|new|from|back|to|every|so|as)\b/i;
      const push = (m, verbWord, explain) => {
        const verb = verbWord.toLowerCase();
        if (!COMMON_VERBS.has(verb) && verb !== 'wake' || AUXILIARIES.has(verb) && !/^(?:be|have|do)$/.test(verb)) return;
        if (noun.test(verb) && !object.test(text.slice(m.index + m[0].length))) return;
        const ing = ingForm(verb);
        const start = m.index + m[0].length - verbWord.length - 3;
        const end = m.index + m[0].length, joined = joinedVerbs(text, end, { as: 'base', form: ingForm, owner: verb, habit: true });
        out.push(oneHit(text, [{ start: m.index, end, replacement: text.slice(m.index, start) + `to ${ing}` }, ...joined], explain(listOf([ing, ...joined.map((item) => item.form)]))));
      };
      for (const m of text.matchAll(/\blook(?:s|ed|ing)?\s+(forward)\s+to\s+([a-z]+)\b/gi)) {
        push(m, m[2], (ing) => `After look forward to, use the -ing form: look forward to ${ing}.`);
      }
      return out;
    },
  },
  // — imagine / avoid / finish … + -ing —
  {
    id: 'verb-plus-ing', category: 'tense', channel: 'writing',
    find(text) {
      const out = [];
      for (const m of text.matchAll(/\b(imagine|avoid|avoids|avoided|finish|finished|mind|miss|practise|practised|consider|considered|considering|enjoy|enjoyed|enjoys)\s+([a-z]+)\b/gi)) {
        const verb = m[2].toLowerCase();
        if (!COMMON_VERBS.has(verb) && verb !== 'wake' || AUXILIARIES.has(verb) && !/^(?:be|have|do)$/.test(verb)) continue;
        // The words after it must show a verb ("miss live music", "enjoy work" are right).
        const next = text.slice(m.index + m[0].length);
        const asVerb = verb === 'live' ? /^\s+(?:in|here|there|anywhere|somewhere|with|without|alone|at|near|on|abroad|together)\b/i
          : /^\s+(?:a|an|the|my|your|our|their|his|her|this|that|these|those|it|them|him|us|me|in|at|to|with|up|early|late|here|there|alone|home|abroad|together|new|people|friends|english|about)\b/i;
        if (!asVerb.test(next)) continue;
        if (/^(?:travel|work|study|help|change|love|hope|rest|sleep|drink|design|dance|talk|show|plan|report|order|play|sound|taste|look|answer|call|visit|walk|run)$/.test(verb) && /^\s+(?:in|at|with|to|here|there|about|together)\b/i.test(next)) continue;
        const end = m.index + m[0].length, joined = joinedVerbs(text, end, { as: 'base', form: ingForm, owner: verb, habit: true });
        out.push(oneHit(text, [{ start: m.index, end, replacement: `${m[1]} ${ingForm(verb)}` }, ...joined],
          `After ${m[1].toLowerCase()}, use the -ing form: ${m[1].toLowerCase()} ${listOf([ingForm(verb), ...joined.map((item) => item.form)])}.`));
      }
      // "I like help people": a person after help shows that it is a verb.
      for (const m of text.matchAll(/(?<!\b(?:would|to|'d|you)\s)\b(like|likes|love|loves|enjoy|enjoys|hate|hates)\s+(help)(?=\s+(?:people|others|other|my|the|them|him|her|children|patients|customers|old|sick|someone|everyone|animals)\b)/gi)) {
        out.push({ start: m.index, end: m.index + m[0].length, replacement: `${m[1]} helping`,
          explanation: `After ${m[1].toLowerCase()}, use the -ing form: ${m[1].toLowerCase()} helping.` });
      }
      return out;
    },
  },
  // — intend to / want to / in order to + base verb (every week) —
  {
    id: 'to-base-verb', category: 'tense', channel: 'writing',
    find(text) {
      const out = [];
      for (const m of text.matchAll(/\b(in order|intend|intends|intended|want|wants|wanted|need|needs|needed|hope|hopes|hoped|decide|decided|plan|plans|planned|would like|'d like|agreed|offered|refused|managed|promised|learned|learnt|able|ready|going)\s+to\s+([a-z]+ing)\b/gi)) {
        const base = baseFromIng(m[2]);
        if (!base || NOUN_ING.has(m[2].toLowerCase()) || /^(?:swimming|shopping|skiing|training|parking|building|meeting)$/i.test(m[2]) && !/^\s+(?:a|an|the|my|your|our|their|for)\b/i.test(text.slice(m.index + m[0].length))) continue;
        const end = m.index + m[0].length, joined = joinedIngVerbs(text, end, base, (verb) => verb);
        out.push(oneHit(text, [{ start: m.index, end, replacement: `${m[1]} to ${base}` }, ...joined],
          `After ${m[1].toLowerCase()} to, use the base verb: ${m[1].toLowerCase()} to ${listOf([base, ...joined.map((item) => item.form)])}.`));
      }
      return out;
    },
  },
  // — "I am start a course" → "I am starting"; "I am agree" → "I agree" —
  {
    id: 'be-plus-base-verb', category: 'tense', channel: 'writing',
    find(text) {
      const out = [];
      for (const m of text.matchAll(/\b(I|you|we|they|he|she)(\s+(?:am|are|is|was|were)|'m|'re)\s+(also\s+|now\s+|currently\s+|still\s+|not\s+)?([a-z]+)\b/gi)) {
        const verb = m[4].toLowerCase();
        if (verb === 'agree' || verb === 'disagree') {
          const third = /^(?:he|she)$/i.test(m[1]);
          const past = /was|were/i.test(m[2]);
          if (m[3]) continue;
          out.push({ start: m.index, end: m.index + m[0].length, replacement: `${m[1]} ${past ? `${verb}d` : third ? `${verb}s` : verb}`,
            explanation: `${verb === 'agree' ? 'Agree' : 'Disagree'} is a verb, so do not use be before it.` });
          continue;
        }
        if (!COMMON_VERBS.has(verb) || AUXILIARIES.has(verb)) continue;
        // Words that are also a correct adjective, noun or participle after be.
        if (/^(?:open|close|clean|live|set|put|read|cut|hurt|let|cost|lost|run|come|become|quit|free|clear|present|own|welcome|content|kind|mean|like|love|hope|need|want|know|believe|understand|prefer|home|back|down|left|married|born|used|supposed|worth|tidy|dry|warm|cool|slow|correct|complete|separate|tired|over|off|out)$/.test(verb)) continue;
        const participle = participleOf(verb);
        if (participle === verb || verbForParticiple(verb)) continue;
        const ing = ingForm(verb);
        const end = m.index + m[0].length, joined = joinedVerbs(text, end, { as: 'base', form: ingForm, owner: verb, habit: true });
        out.push({ ...oneHit(text, [{ start: m.index, end, replacement: `${m[1]}${m[2]} ${m[3] ?? ''}${ing}` }, ...joined]),
          explanation: `After ${m[2].trim().toLowerCase().replace("'m", 'am').replace("'re", 'are')}, use the -ing form: ${m[1] === 'I' ? 'I' : m[1].toLowerCase()}${m[2].toLowerCase()} ${listOf([ing, ...joined.map((item) => item.form)])}.` });
      }
      for (const m of text.matchAll(/\b(have|has|had|[a-z]+'ve)\s+been\s+([a-z]+)\b/gi)) {
        const verb = m[2].toLowerCase();
        if (!COMMON_VERBS.has(verb) || AUXILIARIES.has(verb) || participleOf(verb) === verb || verbForParticiple(verb)) continue;
        if (/^(?:open|close|clean|live|like|kind|clear|free|own|present|welcome|content|tidy|warm|cool|slow|dry|correct|complete|separate|hard|back|home|tired)$/.test(verb)) continue;
        const start = m.index + m[0].length - m[2].length - 5;
        out.push({ start, end: m.index + m[0].length, replacement: `been ${ingForm(verb)}`,
          explanation: `Use have been + -ing for something that started before and continues: been ${ingForm(verb)}.` });
      }
      return out;
    },
  },
  // — "When I will finish" → "When I finish" —
  {
    id: 'time-clause-present', category: 'tense', channel: 'writing',
    find(text) {
      const out = [];
      for (const m of text.matchAll(/\b(when|as soon as|after|before|until|if|once)\s+(I|you|we|they|he|she|it)(\s+will|'ll)\s+([a-z]+)\b/gi)) {
        const sentence = sentenceOf(text, m.index);
        const lead = text.slice(sentence.start, m.index);
        // "I don't know when I will…" is an indirect question and correct.
        if (/\b(?:know|sure|wonder|wondering|ask|asked|see|tell|told|say|said|decide|decided|idea|question|remember|find out|check|depends? on)\b[^,]*$/i.test(lead)) continue;
        const starts = /^[\s"'“(]*(?:(?:and|but|so|also|then|first|finally|in the future)[\s,]+)*$/i.test(lead);
        const future = /\b(?:will|'ll|going to|can|must|should)\b/i.test(lead);
        if (!starts && !future) continue;
        const verb = m[4].toLowerCase();
        // The word after will must be a verb: "After you'll we need" is not one.
        if (!COMMON_VERBS.has(verb) && !participleFor(verb) && !/^(?:be|have|do|wake|receive|graduate|retire|complete|recover|improve)$/.test(verb)) continue;
        const third = THIRD.has(m[2].toLowerCase());
        const present = verb === 'be' ? (m[2] === 'I' ? 'am' : third ? 'is' : 'are') : third ? thirdPersonOf(verb) : verb;
        const start = m.index + m[1].length + 1;
        // "When I will arrive and will see you, I will call": the clause ends at the comma.
        const end = m.index + m[0].length, again = starts ? /^([^.!?,;:]{0,40}?\band\s+)will\s+([a-z]+)\b(?=[^.!?;:]*,)/i.exec(text.slice(end)) : null;
        const second = again && COMMON_VERBS.has(again[2].toLowerCase()) && !OTHER_OWNER.test(again[1]) && again[2].toLowerCase() !== 'be'
          ? [{ start: end + again[1].length, end: end + again[0].length, replacement: third ? thirdPersonOf(again[2].toLowerCase()) : again[2] }] : [];
        out.push({ ...oneHit(text, [{ start, end, replacement: `${m[2]} ${present}` }, ...second]),
          explanation: `After ${m[1].toLowerCase()}, use the present simple for the future: ${m[1].toLowerCase()} ${m[2] === 'I' ? 'I' : m[2].toLowerCase()} ${present}.` });
      }
      return out;
    },
  },
  // — "Last year I have stopped" → "I stopped" (a finished time is named) —
  {
    id: 'finished-time-perfect', category: 'tense', channel: 'writing',
    find(text) {
      const out = [];
      const time = "(?:yesterday|last (?:night|week|weekend|month|year|summer|winter|spring|autumn|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|(?:a|an|one|two|three|four|five|six|ten|\\d+|a few|some|many) (?:days?|weeks?|months?|years?) ago|in (?:19|20)\\d\\d)";
      // The time opens the sentence: "Last year I have …", "In 2019, we have …".
      for (const m of text.matchAll(new RegExp(`(?<=^|[.!?]\\s|\\n)(${time},?\\s+)(I|we|you|they|he|she|it)(?:\\s+(?:have|has)|'ve)\\s+([a-z]+)\\b`, 'gi'))) {
        const participle = m[3].toLowerCase();
        const verb = verbForParticiple(participle);
        const past = verb ? pastForms(verb)[0] : /[a-z]{2}ed$/.test(participle) ? participle : null;
        if (!past || participle === 'been' || participle === 'got') continue;
        const start = m.index + m[1].length;
        const end = m.index + m[0].length, joined = joinedVerbs(text, end, { as: 'participle', form: pastOf, owner: verb?.base });
        out.push(oneHit(text, [{ start, end, replacement: `${m[2]} ${past}` }, ...joined],
          `${m[1].trim().replace(/,$/, '')} is a finished time, so use the past simple: ${m[2] === 'I' ? 'I' : m[2].toLowerCase()} ${listOf([past, ...joined.map((item) => item.form)])}.`));
      }
      return out;
    },
  },
  // — "If we would think …, we would avoid" → "If we thought" —
  {
    id: 'if-clause-would', category: 'tense', channel: 'writing',
    find(text) {
      const out = [];
      for (const m of text.matchAll(/\bif\s+(I|you|we|they|he|she|it|people)(\s+would|'d)\s+([a-z]+)\b/gi)) {
        const verb = m[3].toLowerCase();
        if (/^(?:like|love|prefer|mind|have|better|rather|be|been)$/.test(verb) || !COMMON_VERBS.has(verb) && !participleFor(verb)) continue;
        const sentence = sentenceOf(text, m.index);
        // Only the second conditional: the other half has would, could or might.
        const other = text.slice(sentence.start, m.index) + ' ' + text.slice(m.index + m[0].length, sentence.end);
        if (!/\b(?:would|wouldn't|could|might)\b|'d\b/i.test(other) || /\?\s*$/.test(sentence.text)) continue;
        if (/\b(?:know|wonder|wondered|ask|asked|sure|see)\s*$/i.test(text.slice(sentence.start, m.index))) continue;
        // A polite request is correct: "I would be grateful if you would send …".
        if (/^you$/i.test(m[1]) && /\b(?:grateful|appreciate|glad|pleased|delighted|obliged|helpful|kind|nice|great|good|lovely|wonderful|happy)\b/i.test(text.slice(sentence.start, m.index))) continue;
        const past = pastOf(verb);
        const start = m.index + m[0].indexOf(m[1], 2);
        // "If we would think before we download something": the time clause
        // follows the same past, so both verbs change in one edit or neither.
        const linked = /^((?:\s+[a-z']+){0,6}?\s+(?:before|after|when|while|until|as soon as)\s+(?:I|you|we|they|he|she|it|people)\s+)([a-z]+)\b/i.exec(text.slice(m.index + m[0].length, sentence.end));
        const second = linked?.[2].toLowerCase();
        const known = second ? verbForPast(second) : null;
        // Any plain verb after the subject ("download" is not on the short
        // list), but not one that is already past, a modal or an adverb.
        const secondBase = !second || AUXILIARIES.has(second) || !WORDS.has(second) && !WORDS.has(baseFromForm(second) ?? '') || /ed$|ly$/.test(second) || (known && known.base !== second)
          || /^(?:cannot|never|always|also|just|even|still|ever|often|usually|sometimes|first|both|all|really|used|ought|not)$/.test(second) ? null
          : THIRD.has(linked[1].trim().split(/\s+/).at(-1).toLowerCase()) ? baseFromForm(second) : second;
        if (secondBase && pastOf(secondBase) !== second) {
          const pastTwo = pastOf(secondBase);
          out.push({ start, end: m.index + m[0].length + linked[0].length, replacement: `${m[1]} ${past}${linked[1]}${pastTwo}`,
            explanation: `After if, use the past simple for an imagined situation, not would. The verb after it follows: ${past}, ${pastTwo}.` });
          continue;
        }
        out.push({ start, end: m.index + m[0].length, replacement: `${m[1]} ${past}`,
          explanation: `After if, use the past simple for an imagined situation, not would: if ${m[1] === 'I' ? 'I' : m[1].toLowerCase()} ${past}.` });
      }
      return out;
    },
  },
  // — "three of them comes" → "three of them come" —
  {
    id: 'some-of-them-verb', category: 'subject_verb', channel: 'writing',
    find(text) {
      const out = [];
      for (const m of text.matchAll(/\b((?:two|three|four|five|six|some|many|most|all|both|several|a few|few) of (?:them|us|you))\s+([a-z]+s)\b/gi)) {
        const verb = m[2].toLowerCase();
        const base = verb === 'is' ? 'are' : verb === 'was' ? 'were' : verb === 'has' ? 'have' : baseFromForm(verb);
        if (!base || base === verb || !['are', 'were', 'have'].includes(base) && thirdPersonOf(base) !== verb) continue;
        const end = m.index + m[0].length, joined = joinedVerbs(text, end, { as: 'third', form: (own) => own, owner: base });
        out.push(oneHit(text, [{ start: m.index, end, replacement: `${m[1]} ${base}` }, ...joined],
          `${m[1][0].toUpperCase()}${m[1].slice(1).toLowerCase()} is plural, so use ${listOf([base, ...joined.map((item) => item.form)])}, not ${verb}.`));
      }
      return out;
    },
  },
  // — "the people there is", "people is", "people was" —
  {
    id: 'people-plural-verb', category: 'subject_verb', channel: 'writing',
    find(text) {
      const out = [];
      for (const m of text.matchAll(/\b(people)(\s+(?:there|here|in\s+(?:my|this|the|our)\s+[a-z]+|from\s+[A-Z][a-z]+))?\s+(is|was|has|doesn't|isn't|wasn't)\b/gi)) {
        const lead = text.slice(Math.max(0, m.index - 40), m.index).toLowerCase();
        if (/\b(?:one|each|none|either|neither|number|group|lot of|kind|type|city|town|country|crowd|majority)\s+of\s+(?:the\s+|these\s+|those\s+|my\s+|[a-z]+\s+)*$/.test(lead) && !/\ba lot of\s+$/.test(lead)) continue;
        if (/\b(?:with|for|to|by|about|from|helping|meeting|seeing|teaching|making|having|of)\s+(?:the\s+|other\s+|new\s+|some\s+|many\s+|more\s+)*$/.test(lead) && !/\ba lot of\s+$/.test(lead)) continue;
        const verb = m[3].toLowerCase();
        const plural = { is: 'are', was: 'were', has: 'have', "doesn't": "don't", "isn't": "aren't", "wasn't": "weren't" }[verb];
        out.push({ start: m.index, end: m.index + m[0].length, replacement: `${m[1]}${m[2] ?? ''} ${plural}`,
          explanation: `People is plural, so use ${plural}, not ${verb}.` });
      }
      return out;
    },
  },
  // ---------------------------------------------------------------------------
  // Task 48a: spoken errors in every week. `channel: 'speaking'` keeps writing
  // exactly as it was. A transcript may have no punctuation, so each rule looks
  // at the words on both sides and does nothing when they allow correct English.
  // ---------------------------------------------------------------------------
  // — 1: "I go always to the market" → "I always go" —
  {
    id: 'adverb-before-verb', category: 'word_order', channel: 'speaking',
    find(text) {
      const out = [];
      for (const m of text.matchAll(/\b(I|you|we|they|he|she|it)\s+([a-z]+)\s+(always|never|usually)\b/gi)) {
        const verb = m[2].toLowerCase(), adverb = m[3].toLowerCase();
        const after = text.slice(m.index + m[0].length);
        const having = /^(?:have|has|had)$/.test(verb);
        if (having ? !HAVE_THING.test(after) : AUXILIARIES.has(verb)) continue;
        const base = baseFromForm(verb);
        if (!base || verb === 'used' || /ing$/.test(verb)) continue;
        const next = /^\s+([a-z']+)(?:\s+([a-z']+))?/i.exec(after);
        if (!next || !AFTER_MOVED_ADVERB.test(after)) continue;
        if (OPINION_VERBS.has(base) && !/^(?:about|of|the)$/i.test(next[1])) continue;
        if (/^to$/i.test(next[1])) {
          // "I try always to help", "he left never to return" are correct.
          const place = !next[2] || DETERMINER.test(next[2]) || /^(?:work|school|bed|class|church|university)$/i.test(next[2]) || !COMMON_VERBS.has(next[2].toLowerCase());
          if (ADVERB_TO_VERBS.has(base) || !place && !(adverb === 'always' && /^(?:go|come)$/.test(base))) continue;
        }
        const starter = clauseStarter(text.slice(0, m.index));
        // "When I travel usually my mum calls": the adverb may open the next clause.
        const linked = /^(?:to|at|in|on|with|for|from|about|by)$/i.test(next[1]);
        if (starter === 'sub' && (adverb === 'usually' || !linked)) continue;
        // "On Saturdays I go always to …" (no comma), but "the food I eat always …" stays.
        if (!starter && !(linked && /\b(?:(?:mon|tues|wednes|thurs|fri|satur|sun)days?|weekends?|mornings?|evenings?|afternoons?|summer|winter|work|day|week|today|friends?|that|time)\s+$/i.test(text.slice(0, m.index)))) continue;
        out.push({ ...(adverb === 'usually' || !starter ? { contextual: true } : {}), start: m.index, end: m.index + m[0].length, replacement: `${m[1]} ${m[3]} ${m[2]}`,
          explanation: `Put ${adverb} before the main verb: ${m[1] === 'I' ? 'I' : m[1].toLowerCase()} ${adverb} ${verb}.` });
      }
      return out;
    },
  },
  // — 2: "before the Monday" → "before Monday". "the Monday" can point back to
  // one special Monday, so the verifier always decides. —
  {
    id: 'weekday-without-the', category: 'article', channel: 'speaking',
    find(text) {
      const out = [];
      for (const m of text.matchAll(new RegExp(`\\b(before|until|till|by)\\s+the\\s+(${WEEKDAY})\\b(?=\\s*(?:[.,;:!?]|$)|\\s+(?:and|but|because|so|or|if|please)\\b)`, 'gi'))) {
        if ((text.match(new RegExp(`\\bthe\\s+${WEEKDAY}\\b`, 'gi')) ?? []).length > 1) continue;
        out.push({ contextual: true, start: m.index, end: m.index + m[0].length, replacement: `${m[1]} ${m[2]}`,
          explanation: `Days of the week have no article here: ${m[1].toLowerCase()} ${m[2]}.` });
      }
      return out;
    },
  },
  // — 3: "an advice" → "some advice"; "cook a food" → "cook food" —
  {
    id: 'uncountable-with-a', category: 'countable_uncountable', channel: 'speaking',
    find(text) {
      const out = [];
      for (const m of text.matchAll(new RegExp(`\\b(an?)\\s+((?:${THING_ADJECTIVES}\\s+)?)(${UNCOUNTABLE_THINGS})\\b(?!-)${PHRASE_END}`, 'gi'))) {
        const before = text.slice(0, m.index), after = text.slice(m.index + m[0].length);
        if (JOINED_NOUN.test(after) || /\b(?:what|such|half|quite|vitamin|hepatitis)\s+$/i.test(before)) continue;
        const clause = clauseOf(text, m.index);
        const negative = /(?:n't|\bnot|\bnever|\bwithout)\b[^,.!?]*$/i.test(text.slice(Math.max(clause.start, m.index - 30), m.index));
        // "A homework is…" speaks about homework in general: no article at all.
        if (/(?:^|[.!?])\s*$/.test(before) && /^\s+(?:is|was|can|could|will|would)\b/i.test(after)) {
          const noun = `${m[2]}${m[3]}`;
          out.push({ start: m.index, end: m.index + m[0].length, replacement: matchCase(m[1], noun),
            explanation: `${m[3].charAt(0).toUpperCase()}${m[3].slice(1).toLowerCase()} has no plural and no a or an: say ${noun.toLowerCase()}.` });
          continue;
        }
        const some = negative ? 'any' : 'some';
        out.push({ start: m.index, end: m.index + m[0].length, replacement: `${matchCase(m[1], some)} ${m[2]}${m[3]}`,
          explanation: `${m[3].charAt(0).toUpperCase()}${m[3].slice(1).toLowerCase()} has no plural and no a or an: say ${some} ${m[2].toLowerCase()}${m[3].toLowerCase()}.` });
      }
      for (const m of text.matchAll(/\b(cook|cooks|cooked|cooking|make|makes|made|making|prepare|prepares|prepared|preparing)\s+a\s+(food)\b(?!-)(?=\s*(?:[.,;:!?]|$)|\s+(?:and|but|so|because|for|together|every|when|at|on|before|after)\b)/gi)) {
        const after = text.slice(m.index + m[0].length);
        if (/^\s+(?:and|or)\s+(?:drink|wine|music|shopping)\b/i.test(after) || JOINED_NOUN.test(after) && !COMMON_VERBS.has(/^\s+\w+\s+([a-z]+)/i.exec(after)?.[1]?.toLowerCase())) continue;
        out.push({ contextual: true, start: m.index, end: m.index + m[0].length, replacement: `${m[1]} ${m[2]}`,
          explanation: `Food in general has no a: ${m[1].toLowerCase()} food.` });
      }
      return out;
    },
  },
  // — 4: "If I would have known" → "If I had known" —
  {
    id: 'if-would-have', category: 'tense', channel: 'speaking',
    find(text) {
      const out = [];
      for (const m of text.matchAll(/\bif\s+(I|you|we|they|he|she|it|people)\s+(would|wouldn't|would\s+not)\s+have\s+((?:never|ever|also|only|already|really|just)\s+)?([a-z]+)\b/gi)) {
        const word = m[4].toLowerCase();
        if (!verbForParticiple(word) && !(/[a-z]{2}ed$/.test(word) && baseFromForm(word))) continue;
        const sentence = sentenceOf(text, m.index);
        const lead = text.slice(sentence.start, m.index);
        // "I don't know if I would have gone" is an indirect question and correct.
        if (/\b(?:know|knew|wonder|wonders|wondered|wondering|ask|asks|asked|asking|sure|doubt|doubted|tell|told|question|remember|idea|see|decide|certain|unsure|say|clear|care|matter|imagine|think about|thinking about|as)\b[^,;]*$/i.test(lead)) continue;
        const half = `${lead} | ${text.slice(m.index + m[0].length, sentence.end)}`;
        const imagined = /\b(?:would|wouldn't|could|couldn't|might)\b|'d\b/i;
        const opens = /^\s*$|(?:[,;]|\b(?:and|but|so|because|think|even|well|yes|no|maybe))\s*$/i.test(lead);
        if (!opens && !imagined.test(lead)) continue;
        const had = /^would$/i.test(m[2]) ? 'had' : "hadn't";
        const start = m.index + /^if\s+/i.exec(m[0])[0].length;
        out.push({ ...(imagined.test(half) ? {} : { contextual: true }), start, end: m.index + m[0].length, replacement: `${m[1]} ${had} ${m[3] ?? ''}${m[4]}`,
          explanation: `After if, use the past perfect for an imagined past: if ${m[1] === 'I' ? 'I' : m[1].toLowerCase()} ${had} ${word}.` });
      }
      return out;
    },
  },
  // — 5: "more easy" → "easier", also without than —
  {
    id: 'more-short-adjective', category: 'other', channel: 'speaking',
    find(text) {
      const out = [];
      const end = "(?=\\s*(?:[.,;:!?]|$)|\\s+(?:than|and|or|but|so|because|if|when|now|for|to|in|on|at|with|here|there|today|every|by|as|this|these|that|i|you|we|they|he|she|it)\\b(?!-))";
      for (const m of text.matchAll(new RegExp(`\\b(a\\s+)?more\\s+(${Object.keys(MORE_TO_ER).join('|')})\\b(?!-)(?:${end}|(\\s+(?:way|place|option|choice|flat|hotel|job|one|life|city|car|route|solution|price)\\b))`, 'gi'))) {
        const adjective = m[2].toLowerCase(), er = MORE_TO_ER[adjective];
        const before = text.slice(0, m.index), after = text.slice(m.index + m[0].length);
        // "a more safe place" is one safer place; "more safe places" is a number.
        const noun = Boolean(m[3]);
        if (noun !== Boolean(m[1])) continue;
        if (!noun) {
          if (/\b(?:the|any|some|no|two|three|one|many|few|once|there\s+(?:is|are|was|were))\s+$/i.test(before)) continue;
          const linked = LINKING_BEFORE.test(before);
          if (MORE_NEEDS_VERB.has(adjective) && !linked) continue;
          // "We need more cheap and healthy food", "more happy than sad".
          if (/^\s+(?:and|or)\b/i.test(after) && !linked) continue;
          if (/^\s+than\s+(?:[a-z]+\s*(?:[.,!?]|$))/i.test(after) && Object.hasOwn(SHORT_ADJECTIVES, /^\s+than\s+([a-z]+)/i.exec(after)[1].toLowerCase())) continue;
        }
        const article = m[1] ? matchCase(m[1], /^[aeiou]/.test(er) ? 'an ' : 'a ') : '';
        out.push({ start: m.index, end: m.index + m[0].length, replacement: `${article}${er}${m[3] ?? ''}`,
          explanation: `The comparative of ${adjective} is ${er}, without more.` });
      }
      return out;
    },
  },
  // — 6: "two suitcase" → "two suitcases"; "try new thing" → "new things" —
  {
    id: 'singular-after-number', category: 'countable_uncountable', channel: 'speaking',
    find(text) {
      const out = [];
      for (const m of text.matchAll(new RegExp(`\\b(two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|several|many)\\s+(${Object.keys(SPOKEN_COUNTABLES).join('|')})\\b(?!-)${PHRASE_END}`, 'gi'))) {
        const before = text.slice(0, m.index), after = text.slice(m.index + m[0].length);
        // "a two day trip", "at two", "room two", "one of the two".
        if (/\b(?:a|an|at|until|till|by|past|number|room|week|unit|chapter|part|page|day|platform|level|task|question|exercise|line|bus|gate)\s+$/i.test(before) || JOINED_NOUN.test(after)) continue;
        const plural = SPOKEN_COUNTABLES[m[2].toLowerCase()];
        out.push({ start: m.index, end: m.index + m[0].length, replacement: `${m[1]} ${plural}`,
          explanation: `After ${m[1].toLowerCase()}, use the plural ${plural}.` });
      }
      for (const m of text.matchAll(new RegExp(`\\b(try|tries|tried|trying|learn|learns|learned|learnt|learning|do|does|did|doing|see|saw|seeing|buy|bought|buying|discover|discovered|discovering|explore|exploring|explored|visit|visited|visiting|experience|experiencing)\\s+((?:many\\s+|some\\s+)?(?:new|different|other|interesting|nice|fun|beautiful))\\s+(thing|place)\\b(?!-)${PHRASE_END}`, 'gi'))) {
        if (JOINED_NOUN.test(text.slice(m.index + m[0].length))) continue;
        const plural = `${m[3]}s`;
        // "visit new place" may be one new place, so the verifier decides.
        out.push({ ...(/^place$/i.test(m[3]) ? { contextual: true } : {}), start: m.index + m[1].length + 1, end: m.index + m[0].length, replacement: `${m[2]} ${plural}`,
          explanation: `Without a, use the plural: ${m[2].toLowerCase()} ${plural.toLowerCase()}.` });
      }
      return out;
    },
  },
  // — 7: "tell you where is the supermarket" → "where the supermarket is" —
  {
    id: 'indirect-question-order', category: 'word_order', channel: 'speaking',
    find(text) {
      const out = [];
      const lead = "\\b(?:tell|show|ask|asked|told|showed|explain|know|knows|knew|remember|remembers|wonder|wondering|sure|understand|check|forgot|forget|find\\s+out|no\\s+idea)(?:\\s+(?:to\\s+)?(?:me|you|him|her|us|them|people|someone|exactly))?\\s+";
      for (const m of text.matchAll(new RegExp(`(${lead})(where|when|what\\s+time|how\\s+much|how\\s+far|how\\s+old|how\\s+long)\\s+(is|are|was|were|do|does|did)\\s+`, 'gi'))) {
        // A capital starts a new sentence ("I don't know Where is …").
        if (/^[A-Z]/.test(m[2])) continue;
        const before = text.slice(0, m.index);
        // "You know where is the bus?" may be a filler and then a question.
        if (/^know\s/i.test(m[1]) && /\byou\s+$/i.test(before) && !/\b(?:do|don't|did|didn't|if|that|as|can|could|must|should|will)\s+you\s+$/i.test(before)) continue;
        const from = m.index + m[0].length;
        const aux = m[3].toLowerCase();
        const start = m.index + m[1].length;
        if (/^do/.test(aux) || aux === 'did') {
          const s = /^((?:(?:the|my|your|his|her|our|their|this)\s+)(?:[a-z]+\s+){0,2}?[a-z]+|I|you|we|they|he|she|it)\s+([a-z]+)(?=\s*(?:[.,;:!?]|$)|\s+(?:and|but|because|so|or|please|on|in|at|today|tomorrow|from|to)\b)/i.exec(text.slice(from));
          if (!s) continue;
          const base = s[2].toLowerCase();
          if (!COMMON_VERBS.has(base) && !participleFor(base) || base === 'be') continue;
          if (s[1].split(/\s+/).slice(1).some((word) => NOT_IN_SUBJECT.test(word))) continue;
          const verb = aux === 'did' ? pastOf(base) : aux === 'does' ? thirdPersonOf(base) : base;
          out.push({ start, end: from + s[0].length, replacement: `${m[2]} ${s[1]} ${verb}`,
            explanation: `In an indirect question, put the subject before the verb: ${m[2].toLowerCase()} ${s[1]} ${verb}.` });
          continue;
        }
        const subject = subjectAfter(text, from, /^(?:when|what)/i.test(m[2]));
        if (!subject) continue;
        const { tokens, participleAt } = subject;
        const upTo = participleAt < 0 ? tokens.at(-1).end : tokens[participleAt - 1].end;
        const tail = text.slice(upTo, tokens.at(-1).end);
        const noun = text.slice(from, upTo);
        out.push({ start, end: tokens.at(-1).end, replacement: `${m[2]} ${noun} ${m[3]}${tail}`,
          explanation: `In an indirect question, put the subject before ${aux}: ${m[2].toLowerCase()} ${noun} ${aux}.` });
      }
      return out;
    },
  },
  // — 8: "go to the club for meet people" → "to meet people" —
  {
    id: 'purpose-to-verb', category: 'other', channel: 'speaking',
    find(text) {
      const out = [];
      for (const m of text.matchAll(/\bfor\s+([a-z]+)\b(?!-)/g)) {
        const verb = m[1], after = text.slice(m.index + m[0].length);
        const pure = PURPOSE_VERBS.has(verb) && !PURPOSE_NOUN_VERBS.has(verb);
        if (!pure && !(PURPOSE_NOUN_VERBS.has(verb) && VERB_OBJECT.test(after))) continue;
        // "for work in the office", "for help with my homework": still nouns.
        if (/^(?:work|help|study|travel|walk|change|start|call|drink|play|stay|visit|open|watch)$/.test(verb) && /^\s+(?:in|with|abroad|here|there|music)\b/i.test(after)) continue;
        if (verb === 'live' && !/^\s+(?:in|with|abroad|here|there)\b/i.test(after)) continue;
        if (FOR_IS_RIGHT.test(text.slice(0, m.index))) continue;
        out.push({ start: m.index, end: m.index + m[0].length, replacement: `to ${verb}`,
          explanation: `Use to + verb to say why: to ${verb}, not for ${verb}.` });
      }
      return out;
    },
  },
  // — 9: "I think join a club is a good idea" → "joining a club is" —
  {
    id: 'verb-subject-ing', category: 'other', channel: 'speaking',
    find(text) {
      const out = [];
      const object = "(?:the|a|an|my|your|our|their|his|her|to|in|with|new|healthy|good|more|some|friends|people|english|spanish|languages|time|money|food|vegetables|fruit|sports?|exercise|books|clothes|abroad)";
      for (const m of text.matchAll(new RegExp(`\\b(think|believe|feel)\\s+(that\\s+)?([a-z]+)\\s+(${object}\\b(?:\\s+[a-z'-]+){0,5}?)\\s+(?:is|isn't|was|can\\s+be|could\\s+be|will\\s+be|would\\s+be|helps|makes)\\b`, 'gi'))) {
        const verb = m[3].toLowerCase(), words = m[4].toLowerCase().split(/\s+/);
        if (!JOIN_VERBS.has(verb) || !/\b(?:I|we|you|they|people)\s+(?:(?:also|really|don't|do)\s+)?$/i.test(text.slice(0, m.index))) continue;
        // "I think help with money is important", "travel in summer is", "study time is": nouns.
        if (/^(?:help|travel|study|play|work|start|visit|share|move|cook|live|save)$/.test(verb) && !/^(?:the|a|an|my|your|our|their|his|her)$/.test(words[0]) && !(verb === 'live' && words[0] === 'in') && !(verb === 'study' && /^(?:abroad|english|spanish|languages)$/.test(words[0])) && !(verb === 'travel' && words[0] === 'to')) continue;
        if (words.slice(1).some((word) => /^(?:i|he|she|we|they|it|you|who|that|which|because|if|when|but|so|are|do|does|did|will|can)$/.test(word))) continue;
        const start = m.index;
        const length = m[1].length + 1 + (m[2]?.length ?? 0) + m[3].length;
        out.push({ start, end: start + length, replacement: `${m[1]} ${m[2] ?? ''}${ingForm(verb)}`,
          explanation: `An activity as the subject needs the -ing form: ${ingForm(verb)} ${m[4].toLowerCase()} is.` });
      }
      return out;
    },
  },
  // — Item 6: plan-phrase near-misses, generated from the week's plan lines —
  {
    id: 'plan-dont-have-to-but', category: 'connector',
    gate: (ctx) => /don't have to[^,]*,\s*but/i.test(ctx.planText),
    find(text) {
      const out = [];
      for (const sentence of sentenceSpans(text)) {
        if (!/\b(?:don't|doesn't)\s+have\s+(?:to\s+)?[a-z]+/i.test(sentence.text)) continue;
        for (const m of sentence.text.matchAll(/,?\s+\b(or)\s+(you|we|they)\s+(can|could)\b/gi)) {
          const at = sentence.start + m.index + m[0].indexOf(m[1]);
          out.push({ start: at, end: at + m[0].length - m[0].indexOf(m[1]), replacement: `but ${m[2]} ${m[3]}`,
            explanation: 'Use but after don\'t have to to give the other choice: You don\'t have to…, but you can….' });
        }
      }
      return out;
    },
  },
  {
    id: 'plan-second-conditional', category: 'tense',
    find(text) {
      const out = [];
      for (const sentence of sentenceSpans(text)) {
        for (const m of sentence.text.matchAll(/\b(if)\s+(I|we|you|they|he|she|it)\s+(have|has|am|is|are|can|live|know|want|win|get)\b([^.!?]{0,70}?)\b(I|we|you|they|he|she|it)(?:'d|\s+would)\b/gi)) {
          if (/,\s*(?:I|we|you|they|he|she|it)\s+will\b|'ll\b/i.test(m[4])) continue;
          const verb = m[3].toLowerCase();
          const past = { have: 'had', has: 'had', am: 'was', is: 'was', are: 'were', can: 'could', live: 'lived', know: 'knew', want: 'wanted', win: 'won', get: 'got' }[verb];
          const start = sentence.start + m.index;
          out.push({ start, end: start + m[1].length + 1 + m[2].length + 1 + m[3].length, replacement: `${m[1]} ${m[2]} ${past}`,
            explanation: `With I'd/would in the other half, use the past after if: if ${m[2] === 'I' ? 'I' : m[2].toLowerCase()} ${past}.` });
        }
      }
      return out;
    },
  },
  {
    id: 'plan-choose-two-and', category: 'connector',
    find(text) {
      const out = [];
      for (const m of text.matchAll(/\b(go with|choose|pick|agree on)\s+([a-z][a-z ]{1,40}?)\s+(or)\s+([a-z][a-z ]{1,40}?)\s+as\s+our\s+(?:top\s+)?two\b/gi)) {
        const orAt = m.index + m[0].indexOf(` ${m[3]} `, m[1].length + m[2].length) + 1;
        const lastWord = /([a-z]+)$/i.exec(m[2])[1];
        const firstWord = /^([a-z]+)/i.exec(m[4])[1];
        const at = orAt - lastWord.length - 1;
        out.push({ start: at, end: orAt + 3 + firstWord.length, replacement: `${lastWord} and ${firstWord}`,
          explanation: 'You are choosing both, so join them with and: X and Y as our top two.' });
      }
      return out;
    },
  },
  // — Week 5: guesses and reported statements, from Week 5 on —
  ...WEEK5_RULES,
];

// ---------------------------------------------------------------------------
// Running the rules
// ---------------------------------------------------------------------------

function contextFor(options = {}) {
  const structures = Array.isArray(options.structures) ? options.structures : [];
  const planLines = Array.isArray(options.planLines) ? options.planLines : [];
  return {
    weekNumber: options.weekNumber ?? null,
    question: options.question ?? '',
    structureText: structures.join(' ').toLowerCase().replace(/[’]/g, "'"),
    planText: planLines.join(' ').toLowerCase().replace(/[’]/g, "'"),
    channel: options.channel ?? 'speaking',
  };
}

function occurrences(haystack, needle) {
  const h = haystack.toLowerCase();
  const n = needle.toLowerCase();
  let count = 0;
  for (let at = h.indexOf(n); at >= 0; at = h.indexOf(n, at + 1)) {
    const left = at === 0 || /[^\p{L}\p{N}']/u.test(h[at - 1]);
    const right = at + n.length >= h.length || /[^\p{L}\p{N}']/u.test(h[at + n.length]);
    if (left && right) count += 1;
  }
  return count;
}

/** Grow [start, end) word by word until the span is unique in the text. */
function uniqueSpan(text, start, end) {
  let s = start;
  let e = end;
  for (let step = 0; step < 8 && occurrences(text, text.slice(s, e)) > 1; step += 1) {
    const left = text.slice(0, s).match(/(\S+\s+)$/);
    const right = text.slice(e).match(/^(\s+[^\s.!?,]+)/);
    if (step % 2 === 0 && right) e += right[1].length;
    else if (left && !/[.!?,;]\s+$/.test(left[0])) s -= left[1].length;
    else if (right) e += right[1].length;
    else return null;
  }
  return occurrences(text, text.slice(s, e)) === 1 ? [s, e] : null;
}

function rawFindings(text, ctx, { gated = true } = {}) {
  const source = String(text ?? '');
  const out = [];
  for (const rule of LEARNER_ERROR_RULES) {
    if (gated && rule.gate && !rule.gate(ctx)) continue;
    // Always, like a channel: an earlier week never gets a later week's rule.
    if (rule.fromWeek && !(Number(ctx.weekNumber) >= rule.fromWeek)) continue;
    // Always: a writing-only rule must not authorise a speaking edit either.
    if (rule.channel && rule.channel !== ctx.channel) continue;
    for (const hit of rule.find(source, ctx)) {
      if (!hit || hit.end <= hit.start) continue;
      const original = source.slice(hit.start, hit.end);
      if (ruleKey(original) === ruleKey(hit.replacement)) continue;
      const whole = { rule, ...hit, original };
      out.push(whole);
      for (const part of hit.parts ?? []) out.push({ rule, ...part, explanation: hit.explanation, original: source.slice(part.start, part.end), partOf: whole });
    }
  }
  return out;
}

const touches = (a, b) => a.start < b.end && b.start < a.end;
/** True when one of `others` (source ranges) stands between the changes of a
 * repair and touches none of them: the repair then goes on as separate edits,
 * so that correction is not lost. */
export function separatedByOthers(range, parts, others) {
  return others.some((other) => touches(other, range) && !parts.some((part) => touches(other, part)));
}

/**
 * Deterministic corrections for a learner text, as correction items
 * (`original`, `corrected_sentence`, `explanation`, `error_category`). Each
 * `original` is a unique span of the text, widened by a word or two when the
 * core span repeats.
 *
 * @param {string} text
 * @param {{ weekNumber?: number|null, structures?: string[], planLines?: string[], question?: string, channel?: 'speaking'|'writing' }} [options]
 */
export function learnerErrorRepairs(text, options = {}) {
  const source = String(text ?? '');
  if (!source.trim()) return [];
  const ctx = contextFor(options);
  const items = [];
  const taken = [];
  const placed = (hit) => {
    const span = uniqueSpan(source, hit.start, hit.end);
    if (!span) return null;
    const [s, e] = span;
    return { original: source.slice(s, e), corrected_sentence: source.slice(s, hit.start) + matchCase(hit.original, hit.replacement) + source.slice(hit.end, e) };
  };
  const findings = rawFindings(source, ctx);
  const apart = new Set(findings.filter((hit) => hit.parts && separatedByOthers(hit, hit.parts, findings.filter((other) => other !== hit && other.partOf !== hit))));
  const chosen = findings.filter((hit) => (hit.partOf ? apart.has(hit.partOf) : !apart.has(hit)));
  for (const hit of chosen.sort((a, b) => a.start - b.start || (b.end - b.start) - (a.end - a.start))) {
    // One repair per stretch of text: an earlier, longer hit wins.
    if (taken.some(([s, e]) => hit.start < e && s < hit.end)) continue;
    const pair = placed(hit);
    if (!pair) continue;
    taken.push([hit.start, hit.end]);
    const explanation = hit.explanation ?? hit.rule.explanation;
    const parts = (hit.parts ?? []).map((part) => placed({ ...part, original: source.slice(part.start, part.end) }));
    items.push({
      ...pair,
      explanation,
      error_category: hit.rule.category,
      severity: 'moderate',
      rule_id: hit.rule.id,
      ...(hit.intentRepair ?? hit.rule.intentRepair ? { intent_repair: true } : {}),
      // The text suggests the error but cannot prove it: the verifier decides.
      ...(hit.contextual ? { contextual: true } : {}),
      // Changes in two places, as separate edits (see `withPartsApart`).
      ...(parts.length && parts.every(Boolean) ? { parts } : {}),
    });
  }
  return items;
}

/**
 * The same repairs, but a two-place repair becomes separate edits when one of
 * the other edits (`original`, in this text) stands between its changes.
 *
 * @param {any[]} items
 * @param {string} text
 * @param {Array<{ original: string }>} others
 */
export function withPartsApart(items, text, others) {
  const source = String(text ?? '').toLowerCase();
  const range = ({ original }) => { const start = source.indexOf(String(original ?? '').toLowerCase()); return { start, end: start + String(original ?? '').length }; };
  const ranges = others.map(range).filter((item) => item.start >= 0 && item.end > item.start);
  return items.flatMap((item) => {
    if (!item.parts) return [item];
    const { parts, ...whole } = item;
    return separatedByOthers(range(item), parts.map(range), ranges) ? parts.map((part) => ({ ...whole, ...part, repair_part: true })) : [item];
  });
}

/**
 * The authored rule behind an exact (original → corrected) pair in this
 * learner text, or null. Gates are ignored (a rule-backed repair stays
 * rule-backed in any week, but its channel is not, and a rule with `fromWeek`
 * needs `weekNumber`); the pair must equal the rule's own repair, either
 * on its core span or on the unique widened span.
 */
export function learnerErrorRuleFor(original, corrected, learnerText = '', options = {}) {
  const source = String(learnerText || original || '');
  const ctx = { ...contextFor(options), ungated: true };
  const wantOriginal = ruleKey(original);
  const wantCorrected = ruleKey(corrected);
  if (!wantOriginal || wantOriginal === wantCorrected) return null;
  // Item 30: a rule never adds a capital letter inside a sentence ("I love
  // Living"); only the first letter of the span may differ in case.
  const capitals = (value) => (String(value).slice(1).match(/\b[A-Z][a-z]/g) ?? []).length;
  if (capitals(corrected) > capitals(original)) return null;
  // Punctuation and case count too: a rule-backed pair adds no "!" and no
  // capital (only the first letter of the span may differ in case).
  const strict = (value) => {
    const text = String(value ?? '').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
    return text.charAt(0).toLowerCase() + text.slice(1);
  };
  for (const hit of rawFindings(source, ctx, { gated: false })) {
    const core = strict(hit.original) === strict(original) && strict(hit.replacement) === strict(corrected);
    let widened = false;
    if (!core) {
      const at = source.toLowerCase().indexOf(String(original).toLowerCase());
      if (at >= 0 && at <= hit.start && at + String(original).length >= hit.end) {
        const rebuilt = source.slice(at, hit.start) + hit.replacement + source.slice(hit.end, at + String(original).length);
        widened = strict(rebuilt) === strict(corrected);
      }
    }
    if (core || widened) {
      return { id: hit.rule.id, category: hit.rule.category, explanation: hit.explanation ?? hit.rule.explanation, intentRepair: Boolean(hit.intentRepair ?? hit.rule.intentRepair), contextual: Boolean(hit.contextual),
        // Only one of the changes of a two-place repair: half a fix.
        ...(hit.partOf ? { partial: true } : {}),
        // From Week 5: the text itself proves the mistake.
        ...(hit.certain ? { certain: true } : {}) };
    }
  }
  return null;
}
