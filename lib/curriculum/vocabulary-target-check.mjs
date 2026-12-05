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
  participleFor,
  regularPastForm,
  verbForParticiple,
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
  const wanted = ['regret', 'challenge'].filter((word) => new RegExp(`\\b${word}\\b`, 'i').test(criterion));
  if (!wanted.length) return unchecked();
  const present = wanted.filter((word) => new RegExp(`\\b${word}(?:s|ted|ting|e|es|ed|ing)?\\b`, 'iu').test(text));
  const met = present.length > 0;
  return {
    checked: true,
    met,
    praise: met ? [present[0]] : [],
    missing: met ? [] : [wanted.join(' or ')],
    formProblem: false,
    needsAiCorrection: false,
    targetTerms: wanted,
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

function checkV4S1(text, criterion) {
  const wantPassive = /passive/i.test(criterion);
  const wantLocal = /\blocal\b/i.test(criterion);
  if (!wantPassive && !wantLocal) return unchecked();
  const passive = /\b(?:is|are)\s+((?:[\p{L}]+ly\s+)?)([\p{L}]+)\b/iu.exec(text);
  let passiveForm = null;
  if (passive) {
    const candidate = passive[2].toLocaleLowerCase('en-GB');
    if (verbForParticiple(candidate) || (/ed$/u.test(candidate) && candidate.length > 3)) passiveForm = candidate;
  }
  const local = /\blocal(?:ly)?\b/iu.test(text);
  const met = (!wantPassive || Boolean(passiveForm)) && (!wantLocal || local);
  const praise = [];
  if (wantPassive && passiveForm) praise.push('the passive');
  if (wantLocal && local) praise.push('local');
  const missing = [];
  if (wantPassive && !passiveForm) missing.push('the present simple passive');
  if (wantLocal && !local) missing.push('local');
  return {
    checked: true,
    met,
    praise,
    missing,
    formProblem: false,
    needsAiCorrection: false,
    targetTerms: ['passive', 'is', 'are', 'past participle', 'local'],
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

const CHECKS = {
  'V1-S1': checkV1S1,
  'V1-S2': checkV1S2,
  'V2-S1': checkV2S1,
  'V2-S2': checkV2S2,
  'V3-S1': checkV3S1,
  'V3-S2': checkV3S2,
  'V4-S1': checkV4S1,
  'V4-S2': checkV4S2,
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
  const check = CHECKS[id];
  if (!check) {
    return { checked: false, met: true, praise: [], missing: [], formProblem: false, needsAiCorrection: false, targetTerms: [] };
  }
  // Tokenising expands contractions (I'm -> i am, don't -> do not) and removes
  // punctuation, so the same form check works for contracted and full answers.
  return check(tokenizeForMarking(text).join(' '), onTargetWhen);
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
  if (!check || !check.missing?.length) return '';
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
export function repairVocabularyTarget({ id, answer }) {
  const text = String(answer ?? '');
  if (!text.trim()) return null;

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

  if (id === 'V4-S1') {
    const passive = /\b(is|are)\s+([\p{L}]+)\b/iu.exec(text);
    if (!passive) return null;
    const word = passive[2].toLocaleLowerCase('en-GB');
    if (verbForParticiple(word) || /ed$/u.test(word)) return null;
    if (!BASE_VERBS.has(word)) return null;
    const entry = participleFor(word);
    const participle = entry ? entry.participle.split(' / ')[0] : regularPastForm(word);
    return `${text.slice(0, passive.index)}${passive[1]} ${participle}${text.slice(passive.index + passive[0].length)}`;
  }

  return null;
}
