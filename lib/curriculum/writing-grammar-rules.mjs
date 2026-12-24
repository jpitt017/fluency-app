/**
 * Teacher-authored, high-confidence writing repairs shared by every week.
 *
 * The model still finds the error and proposes the smallest edit. When an
 * edit matches one of these rules, the learner-facing explanation comes from
 * this table rather than the model. That prevents a correct repair from being
 * paired with a contradictory rule such as "Use will after when".
 */

import { atomicGrammarRule } from './atomic-grammar-repairs.mjs';
import { isRecognisedPassiveParticiple } from './past-participles.mjs';
import { learnerErrorRuleFor } from './learner-error-repairs.mjs';
import { becauseOfFix } from './because-of.mjs';

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Compare a proposed repair with the one exact edit a rule permits. */
function ruleKey(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^\p{L}\p{N}'\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function sameRuleText(a, b) {
  return ruleKey(a) === ruleKey(b);
}

function futureForms(subject, verb) {
  return [`${subject}'ll ${verb}`, `${subject} will ${verb}`];
}

const PERFECT_ADVERBS = new Set(['never', 'ever', 'already', 'just', 'still', 'always', 'often', 'rarely', 'recently', 'previously']);
function perfectAdverbOrderShift(original, corrected) {
  const source = ruleKey(original).split(' ').filter(Boolean);
  const target = ruleKey(corrected).split(' ').filter(Boolean);
  if (source.length !== target.length) return null;
  for (let index = 0; index + 2 < source.length; index += 1) {
    const [adverb, auxiliary, participle] = source.slice(index, index + 3);
    if (!PERFECT_ADVERBS.has(adverb) || !['have', 'has', 'had'].includes(auxiliary)
        || !isRecognisedPassiveParticiple(participle)) continue;
    const expected = [...source];
    [expected[index], expected[index + 1]] = [expected[index + 1], expected[index]];
    if (expected.every((word, position) => word === target[position])) return { adverb, auxiliary, participle };
  }
  return null;
}

/** Hotfix 41c: words like nobody and everyone take a singular verb. */
export const INDEFINITE_SUBJECT = 'nobody|no one|everyone|everybody|someone|somebody|anyone|anybody';
/** Common base verbs after an indefinite subject ("nobody want"). */
export const INDEFINITE_BASE_VERBS = 'want|need|like|love|know|think|have|go|do|live|work|enjoy|prefer|seem|say|feel|agree|care|understand|believe|remember|wants?';
export function thirdPersonForm(verb) {
  const word = String(verb ?? '').toLowerCase();
  if (word === 'have') return 'has';
  if (word === 'do' || word === 'go') return `${word}es`;
  if (/(?:s|sh|ch|x|z)$/.test(word)) return `${word}es`;
  if (/[^aeiou]y$/.test(word)) return `${word.slice(0, -1)}ies`;
  return `${word}s`;
}
/** Activities that follow go directly ("go shopping"), never "go to shopping". */
export const GO_ACTIVITIES = 'shopping|swimming|fishing|skiing|dancing|running|hiking|camping|sightseeing|jogging|sailing|surfing|climbing|cycling|bowling|skating';
/** Uncountable nouns a learner often makes plural ("many informations"). */
export const UNCOUNTABLE_PLURALS = 'informations|advices|furnitures|equipments|homeworks|luggages|knowledges|researches|evidences|feedbacks';

const RULES = [
  {
    id: 'indefinite-subject-singular', category: 'subject_verb', kind: 'words',
    match(original, corrected) {
      const found = new RegExp(`^(${INDEFINITE_SUBJECT})\\s+([a-z]+)$`, 'i').exec(String(original ?? '').trim());
      if (!found || /s$/i.test(found[2]) && !/ss$/i.test(found[2])) return null;
      const form = thirdPersonForm(found[2]);
      if (!sameRuleText(`${found[1]} ${form}`, corrected)) return null;
      return { explanation: `Use ${form} with ${found[1].toLowerCase()}: words like nobody and everyone take a singular verb.` };
    },
  },
  {
    id: 'uncountable-a-lot-of', category: 'countable_uncountable', kind: 'words',
    match(original, corrected) {
      const found = new RegExp(`^(?:many|a lot of|lots of)\\s+(${UNCOUNTABLE_PLURALS})$`, 'i').exec(String(original ?? '').trim());
      if (!found) return null;
      const noun = found[1].toLowerCase().replace(/s$/, '').replace(/che$/, 'ch');
      const accepted = [`a lot of ${noun}`, `lots of ${noun}`, `much ${noun}`];
      if (!accepted.some((form) => sameRuleText(form, corrected))) return null;
      return { explanation: `${noun.charAt(0).toUpperCase()}${noun.slice(1)} is uncountable, so it has no -s: say a lot of ${noun}.` };
    },
  },
  {
    // British English: "at the weekend(s)", never "in the weekend(s)".
    id: 'in-the-weekend-at', category: 'preposition', kind: 'words',
    match(original, corrected) {
      const found = /^in\s+the\s+(weekends?)$/i.exec(String(original ?? '').trim());
      if (!found) return null;
      const accepted = ['at the weekend', 'at the weekends', 'at weekends'];
      if (!accepted.some((form) => sameRuleText(form, corrected))) return null;
      return { explanation: 'In British English, use at with the weekend: at the weekend.' };
    },
  },
  {
    // "go shopping", "go swimming": no "to" before an -ing activity.
    id: 'go-activity-no-to', category: 'preposition', kind: 'words',
    match(original, corrected) {
      const found = new RegExp(`^(go|goes|going|went|gone)\\s+to\\s+(${GO_ACTIVITIES})$`, 'i').exec(String(original ?? '').trim());
      if (!found || !sameRuleText(`${found[1]} ${found[2]}`, corrected)) return null;
      return { explanation: `Say go ${found[2].toLowerCase()}, without to: go + an -ing activity.` };
    },
  },
  {
    id: 'because-of-noun', category: 'connector', kind: 'words',
    match(original, corrected, learnerText) {
      return becauseOfFix(original, corrected, learnerText) === 'noun'
        ? { explanation: 'Use because of before a noun, and because before a subject and a verb.' } : null;
    },
  },
  {
    id: 'the-more-good-best', category: 'other', kind: 'words',
    match(original, corrected) {
      const found = /^the\s+more\s+good(\s+[a-z]+)?$/i.exec(String(original ?? '').trim());
      if (!found || !sameRuleText(`the best${found[1] ?? ''}`, corrected)) return null;
      return { explanation: 'Use the best, not the more good: best is the superlative of good.' };
    },
  },
  {
    id: 'plural-subject-are', category: 'subject_verb', kind: 'words',
    match(original, corrected) {
      const subject = /^(we|you|they) is\b/i.exec(original)?.[1];
      if (!subject || !sameRuleText(original.replace(/^(\w+) is\b/i, '$1 are'), corrected)) return null;
      return { explanation: `Use are with ${subject.toLowerCase()}, not is.` };
    },
  },
  {
    id: 'on-before-weekday', category: 'preposition', kind: 'words',
    match(original, corrected) {
      if (!/^in (?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)$/i.test(original)) return null;
      if (!sameRuleText(original.replace(/^in /i, 'on '), corrected)) return null;
      return { explanation: 'Use on before a day of the week.' };
    },
  },
  {
    id: 'completed-visits-been', category: 'tense', kind: 'words',
    match(original, corrected, learnerText = '') {
      if (!/\b(?:twice|before|times)\b/i.test(`${original} ${learnerText}`)) return null;
      const expected = original.replace(/\bhave went\b/gi, 'have been').replace(/\bhas went\b/gi, 'has been');
      const expand = (text) => text.replace(/\bI've\b/gi, 'I have').replace(/\bthere\s+/gi, '');
      if (expected === original || !sameRuleText(expand(expected), expand(corrected))) return null;
      return { explanation: 'Use been for completed visits; gone means the person is still away.' };
    },
  },
  {
    id: 'letter-greeting-introduction',
    category: 'other',
    kind: 'words',
    match(original, corrected) {
      const match = /^([A-Z][\p{L}'’-]*)\s+I\s+am\s+([A-Z][\p{L}'’-]*)$/u.exec(original);
      if (!match) return null;
      const [, reader, writer] = match;
      const expected = [`Dear ${reader}, I'm ${writer}`, `Dear ${reader}, I am ${writer}`];
      if (!expected.some((value) => sameRuleText(value, corrected))) return null;
      return {
        explanation: `Start a letter with "Dear ${reader}," and introduce yourself.`,
      };
    },
  },
  {
    id: 'infinitive-after-goal',
    category: 'word_order',
    kind: 'words',
    targetPriority: 0,
    match(original, corrected) {
      const pattern = /\b(?:my|our|your|their|his|her)\s+goal\s+is\s+(?!to\b)([a-z]+)\b/gi;
      if (!pattern.test(original)) return null;
      const expected = original.replace(/\b(goal\s+is)\s+(?!to\b)([a-z]+)\b/gi, '$1 to $2');
      if (!sameRuleText(expected, corrected)) return null;
      return { explanation: 'Use "to" before the base verb after "goal is".' };
    },
  },
  {
    id: 'article-before-singular-course',
    category: 'article',
    kind: 'words',
    match(original, corrected) {
      const pattern = /\b(?:starting|taking|doing|attending)\s+(?!a\b|an\b|the\b)([a-z][a-z-]*\s+course)\b/gi;
      const match = pattern.exec(original);
      if (!match) return null;
      const phrase = match[1];
      const expected = original.replace(pattern, (value) => value.replace(phrase, `a ${phrase}`));
      if (!sameRuleText(expected, corrected)) return null;
      return { explanation: 'Use "a" before a singular countable noun.' };
    },
  },
  {
    id: 'future-time-clause',
    category: 'tense',
    kind: 'words',
    target: /future forms|present simple after when|as soon as|conditional/i,
    targetPriority: 1,
    match(original, corrected) {
      const pattern = /\b(when|as soon as)\b[^,.!?]+,\s*(I|we|you|he|she|it|they)\s+([a-z]+)\b/gi;
      const match = pattern.exec(original);
      if (!match) return null;
      const [, conjunction, subject, verb] = match;
      const expectedForms = futureForms(subject, verb);
      const expected = expectedForms.map((form) => original.replace(
        new RegExp(`\\b${escapeRegExp(subject)}\\s+${escapeRegExp(verb)}\\b`, 'i'),
        form,
      ));
      if (!expected.some((value) => sameRuleText(value, corrected))) return null;
      return {
        explanation: `Use the present simple after ${conjunction.toLowerCase()}, and will in the main clause.`,
      };
    },
  },
  {
    id: 'future-main-clause',
    category: 'tense',
    kind: 'words',
    target: /future forms|present simple after when|as soon as|conditional/i,
    targetPriority: 1,
    match(original, corrected, learnerText = '') {
      const match = /^(I|we|you|he|she|it|they)\s+([a-z]+)\b/i.exec(original);
      if (!match) return null;
      const [, subject, verb] = match;
      const expected = futureForms(subject, verb).map((form) => original.replace(
        new RegExp(`\\b${escapeRegExp(subject)}\\s+${escapeRegExp(verb)}\\b`, 'i'),
        form,
      ));
      if (!expected.some((value) => sameRuleText(value, corrected))) return null;
      const index = String(learnerText).toLowerCase().indexOf(original.toLowerCase());
      const before = index >= 0 ? String(learnerText).slice(0, index) : '';
      const context = /\b(when|as soon as|after|before)\b[^.!?]{0,80},\s*$/i.exec(before);
      if (!context) return null;
      return {
        explanation: `Use will in the main clause, and the present simple after ${context[1].toLowerCase()}.`,
      };
    },
  },
  {
    id: 'time-clause-present-simple',
    category: 'tense',
    kind: 'words',
    target: /future forms|present simple after when|as soon as|conditional/i,
    targetPriority: 0,
    match(original, corrected) {
      const pattern = /\b(when|as soon as|after|before)\s+(I|we|you|he|she|it|they)\s+will\s+([a-z]+)\b/gi;
      const match = pattern.exec(original);
      if (!match) return null;
      const expected = original.replace(
        new RegExp(`\\b(${escapeRegExp(match[1])}\\s+${escapeRegExp(match[2])})\\s+will\\s+${escapeRegExp(match[3])}\\b`, 'gi'),
        `$1 ${match[3]}`,
      );
      if (!sameRuleText(expected, corrected)) return null;
      return {
        explanation: `Use the present simple after ${match[1].toLowerCase()}, not will.`,
      };
    },
  },
  {
    id: 'perfect-adverb-order',
    category: 'word_order',
    kind: 'words',
    match(original, corrected) {
      const match = perfectAdverbOrderShift(original, corrected);
      if (!match) return null;
      const tense = match.auxiliary === 'had' ? 'past perfect' : 'present perfect';
      return {
        explanation: `In the ${tense}, put ${match.adverb} after ${match.auxiliary}: ${match.auxiliary} ${match.adverb} ${match.participle}.`,
      };
    },
  },
  {
    id: 'first-conditional-negative',
    category: 'tense',
    kind: 'words',
    target: /conditional|future forms|\bif\b/i,
    targetPriority: 0,
    match(original, corrected) {
      const pattern = /\bif\s+(I|we|you|they|he|she|it)\s+not\s+([a-z]+)\b/gi;
      const match = pattern.exec(original);
      if (!match) return null;
      const [, subject, verb] = match;
      const negative = /^(?:he|she|it)$/i.test(subject) ? "doesn't" : "don't";
      const expected = original.replace(
        new RegExp(`\\bif\\s+${escapeRegExp(subject)}\\s+not\\s+${escapeRegExp(verb)}\\b`, 'gi'),
        `if ${subject} ${negative} ${verb}`,
      );
      if (!sameRuleText(expected, corrected)) return null;
      return {
        explanation: `In the first conditional, use the present simple after if and make the negative with ${negative}.`,
      };
    },
  },
  {
    id: 'first-conditional-present-simple',
    category: 'tense',
    kind: 'words',
    target: /conditional|future forms|\bif\b/i,
    targetPriority: 0,
    match(original, corrected) {
      const pattern = /\bif\s+(I|we|you|they|he|she|it)\s+will\s+([a-z]+)\b/gi;
      const match = pattern.exec(original);
      if (!match) return null;
      const expected = original.replace(
        new RegExp(`\\bif\\s+${escapeRegExp(match[1])}\\s+will\\s+${escapeRegExp(match[2])}\\b`, 'gi'),
        `if ${match[1]} ${match[2]}`,
      );
      if (!sameRuleText(expected, corrected)) return null;
      return {
        explanation: 'In the first conditional, use the present simple after if, not will.',
      };
    },
  },
  {
    id: 'worried-about',
    category: 'preposition',
    kind: 'words',
    match(original, corrected) {
      if (!/\bworried\s+of\b/gi.test(original)) return null;
      const expected = original.replace(/\bworried\s+of\b/gi, 'worried about');
      if (!sameRuleText(expected, corrected)) return null;
      return { explanation: 'Use worried about, not worried of.' };
    },
  },
];

/** Return the authored rule for an exact, minimal repair, if one exists. */
export function writingGrammarRuleFor(original, corrected, targetGrammar = '', learnerText = '') {
  const atomic = atomicGrammarRule(original, corrected, learnerText);
  if (atomic) return { id: 'atomic-grammar-repair', category: atomic.error_category, kind: 'words', explanation: atomic.explanation, targetPriority: null };
  // Task 42: the shared learner-error rules (week structures, plan phrases,
  // common Spanish-speaker errors) back an exact pair in this learner text.
  const learnerRule = learnerErrorRuleFor(original, corrected, learnerText);
  if (learnerRule) return { id: `learner-error:${learnerRule.id}`, category: learnerRule.category, kind: 'words', explanation: learnerRule.explanation, targetPriority: null };
  for (const rule of RULES) {
    const result = rule.match(original, corrected, learnerText);
    if (!result) continue;
    const targeted = Boolean(rule.target?.test(targetGrammar));
    return {
      id: rule.id,
      category: rule.category,
      kind: rule.kind,
      explanation: result.explanation,
      targetPriority: targeted ? rule.targetPriority : (rule.targetPriority ?? null),
    };
  }
  return null;
}

/** Reject a known false rule even when the model's repair is not an exact authored match. */
export function writingGrammarRuleConflict(original, corrected, explanation) {
  const reason = String(explanation ?? '');
  if (/\b(?:twice|before|times)\b/i.test(original) && /\b(?:have|has|'ve)\s+gone\b/i.test(corrected)) return true;
  if (/\buse\s+will\s+after\s+(?:when|as soon as|after|before|if)\b/i.test(reason)) return true;
  if (/\buse\s+will\s+(?:in|after)\s+(?:the\s+)?(?:when|if)\s+clause\b/i.test(reason)) return true;
  const willInTimeClause = /\b(?:when|as soon as|if)\s+(?:I|we|you|they|he|she|it)\s+will\s+[a-z]+\b/i;
  return willInTimeClause.test(corrected) && /\b(?:when|as soon as|if)\b/i.test(original);
}
