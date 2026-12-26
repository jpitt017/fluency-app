/** Deterministic, authored checks for observable Weeks 1–5 Use it grammar. */
import { tokenizeForMarking } from '../b1b2/contractions.mjs';
import { PAST_PARTICIPLES, isRecognisedPassiveParticiple } from './past-participles.mjs';

const AUXILIARIES = new Set(['am', 'is', 'are', 'was', 'were', 'do', 'does', 'did', 'have', 'has', 'can', 'could', 'will', 'would', 'should', 'must']);
const ADVERBS = new Set(['already', 'always', 'also', 'often', 'usually', 'never', 'just', 'still', 'sometimes', 'really', 'probably', 'definitely', 'recently', 'finally']);
export const BASE_VERBS = new Set([
  ...PAST_PARTICIPLES.map((entry) => entry.base),
  'be', 'have', 'do', 'go', 'get', 'make', 'take', 'wake', 'work', 'live',
  'drive', 'learn', 'speak', 'eat', 'cook', 'clean', 'study', 'travel', 'use',
  'write', 'read', 'play', 'meet', 'find', 'keep', 'hold', 'build', 'sell',
  'invite', 'arrange', 'help', 'wash', 'leave', 'open', 'close', 'visit',
  'call', 'ask', 'tell', 'say', 'see', 'watch', 'listen', 'start', 'stop',
  'try', 'want', 'need', 'like', 'love', 'hate', 'enjoy', 'finish',
  'remember', 'forget', 'think', 'know', 'understand', 'feel', 'become',
  'give', 'bring', 'buy', 'pay', 'spend', 'save', 'walk', 'run', 'swim',
  'sit', 'stand', 'wait', 'move', 'stay', 'change', 'plan', 'practise',
  'practice', 'share', 'tidy', 'recycle', 'smoke', 'park', 'dance', 'sing',
  'sleep', 'rest', 'relax', 'commute', 'shop', 'bake', 'prepare', 'serve',
  'grow', 'plant', 'water', 'feed', 'exercise', 'cycle', 'ride', 'fly',
  'arrive', 'return', 'come', 'join', 'attend', 'celebrate', 'decorate',
  'organise', 'organize', 'collect', 'deliver', 'repair', 'paint', 'draw',
  'produce', 'import', 'export', 'teach', 'train', 'volunteer', 'borrow',
  'lend', 'rent', 'own', 'cost', 'include', 'offer', 'provide', 'allow',
  'let', 'put', 'set', 'cut', 'win', 'lose', 'send', 'show', 'hear',
  'mean', 'fall', 'wear', 'choose', 'break', 'rise', 'begin', 'drink',
  'ring', 'throw', 'hide', 'forgive', 'beat', 'shake', 'blow', 'steal',
  'freeze', 'download', 'check', 'book', 'pack', 'drop', 'pick', 'chat',
]);

const PAST_FORMS = new Set(PAST_PARTICIPLES.flatMap((entry) => entry.past.split(' / ').map((form) => form.toLowerCase())));

function tokensFor(answer) {
  return tokenizeForMarking(String(answer ?? '').replace(/[’‘]/g, "'"));
}

function hasPresentPerfect(tokens) {
  for (let index = 0; index < tokens.length - 1; index += 1) {
    if (tokens[index] !== 'have' && tokens[index] !== 'has') continue;
    let next = index + 1;
    while (ADVERBS.has(tokens[next])) next += 1;
    if (isRecognisedPassiveParticiple(tokens[next])) return true;
  }
  return false;
}

export function isBaseVerb(word) {
  return typeof word === 'string' && BASE_VERBS.has(word.toLocaleLowerCase('en-GB'));
}

function hasBeGoingTo(tokens) {
  return tokens.some((word, index) => {
    if (!['am', 'is', 'are'].includes(word)) return false;
    let next = index + 1;
    while (ADVERBS.has(tokens[next])) next += 1;
    return tokens[next] === 'going' && tokens[next + 1] === 'to' && isBaseVerb(tokens[next + 2]);
  });
}

function hasPresentContinuous(tokens) {
  return tokens.some((word, index) => {
    if (!['am', 'is', 'are'].includes(word)) return false;
    let next = index + 1;
    while (ADVERBS.has(tokens[next])) next += 1;
    // "I'm going to meet" is a plan, not the present-continuous arrangement
    // the Week 2 task asks for.
    return typeof tokens[next] === 'string'
      && tokens[next] !== 'going'
      && tokens[next].length > 4
      && tokens[next].endsWith('ing');
  });
}

const PAST_HABIT_CUES = new Set([
  'always', 'often', 'usually', 'sometimes', 'every', 'each', 'when', 'while',
  'after', 'before', 'school', 'child', 'children', 'teenager', 'young',
  'weekend', 'weekends', 'sunday', 'sundays', 'summer', 'past',
]);
const WOULD_STATIVE_OR_PREFERENCE = new Set(['like', 'love', 'hate', 'want', 'prefer', 'rather']);

function hasPastHabitForm(tokens) {
  for (let index = 0; index < tokens.length - 2; index += 1) {
    if (tokens[index] !== 'used' || tokens[index + 1] !== 'to') continue;
    // Do not mistake "got used to working" or "am used to working" for the
    // past-habit form, or accept its common -ing error as a correct target.
    const before = tokens[index - 1];
    const beforeThat = tokens[index - 2];
    const after = tokens[index + 2];
    const getOrBe = ['get', 'gets', 'got', 'getting', 'am', 'is', 'are', 'was', 'were', 'be', 'been', 'being'];
    const followsGetOrBe = getOrBe.includes(before);
    // "I am not used to ..." and the malformed "I didn't used to ..." are
    // different constructions, not the past-habit target. The negative past
    // form is "didn't use to", with the base form after did.
    const negatedGetOrBe = before === 'not' && getOrBe.includes(beforeThat);
    const negatedPastHabit = before === 'not' && ['do', 'does', 'did'].includes(beforeThat);
    if (!followsGetOrBe && !negatedGetOrBe && !negatedPastHabit
        && typeof after === 'string' && !after.endsWith('ing')) return true;
  }

  // The correct negative past-habit form is "didn't use to + base verb".
  if (tokens.some((word, index) => word === 'use' && tokens[index + 1] === 'to'
      && tokens[index - 1] === 'not' && tokens[index - 2] === 'did'
      && typeof tokens[index + 2] === 'string' && !tokens[index + 2].endsWith('ing'))) return true;

  return tokens.some((word, index) => {
    if (word !== 'would') return false;
    const next = tokens[index + 1];
    if (!next || WOULD_STATIVE_OR_PREFERENCE.has(next) || next === 'have') return false;
    const context = [
      ...tokens.slice(Math.max(0, index - 5), index),
      ...tokens.slice(index + 1, index + 7),
    ];
    return context.some((token) => PAST_HABIT_CUES.has(token));
  });
}

function isPastForm(word) {
  return PAST_FORMS.has(word) || (word.length > 3 && /(?:ed|ied)$/u.test(word));
}

function hasSecondConditional(tokens) {
  const ifAt = tokens.indexOf('if');
  if (ifAt < 0) return false;
  const wouldAt = tokens.findIndex((word, index) => index > ifAt && ['would', 'could', 'might'].includes(word));
  if (wouldAt < 0) return false;
  const clause = tokens.slice(ifAt + 1, wouldAt);
  return clause.some((word) => isPastForm(word) || ['were', 'was', 'had', 'did', 'could', 'might'].includes(word));
}

function hasThreeFlatRules(answer) {
  const text = String(answer ?? '').toLowerCase().replace(/[’‘]/g, "'");
  const mustNot = /\bmustn['’]?t\b|\bmust\s+not\b/u.test(text);
  const dontHaveTo = /\bdon't\s+have\s+to\b|\bdo\s+not\s+have\s+to\b/u.test(text);
  const positiveHaveTo = text
    .replace(/\bdon't\s+have\s+to\b|\bdo\s+not\s+have\s+to\b/gu, ' ')
    .match(/\bhave\s+to\b/u);
  return Boolean(positiveHaveTo && mustNot && dontHaveTo);
}

function isWellFormedQuestion(sentence) {
  const tokens = tokensFor(sentence);
  if (!tokens.length) return false;
  if (['who', 'what'].includes(tokens[0]) && tokens.length > 1
      && !AUXILIARIES.has(tokens[1])
      && !['time', 'often', 'many', 'much', 'long', 'far', 'old', 'kind', 'type'].includes(tokens[1])) {
    // Subject questions such as "Who lives upstairs?" do not invert an auxiliary.
    return true;
  }
  let index = 0;
  const whWords = new Set(['what', 'when', 'where', 'who', 'why', 'how', 'which', 'whose']);
  if (whWords.has(tokens[index])) {
    index += 1;
    if (['time', 'often', 'many', 'much', 'long', 'far', 'old', 'kind', 'type'].includes(tokens[index])) index += 1;
  }
  return AUXILIARIES.has(tokens[index]);
}

function isSubjectQuestion(sentence) {
  const tokens = tokensFor(sentence);
  return ['who', 'what'].includes(tokens[0]) && tokens.length > 1 && !AUXILIARIES.has(tokens[1])
    && !['time', 'often', 'many', 'much', 'long', 'far', 'old', 'kind', 'type'].includes(tokens[1]);
}

const END_PREPOSITIONS = new Set(['with', 'to', 'for', 'about', 'from', 'in', 'on', 'at', 'of', 'into']);

function endsWithPreposition(sentence) {
  const tokens = tokensFor(sentence);
  return tokens.length > 2 && END_PREPOSITIONS.has(tokens[tokens.length - 1]);
}

/** Task 49 (7.37): one subject question and one question ending in a preposition. */
function hasSubjectAndPrepositionQuestions(answer) {
  const questions = String(answer ?? '').match(/[^?\n]+\?/gu) ?? [];
  if (questions.length !== 2 || !questions.every(isWellFormedQuestion)) return false;
  return questions.some(isSubjectQuestion) && questions.some(endsWithPreposition);
}

function hasPassive(tokens, auxiliaries) {
  return tokens.some((word, index) => {
    if (!auxiliaries.has(word)) return false;
    let next = index + 1;
    while (ADVERBS.has(tokens[next])) next += 1;
    return isRecognisedPassiveParticiple(tokens[next]);
  });
}

function hasPastAndPresentPassive(answer) {
  const sentences = String(answer ?? '').split(/(?<=[.!?])\s+|\n+/u);
  let past = false;
  let present = false;
  for (const sentence of sentences) {
    const tokens = tokensFor(sentence);
    if (hasPassive(tokens, new Set(['was', 'were']))) past = true;
    if (hasPassive(tokens, new Set(['am', 'is', 'are']))) present = true;
  }
  return past && present;
}

function hasComparativeAndSuperlative(answer) {
  const text = String(answer ?? '').toLowerCase().replace(/[’‘]/g, "'");
  const comparative = /\b(?:[a-z]+er|better|worse|farther|further|more\s+[a-z]+|less\s+[a-z]+)\s+than\b/u.test(text);
  const superlative = /\b(?:the\s+)?(?:[a-z]+est|most\s+[a-z]+|least\s+[a-z]+|best|worst|farthest|furthest)\b/u.test(text);
  return comparative && superlative;
}

// Week 5. The AI judges every answer too, so these two checks refuse only an
// answer that clearly has no guess with a reason, or no reported statement.
// When they are not sure, they accept it.
const setOf = (words) => new Set(words.split(' '));
const lowerText = (value) => String(value ?? '').normalize('NFC').toLowerCase().replace(/[’‘]/g, "'");
const wordsOf = (text) => text.match(/[\p{L}\p{N}']+/gu) ?? [];
const PRONOUNS = setOf('i you he she it we they there everyone everybody someone somebody nobody everything something nothing all');

/** Verbs that make must and can't a guess: "must leave" is usually a rule, and "can't sleep" is ability. */
const GUESS_VERBS = setOf('be need know have want think like live belong come');
/** Words that can stand between the modal and its verb: "must all be moving", "might actually be". */
const MIDDLE_WORDS = setOf('all both still also just not even only well now already soon maybe perhaps always never often sometimes');
const isMiddleWord = (word) => MIDDLE_WORDS.has(word) || /.ly$/.test(word) && !/^(?:rely|apply|reply|supply|fly|multiply)$/.test(word);
/** Words before a modal that are not its subject: "I think must be". */
const NOT_A_SUBJECT = setOf('so because then maybe perhaps think sure in by since until last next');
const NOT_A_VERB = setOf('to a an the my your his her our their this that these those me him us them because and but or in on at from with for');
const isGuessVerb = (word) => word !== undefined && !NOT_A_VERB.has(word) && !PRONOUNS.has(word) && !isMiddleWord(word)
  && (!/.ing$/.test(word) || /^(?:bring|sing|ring|swing|cling|spring|sting)$/.test(word));

/** Is there a guess that starts at this modal? */
function guessAt(words, at) {
  const modal = words[at];
  let before = at - 1;
  while (before >= 0 && isMiddleWord(words[before])) before -= 1;
  const subject = words[before];
  if (subject === undefined || NOT_A_SUBJECT.has(subject)) return false;
  let after = at + 1;
  while (after < words.length && isMiddleWord(words[after])) after += 1;
  const verb = words[after];
  const own = subject === 'i' || subject === 'we';
  if (modal === 'might' || modal === 'may') return isGuessVerb(verb);
  // "I could hear" is usually ability, so after I and we the verb must be one of the guess verbs.
  if (modal === 'could') return own ? GUESS_VERBS.has(verb) : isGuessVerb(verb);
  if (modal === 'must' && own) return false;
  return (modal === 'must' || modal === "can't") && GUESS_VERBS.has(verb);
}

/** Week 5: a guess ("It must be a scam") and a reason for it. A rule ("You must
 * log in") and a form such as "must to be" are not a guess. */
function hasGuessWithReason(answer) {
  const text = lowerText(answer).replace(/\b(?:can not|cannot)\b/g, "can't").replace(/\bcouldn't\b/g, "can't").replace(/\bmightn't\b/g, 'might not');
  const parts = text.split(/[.!?\n]+/).map(wordsOf).filter((words) => words.length);
  const guess = parts.some((words) => words.some((_, at) => guessAt(words, at)));
  return guess && (parts.length > 1 || /\b(?:because|since|as|so|due to)\b/u.test(text));
}

const DETERMINERS = setOf('a an the my your his her our their some this that these those another');
const PERSON_PRONOUNS = setOf('me you him her us them');
const PREPOSITIONS = setOf('to about of off in on at from with for by during after before');
const LINKING_WORDS = setOf('because so but and or when while if as since after before that who which where');
/** What you can tell or say that is not a statement: "told me a story", "said a word". */
const THINGS_TOLD = setOf('story stories joke jokes truth lie lies secret secrets news name names answer answers thing things word words address price number reason idea plan plans problem problems details lot something nothing');
const MAYBE_A_VERB = setOf('lies plans jokes answers names');
const VERBS = setOf("am is are was were be been has have had do does did can can't cannot could will won't would shall should must may might need needs want wants get gets make makes go goes come comes");
for (const { past } of PAST_PARTICIPLES) for (const form of String(past).split('/')) VERBS.add(form.trim().toLowerCase());
const GREETING = /^(?:hello|hi|hey|goodbye|bye|sorry|thanks|thank you|congratulations|please|yes|happy (?:birthday|new year|christmas|anniversary)|merry christmas|good (?:morning|afternoon|evening|night|luck|bye)|no(?=$| (?:to|and|but|because|again)\b))(?= |$)/;
const TIME = /^(?:(?:yesterday|today|tonight|recently|later|earlier|once|again|now|also|(?:last|this) \p{L}+|(?:on )?(?:mon|tues|wednes|thurs|fri|satur|sun)day|(?:a|an|one|two|three|four|five|six|\d+|a few) \p{L}+ ago)(?: |$))+/u;

/** The word shows a verb: was, she's, couldn't, wanted. The word before it is not "to". */
function isVerbAt(words, at) {
  const word = words[at];
  if (at < 1 || words[at - 1] === 'to') return false;
  return VERBS.has(word) || /(?:n't|'(?:d|ll|re|ve|m))$/.test(word) || /..ed$/.test(word);
}
const hasVerb = (words) => words.some((word, at) => isVerbAt(words, at) || (/'s$/.test(word) && PRONOUNS.has(word.slice(0, -2))));

/** Can these words be a statement (a subject and its verb)? False only when they clearly are not. */
function canBeStatement(words, afterThat = false) {
  const text = words.join(' ');
  const [first, second] = words;
  if (hasVerb(words.slice(0, 1)) && words.length > 1) return true;
  if (words.length < 2 || GREETING.test(text)) return false;
  // "to call her", "not to worry", "about his job", "how to cook".
  if (/^(?:to|not to|never to|about|of|off|how to|what to|where to|when to)(?: |$)/.test(text)) return afterThat && hasVerb(words);
  if (PREPOSITIONS.has(first)) return hasVerb(words);
  if (PRONOUNS.has(first)) {
    if (PREPOSITIONS.has(second)) return hasVerb(words);
    return !LINKING_WORDS.has(second);
  }
  // "the truth", "a joke about a dog", but not "the news was good".
  const start = DETERMINERS.has(first) ? 1 : 0;
  const thing = words.findIndex((word, at) => at <= start + 1 + Number(/^(?:very|really)$/.test(words[start])) && THINGS_TOLD.has(word));
  if (thing >= 0 && !(thing > start && MAYBE_A_VERB.has(words[thing])) && !words.slice(0, thing).some((_, at) => isVerbAt(words, at))) {
    const next = words[thing + 1];
    if (PRONOUNS.has(next)) return false;
    const end = words.findIndex((word, at) => at > thing && LINKING_WORDS.has(word));
    const rest = words.slice(0, end < 0 ? words.length : end);
    return rest.some((word, at) => at > thing && isVerbAt(rest, at) && (!/ed$/.test(word) || (at === thing + 1 && !/^(?:called|named|based)$/.test(word))));
  }
  if (hasVerb(words)) return true;
  if (first === 'a' || first === 'an') return words.slice(2).some((word) => /[^s]s$/.test(word));
  return !(start && words.length === 2);
}

/** What follows a time word: "yesterday she was ill". */
const withoutTime = (words) => wordsOf(words.join(' ').replace(TIME, ''));
/** "that she was ill", or the same without that. */
function reports(words) {
  const rest = withoutTime(words);
  return rest[0] === 'that' ? canBeStatement(withoutTime(rest.slice(1)), true) || canBeStatement(rest) : canBeStatement(rest);
}

/** The words before a later that: "to me that", "her best friend yesterday that". */
function reportsAfterThat(words) {
  const that = words.indexOf('that', 1);
  if (that < 1 || that > 8 || !canBeStatement(words.slice(that + 1), true)) return false;
  const between = words.slice(0, that);
  if (between.at(-1) === 'and') return true;
  return !between.some((word) => THINGS_TOLD.has(word) || word === 'about' || LINKING_WORDS.has(word) && word !== 'and')
    && !GREETING.test(between.join(' '));
}

function saidReports(words) {
  if (words[0] === 'to' && words.length > 1) {
    // "said to me (that) …", "said to my mum (that) …".
    if (PERSON_PRONOUNS.has(words[1]) && reports(words.slice(2))) return true;
    return reportsAfterThat(words) || (DETERMINERS.has(words[1]) && hasVerb(words.slice(3)));
  }
  if (PERSON_PRONOUNS.has(words[0]) && words[1] === 'that') return false;
  return reports(words) || reportsAfterThat(words);
}

function toldReports(words, passive) {
  if (passive) return reports(words);
  const first = words[0];
  // "told that", "told yesterday that" and "told to me" have no person.
  if (first === undefined || first === 'that' || first === 'to' || TIME.test(words.join(' '))) return false;
  if (PERSON_PRONOUNS.has(first) && reports(words.slice(1))) return true;
  if (reportsAfterThat(words)) return true;
  if (PERSON_PRONOUNS.has(first) && first !== 'her' && words[1] !== 'and') return false;
  // A longer person: "her best friend", "Ana", "me and my sister".
  for (let size = DETERMINERS.has(first) ? 2 : 1; size <= Math.min(5, words.length - 2); size += 1) {
    if (PREPOSITIONS.has(words[size - 1]) || THINGS_TOLD.has(words[size - 1]) || isVerbAt(words, size - 1)) break;
    const rest = withoutTime(words.slice(size));
    const clear = hasVerb(rest) || PRONOUNS.has(rest[0]) || DETERMINERS.has(rest[0]) || rest.slice(1).some((word) => /[^s]s$/.test(word));
    if (clear && canBeStatement(rest)) return true;
  }
  return false;
}

/** Week 5: said (that) + a statement, or told + person (+ that). */
function hasReportedStatement(answer) {
  const text = lowerText(answer);
  if (/\bsaid\s+(?:me|us|him|them)\b(?!\s+(?:too|neither)\b)/u.test(text)) return false;
  return text.split(/[.!?]+(?=[\s"”]|$)|\n/).map(wordsOf).some((words) => words.some((word, at) => {
    const rest = words.slice(at + 1);
    if (word === 'said') return saidReports(rest);
    return word === 'told' && toldReports(rest, /^(?:was|were|been|got|am|is|are)$/.test(words[at - 1] ?? '') || /^(?:was|were|been)$/.test(words[at - 2] ?? '') && isMiddleWord(words[at - 1]));
  }));
}

const TARGET_CHECKS = {
  'used-to-contrast': {
    test: (answer, tokens) => hasPastHabitForm(tokens),
    message: 'Use used to or would for a past habit.',
  },
  'present-perfect-since': {
    test: (answer, tokens) => /\bsince\b/iu.test(answer) && hasPresentPerfect(tokens),
    message: 'Use the present perfect with since.',
  },
  'plans-arrangements': {
    test: (answer, tokens) => hasBeGoingTo(tokens) && hasPresentContinuous(tokens),
    message: 'Use going to for a plan and the present continuous for an arrangement.',
  },
  'second-conditional': {
    test: (answer, tokens) => hasSecondConditional(tokens),
    message: 'Use the past after if and would plus a verb.',
  },
  'flat-rules': {
    test: (answer) => hasThreeFlatRules(answer),
    message: "Use have to, mustn't and don't have to.",
  },
  'subject-and-preposition-questions': {
    test: (answer) => hasSubjectAndPrepositionQuestions(answer),
    message: 'Write one Who…? question with no do, and one question that ends with a preposition.',
  },
  'past-present-passive': {
    test: (answer) => hasPastAndPresentPassive(answer),
    message: 'Use a past passive and a present passive.',
  },
  'comparative-superlative': {
    test: (answer) => hasComparativeAndSuperlative(answer),
    message: 'Use a comparative and a superlative.',
  },
  // Week 5: the first is for W5-U1, the second for W5-U2.
  'deduction-with-reason': {
    test: (answer) => hasGuessWithReason(answer),
    message: "Make a guess with must, might or can't, and give a reason.",
  },
  'reported-statement': {
    test: (answer) => hasReportedStatement(answer),
    message: 'Use said (that), or told and a person, to report the words.',
  },
};

/**
 * Check only the explicit grammar form named by the authored support metadata.
 * Meaning, naturalness and the learner's personal answer remain for the model.
 */
export function checkGrammarUseItTarget({ targetCheck, answer }) {
  const check = TARGET_CHECKS[targetCheck];
  if (!check || typeof answer !== 'string' || !answer.trim()) {
    return { checked: false, met: true, message: '' };
  }
  const tokens = tokensFor(answer);
  return {
    checked: true,
    met: Boolean(check.test(answer, tokens)),
    message: check.message,
  };
}

export const GRAMMAR_USE_IT_TARGET_CHECKS = Object.freeze(Object.keys(TARGET_CHECKS));
