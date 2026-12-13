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
    { pattern: /\b(can|could|will|would|should|must)\s+([a-z]+ing|[a-z]+ed)\b/gi, make: m => {
      const found = new RegExp(`\\b${m[1]}\\s+([a-z]+)\\b`, 'i').exec(after);
      return found ? `${m[1]} ${found[1]}` : '';
    }, explanation: 'Use the base verb after a modal.', category: 'modal_verb' },
    { pattern: /\b(will)\s+cook\s+cooking\b/gi, make: m => `${m[1]} cook`, explanation: 'Use cook after will, not cook cooking.', category: 'tense' },
    { pattern: /\bpeople\s+who\s+likes\b/gi, make: () => 'people who like', explanation: 'Use like with the plural subject people.', category: 'subject_verb' },
    { pattern: /\bthis\s+make\b/gi, make: m => `${m[0].slice(0, 4)} makes`, explanation: 'Use makes with the singular subject this.', category: 'subject_verb' },
    { pattern: /\bwas\s+become\b/gi, make: () => 'became', explanation: 'Use became for the past simple, without was.', category: 'tense' },
    { pattern: /\bbuyed\b/gi, make: () => 'bought', explanation: 'The past form of buy is bought.', category: 'tense' },
    { pattern: /\bmore\s+better\b/gi, make: () => 'better', explanation: 'Use better without more.', category: 'other' },
    { pattern: /\bmore\s+hard\b/gi, make: () => 'harder', explanation: 'Use harder as the comparative form of hard.', category: 'other' },
    { pattern: /\bmore\s+(quiet|cheap|nice|pretty|easy|happy|big|hot)\s+than\b/gi, make: m => {
      const forms = { quiet: 'quieter', cheap: 'cheaper', nice: 'nicer', pretty: 'prettier', easy: 'easier', happy: 'happier', big: 'bigger', hot: 'hotter' };
      return `${forms[m[1].toLowerCase()]} than`;
    }, explanation: 'Use the -er comparative form with this short adjective.', category: 'other' },
    { pattern: /\b(?:the\s+most|most)\s+(quiet|cheap|nice|pretty|easy|happy|big|hot)\b/gi, make: m => {
      const forms = { quiet: 'quietest', cheap: 'cheapest', nice: 'nicest', pretty: 'prettiest', easy: 'easiest', happy: 'happiest', big: 'biggest', hot: 'hottest' };
      return `${/^the\b/i.test(m[0]) ? 'the ' : ''}${forms[m[1].toLowerCase()]}`;
    }, explanation: 'Use the -est superlative form with this short adjective.', category: 'other' },
    { pattern: /\bthe\s+better\s+([a-z]+)\b/gi, make: m => `the best ${m[1]}`, explanation: 'Best is the superlative form of good.', category: 'other' },
    { pattern: /\bwould\s*(?:,|-)?\s*([a-z]+)ing\b/gi, make: () => {
      const found = /\bwould\s+([a-z]+)\b/i.exec(after);
      return found ? `would ${found[1]}` : '';
    }, explanation: 'Use would plus the base verb for a past habit.', category: 'tense' },
    { pattern: /\b(I|you|we|they)\s+(live|work|know|study|stay|wait)\b[^.!?]{0,45}\b(for|since)\s+[^,.!?]{1,30}/gi, make: m => {
      const subject = m[1].toLowerCase();
      const form = subject === 'i' ? "(?:i've|i have)" : `${subject}(?:'ve| have)`;
      const found = new RegExp(`\\b${form}\\s+[a-z]+\\b[^.!?]{0,45}\\b${m[3]}\\s+[^,.!?]{1,30}`, 'i').exec(after);
      return found?.[0] ?? '';
    }, explanation: 'Use the present perfect with for or since for a state continuing until now.', category: 'tense' },
    { pattern: /\b(I|you|he|she|it|we|they)\s+never\s+[a-z]+ed\b[^.!?]{0,45}\bbefore\b/gi, make: m => {
      const found = new RegExp(`\\b${m[1]}\\s+had\\s+never\\s+[a-z]+ed\\b[^.!?]{0,45}\\bbefore\\b`, 'i').exec(after);
      return found?.[0] ?? '';
    }, explanation: 'Use had plus the past participle (had gone) for an earlier past experience.', category: 'tense' },
    { pattern: /\b(am|is|are|was|were)\s+(build|hold)\b/gi, make: m => {
      const participle = m[2].toLowerCase() === 'build' ? 'built' : 'held';
      return new RegExp(`\\b${m[1]}\\s+${participle}\\b`, 'i').exec(after)?.[0] ?? '';
    }, explanation: 'Use be plus the past participle (was built) in the passive.', category: 'tense' },
    { pattern: /\b(was|were)\s+(cook|clean|drive|help|paint|teach|translate|work)\b/gi, make: m => {
      const progressive = ingForm(m[2].toLowerCase());
      return new RegExp(`\\b${m[1]}\\s+${progressive}\\b`, 'i').exec(after)?.[0] ?? '';
    }, explanation: 'Use was or were plus the -ing form for an action in progress.', category: 'tense' },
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
