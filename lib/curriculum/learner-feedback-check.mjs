/**
 * Content rules for learner-facing grammar feedback (all weeks).
 *
 * Every authored grammar item must follow, for its note (`reason`, plus the
 * optional `whyNot` / `acceptedWhy` notes):
 *  1. at most three sentences (recognising common abbreviations);
 *  2. the note never repeats the full sentence that is shown above it;
 *  3. no "you can also say …" aside unless the item accepts another answer;
 *  4. praise generation does not throw for the authored answer(s).
 * These run against every weeks-*-details bundle present in the repository,
 * so weeks 5–32 are covered automatically once authored.
 */
import { fullSentenceFor } from './answer-feedback.mjs';

/**
 * Count sentences the same way the review-tooling does for free text: a full
 * stop ends a sentence only when it is followed by a space and a capital, so
 * "2.5" and "p.m." stay inside their sentence. See splitSentences in
 * free-text-marking.mjs.
 */
export function countSentences(text) {
  if (typeof text !== 'string') return 0;
  return text
    .split(/(?<=[.!?])\s+(?=[A-Z"'\u2018\u2019(])/)
    .map((piece) => piece.trim())
    .filter(Boolean)
    .length;
}

const normalize = (value) => String(value ?? '')
  .toLowerCase()
  .replace(/[.,;:!?()'"“”‘’…\-–—]/g, '')
  .replace(/\s+/g, ' ')
  .trim();

/** The full sentence the feedback shows above the note, if it is meaningful. */
export function repeatedFullSentence(item) {
  if (!item?.prompt || item?.key === undefined) return null;
  const full = fullSentenceFor(item.prompt, item.key);
  if (!full) return null;
  const normalized = normalize(full);
  // Fewer than four words carries no real sentence to repeat ("No", "arrangement").
  if (normalized.split(' ').filter(Boolean).length < 4) return null;
  return { full, normalized };
}

const ASIDE = /you (?:can|could) also (?:say|put|write|use)|also accepted/i;

function acceptedAlternatives(item) {
  const accepted = item?.accepted;
  const flat = Array.isArray(accepted) ? accepted.flat(Infinity).filter((value) => typeof value === 'string' && value.trim()) : [];
  return flat;
}

/**
 * Audit one grammar item. Returns a list of issue strings (empty when fine).
 * `extraAlternatives` is an optional map id -> [accepted answers] applied on
 * top of the content bundle (the learner-side alternative list).
 */
export function auditGrammarItem(item, { extraAlternatives } = {}) {
  const issues = [];
  if (!item || typeof item !== 'object') return issues;
  const id = item.id ?? '(unknown)';
  const notes = [
    ['reason', item.reason],
    ...Object.entries(item.whyNot ?? {}).map(([option, note]) => [`whyNot["${option}"]`, note]),
    ...Object.entries(item.acceptedWhy ?? {}).map(([answer, note]) => [`acceptedWhy["${answer}"]`, note]),
  ];
  const repeated = repeatedFullSentence(item);
  for (const [field, note] of notes) {
    if (typeof note !== 'string' || !note.trim()) continue;
    const sentences = countSentences(note);
    if (sentences > 3) issues.push(`${id}: ${field} has ${sentences} sentences (max 3) — "${note}"`);
    if (repeated && normalize(note).includes(repeated.normalized)) {
      issues.push(`${id}: ${field} repeats the full sentence shown above it — "${note}"`);
    }
    if (field === 'reason' && ASIDE.test(note)) {
      const hasAlternative = acceptedAlternatives(item).length > 0 || (extraAlternatives?.get(item.id)?.length ?? 0) > 0;
      if (!hasAlternative) issues.push(`${id}: ${field} uses a "you can also say …" aside but the item accepts no alternative answer`);
    }
  }
  return issues;
}

/** Walk a details bundle and collect every object that looks like a grammar item. */
export function grammarItemsOfBundle(bundle) {
  const items = [];
  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) return node.forEach(walk);
    if (typeof node.id === 'string' && node.rule !== undefined && typeof node.prompt === 'string' && ('key' in node || 'answer_index' in node)) {
      items.push(node);
    }
    for (const value of Object.values(node)) walk(value);
  };
  walk(bundle);
  return items;
}

/** Audit all items in all discoverable details bundles. */
export function auditGrammarItems(bundles, { extraAlternatives } = {}) {
  const issues = [];
  for (const bundle of bundles) issues.push(...grammarItemsOfBundle(bundle).flatMap((item) => auditGrammarItem(item, { extraAlternatives })));
  return issues;
}
