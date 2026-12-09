/** Content gate for typed grammar: an item hint and equivalent key forms. */
import { markFixedGrammarAnswer } from './grammar-marking.mjs';

export const GENERIC_GRAMMAR_HINT = 'Check the subject and tense, using the verb in brackets.';

const SUBJECT = String.raw`(?:\b(?:i|you|she|he|we|they|it|there|what|who)\b|\b[A-Z][\p{L}]*(?:\s+[A-Z][\p{L}]*)?)`;

/** Safe surface variants used by the content check; no fuzzy matching. */
export function grammarKeyVariants(value) {
  if (typeof value !== 'string') return [];
  const variants = new Set([value]);
  const add = (text) => { if (text && text !== value) variants.add(text); };
  const contracted = value
    .replace(new RegExp(`${SUBJECT}\\s+will\\b`, 'gu'), (match) => match.replace(/\s+will$/, "'ll"))
    .replace(new RegExp(`${SUBJECT}\\s+am\\b`, 'gu'), (match) => match.replace(/\s+am$/, "'m"))
    .replace(new RegExp(`${SUBJECT}\\s+is\\b`, 'gu'), (match) => match.replace(/\s+is$/, "'s"))
    .replace(new RegExp(`${SUBJECT}\\s+are\\b`, 'gu'), (match) => match.replace(/\s+are$/, "'re"))
    .replace(new RegExp(`${SUBJECT}\\s+have\\b(?!\\s+to\\b)`, 'gu'), (match) => match.replace(/\s+have$/, "'ve"))
    .replace(new RegExp(`${SUBJECT}\\s+(had|would)\\b`, 'gu'), (match) => match.replace(/\s+(had|would)$/, "'d"))
    .replace(new RegExp(`${SUBJECT}\\s+do\\s+not\\b`, 'gu'), (match) => match.replace(/do\s+not$/, "don't"))
    .replace(/\bcannot\b/gi, "can't");
  add(contracted);
  const expanded = value
    .replace(/'ll\b/gi, ' will')
    .replace(/'m\b/gi, ' am')
    .replace(/'re\b/gi, ' are')
    .replace(/'ve\b/gi, ' have')
    .replace(/'d\b/gi, "'d")
    .replace(/\bcan't\b/gi, 'cannot')
    .replace(/\bdon't\b/gi, 'do not');
  add(expanded);
  add(value.replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim().toUpperCase());
  return [...variants];
}

/** Every authored typed fixed-answer item must be teachable on the first miss. */
export function typedGrammarContentIssues(details) {
  const issues = [];
  for (const week of details?.weeks ?? []) {
    for (const item of week.grammar?.practice?.items ?? []) {
      if (item.step === 'Use it' || item.options?.length !== 0) continue;
      if (typeof item.hint !== 'string' || !item.hint.trim() || item.hint.trim() === GENERIC_GRAMMAR_HINT) {
        issues.push({ week: week.number, id: item.id, message: 'missing an item-specific first-try hint' });
        continue;
      }
      const keys = Array.isArray(item.key) ? item.key : [item.key];
      for (let index = 0; index < keys.length; index += 1) {
        for (const variant of grammarKeyVariants(keys[index])) {
          const answer = Array.isArray(item.key) ? keys.map((key, part) => part === index ? variant : key) : variant;
          let correct;
          try { correct = markFixedGrammarAnswer(item, answer); } catch { correct = false; }
          if (!correct) issues.push({ week: week.number, id: item.id, message: `key variant is not recognised: ${variant}` });
        }
      }
    }
  }
  return issues;
}
