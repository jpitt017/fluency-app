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

const GUESS_VERBS = "(?:be|need|know|have|want|think|like|live|belong|come)";
/** Week 5: a guess ("It must be a scam") and a reason for it. A rule ("You must
 * log in") and a form such as "must to be" are not a guess. */
function hasGuessWithReason(answer) {
  const text = String(answer ?? '').toLowerCase().replace(/[’‘]/g, "'").replace(/\b(?:can not|cannot)\b/g, "can't");
  const guess = [...text.matchAll(new RegExp(`\\b([a-z']+)\\s+(?:(?:probably|still|also|just)\\s+)?(must|might|may|could|can't)\\s+(?:(?:not|still|also|just)\\s+)?${GUESS_VERBS}\\b`, 'gu'))]
    .some(([, subject, modal]) => !/^(?:and|but|or|so|because|then|maybe|perhaps|think|sure)$/u.test(subject) && !(modal === 'must' && /^(?:i|we)$/u.test(subject)));
  const reason = /\b(?:because|since|as|so)\b/u.test(text) || (text.match(/[^.!?\n]+[.!?]*/gu) ?? []).filter((part) => /[a-z]/u.test(part)).length > 1;
  return guess && reason;
}

/** Week 5: said (that) + a statement, or told + person (+ that). */
function hasReportedStatement(answer) {
  const text = String(answer ?? '').toLowerCase().replace(/[’‘]/g, "'");
  if (/\bsaid\s+(?:me|us|him|them)\b/u.test(text)) return false;
  const subject = "(?:i|you|he|she|it|we|they|there|this|the|a|an|my|your|his|her|our|their|people|everyone|someone|somebody)(?:'[a-z]+)?";
  return new RegExp(`\\bsaid\\s+(?:that\\s+[a-z']+|${subject})\\s+[a-z']+`, 'u').test(text)
    || new RegExp(`\\btold\\s+(?!that\\b)(?:(?:my|his|her|our|their|the)\\s+[a-z]+|[a-z]+)\\s+(?:that\\s+[a-z']+|${subject})\\s+[a-z']+`, 'u').test(text);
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
  // Week 5. Ready for the week's own items; no item uses them yet.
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
