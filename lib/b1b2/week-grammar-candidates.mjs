import { weekGrammarStructures } from '../curriculum/week-grammar.mjs';

const SHORT_ADJECTIVES = 'big|cheap|clean|cold|cool|dark|easy|fast|hard|happy|high|hot|large|light|long|low|loud|nice|old|poor|pretty|quiet|rich|safe|short|slow|small|soft|strong|warm|weak|young';
const BASE_AFTER_BE = 'build|hold|make|know|see|give|take|write|find|call|show|keep|tell|do|eat|drink|speak|break|choose|bring|buy|teach|send|sell';
const MODALS = 'can|could|may|might|must|shall|should|will|would';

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
 */
export function findWeekGrammarCandidates(text, weekNumber, structures = weekGrammarStructures(weekNumber)) {
  const source = String(text ?? '');
  if (!source.trim()) return [];
  const labels = (Array.isArray(structures) ? structures : []).join(' ').toLowerCase();
  const candidates = [];

  // Small always-on set: malformed modal complements and be + common base form.
  collect(source, new RegExp(`\\b(?:${MODALS})\\s+(?:to\\s+|[a-z]+ing\\b|[a-z]+ed\\b)[a-z]*`, 'gi'), 'modal + base verb', candidates);
  collect(source, new RegExp(`\\b(?:am|is|are|was|were)\\s+(?:${BASE_AFTER_BE})\\b`, 'gi'), 'passive participle', candidates);
  collect(source, /\b(?:was|were)\s+(?:cook|clean|drive|help|paint|teach|translate|work)\s+(?:for|with|at|in|on)\b/gi, 'continuous action form', candidates);

  if (/comparative|superlative/.test(labels)) {
    collect(source, new RegExp(`\\bmore\\s+(?:${SHORT_ADJECTIVES})\\s+than\\b`, 'gi'), 'comparative', candidates);
    collect(source, new RegExp(`\\b(?:one of\\s+)?the\\s+most\\s+(?:${SHORT_ADJECTIVES})\\b`, 'gi'), 'superlative', candidates);
    collect(source, /\bthe\s+better\s+[a-z]+\b/gi, 'superlative', candidates);
  }
  if (/past habits|used to|would/.test(labels)) {
    collect(source, /\bwould\s*(?:,|-)?\s*[a-z]+ing\b/gi, 'would + base verb', candidates);
    collect(source, /\bused\s+to\s+[a-z]+(?:ing|ed)\b/gi, 'used to + base verb', candidates);
  }
  if (/present perfect/.test(labels)) {
    collect(source, /\b(?:i|you|we|they)\s+(?:live|work|know|study|stay|wait)\b[^.!?]{0,45}\b(?:for|since)\s+[^,.!?]{1,30}/gi, 'present perfect', candidates);
    collect(source, /\b(?:he|she|it)\s+(?:lives|works|knows|studies|stays|waits)\b[^.!?]{0,45}\b(?:for|since)\s+[^,.!?]{1,30}/gi, 'present perfect', candidates);
  }
  if (/past perfect|narrative tense/.test(labels)) {
    collect(source, /\b(?:i|you|he|she|it|we|they)\s+never\s+[a-z]+ed\b[^.!?]{0,45}\bbefore\b/gi, 'past perfect', candidates);
  }
  if (/passive/.test(labels)) {
    collect(source, /\b(?:it|this|that|the\s+[a-z]+)\s+(?:start(?:ed|s)?|begin|began)\b[^.!?]{0,60}\bby\s+(?:the\s+)?[a-z]+(?:\s+[a-z]+){0,2}/gi, 'passive with by-agent', candidates);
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
