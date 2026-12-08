/**
 * Deterministic Rewrite-item equivalence and correction guards.
 *
 * A learner's own correct wording is accepted before any AI call. The same
 * equivalence check also decides whether a model correction is trustworthy:
 * a correction must stay on the authored key or one of its accepted answers,
 * so it cannot teach a different grammar form from the one the item practises.
 */
import { matchesGrammarAnswer } from './grammar-marking.mjs';
import { answerTokens, equivalentWithPhraseReorder, fullSentenceFor } from './answer-feedback.mjs';
import { isRecognisedPassiveParticiple, participleFor, verbForParticiple, verbForPast } from './past-participles.mjs';

export function matchesRewriteAnswer(candidates, answer) {
  return (candidates ?? []).some((candidate) =>
    typeof candidate === 'string'
    && (matchesGrammarAnswer(candidate, answer, true) || equivalentWithPhraseReorder(candidate, answer)),
  );
}

/** A correct first check or any second check is the final Rewrite answer. */
export function finalRewriteAttempts(history, isCorrect = (row) => row.correct === true) {
  if (!Array.isArray(history) || history.length === 0) return [];
  return history.slice(0, isCorrect(history[0]) ? 1 : 2);
}

/**
 * Find the target-form spans in an authored answer. Be conservative: if a
 * form is not recognised, do not tell the learner their grammar is right.
 * These rules use the required form rather than week/item IDs, so they apply to
 * later Rewrite items using the same structures as well.
 */
function targetEvidence(expected, requiredForm) {
  const text = expected.join(' ');
  const form = String(requiredForm ?? '').toLowerCase();
  const match = (pattern) => text.match(pattern)?.[0] ?? null;
  const evidence = [];
  let label = 'target grammar';
  if (/passive/.test(form)) {
    label = 'passive';
    const auxiliaries = /past passive/.test(form) ? '(?:was|were)'
      : /present passive/.test(form) ? '(?:am|is|are)' : '(?:am|is|are|was|were|be|been)';
    const passive = match(new RegExp(`\\b${auxiliaries}\\s+(?:[a-z]+ly\\s+)?[a-z]+\\b`));
    // Do not call an adjective, preposition or unrecognised word a correct
    // passive just because it follows was/is. Keep accepted participle forms.
    if (!passive || !isRecognisedPassiveParticiple(passive.split(' ').at(-1))) return null;
    evidence.push(passive);
  } else if (/present perfect continuous/.test(form)) {
    const verb = match(/\b(?:have|has) been [a-z]+ing\b/);
    if (!verb) return null;
    evidence.push(verb);
    if (/\bsince\b/.test(form)) evidence.push('since');
  } else if (/past perfect/.test(form)) {
    const verb = match(/\bhad (?:already )?[a-z]+\b/);
    if (!verb || !isRecognisedPassiveParticiple(verb.split(' ').at(-1))) return null;
    evidence.push(verb);
    if (/\balready\b/.test(form)) evidence.push('already');
    if (/\bwhen\b/.test(form)) {
      const clause = match(/\bwhen [a-z]+ [a-z]+\b/);
      if (!clause) return null;
      evidence.push(clause);
    }
  } else if (/while.*past continuous/.test(form)) {
    const clause = match(/\bwhile [a-z]+ (?:was|were) [a-z]+ing\b/);
    // The short event must still have its past-simple verb as well.
    const event = expected.find((word) => !['was', 'were', 'had'].includes(word) && (verbForPast(word) || /ed$/.test(word)));
    if (!clause || !event) return null;
    evidence.push(clause, event);
  } else if (/going to/.test(form)) {
    const verb = match(/\b(?:am|is|are) going to [a-z]+\b/);
    if (!verb) return null;
    evidence.push(verb);
  } else if (/will/.test(form) && /as soon as/.test(form)) {
    const main = match(/\bwill [a-z]+\b/);
    const clause = match(/\bas soon as [a-z]+ [a-z]+\b/);
    if (!main || !clause) return null;
    evidence.push(main, clause);
  } else if (/present continuous/.test(form)) {
    const verb = match(/\b(?:am|is|are) [a-z]+ing\b/);
    if (!verb) return null;
    evidence.push(verb);
  } else if (/don't have to|do not have to/.test(form)) {
    const verb = match(/\b(?:do|does) not have to [a-z]+\b/);
    if (!verb) return null;
    evidence.push(verb);
  } else if (/mustn't|must not/.test(form)) {
    const verb = match(/\bmust not [a-z]+\b/);
    if (!verb) return null;
    evidence.push(verb);
  } else if (/could i/.test(form)) {
    const verb = match(/\bcould i [a-z]+\b/);
    if (!verb) return null;
    evidence.push(verb);
  } else return null;
  return { label, spans: evidence };
}

/**
 * Diagnose omitted content only when the learner's words are an exact
 * subsequence of an authored answer AND its required grammar is still present.
 * Nothing in this result contains the full authored answer.
 */
export function rewriteContentOmission({ answer, candidates, requiredForm }) {
  const actual = answerTokens(answer);
  if (!actual.length) return null;
  const actualText = actual.join(' ');
  let best = null;
  for (const candidate of candidates ?? []) {
    const expected = answerTokens(candidate);
    if (expected.length <= actual.length) continue;
    const evidence = targetEvidence(expected, requiredForm);
    if (!evidence || evidence.spans.some((span) => !(` ${actualText} `.includes(` ${span} `)))) continue;
    let index = 0;
    const missing = [];
    let run = [];
    for (const word of expected) {
      if (actual[index] === word) {
        if (run.length) missing.push(run.join(' '));
        run = [];
        index += 1;
      } else run.push(word);
    }
    if (run.length) missing.push(run.join(' '));
    if (index !== actual.length || !missing.length) continue;
    const count = expected.length - actual.length;
    if (!best || count < best.count) best = { label: evidence.label, form: evidence.spans[0], missing, count };
  }
  if (!best) return null;
  return {
    message: `Your ${best.label} is right: ${best.form} ✓. Now add the rest of the sentence: ${best.missing.join(', ')}.`,
    missing: best.missing,
  };
}

/**
 * A narrow, high-confidence active clause cannot satisfy a passive task. Do
 * not make assumptions about unfamiliar phrasing: leave that to the model.
 */
export function clearlyActiveForPassive(answer, requiredForm) {
  if (!/\bpassive\b/i.test(String(requiredForm ?? ''))) return false;
  const text = answerTokens(answer).join(' ');
  if (/\b(?:am|is|are|was|were|be|been|being|get|gets|got)\b/.test(text)) return false;
  const active = /\b(?:someone|somebody|people|they|he|she|we|i)\s+(?:(?:has|have|had)\s+)?([a-z]+)\b/g;
  return [...text.matchAll(active)].some((match) => {
    const verb = match[1];
    return Boolean(participleFor(verb) || verbForPast(verb) || verbForParticiple(verb) || /ed$/.test(verb));
  });
}

/** True when the model's correction stays on the key or an accepted answer. */
export function correctionMatchesKey(item, corrected) {
  const candidates = [item?.key, ...(item?.accepted ?? [])]
    .filter((value) => typeof value === 'string' && Boolean(value));
  if (!candidates.length || typeof corrected !== 'string' || !corrected.trim()) return false;
  return matchesRewriteAnswer(candidates, corrected);
}

/** The authored full sentence used when the model's correction is off-key. */
export function correctSentenceFor(item) {
  if (item?.key) return fullSentenceFor(item.context.prompt, item.key);
  return item?.accepted?.[0] ?? '';
}
