import { weekGrammarStructures } from '../curriculum/week-grammar-structures.mjs';
import { structureProfiles } from '../curriculum/week-grammar-profiles.mjs';
import { phraseFinderPatternsForWeek } from '../curriculum/phrase-error-finders.mjs';
import {
  NOW_OR_ROUTINE_MARKER,
  PAST_CONTEXT_VERBS,
  clauseSpans,
  pastTimeClauses,
} from '../curriculum/atomic-grammar-repairs.mjs';
import { NOT_ED_FORM } from '../curriculum/must-guess.mjs';

const SHORT_ADJECTIVES = 'big|cheap|clean|cold|cool|dark|easy|fast|hard|happy|high|hot|large|light|long|low|loud|nice|old|poor|pretty|quiet|rich|safe|short|slow|small|soft|strong|warm|weak|young';
const BASE_AFTER_BE = 'build|hold|make|know|see|give|take|write|find|call|show|keep|tell|do|eat|drink|speak|break|choose|bring|buy|teach|send|sell';
const MODALS = 'can|could|may|might|must|shall|should|will|would';
// B1/D1: a modal takes a base verb, so an irregular past after a modal is an
// error ("can bought" → "can buy") the old ing/ed finder could not see.
const MODAL_IRREGULAR_PAST = 'went|bought|ate|saw|did|had|made|took|gave|got|said|told|found|thought|knew|felt|left|brought|taught|caught|began|broke|chose|came|drove|flew|grew|heard|held|kept|lost|met|paid|ran|sang|sat|spoke|stole|wore|wrote|read|led|sold|sent|spent|built|swam|woke|shot|shut|set|cut|put|hit|cost|spread|forgot|drank|swore|tore|wound';
const SINCE_PERIOD = /\bsince\s+(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|a|an)\s+(?:days?|weeks?|months?|years?)\b/i;

function collect(text, pattern, kind, output) {
  for (const match of text.matchAll(pattern)) {
    const span = match[0].trim();
    if (!span) continue;
    const start = (match.index ?? 0) + match[0].indexOf(span);
    output.push({ kind, span, start, end: start + span.length });
  }
}

/**
 * High-precision candidate finders. They identify learner spans for the model
 * to inspect; they never generate or apply a correction.
 *
 * Each week runs the small always-on set plus its own structure finders: the
 * deterministic patterns the week-grammar profile carries for the syllabus
 * structures of that week (task 34d part 2 · B1).
 */
export function findWeekGrammarCandidates(text, weekNumber, structures = weekGrammarStructures(weekNumber)) {
  const source = String(text ?? '');
  if (!source.trim()) return [];
  const labels = (Array.isArray(structures) ? structures : []).join(' ').toLowerCase();
  const candidates = [];

  // Small always-on set: malformed modal complements and be + common base form.
  collect(source, new RegExp(`\\b(?:${MODALS})\\s+(?:to\\s+|[a-z]+ing\\b|${NOT_ED_FORM}[a-z]+ed\\b)[a-z]*`, 'gi'), 'modal + base verb', candidates);
  collect(source, new RegExp(`\\b(?:${MODALS})\\s+(?:${MODAL_IRREGULAR_PAST})\\b`, 'gi'), 'modal + base verb', candidates);
  collect(source, new RegExp(`\\b(?:am|is|are|was|were)\\s+(?:${BASE_AFTER_BE})\\b`, 'gi'), 'passive participle', candidates);
  collect(source, /\b(?:was|were)\s+(?:cook|clean|drive|help|paint|teach|translate|work)\s+(?:for|with|at|in|on)\b/gi, 'continuous action form', candidates);
  // Result vs contrast: "small so it has …" links a contrast with so.
  collect(source, /\b(?:is|are|was|were)\s+[a-z]+\s+so\s+(?:it|they|he|she)\s+(?:has|have)\b/gi, 'linker: so or but', candidates);
  // A finished past time expression with a present-tense verb in its own
  // clause: "last spring … we spend five days" needs the past simple. The
  // clause (not a fixed character window) decides, so a marker in one clause
  // never proposes a verb in a neighbouring clause and a routine clause stays
  // untouched.
  const { clauses, flags } = pastTimeClauses(source);
  const subjectVerb = new RegExp(`\\b(?:i|you|we|they|he|she|it)\\s+(?:${PAST_CONTEXT_VERBS})\\b`, 'gi');
  const coordinatedVerb = new RegExp(`\\b(?:and|or)\\s+(?:${PAST_CONTEXT_VERBS})\\b`, 'gi');
  for (let index = 0; index < clauses.length; index += 1) {
    if (!flags[index]) continue;
    const clause = clauses[index].text;
    for (const match of clause.matchAll(subjectVerb)) {
      const span = match[0].trim();
      const start = clauses[index].start + (match.index ?? 0);
      candidates.push({ kind: 'past time + present verb', span, start, end: start + span.length });
    }
    for (const match of clause.matchAll(coordinatedVerb)) {
      const span = match[0].trim();
      const start = clauses[index].start + (match.index ?? 0);
      candidates.push({ kind: 'past time + present verb', span, start, end: start + span.length });
    }
  }

  if (/comparative|superlative/.test(labels)) {
    collect(source, new RegExp(`\\bmore\\s+(?:${SHORT_ADJECTIVES})\\s+than\\b`, 'gi'), 'comparative', candidates);
    collect(source, new RegExp(`\\b(?:one of\\s+)?the\\s+most\\s+(?:${SHORT_ADJECTIVES})\\b`, 'gi'), 'superlative', candidates);
    collect(source, /\bthe\s+better\s+[a-z]+\b/gi, 'superlative', candidates);
  }
  if (/past habits|used to|would/.test(labels)) {
    collect(source, /\bwould\s*(?:,|-)?\s*[a-z]+ing\b/gi, 'would + base verb', candidates);
    collect(source, /\bused\s+to\s+[a-z]+(?:ing|ed)\b/gi, 'used to + base verb', candidates);
  }
  // Present simple with a for/since duration, clause by clause: the window
  // stops at a comma, so a repair proposal never spans two clauses, and a
  // routine marker in the same clause marks a habit, not a duration up to now.
  const durationPeriod = /\b(?:for|since)\s+(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|a|an)\s+(?:days?|weeks?|months?|years?)\b/i;
  const durationSincePoint = /\bsince\s+(?:\d{4}|last\s+\w+|january|february|march|april|may|june|july|august|september|october|november|december|monday|tuesday|wednesday|thursday|friday|saturday|sunday|i was|he was|she was|we were|they were|childhood)\b/i;
  if (/present perfect/.test(labels)) {
    for (const [clauseStart, clauseEnd] of clauseSpans(source)) {
      const clause = source.slice(clauseStart, clauseEnd);
      if (!durationPeriod.test(clause) && !durationSincePoint.test(clause)) continue;
      if (!SINCE_PERIOD.test(clause) && durationPeriod.test(clause) && NOW_OR_ROUTINE_MARKER.test(clause)) continue;
      for (const pattern of [
        new RegExp(`\\b(?:i|you|we|they)\\s+(?:live|work|know|study|stay|wait)\\b[^,.!?]{0,45}\\b(?:for|since)\\s+[^,.!?]{1,30}`, 'gi'),
        new RegExp(`\\b(?:he|she|it)\\s+(?:lives|works|knows|studies|stays|waits)\\b[^,.!?]{0,45}\\b(?:for|since)\\s+[^,.!?]{1,30}`, 'gi'),
      ]) {
        for (const match of clause.matchAll(pattern)) {
          const span = match[0].trim();
          if (!span) continue;
          const start = clauseStart + (match.index ?? 0) + match[0].indexOf(span);
          candidates.push({ kind: 'present perfect', span, start, end: start + span.length });
        }
      }
    }
  }
  if (/past perfect|narrative tense/.test(labels)) {
    collect(source, /\b(?:i|you|he|she|it|we|they)\s+never\s+[a-z]+ed\b[^,.!?]{0,45}\bbefore\b/gi, 'past perfect', candidates);
  }
  if (/passive/.test(labels)) {
    collect(source, /\b(?:it|this|that|the\s+[a-z]+)\s+(?:start(?:ed|s)?|begin|began)\b[^,.!?]{0,60}\bby\s+(?:the\s+)?[a-z]+(?:\s+[a-z]+){0,2}/gi, 'passive with by-agent', candidates);
  }

  // B1: the week's own structure profiles carry their finder patterns, so a
  // week checks exactly its structures (plus the always-on set above) — for
  // every week 1–32, including the mixed-review weeks.
  for (const profile of structureProfiles(Array.isArray(structures) ? structures : [])) {
    for (const finder of profile.finderPatterns ?? []) {
      collect(source, new RegExp(finder.pattern, finder.flags ?? 'g'), finder.kind, candidates);
    }
  }

  // A2 (34e): phrase-level finders for every plan line and key phrase of the
  // week. They propose spans only; the verifier and guards decide.
  for (const finder of phraseFinderPatternsForWeek(weekNumber)) {
    collect(source, new RegExp(finder.pattern, finder.flags ?? 'g'), finder.kind, candidates);
  }

  const seen = new Set();
  return candidates
    .sort((a, b) => a.start - b.start || a.end - b.end)
    .filter((item) => {
      const key = `${item.start}:${item.end}:${item.kind}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

export function candidateChecklist(candidates) {
  return (Array.isArray(candidates) ? candidates : []).map(({ kind, span }) => ({ kind, phrase: span }));
}
