/** Small, context-preserving grammar repairs that may be extracted from a
 * model's broader proposal. Never use fixture expectations as input. */
import { ingForm } from './past-participles.mjs';

const key = value => String(value).toLowerCase().replace(/[’]/g, "'").replace(/[^\p{L}\p{N}'\s]/gu, '').replace(/\s+/g, ' ').trim();

export function atomicGrammarRepairs(original, corrected) {
  const before = String(original ?? ''), after = String(corrected ?? '');
  const rules = [
    { pattern: /\b(goal\s+is)\s+(?!to\b)([a-z]+)\b/gi, make: m => `${m[1]} to ${m[2]}`, explanation: 'Use to before the base verb after goal is.', category: 'word_order' },
    { pattern: /\b(when|as soon as)\s+(I|we|you|they|he|she|it)\s+will\s+([a-z]+)\b/gi, make: m => `${m[1]} ${m[2]} ${m[3]}`, explanation: 'Use the present simple after when for a future time.', category: 'tense' },
    { pattern: /\b(can|could|will|would|should|must)\s+to\s+([a-z]+)\b/gi, make: m => `${m[1]} ${m[2]}`, explanation: 'Use the base verb after a modal, without to.', category: 'modal_verb' },
    { pattern: /\b(will)\s+cook\s+cooking\b/gi, make: m => `${m[1]} cook`, explanation: 'Use cook after will, not cook cooking.', category: 'tense' },
    { pattern: /\bpeople\s+who\s+likes\b/gi, make: () => 'people who like', explanation: 'Use like with the plural subject people.', category: 'subject_verb' },
    { pattern: /\bthis\s+make\b/gi, make: m => `${m[0].slice(0, 4)} makes`, explanation: 'Use makes with the singular subject this.', category: 'subject_verb' },
    { pattern: /\bwas\s+become\b/gi, make: () => 'became', explanation: 'Use became for the past simple, without was.', category: 'tense' },
    { pattern: /\bbuyed\b/gi, make: () => 'bought', explanation: 'The past form of buy is bought.', category: 'tense' },
    { pattern: /\bmore\s+better\b/gi, make: () => 'better', explanation: 'Use better without more.', category: 'other' },
    { pattern: /\bmore\s+hard\b/gi, make: () => 'harder', explanation: 'Use harder as the comparative form of hard.', category: 'other' },
    { pattern: /\b(?:intend\s+to|will)\s+[a-z]+ing\b/gi, make: m => {
      const prefix = m[0].match(/^(?:intend\s+to|will)/i)?.[0];
      const found = prefix && new RegExp(`\\b${prefix.replace(/\s+/g, '\\s+')}\\s+([a-z]+)\\b`, 'i').exec(after);
      return found && ingForm(found[1].toLowerCase()) === m[0].split(/\s+/).at(-1).toLowerCase() ? `${prefix} ${found[1]}` : '';
    }, explanation: 'Use the base verb after intend to or will.', category: 'tense' },
  ];
  const items = [];
  for (const rule of rules) {
    if (rule.context && !rule.context.test(before)) continue;
    for (const match of before.matchAll(rule.pattern)) {
      const replacement = rule.make(match);
      if (!replacement || key(match[0]) === key(replacement)) continue;
      const phrase = key(replacement);
      // The model must actually propose the exact local repair; do not infer a
      // change from a coincidental existing copy elsewhere in its sentence.
      const otherText = before.slice(0, match.index) + before.slice(match.index + match[0].length);
      if (!phrase || !(` ${key(after)} `).includes(` ${phrase} `) || (` ${key(otherText)} `).includes(` ${phrase} `)) continue;
      items.push({ original: match[0], corrected_sentence: replacement, explanation: rule.explanation, error_category: rule.category, severity: 'moderate' });
    }
  }
  return items;
}

/** An authored rule only authorises the exact atomic replacement. */
export function atomicGrammarRule(original, corrected) {
  return atomicGrammarRepairs(original, corrected).find(item => key(item.original) === key(original) && key(item.corrected_sentence) === key(corrected)) ?? null;
}
