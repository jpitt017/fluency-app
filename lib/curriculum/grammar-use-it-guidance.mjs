/**
 * What to show when this week's form is missing from a "Use it" answer: the
 * start of a sentence with the learner's own topic, or else the authored
 * starter of the missing part. Never a whole answer.
 */
import { checkGrammarUseItTarget } from './grammar-use-it-target-check.mjs';
import { participleFor, regularPastForm } from './past-participles.mjs';
import { baseFromForm } from './learner-error-repairs.mjs';

const text = (value) => String(value ?? '').replace(/’/g, "'");
const pastOf = (verb) => String(participleFor(verb)?.past ?? regularPastForm(verb)).split(' / ')[0];
const BASE = { starts: 'start', started: 'start', begins: 'begin', began: 'begin', moves: 'move', moved: 'move', joins: 'join', joined: 'join', changed: 'change', changes: 'change' };
const asPattern = (starter) => text(starter).replace(/\s*_{2,}\s*/g, ' … ').replace(/\s+/g, ' ').replace(/ ([,?])/g, '$1').trim();

/** "my new job", "university", "to Madrid": short, and with no other verb. */
function shortThing(value) {
  const words = value.trim().split(/\s+/).slice(0, 5);
  const stop = words.findIndex((word, index) => index > 0 && /^(?:i|we|he|she|they|it|and|but|so|because|when|while|at|in|on|for|with|last|this|now|before|after|since|ago|a?lways|is|was|are|have|has|had)$/i.test(word));
  return (stop < 0 ? words : words.slice(0, stop)).join(' ');
}

function sinceTopic(answer) {
  const m = /\bI\s+(start(?:ed)?|begin|began|join(?:ed)?|change(?:d)?|move(?:d)?)\s+((?:my|a|an|this|our|to|university|college|school|work|english|jobs?)\b[^.!?,;:\n]*)/i.exec(text(answer));
  if (!m) return null;
  const verb = m[1].toLowerCase(), thing = shortThing(m[2]);
  const base = BASE[verb] ?? verb;
  // "I start to cook" and "my" alone are no topic.
  if (base !== 'move' && /^to\b/i.test(thing) || base === 'move' && !/^to\s+\S/i.test(thing) || /^(?:my|a|an|this|our|to)$/i.test(thing)) return null;
  return `Since I ${pastOf(base)} ${thing}, I have…`;
}

function ifTopic(answer) {
  const m = /\bif\s+(I|we)\s+(have|had|win|won|live|lived|speak|spoke)\s+((?:more|a|an|the|my|in|enough|better|lots)\b[^.!?,;:\n]*)/i.exec(text(answer));
  if (!m) return null;
  const thing = shortThing(m[3].replace(/\b(?:I|we)\b.*$/i, ''));
  return thing.split(' ').length < 2 ? null : `If ${m[1]} ${pastOf(baseFromForm(m[2].toLowerCase()) ?? m[2].toLowerCase())} ${thing}, ${m[1]} would…`;
}

/** Which authored starters are still needed, by the parts the answer lacks. */
const MISSING = {
  'plans-arrangements': [[/\bgoing\s+to\s+(?!the\b|my\b)[a-z]+/i, 0], [/(?:'m|'re|\bam|\bare)\s+(?:also\s+)?(?!going\b)[a-z]{2,}ing\b/i, 1]],
  'flat-rules': [[/(?<!don't |do not )\bhave to\b/i, 0], [/\bmustn't\b|\bmust not\b/i, 1], [/\b(?:don't|do not) have to\b/i, 2]],
  'past-present-passive': [[/\b(?:was|were)\s+(?:[a-z]+ly\s+)?(?:[a-z]+ed|built|made|held|sold|written|known)\b/i, 0], [/\b(?:is|are)\s+(?:[a-z]+ly\s+)?(?:[a-z]+ed|built|made|held|sold|written|known)\b/i, 1]],
  'comparative-superlative': [[/\b(?:[a-z]+er|better|worse|more\s+[a-z]+|less\s+[a-z]+)\s+than\b/i, 0], [/\b(?:the\s+)?(?:[a-z]{3,}est|best|worst|most\s+[a-z]+)\b/i, 1]],
};

/**
 * @param {{ targetCheck?: string, answer: string, starters?: string[] }} input
 * @returns {string} for example "Since I started my new job, I have…", or ''
 */
export function grammarTargetExample({ targetCheck, answer, starters = [] }) {
  const own = targetCheck === 'present-perfect-since' ? sinceTopic(answer) : targetCheck === 'second-conditional' ? ifTopic(answer) : null;
  if (own) return own;
  const at = (MISSING[targetCheck] ?? []).find(([found]) => !found.test(text(answer)))?.[1] ?? 0;
  return asPattern(starters[at] ?? starters[0] ?? '');
}

/** The line for a missing form: what to use, and how it starts. */
export function missingTargetMessage({ targetCheck, answer, starters }) {
  const check = checkGrammarUseItTarget({ targetCheck, answer });
  if (!check.checked || check.met) return '';
  const example = grammarTargetExample({ targetCheck, answer, starters });
  return example ? `${check.message} For example: “${example}”` : check.message;
}
