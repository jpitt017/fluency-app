/**
 * What the word rules can prove about a typed sentence.
 *
 * Comparing words with one model answer cannot show that a different sentence
 * is wrong: another word, an extra word or another word order may be good
 * English. So these helpers answer two narrow questions only, and say "no"
 * whenever they are not sure. The caller then leaves the answer to the AI.
 *
 *   onlyTimePhraseMoved  Is this the same sentence with its time phrase moved?
 *   provenMistake        Is the card's own mistake, or a verb form that is
 *                        wrong in every sentence, still in the answer?
 *
 * keepTimePosition uses the first answer to show a correction with the
 * learner's own time phrase left where they put it.
 *
 * Nothing here depends on a week number, so it covers all 32 weeks.
 */
import { answersEquivalent, tokenizeForMarking, tokensEquivalent } from '../b1b2/contractions.mjs';
import {
  irregularVerbForOverRegularPast,
  participleFor,
  PAST_PARTICIPLES,
  pastForms,
  verbForParticiple,
  verbForPast,
} from './past-participles.mjs';

const words = (text) => new Set(text.trim().split(/\s+/));

const DAY = '(?:mon|tues|wednes|thurs|fri|satur|sun)day';
const MONTH = '(?:january|february|march|april|may|june|july|august|september|october|november|december)';
const SEASON = '(?:spring|summer|autumn|winter)';
const PART = '(?:morning|afternoon|evening|night)';
const COUNT = '(?:\\d+|an?|one|two|three|four|five|six|seven|eight|nine|ten|twelve|twenty|a few|a couple of|many)';
const TIME = [
  `yesterday(?: ${PART})?`,
  'today',
  'tonight',
  `tomorrow(?: ${PART})?`,
  `(?:last|next|this) (?:week|weekend|month|year|term|christmas|easter|${PART}|${MONTH}|${SEASON}|${DAY}(?: ${PART})?)`,
  `every (?:day|week|weekend|month|year|${PART}|${SEASON}|${DAY})`,
  `on ${DAY}s?(?: ${PART})?`,
  `on (?:the )?\\d{1,2}(?:st|nd|rd|th)?(?: of)? ${MONTH}(?: \\d{4})?`,
  `in ${MONTH}(?: \\d{4})?`,
  `in (?:the )?(?:\\d{4}|\\d{4}s|${SEASON})`,
  'in the (?:morning|afternoon|evening)',
  "at (?:night|midnight|midday|christmas|easter|(?:the )?weekends?|\\d{1,2}(?:\\.\\d{2})?(?:[ap]m| o'clock)?)",
  `${COUNT} (?:minute|hour|day|week|month|year)s? ago`,
  'a long time ago',
].join('|');
const TIME_AT_START = new RegExp(`^(${TIME}) (?:, )?(.+)$`);
const TIME_AT_END = new RegExp(`^(.+?) (?:, )?(${TIME})$`);
const FINISHED_TIME = new RegExp(`^(?:yesterday.*|last .+|.+ ago|in (?:19|20)\\d{2})$`);
/** Time phrases with no preposition can also be an object: "I'll never forget last summer". */
const BARE_TIME = /^(?:yesterday|today|tonight|tomorrow|last|next|this|every)\b/;

const SUBJECT_PRONOUNS = words('i he she we they');
const DETERMINERS = words('the a an my your his her our their this that these those its');
const SUBJECT_STARTS = new Set([...SUBJECT_PRONOUNS, ...DETERMINERS, 'you', 'it', 'there']);
const BE = words("am is are was were be been being 's");
const HAVE = words("have has had 'd");
const DO = words('do does did');
const MODALS = words('will would can could shall should may might must');
const ADVERBS = words('not already never just ever still always often usually also really finally');
const PREPOSITIONS = words('since until till for from by before after of about during in at on than to like as with around between towards through over within');

/** A second clause, a comparison or a focus word: moving a phrase may change the meaning. */
const NOT_ONE_PLAIN_CLAUSE = words(`and but or so because if when while whenever before after since until
  till unless although though that which who whom whose where why how what whatever than as only even just too also
  either neither nor first same most best worst least every`);
/** The time may belong to what was said, thought or planned, not to this verb. */
const THINK_OR_SAY = words(`say says said tell tells told think thinks thought know knows knew known believe believes
  believed hope hopes hoped remember remembers remembered forget forgets forgot forgotten promise promises promised
  agree agrees agreed decide decides decided plan plans planned want wants wanted expect expects expected hear hears
  heard mean means meant ask asks asked dream dreams dreamt wish wishes wished like likes liked love loves loved hate
  hates hated enjoy enjoys enjoyed prefer prefers preferred discuss discussed describe described mention mentioned
  explain explained report reported announce announced suggest suggested imagine imagined understand understood need
  needs needed regret regretted`);
const BEFORE_SAFE_TO = words(`go goes went gone going been come comes came move moves moved moving travel travelled
  travelling drive drove driven driving fly flew flown flying walk walked walking run ran cycled have has had talk
  talked speak spoke spoken listen listened write wrote written send sent give gave given used able back 'd`);
const NOT_ING_VERBS = words(`morning evening building thing something anything nothing everything meeting wedding ring
  king spring string wing ceiling feeling painting clothing during`);
const NOT_ED_VERBS = words('need bed red hundred speed indeed seed feed shed');
const CAN_END_BEFORE_TIME = words(`went came left arrived died slept worked happened started finished rained snowed
  moved returned phoned called rested here there home`);

/** Past forms that cannot follow "did". "Didn't saw/found/fell/felt" can use another real verb. */
const NOT_AFTER_DID = new Set(PAST_PARTICIPLES.flatMap((entry) => pastForms(entry)
  .filter((form) => form !== entry.base && !['saw', 'found', 'fell', 'felt'].includes(form))));

function tokensOf(text) {
  return tokenizeForMarking(String(text ?? ''), { preserveCommas: true });
}

function isContentVerb(tokens, index) {
  const token = tokens[index];
  if (index > 0 && DETERMINERS.has(tokens[index - 1])) return false;
  if (participleFor(token) || verbForPast(token) || verbForParticiple(token)) return true;
  return token.length > 3 && /ed$/.test(token) && !NOT_ED_VERBS.has(token);
}

const isVerb = (tokens, index) => BE.has(tokens[index]) || HAVE.has(tokens[index]) || DO.has(tokens[index])
  || isContentVerb(tokens, index);

/** One subject, one verb group, and nothing that could take the time phrase with it. */
function isPlainClause(tokens, phrase, isName = () => false) {
  if (tokens.length < 2 || tokens.includes(',')) return false;
  if (!SUBJECT_STARTS.has(tokens[0]) && !isName(tokens[0])) return false;
  const last = tokens.length - 1;
  let lastVerb = -1;
  for (let index = 0; index <= last; index += 1) {
    const token = tokens[index];
    if (NOT_ONE_PLAIN_CLAUSE.has(token) && !(index === 0 && token === 'that')) return false;
    if (THINK_OR_SAY.has(token) || /..est$/.test(token)) return false;
    if (index > 0 && SUBJECT_PRONOUNS.has(token)) return false;
    if (index > 0 && index < last && (token === 'you' || token === 'it')
      && !PREPOSITIONS.has(tokens[index + 1]) && !DETERMINERS.has(tokens[index + 1])) return false;
    if (token === 'to' && !BEFORE_SAFE_TO.has(tokens[index - 1]) && !DETERMINERS.has(tokens[index + 1])) return false;
    if (/...ing$/.test(token) && !NOT_ING_VERBS.has(token)
      && !tokens.slice(Math.max(0, index - 2), index).some((word) => BE.has(word))) return false;
    if (isVerb(tokens, index)) {
      // A second verb further along means a second clause: "the man Ana met".
      const joined = lastVerb < 0 || tokens.slice(lastVerb + 1, index)
        .every((word) => ADVERBS.has(word) || word === 'to' || /ing$/.test(word));
      if (!joined) return false;
      lastVerb = index;
    }
  }
  // "My birthday is today", "She is not": the time phrase completes the verb.
  if (BE.has(tokens[last]) || HAVE.has(tokens[last]) || MODALS.has(tokens[last]) || tokens[last] === 'not') return false;
  if (PREPOSITIONS.has(tokens[last])) return false;
  // "I don't work every day" and "Every day I don't work" mean different things.
  if (/^every\b/.test(phrase) && tokens.some((word) => word === 'not' || word === 'never')) return false;
  if (BARE_TIME.test(phrase) && !CAN_END_BEFORE_TIME.has(tokens[last])) {
    if (isVerb(tokens, last) || /ing$/.test(tokens[last])) return false;
    if ((tokens[last - 1] === 'to' && !isName(tokens[last])) || tokens[last - 1] === 'not' || MODALS.has(tokens[last - 1])) return false;
    // An unknown verb is fine once it has its own object or place: "works at the hospital".
    if (lastVerb < 0 && !tokens.some((word, index) => index > 1 && DETERMINERS.has(word))) return false;
  }
  return true;
}

/** Split off one time phrase at the start or the end of a one-sentence text. */
function timeSplits(text) {
  const raw = String(text ?? '').trim();
  if (/[?;:()"“”—–]|[.!]\s+\p{Lu}/u.test(raw)) return {};
  const joined = tokensOf(raw).join(' ');
  const start = TIME_AT_START.exec(joined);
  const end = TIME_AT_END.exec(joined);
  return {
    start: start && { phrase: start[1], rest: start[2].split(' ') },
    end: end && { phrase: end[2], rest: end[1].split(' ') },
  };
}

function nameCheck(...texts) {
  // Only a capital letter inside the sentence shows a name.
  const names = new Set(texts.flatMap((text) => String(text ?? '').trim().split(/\s+/).slice(1))
    .filter((word) => /^\p{Lu}\p{Ll}/u.test(word))
    .map((word) => word.toLowerCase().replace(/[^\p{L}]+$/u, '')));
  return (token) => names.has(token);
}

/**
 * True only when both texts are the same plain sentence and one has its time
 * phrase at the start where the other has it at the end, with or without the
 * comma: "I saw Ana yesterday" / "Yesterday, I saw Ana."
 */
export function onlyTimePhraseMoved(a, b) {
  const left = timeSplits(a);
  const right = timeSplits(b);
  const isName = nameCheck(a, b);
  return [[left.start, right.end], [left.end, right.start]].some(([one, other]) => Boolean(one && other)
    && one.phrase === other.phrase
    && tokensEquivalent(one.rest, other.rest)
    && isPlainClause(one.rest, one.phrase, isName));
}

const upperFirst = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const lowerFirst = (text) => text.charAt(0).toLowerCase() + text.slice(1);

/**
 * The card's correct sentence with its time phrase where the learner put it:
 * "I have seen Ana yesterday" + "Yesterday I saw Ana." → "I saw Ana yesterday."
 * Null when the position is the same already or the move is not certain.
 *
 * @param {string} prompt
 * @param {string} corrected
 * @param {string} attempt
 * @returns {string | null}
 */
export function keepTimePosition(prompt, corrected, attempt) {
  // A word-order card teaches the position itself, so it keeps its own answer.
  if ([...tokensOf(prompt)].sort().join(' ') === [...tokensOf(corrected)].sort().join(' ')) return null;
  const mine = timeSplits(attempt);
  const card = timeSplits(corrected);
  if (Boolean(mine.start) === Boolean(mine.end) || Boolean(card.start) === Boolean(card.end)) return null;
  const toEnd = Boolean(mine.end && card.start);
  if (!toEnd && !(mine.start && card.end)) return null;
  const { phrase } = card.start ?? card.end;
  if ((mine.start ?? mine.end).phrase !== phrase) return null;

  const raw = String(corrected).trim();
  const stop = /[.!]+$/.exec(raw)?.[0] ?? '';
  const list = raw.slice(0, raw.length - stop.length).split(/\s+/);
  const size = phrase.split(' ').length;
  const time = (toEnd ? list.slice(0, size) : list.slice(-size)).join(' ').replace(/,$/, '');
  const rest = (toEnd ? list.slice(size) : list.slice(0, -size)).join(' ').replace(/,$/, '');
  let moved;
  if (toEnd) {
    moved = `${upperFirst(rest)} ${lowerFirst(time)}${stop}`;
  } else {
    // Any other first word may be a name or not, so its capital is not certain.
    const first = tokensOf(rest)[0];
    if (!SUBJECT_STARTS.has(first)) return null;
    const start = first === 'i' ? rest : lowerFirst(rest);
    const comma = tokensOf(attempt)[size] === ',' ? ',' : '';
    moved = `${upperFirst(time)}${comma} ${start}${stop}`;
  }
  return onlyTimePhraseMoved(moved, corrected) && !answersEquivalent(moved, attempt) ? moved : null;
}

const CLAUSE_STARTS = words('and but because when if so while before after ,');
const startsClause = (tokens, index) => index === 0 || CLAUSE_STARTS.has(tokens[index - 1]);
const BARE_BASES = words('go like want need live work have do');
const IRREGULAR_COMPARATIVES = 'better|worse|taller|bigger|smaller|older|younger|cheaper|faster|slower|easier|happier|hotter|colder|longer|shorter|higher|lower|stronger|heavier|busier|nicer|safer';
const SHORT_ADJECTIVES = 'tall|big|small|old|young|cheap|fast|slow|easy|happy|hot|cold|long|short|high|low|strong|heavy|busy|nice|safe';
const AFTER_THAN = '(?:me|you|him|her|it|us|them|my|your|his|our|their|the|this|that|mine|yours)';

/** Local patterns that stay wrong whatever the learner adds around them. */
const LOCAL_MISTAKES = [
  /\b(?:i|you|he|she|it|we|they) ((?:must|can|could|should|might|may|will|would) to [a-z]+)\b/,
  /\b((?:am|is|are|was|were) agree)\b/,
  new RegExp(`\\b(?:am|is|are|was|were|'s) (?:\\w+ )?(more (?:${IRREGULAR_COMPARATIVES}))(?= than\\b|$)`),
  new RegExp(`\\b(more (?:${SHORT_ADJECTIVES}) than ${AFTER_THAN})\\b`),
  /\b((?:enjoy|enjoys|enjoyed|avoid|avoids|avoided) to [a-z]+)\b/,
  /\b(informations|homeworks|furnitures)\b/,
];

function localMistakes(tokens) {
  const text = tokens.join(' ');
  const found = [];
  if (!/\b(?:what|whatever|all)\b/.test(text)) {
    for (const pattern of LOCAL_MISTAKES) {
      const match = pattern.exec(text);
      if (match) found.push(match[1]);
    }
  }
  tokens.forEach((token, index) => {
    const next = tokens[index + 1];
    if (!next || !startsClause(tokens, index)) return;
    if (['he', 'she', 'it'].includes(token) && BARE_BASES.has(next)) found.push(`${token} ${next}`);
    if (['we', 'they', 'you'].includes(token) && ['was', 'is', 'has', 'does'].includes(next)) found.push(`${token} ${next}`);
  });
  return found;
}

/** "I have seen Ana yesterday": a present perfect in one plain clause with a finished time. */
function perfectWithFinishedTime(text) {
  const { start, end } = timeSplits(text);
  const isName = nameCheck(text);
  for (const split of [start, end]) {
    if (!split || !FINISHED_TIME.test(split.phrase) || !isPlainClause(split.rest, split.phrase, isName)) continue;
    const { rest } = split;
    for (let index = 1; index < rest.length - 1; index += 1) {
      if (!['have', 'has', "'s"].includes(rest[index])) continue;
      let next = index + 1;
      while (next < rest.length && ADVERBS.has(rest[next])) next += 1;
      const verb = rest[next];
      if (!verb || (rest[index] === "'s" && verb !== 'been')) continue;
      if (verbForParticiple(verb) || (/ed$/.test(verb) && !NOT_ED_VERBS.has(verb))) {
        return { time: split.phrase, phrase: [rest[index] === "'s" ? 'has' : rest[index], ...rest.slice(index + 1, next + 1)].join(' ') };
      }
    }
  }
  return null;
}

/** Made-up pasts that are also real words: "putted", "a broad-leaved tree". */
const REAL_REGULAR_FORMS = words('putted ringed leaved');

/** A verb form from the shared list that is wrong in every sentence: "goed", "didn't went". */
function wrongListedForm(tokens) {
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    const madeUp = REAL_REGULAR_FORMS.has(token) ? null : irregularVerbForOverRegularPast(token);
    if (madeUp) return { phrase: token, entry: madeUp };
    if (token !== 'did') continue;
    const negative = tokens[index + 1] === 'not';
    const question = index === 0 && SUBJECT_STARTS.has(tokens[1]) && !DETERMINERS.has(tokens[1]);
    if (!negative && !question) continue;
    const form = tokens[index + 2];
    if (form && NOT_AFTER_DID.has(form)) {
      return { phrase: negative ? `didn't ${form}` : `did ${tokens[index + 1]} ${form}`, entry: verbForPast(form) };
    }
  }
  return null;
}

/**
 * The mistake we can prove is in this answer, or null.
 * `kind: 'same'` means the card's own mistake is still there; `kind: 'form'`
 * is a verb form that is never right.
 *
 * @returns {{ kind: 'same', phrase: string | null } | { kind: 'form', phrase: string,
 *   entry: import('./past-participles.mjs').PastParticiple } | null}
 */
export function provenMistake(prompt, corrected, attempt) {
  const attemptTokens = tokensOf(attempt);
  if (!attemptTokens.length || answersEquivalent(attempt, corrected)) return null;
  const promptTokens = tokensOf(prompt);
  const correctedTokens = tokensOf(corrected);

  if (promptTokens.length && !/_{2,}/.test(String(prompt)) && !answersEquivalent(prompt, corrected)) {
    const inCorrected = localMistakes(correctedTokens);
    const inPrompt = localMistakes(promptTokens).filter((phrase) => !inCorrected.includes(phrase));
    const still = localMistakes(attemptTokens).find((phrase) => inPrompt.includes(phrase));
    if (still) return { kind: 'same', phrase: still };

    const before = perfectWithFinishedTime(prompt);
    const now = before && !perfectWithFinishedTime(corrected) && perfectWithFinishedTime(attempt);
    if (now && now.phrase === before.phrase && now.time === before.time) return { kind: 'same', phrase: now.phrase };

    // The unchanged sentence, or the same sentence with only its time phrase
    // moved, unless the card is about word order.
    const orderCard = [...promptTokens].sort().join(' ') === [...correctedTokens].sort().join(' ');
    if (answersEquivalent(attempt, prompt) || (!orderCard && onlyTimePhraseMoved(attempt, prompt))) {
      return { kind: 'same', phrase: null };
    }
  }

  const form = wrongListedForm(attemptTokens);
  if (form && !correctedTokens.join(' ').includes(form.phrase)) return { kind: 'form', ...form };
  return null;
}
