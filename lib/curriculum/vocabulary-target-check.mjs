/**
 * Deterministic checks for the vocabulary "Your sentence" items.
 *
 * The authored `onTargetWhen` line is the source of truth for what a sentence
 * must contain. These checks only decide the concrete, observable parts of that
 * line (the required words and forms) before the AI is asked to judge the
 * personal meaning. A missing required word can therefore never be hidden by a
 * friendly model verdict.
 */
import { answersEquivalent, tokenizeForMarking } from '../b1b2/contractions.mjs';
import {
  ingForm,
  isAdjectivalState,
  isRecognisedPassiveParticiple,
  participleFor,
  regularPastForm,
  verbForPast,
} from './past-participles.mjs';

const DETERMINERS = new Set([
  'the', 'a', 'an', 'my', 'your', 'his', 'her', 'our', 'their', 'this', 'that',
  'these', 'those', 'some', 'any', 'no', 'many', 'much', 'more', 'most', 'each',
  'every', 'either', 'neither', 'another', 'other', 'whose',
]);

// A small B1-B2 verb list is enough to tell an infinitive ("wake up") from a
// noun phrase ("the cold weather") after get/look forward to. Unknown words are
// treated as nouns so a learner is not failed for writing about their own life.
const BASE_VERBS = new Set([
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
  'sleep', 'rest', 'relax', 'travel', 'commute', 'shop', 'cook', 'bake',
  'prepare', 'serve', 'grow', 'plant', 'water', 'feed', 'walk', 'exercise',
  'cycle', 'ride', 'fly', 'arrive', 'return', 'come', 'join', 'attend',
  'celebrate', 'decorate', 'organise', 'organize', 'collect', 'deliver',
  'repair', 'paint', 'draw', 'make', 'produce', 'import', 'export', 'teach',
  'train', 'work', 'volunteer', 'borrow', 'lend', 'rent', 'own', 'cost',
  'include', 'offer', 'provide', 'allow', 'let', 'put', 'set', 'cut', 'win',
  'lose', 'send', 'show', 'hear', 'mean', 'fall', 'wear', 'choose', 'break',
  'rise', 'begin', 'drink', 'ring', 'throw', 'hide', 'forgive', 'beat',
  'shake', 'blow', 'ride', 'write', 'speak', 'steal', 'freeze', 'speak',
]);

const WRONG_MODALS = [
  'must', 'can', 'could', 'would', 'will', 'might', 'may', 'shall',
  'ought to', 'need to', 'have got to',
];

function words(value) {
  return String(value ?? '').toLocaleLowerCase('en-GB').match(/[\p{L}\p{N}]+(?:'[\p{L}\p{N}]+)*/gu) ?? [];
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasWord(text, word) {
  return new RegExp(`\\b${escapeRegExp(word)}\\b`, 'iu').test(text);
}

function formatList(items) {
  const list = items.filter(Boolean);
  if (list.length <= 1) return list[0] ?? '';
  if (list.length === 2) return `${list[0]} and ${list[1]}`;
  return `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`;
}

function firstWord(text) {
  return (String(text ?? '').trim().match(/^[\p{L}]+/u)?.[0] ?? '').toLocaleLowerCase('en-GB');
}

/** "noun" after get used to / look forward to; "infinitive" is the wrong form. */
function nounOrIngComplement(rest) {
  const text = String(rest ?? '').trim();
  if (!text) return 'missing';
  const word = firstWord(text);
  if (!word) return 'missing';
  if (word === 'to') return 'infinitive';
  if (/ing$/u.test(word) && word.length > 4) return 'ing';
  if (DETERMINERS.has(word)) return 'noun';
  if (BASE_VERBS.has(word)) return 'infinitive';
  return 'noun';
}

/** A to-infinitive must be followed by a base verb, not -ing or a noun. */
function infinitiveComplement(rest) {
  const word = firstWord(rest);
  if (!word) return 'missing';
  if (BASE_VERBS.has(word)) return 'base';
  if (/ing$/u.test(word)) return 'ing';
  if (/ed$/u.test(word)) return 'past';
  return 'other';
}

function afterMatch(text, regex) {
  const match = regex.exec(text);
  return match ? text.slice(match.index + match[0].length) : null;
}

function baseFromIng(word) {
  const lower = String(word ?? '').toLowerCase();
  if (!lower.endsWith('ing')) return null;
  for (const base of BASE_VERBS) {
    if (ingForm(base) === lower) return base;
  }
  // Regular spelling fallback: making -> make, arranging -> arrange.
  if (lower.endsWith('ing')) {
    const stem = lower.slice(0, -3);
    if (BASE_VERBS.has(`${stem}e`)) return `${stem}e`;
    if (BASE_VERBS.has(stem)) return stem;
  }
  return null;
}

function baseFromPast(word) {
  const lower = String(word ?? '').toLowerCase();
  for (const base of BASE_VERBS) {
    if (regularPastForm(base) === lower) return base;
    const entry = participleFor(base);
    if (entry && entry.past.split(' / ').includes(lower)) return base;
  }
  return null;
}

const unchecked = () => ({
  checked: false, met: true, praise: [], missing: [], formProblem: false,
  needsAiCorrection: false, targetTerms: [],
});

function checkV1S1(text, criterion) {
  if (!/get used to/i.test(criterion)) return unchecked();
  const phrase = /\b(?:get|gets|got|getting)\s+used\s+to\b/iu;
  const rest = afterMatch(text, phrase);
  const present = rest !== null;
  const complement = present ? nounOrIngComplement(rest) : 'missing';
  const met = present && (complement === 'noun' || complement === 'ing');
  return {
    checked: true,
    met,
    praise: met ? ['get used to'] : [],
    missing: met ? [] : ['get used to + a noun or -ing'],
    formProblem: present && !met,
    needsAiCorrection: present && !met,
    targetTerms: ['get used to', 'noun', '-ing'],
  };
}

function checkV1S2(text, criterion) {
  const wantRegret = /\bregret(?:s|ted|ting)?\b/i.test(criterion);
  const wantChallenge = /\bchallenge\b/i.test(criterion);
  if (!wantRegret && !wantChallenge) return unchecked();

  // The teaching pattern is present perfect + "never regretted" + -ing, or
  // "The biggest challenge was" + a noun/-ing phrase. A present-simple line
  // such as "I never regret going" contains the topic word but misses the
  // authored form, so it must not be praised as on-target.
  const regretPattern = wantRegret && /\b(?:have|has)\s+never\s+regretted\s+[\p{L}]+ing\b/iu.test(text);
  const challengePattern = wantChallenge && /\b(?:the\s+)?biggest\s+challenge\s+was\s+[\p{L}]+/iu.test(text);
  const met = Boolean(regretPattern || challengePattern);
  const praise = [
    ...(regretPattern ? ['the present-perfect regret pattern'] : []),
    ...(challengePattern ? ['the biggest-challenge pattern'] : []),
  ];
  return {
    checked: true,
    met,
    praise: met ? praise : [],
    missing: met ? [] : ["I've never regretted + doing something or The biggest challenge was + something"],
    formProblem: false,
    needsAiCorrection: false,
    targetTerms: ['have/has never regretted + -ing', 'biggest challenge was'],
    patternReminder: met ? '' : 'Use the pattern shown above.',
  };
}

function checkV2S1(text, criterion) {
  const wantIntend = /intend to/i.test(criterion);
  const wantGoing = /going to/i.test(criterion);
  if (!wantIntend && !wantGoing) return unchecked();
  const intend = wantIntend ? /\bintend\s+to\b/iu.exec(text) : null;
  const going = wantGoing ? /\b(?:am|is|are)\s+going\s+to\b/iu.exec(text) : null;
  let met = false;
  let formProblem = false;
  const praise = [];
  if (intend) {
    const complement = infinitiveComplement(text.slice(intend.index + intend[0].length));
    if (complement === 'base') { met = true; praise.push('intend to'); }
    else formProblem = true;
  }
  if (going) {
    const complement = infinitiveComplement(text.slice(going.index + going[0].length));
    if (complement === 'base') { met = true; praise.push('be going to'); }
    else formProblem = true;
  }
  const missing = [];
  if (wantIntend && !praise.includes('intend to')) missing.push('intend to');
  if (wantGoing && !praise.includes('be going to')) missing.push('be going to');
  return {
    checked: true,
    met,
    praise: met ? praise : [],
    missing: met ? [] : [missing.join(' or ')],
    formProblem: formProblem && !met,
    needsAiCorrection: formProblem && !met,
    targetTerms: ['intend to', 'be going to', 'infinitive'],
  };
}

function checkV2S2(text, criterion) {
  if (!/look forward to/i.test(criterion)) return unchecked();
  const phrase = /\b(?:look|looks|looked|looking)\s+forward\s+to\b/iu;
  const rest = afterMatch(text, phrase);
  const present = rest !== null;
  const complement = present ? nounOrIngComplement(rest) : 'missing';
  const met = present && (complement === 'noun' || complement === 'ing');
  return {
    checked: true,
    met,
    praise: met ? ['look forward to'] : [],
    missing: met ? [] : ['look forward to + a noun or -ing'],
    formProblem: present && !met,
    needsAiCorrection: present && !met,
    targetTerms: ['look forward to', 'noun', '-ing'],
  };
}

function checkV3S1(text, criterion) {
  const wantModal = /modal|have to|should/i.test(criterion);
  const wantArrange = /arrange/i.test(criterion);
  const wantRoutine = /routine/i.test(criterion);
  if (!wantModal && !wantArrange && !wantRoutine) return unchecked();
  const lower = text.toLocaleLowerCase('en-GB').replace(/[’‘]/g, "'");
  let formProblem = false;

  const negative = /\b(?:don't|do\s+not)\s+have\s+to\s+([\p{L}]+)/iu.exec(lower);
  const hasDont = Boolean(negative && BASE_VERBS.has(negative[1]));
  if (negative && !hasDont) formProblem = true;
  const withoutNegative = lower.replace(/\b(?:don't|do\s+not)\s+have\s+to\b/giu, ' ');

  const have = /\bhave\s+to\s+((?:(?:all|always|never|also|just|really|probably|definitely|still)\s+)*)([\p{L}]+)/iu.exec(withoutNegative);
  const hasHave = Boolean(have && BASE_VERBS.has(have[2]));
  if (have && !hasHave) formProblem = true;

  const should = /\bshould\s+((?:(?:all|always|never|also|just|really|probably|definitely|still)\s+)*)([\p{L}]+)/iu.exec(lower);
  const hasShould = Boolean(should && BASE_VERBS.has(should[2]));
  if (should && !hasShould) formProblem = true;

  const arrange = wantArrange && /\barrang(?:e|es|ed|ing)\b/iu.test(lower);
  const routine = wantRoutine && /\broutines?\b/iu.test(lower);
  const hasTargetWord = arrange || routine;
  const hasModal = hasDont || hasHave || hasShould;
  const wrongModal = wantModal && !hasModal && WRONG_MODALS.find((modal) => hasWord(lower, modal));
  if (wrongModal) formProblem = true;

  const praise = [];
  if (hasShould) praise.push('should');
  if (hasHave) praise.push('have to');
  if (hasDont) praise.push("don't have to");
  if (wantModal && !hasModal && hasTargetWord) praise.push(arrange ? 'arrange' : 'routine');

  const missing = [];
  if (wantModal && !hasModal) missing.push("have to, don't have to or should");
  if ((wantArrange || wantRoutine) && !hasTargetWord) {
    missing.push(wantArrange && wantRoutine ? 'arrange or routine' : wantArrange ? 'arrange' : 'routine');
  }
  const met = (!wantModal || hasModal) && (!(wantArrange || wantRoutine) || hasTargetWord);

  return {
    checked: true,
    met,
    praise,
    missing,
    formProblem,
    needsAiCorrection: formProblem && hasTargetWord && !hasModal,
    targetTerms: ['have to', "don't have to", 'should', 'arrange', 'routine'],
    wrongModal: wrongModal || null,
  };
}

function checkV3S2(text, criterion) {
  if (!/get on/i.test(criterion)) return unchecked();
  const phrase = /\b(?:get|gets|got|getting)\s+on(?:\s+(?:well|good|badly|better|best))?\s+with\b/iu;
  const rest = afterMatch(text, phrase);
  const met = rest !== null && words(rest).length > 0;
  return {
    checked: true,
    met,
    praise: met ? ['get on with'] : [],
    missing: met ? [] : ['get on (well) with + a person'],
    formProblem: false,
    needsAiCorrection: false,
    targetTerms: ['get on with', 'person'],
  };
}

// Do not confuse ordinary adjectives after be ("is local", "was nice") with
// an attempted passive. Recognise known base/past forms and participles using
// the same teacher-reviewed verb list as the participle practice.
const AMBIGUOUS_ADJECTIVES = new Set(['clean', 'open', 'close', 'like', 'live', 'well', 'right', 'fine', 'free', 'still']);

function passiveVerb(word) {
  const lower = String(word).toLocaleLowerCase('en-GB');
  // These also work as ordinary adjectives after be; do not diagnose a wrong
  // passive from e.g. "the market is open" or "the street is clean".
  if (AMBIGUOUS_ADJECTIVES.has(lower) || isAdjectivalState(lower)) return null;
  if (isRecognisedPassiveParticiple(lower)) return { valid: true };
  const entry = participleFor(lower) ?? verbForPast(lower);
  if (entry) return { valid: false, base: entry.base, past: entry.past, participle: entry.participle };
  if (BASE_VERBS.has(lower)) {
    const form = regularPastForm(lower);
    return { valid: false, base: lower, past: form, participle: form };
  }
  return null;
}

const PASSIVE_ATTEMPT = /\b(am|is|are|was|were)\s+((?:(?:not|always|often|already|usually|sometimes|still|[\p{L}]+ly)\s+)*)([\p{L}]+)\b/giu;
const INANIMATE_SUBJECT = '(?:food|bread|fish|market|statue|building|castle|church|museum|festival|meal|dish)';

function passiveAttempts(text) {
  const attempts = [];
  for (const match of String(text).matchAll(PASSIVE_ATTEMPT)) {
    const verb = passiveVerb(match[3]);
    if (verb) attempts.push({ aux: match[1].toLocaleLowerCase('en-GB'), word: match[3], ...verb });
  }
  return attempts;
}

/** Applies to any Your sentence item whose authored target requires a passive. */
function checkPassiveTarget(text, criterion) {
  const wantPassive = /passive/i.test(criterion);
  const wantLocal = /\blocal\b/i.test(criterion);
  if (!wantPassive && !wantLocal) return unchecked();
  // The shared tokenizer leaves noun + 's ambiguous (is/has). Expand it only
  // for a small set of inanimate subjects where the passive reading is clear.
  const expanded = text.replace(new RegExp(`\\b(${INANIMATE_SUBJECT})\\s+'s\\s+`, 'giu'), '$1 is ');
  const attempts = passiveAttempts(expanded);
  const needsPresent = /\bpresent(?:\s+simple)?\s+passive\b/i.test(criterion);
  const needsPast = /\bpast(?:\s+simple)?\s+passive\b/i.test(criterion);
  const targetAttempts = needsPresent ? attempts.filter((item) => ['am', 'is', 'are'].includes(item.aux))
    : needsPast ? attempts.filter((item) => ['was', 'were'].includes(item.aux)) : attempts;
  const correctPassive = targetAttempts.some((item) => item.valid);
  const problems = attempts.filter((item) => !item.valid);
  const local = /\blocal(?:ly)?\b/iu.test(text);
  const met = (!wantPassive || correctPassive) && (!wantLocal || local) && problems.length === 0;
  const praise = [];
  if (wantPassive && correctPassive) praise.push('the passive');
  if (wantLocal && local) praise.push('local');
  const missing = [];
  // A malformed passive is a form problem, not a missing passive. Do not tell
  // the learner to add a form they have already tried to use.
  if (wantPassive && !correctPassive && attempts.length === 0) {
    missing.push(needsPresent ? 'the present simple passive' : needsPast ? 'the past passive' : 'the passive');
  }
  if (wantLocal && !local) missing.push('local');
  return {
    checked: true,
    met,
    praise,
    missing,
    formProblem: problems.length > 0,
    needsAiCorrection: problems.length > 0,
    passiveProblems: problems,
    needsPresentPassive: Boolean(wantPassive && needsPresent && attempts.length && !targetAttempts.length),
    needsPastPassive: Boolean(wantPassive && needsPast && attempts.length && !targetAttempts.length),
    targetTerms: ['passive', 'is', 'are', 'was', 'were', 'past participle', ...(wantLocal ? ['local'] : [])],
  };
}

function checkV4S2(text, criterion) {
  if (!/custom|tradition/i.test(criterion)) return unchecked();
  const concept = /\b(?:customs?|traditions?|festivals?|celebrations?|celebrates?|celebrating|rituals?|ceremonies|parades?)\b/iu;
  const met = concept.test(text);
  return {
    checked: true,
    met,
    praise: met ? ['a custom or tradition'] : [],
    missing: met ? [] : ['custom or tradition'],
    formProblem: false,
    needsAiCorrection: false,
    targetTerms: ['custom', 'tradition'],
  };
}

/** The person can come first: "I was warned about the ice". */
function checkV5S1(text, criterion) {
  if (!/\bwarn\b/i.test(criterion)) return unchecked();
  const verb = /\bwarn(?:s|ed|ing)?\b/iu;
  const present = verb.test(text);
  // Spanish "avisar a": "He warned to me about the dog".
  const wrongTo = /\bwarn(?:s|ed|ing)?\s+to\s+(?:me|you|him|her|us|them|my|your|his|our|their|the|everyone|everybody|people)\b/iu.test(text);
  const met = present && !wrongTo;
  return {
    checked: true,
    met,
    praise: met ? ['warn'] : [],
    missing: met ? [] : ['warn + a person + about, with no "to" before the person'],
    formProblem: wrongTo,
    needsAiCorrection: wrongTo,
    targetTerms: ['warn', 'person', 'about'],
  };
}

function checkV5S2(text, criterion) {
  if (!/get rid of/i.test(criterion)) return unchecked();
  const start = /\b(?:get|gets|got|gotten|getting)\s+rid\b/iu;
  const rest = afterMatch(text, new RegExp(`${start.source}\\s+of\\b`, 'iu'));
  // "The chair I want to get rid of" has its thing before the phrase.
  const met = rest !== null;
  const formProblem = !met && start.test(text);
  return {
    checked: true,
    met,
    praise: met ? ['get rid of'] : [],
    missing: met ? [] : ['get rid of + something'],
    formProblem,
    needsAiCorrection: formProblem,
    targetTerms: ['get rid of', 'something'],
  };
}

const CHECKS = {
  'V1-S1': checkV1S1,
  'V1-S2': checkV1S2,
  'V2-S1': checkV2S1,
  'V2-S2': checkV2S2,
  'V3-S1': checkV3S1,
  'V3-S2': checkV3S2,
  'V4-S1': checkPassiveTarget,
  'V4-S2': checkV4S2,
  'V5-S1': checkV5S1,
  'V5-S2': checkV5S2,
};

/**
 * Check the observable part of an item's `onTargetWhen`.
 *
 * @returns {{checked: boolean, met: boolean, praise: string[], missing: string[],
 *   formProblem: boolean, needsAiCorrection: boolean, targetTerms: string[],
 *   wrongModal?: string|null, modelAnswer?: boolean}}
 */
export function checkVocabularyTarget({ id, onTargetWhen, answer, model }) {
  const text = String(answer ?? '').trim();
  if (!text || typeof onTargetWhen !== 'string' || !onTargetWhen.trim()) {
    return { checked: false, met: true, praise: [], missing: [], formProblem: false, needsAiCorrection: false, targetTerms: [] };
  }
  if (typeof model === 'string' && model.trim() && answersEquivalent(text, model)) {
    return {
      checked: true, met: true, praise: [], missing: [], formProblem: false,
      needsAiCorrection: false, targetTerms: [], modelAnswer: true,
    };
  }
  // Passive criteria in any week use the same diagnosis; other unknown
  // targets continue to the model.
  const check = /\bpassive\b/i.test(onTargetWhen) ? checkPassiveTarget : CHECKS[id];
  if (!check) {
    return { checked: false, met: true, praise: [], missing: [], formProblem: false, needsAiCorrection: false, targetTerms: [] };
  }
  // Expand contractions without joining words across sentence boundaries:
  // "It is. Eat local food" is not the passive attempt "is eat".
  const tokenised = check === checkPassiveTarget
    ? text.split(/(?<=[.!?;])\s+|\n+/u).map((sentence) => tokenizeForMarking(sentence).join(' ')).join('. ')
    : tokenizeForMarking(text).join(' ');
  return check(tokenised, onTargetWhen);
}

/** The authored model answer doubles as the concrete example in a next step. */
export function targetExample(id, model) {
  if (id === 'V3-S1') return 'We should arrange a time to cook together.';
  return String(model ?? '').trim();
}

/**
 * Build the deterministic Nearly message. The praise half only names forms the
 * learner actually used correctly, so a missing word cannot turn into a green
 * "Good job".
 */
export function targetFeedbackMessage(check, example) {
  if (!check) return '';
  if (typeof check.patternReminder === 'string' && check.patternReminder) return check.patternReminder;
  if (check.passiveProblems?.length) {
    const problems = check.passiveProblems;
    const auxiliaries = [...new Set(problems.map((item) => item.aux))].join('/');
    const examples = problems.map((item) => `${item.aux} ${item.participle.split(' / ')[0]}`).join(', ');
    const forms = [...new Set(problems.map((item) => `${item.base} → ${item.past} → ${item.participle}`))].join(' · ');
    const next = check.missing?.length ? ` Now add ${check.missing.join(' and ')}.` : '';
    const tense = check.needsPresentPassive ? ' Use the present simple passive as well.'
      : check.needsPastPassive ? ' Use the past passive as well.' : '';
    return `Good, you used the passive. After ${auxiliaries}, use the past participle: ${examples} (${forms}).${tense}${next}`;
  }
  if (check.needsPresentPassive || check.needsPastPassive) {
    const next = check.missing?.length ? ` Now add ${check.missing.join(' and ')}.` : '';
    const tense = check.needsPresentPassive ? 'present simple passive' : 'past passive';
    return `Good, you used the passive. Use the ${tense} for this task.${next}`;
  }
  if (!check.missing?.length) return '';
  const next = `Now add ${check.missing.join(' and ')}${example ? `, e.g. ${example}` : ''}`;
  const praise = formatList(check.praise ?? []);
  return praise ? `Good: you used ${praise} correctly. ${next}` : next;
}

/** The one-sentence guidance, with the missing target when there is one. */
export function oneSentenceGuidance(check) {
  const missing = check && !check.met && check.missing?.length
    ? ` and add ${check.missing.join(' and ')}`
    : '';
  return `The task asks for one sentence. Choose your best one${missing}.`;
}

/**
 * A deterministic correction for a target-form slip, used when the model is not
 * available or returns the learner's sentence unchanged. It is deliberately
 * narrow: only the observed form is repaired, never the personal content.
 */
export function repairVocabularyTarget({ id, answer, onTargetWhen = '' }) {
  const text = String(answer ?? '');
  if (!text.trim()) return null;

  if (id === 'V4-S1' || /\bpassive\b/i.test(onTargetWhen)) {
    let fixed = text.replace(PASSIVE_ATTEMPT, (whole, aux, adverbs, word) => {
      const verb = passiveVerb(word);
      if (!verb || verb.valid) return whole;
      return `${aux} ${adverbs}${verb.participle.split(' / ')[0]}`;
    });
    const contractedPassive = new RegExp(`\\b(${INANIMATE_SUBJECT}['’]s)\\s+((?:(?:not|always|often|usually|[\\p{L}]+ly)\\s+)*)([\\p{L}]+)\\b`, 'giu');
    fixed = fixed.replace(contractedPassive, (whole, subject, adverbs, word) => {
      const verb = passiveVerb(word);
      if (!verb || verb.valid) return whole;
      return `${subject} ${adverbs}${verb.participle.split(' / ')[0]}`;
    });
    return fixed === text ? null : fixed;
  }

  if (id === 'V3-S1') {
    let fixed = text;
    // A different modal is the common wrong-modal slip. "should" is the
    // week's model form and keeps the rule meaning.
    const modal = /\b(must|can|could|would|will|might|may|shall)\b/iu.exec(fixed);
    if (modal) {
      fixed = `${fixed.slice(0, modal.index)}should${fixed.slice(modal.index + modal[0].length)}`;
    } else if (/\bought\s+to\b/iu.test(fixed)) {
      fixed = fixed.replace(/\bought\s+to\b/iu, 'should');
    } else if (/\bneed\s+to\b/iu.test(fixed)) {
      fixed = fixed.replace(/\bneed\s+to\b/iu, 'have to');
    } else if (/\bhave\s+got\s+to\b/iu.test(fixed)) {
      fixed = fixed.replace(/\bhave\s+got\s+to\b/iu, 'have to');
    }
    fixed = fixed.replace(/\bshould\s+to\s+/iu, 'should ');
    const afterShould = /\bshould\s+([\p{L}]+)/iu.exec(fixed);
    if (afterShould) {
      const verb = afterShould[1].toLocaleLowerCase('en-GB');
      if (!BASE_VERBS.has(verb)) {
        const base = baseFromIng(verb) ?? baseFromPast(verb);
        if (base) {
          fixed = `${fixed.slice(0, afterShould.index)}should ${base}${fixed.slice(afterShould.index + afterShould[0].length)}`;
        }
      }
    }
    return fixed === text ? null : fixed;
  }

  if (id === 'V1-S1') {
    const phrase = /\b((?:get|gets|got|getting)\s+used\s+to)\s+/iu.exec(text);
    if (!phrase) return null;
    const rest = text.slice(phrase.index + phrase[0].length);
    const word = firstWord(rest);
    if (!word) return null;
    if (/ing$/u.test(word)) return null;
    const base = BASE_VERBS.has(word) ? word : baseFromPast(word);
    if (!base) return null;
    return `${text.slice(0, phrase.index + phrase[0].length)}${ingForm(base)}${rest.slice(word.length)}`;
  }

  if (id === 'V2-S1') {
    let fixed = text;
    const intend = /\bintend\s+to\s+([\p{L}]+)/iu.exec(fixed);
    if (intend && !BASE_VERBS.has(intend[1].toLowerCase())) {
      const base = baseFromIng(intend[1].toLowerCase()) ?? baseFromPast(intend[1].toLowerCase());
      if (base) fixed = `${fixed.slice(0, intend.index)}intend to ${base}${fixed.slice(intend.index + intend[0].length)}`;
    }
    const going = /\b((?:am|is|are|'m|'re)\s+going\s+to)\s+([\p{L}]+)/iu.exec(fixed);
    if (going && !BASE_VERBS.has(going[2].toLowerCase())) {
      const base = baseFromIng(going[2].toLowerCase()) ?? baseFromPast(going[2].toLowerCase());
      if (base) fixed = `${fixed.slice(0, going.index)}${going[1]} ${base}${fixed.slice(going.index + going[0].length)}`;
    }
    return fixed === text ? null : fixed;
  }

  if (id === 'V2-S2') {
    const phrase = /\b((?:look|looks|looked|looking)\s+forward\s+to)\s+/iu.exec(text);
    if (!phrase) return null;
    const rest = text.slice(phrase.index + phrase[0].length);
    const word = firstWord(rest);
    if (!word || /ing$/u.test(word)) return null;
    const base = BASE_VERBS.has(word) ? word : baseFromPast(word);
    if (!base) return null;
    return `${text.slice(0, phrase.index + phrase[0].length)}${ingForm(base)}${rest.slice(word.length)}`;
  }

  return null;
}
