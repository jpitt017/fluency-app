/**
 * Content rules for learner-facing grammar feedback (all weeks).
 *
 * Every authored grammar item must follow, for its note (`reason`, plus the
 * optional `whyNot` / `acceptedWhy` notes):
 *  1. at most three sentences (recognising common abbreviations);
 *  2. the note never repeats the full sentence shown above it, except a short
 *     accepted-answer example after "Tip:";
 *  3. no "you can also say …" aside unless the item accepts another answer;
 *  4. praise generation does not throw for the authored answer(s).
 *  5. "Correct + tip": an accepted alternative in a different form family
 *     explains why that answer is right. It never sends the learner back to
 *     the key or tells them to practise the other form.
 * These run against every weeks-*-details bundle present in the repository,
 * so weeks 5–32 are covered automatically once authored.
 */
import { fullSentenceFor } from './answer-feedback.mjs';
import { detectFamily } from './learner-form-detection.mjs';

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

/** Accepted-answer notes are explanations, not corrections. */
const CORRECTIVE_ACCEPTED_NOTE = /\b(?:also\s+practise|practise\s*:|use\s+the\s+(?:other|key|target)|instead|rather\s+than|so\s+we\s+use|you\s+should\s+use)\b/iu;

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
    const acceptedTipExample = field.startsWith('acceptedWhy[') && /\bTip:/iu.test(note);
    if (repeated && !acceptedTipExample && normalize(note).includes(repeated.normalized)) {
      issues.push(`${id}: ${field} repeats the full sentence shown above it — "${note}"`);
    }
    if (field === 'reason' && ASIDE.test(note)) {
      const hasAlternative = acceptedAlternatives(item).length > 0 || (extraAlternatives?.get(item.id)?.length ?? 0) > 0;
      if (!hasAlternative) issues.push(`${id}: ${field} uses a "you can also say …" aside but the item accepts no alternative answer`);
    }
  }
  // Rule 5 — Correct + tip: every note for an accepted answer explains why
  // that answer works. A different form family also needs a note; equivalent
  // contractions, reorderings and synonyms do not need one.
  const alternatives = new Set(acceptedAlternatives(item));
  for (const answer of extraAlternatives?.get(item.id) ?? []) alternatives.add(answer);
  for (const [answer, note] of Object.entries(item.acceptedWhy ?? {})) {
    if (typeof note === 'string' && CORRECTIVE_ACCEPTED_NOTE.test(note)) {
      issues.push(`${id}: acceptedWhy["${answer}"] tells the learner to use another form instead of explaining why this answer is right — "${note}"`);
    }
  }
  const targetFamily = detectFamily(item, item.key);
  for (const alternative of alternatives) {
    if (detectFamily(item, alternative) === targetFamily) continue;
    const note = item.acceptedWhy?.[alternative];
    if (typeof note !== 'string' || !note.trim() || normalize(note) === normalize(alternative)) {
      issues.push(`${id}: alternative "${alternative}" is a different form from the target and needs an acceptedWhy note explaining why it is right`);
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
