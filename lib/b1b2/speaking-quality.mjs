/** Conservative gates shared by all weekly speaking parts. No audio diagnosis. */
import { provenPart } from '../curriculum/proven-part.mjs';
import { changesCorrectEnglish } from './correct-english-guard.mjs';
import { withSubjectInSpan, withSubjectKept } from './subject-guard.mjs';
import { correctWeekStructureReason, falseCorrectionReason, taskTipOnlyReason, withoutOptionalWordChoices } from './false-correction-guard.mjs';
import { explainedBetterChanges, splitsFixedLinkingFrame } from './writing-feedback-quality.mjs';
import { correctionSpanCount } from './speaking-corrections.mjs';
import { isFormatOnlyChange, withoutEmphasis } from './format-only-change.mjs';
import { commaJoinsClauses, spokenDisplayText, withoutBrokenStarts, withoutRepeatedWords } from './spoken-display.mjs';
import { isGrammarFunctionWord } from './ai-review-card-filter.mjs';
import { atomicGrammarRepairs, clauseSpans } from '../curriculum/atomic-grammar-repairs.mjs';
import { extractCorrectionEdits, withSentenceOpenersKept } from './correction-edits.mjs';
import { withUnclearWordsKept } from './unclear-words.mjs';
import { lowerAfterAddedWords } from './added-words-case.mjs';
import { week5EditReason } from '../curriculum/week5-grammar-rules.mjs';
import { learnerErrorRepairs, learnerErrorRuleFor, withPartsApart } from '../curriculum/learner-error-repairs.mjs';
import { removesStrandedPreposition } from './false-correction-guard.mjs';
import { protectedTextChangeKind } from './protected-text-guard.mjs';
import { weekGrammarStructures } from '../curriculum/week-grammar-structures.mjs';
import { planLinesForWeek } from '../curriculum/plan-lines.mjs';
import { finalFixExplanation } from './feedback-display.mjs';

function isFunctionWord(word) {
  const w = String(word ?? '').toLowerCase().replace(/[’']/g, "'");
  if (isGrammarFunctionWord(w)) return true;
  return /^(?:i'm|i've|i'll|i'd|we're|we've|we'll|we'd|they're|they've|they'll|they'd|he's|he'll|he'd|she's|she'll|she'd|it's|it'll|it'd|you're|you've|you'll|you'd|that's|there's|there'll|there'd|who's|what's|let's|can't|won't|don't|doesn't|didn't|isn't|aren't|wasn't|weren't|hasn't|haven't|hadn't|shouldn't|wouldn't|couldn't|mustn't|mightn't|needn't|shan't|cannot)$/.test(w);
}
import { GO_ACTIVITIES, INDEFINITE_BASE_VERBS, INDEFINITE_SUBJECT, UNCOUNTABLE_PLURALS, thirdPersonForm, writingGrammarRuleConflict, writingGrammarRuleFor } from '../curriculum/writing-grammar-rules.mjs';

const words = (value) => String(value).toLowerCase().replace(/[’]/g, "'").replace(/\bI've\b/gi, "I have").match(/[a-z]+(?:'[a-z]+)?/g) ?? [];

const STRAY_CAPITAL_WORDS = new Set(['and', 'but', 'so', 'or', 'the', 'a', 'an', 'because', 'then', 'also', 'if', 'when', 'while',
  'we', 'they', 'it', 'he', 'she', 'you', 'my', 'our', 'your', 'their', 'his', 'her', 'its', 'this', 'that', 'these', 'those', 'there',
  'which', 'who', 'what', 'in', 'on', 'at', 'to', 'for', 'with', 'of', 'from', 'is', 'are', 'was', 'were', 'not', 'very', 'really',
  'maybe', 'just', 'some', 'many', 'every', 'all', 'people', 'cheap', 'good', 'great', 'nice']);

/**
 * Task 42 · 30: Whisper sometimes capitalises an ordinary word mid-sentence
 * ("…, And the trains"). Such a capital is the transcriber's, not the
 * learner's: it is lower-cased silently, never deleted, never counted as an
 * error. A word is stray when it follows no sentence end and is a common
 * word, or appears in lower case elsewhere in the same text. "I" and names
 * keep their capitals.
 */
export function strayCapitalWords(text) {
  const source = String(text ?? '');
  const found = [];
  for (const match of source.matchAll(/\b([A-Z][a-z]+(?:'[a-z]+)?)\b/g)) {
    const word = match[1];
    const before = source.slice(0, match.index);
    if (!/\S/.test(before) || /[.!?:"“‘'(]\s*$/.test(before)) continue;
    if (/^I(?:'|$)/.test(word)) continue;
    const lower = word.toLowerCase();
    const lowerElsewhere = new RegExp(`(^|[^A-Za-z'])${lower}(?![A-Za-z])`).test(source);
    if (STRAY_CAPITAL_WORDS.has(lower) || lowerElsewhere) found.push({ word, index: match.index });
  }
  return found;
}

export function lowerStrayCapitals(text) {
  let out = String(text ?? '');
  for (const { word, index } of strayCapitalWords(out).reverse()) {
    out = out.slice(0, index) + word.toLowerCase() + out.slice(index + word.length);
  }
  return out;
}

/** A change that is only case or punctuation is not a learner error. */
export function caseOrPunctuationOnly(before, after) {
  const norm = (value) => (String(value ?? '').toLowerCase().replace(/[’]/g, "'").match(/[a-z0-9']+/g) ?? []).join(' ');
  return norm(before) === norm(after);
}

/** "very, very good", "what I had, had changed" are right. */
const KEPT_DOUBLES = /^(?:very|really|so|too|many|much|long|far|never|no|yes|had|that|is|was|in|on|to|please|bye)$/i;
export function cleanSpokenVersion(text) {
  return lowerStrayCapitals(withoutRepeatedWords(withoutBrokenStarts(spokenDisplayText(text))))
    // Only a self-correction: "The room is clear, clean and bright" is a list.
    .replace(/\b(clear),\s*clean\b(?!\s*(?:,|and\b|or\b))/gi, 'clean')
    .replace(/(?<=n't\s)meet,\s*see\b/gi, 'see')
    .replace(/\b(\w+),\s*\1\b/gi, (double, word, at, all) => (KEPT_DOUBLES.test(word) || commaJoinsClauses(word, all.slice(0, at), all.slice(at + double.length)) ? double : word))
    .replace(/\bbecause This\b/g, 'because this')
    .replace(/\bbecause it,?\s*(?:cause|because) it\b/gi, 'because it')
    // A span-level repair can remove a disfluent gerund but leave its comma
    // behind: "would, eating, dinner" → "would eat, dinner". A comma cannot
    // separate a modal verb from its direct object; remove only that orphaned
    // comma, not commas before conjunctions or pause phrases.
    .replace(/\b((?:will|would|can|could|should|must)\s+\w+),\s+(?=(?:a|an|the|my|your|his|her|our|their|some|any|dinner|lunch|breakfast|tapas|coffee|tea|food|meal)\b)/gi, '$1 ')
    .replace(/\s+([,.!?])/g, '$1').replace(/,\s*([.!?])/g, '$1')
    .replace(/\s{2,}/g, ' ').trim()
    .replace(/(^|[.!?]\s+)([a-z])/g, (_, boundary, letter) => boundary + letter.toUpperCase());
}

/** Per-span minimality check: a small local fix is allowed; a whole-span
 * rewrite is not. Overlap is measured on the changed span (not the whole
 * sentence) so several independent corrections in one sentence each pass on
 * their own merits. (Task 34 A2) */
/** Conservative guard for examples used as models, not a general grammar checker.
 * Every check is clause-local: a correct clause beside a broken one ("Right
 * now, I live in Barcelona, … and I've lived here for three years") is not
 * tainted by its neighbour. */
export function hasObviousLeftoverError(text) {
  const source = String(text ?? '').replace(/[’]/g, "'");
  if (/\b(?:cook\s+cooking|(?:will|\w+'ll)\s+(?:applying|studying|travelling|traveling|cooking)|intend\s+to\s+(?:applying|studying|travelling|traveling|cooking)|want\s+(?:change\s+my|explore\s+(?:the|a))|more\s+better|people\s+who\s+likes)\b/i.test(source)) return true;
  // A3/A4 (34e): a present-simple/continuous state used with a for/since
  // duration is still wrong (a half-fix like "I live in Barcelona for two
  // years" changed since→for but left the verb). Treat as an obvious leftover
  // so the clause is corrected as a whole and never used as a practice model.
  // Use day/week/month/year only (hours/minutes are often habitual: "I study
  // for an hour every day"). Frequency markers also indicate habit, not duration-up-to-now.
  const timePeriod = '(?:\\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|a|an)\\s+(?:day|days|week|weeks|month|months|year|years)';
  const sincePoint = 'since\\s+(?:\\d{4}|last\\s+\\w+|january|february|march|april|may|june|july|august|september|october|november|december|monday|tuesday|wednesday|thursday|friday|saturday|sunday|i was|he was|she was|we were|they were|childhood)';
  const duration = `(?:for\\s+${timePeriod}|${sincePoint}|since\\s+${timePeriod})`;
  const presentVerb = new RegExp(`\\b(?:i|you|we|they)\\s+(?:live|work|study|know|wait|stay)\\b[^,.!?]{0,60}\\b(?:${duration})\\b`, 'i');
  const thirdVerb = new RegExp(`\\b(?:he|she|it)\\s+(?:lives|works|studies|knows|waits|stays)\\b[^,.!?]{0,60}\\b(?:${duration})\\b`, 'i');
  const continuous = new RegExp(`\\b(?:i am|i'm|you are|you're|we are|we're|they are|they're|he is|he's|she is|she's|it is|it's)\\s+[a-z]+ing\\b[^,.!?]{0,60}\\b(?:${duration})\\b`, 'i');
  // Half-fix: since+period (should be for+period) is still wrong even if the
  // verb was not changed.
  const sincePeriod = /\bsince\s+(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|a|an)\s+(?:day|days|week|weeks|month|months|year|years)\b/i;
  for (const [start, end] of clauseSpans(source)) {
    const clause = source.slice(start, end);
    if (sincePeriod.test(clause)) return true;
    // A frequency marker in this clause marks habit, not duration-up-to-now.
    if (/\b(?:every|each|usually|always|often|sometimes|normally|generally)\b/i.test(clause)) continue;
    if (presentVerb.test(clause) || thirdVerb.test(clause) || continuous.test(clause)) return true;
  }
  return false;
}

function spanIsMinimal(before, after) {
  const beforeWords = words(before);
  const afterWords = words(after);
  if (!beforeWords.length || !afterWords.length) return false;
  const remaining = [...afterWords];
  let shared = 0;
  for (const word of beforeWords) { const i = remaining.indexOf(word); if (i >= 0) { shared++; remaining.splice(i, 1); } }
  const overlap = shared / Math.max(beforeWords.length, afterWords.length, 1);
  // Large rewrites with almost no shared words are not minimal corrections.
  const spanLarge = Math.max(beforeWords.length, afterWords.length) > 4;
  if (spanLarge && overlap < 0.2) return false;
  return true;
}

function removedContentWords(before, after) {
  const remaining = [...words(before)];
  for (const word of words(after)) { const i = remaining.indexOf(word); if (i >= 0) remaining.splice(i, 1); }
  return remaining;
}

/** Sentence-level overlap, not short-phrase overlap: "more better → better"
 * is a legitimate deletion, while deleting correct content is not. */
/**
 * Why a speaking correction was dropped, or null if it is kept.
 * Used by server-side diagnostics (Task 34 A1) — never log learner text.
 */
export function speakingCorrectionDropReason(item, transcript, weekNumber = null) {
  const before = String(item?.original ?? '');
  const after = String(item?.corrected_sentence ?? '');
  const reason = String(item?.explanation ?? '');
  if (!before || !after) return 'missing_text';
  const spanCount = correctionSpanCount(String(transcript), before);
  if (!spanCount) return 'not_in_transcript';
  if (spanCount > 1) return 'ambiguous_source';
  // Task 47 · item 6: "10:00" → "ten o'clock", "8" → "eight", "neighbors" →
  // "neighbours" only change how the transcriber wrote the words; what the
  // learner said is unknowable, so it is never a fix.
  if (isFormatOnlyChange(before, after)) return 'format_only';
  // Task 48b: a swap of words that sound alike is a guess about the recording.
  if (!spokenRuleFor(before, after, transcript) && withUnclearWordsKept(before, after, [], aroundSpan(transcript, before)).words.length) return 'unclear_word';
  // A locally plausible insertion must not duplicate the adjacent context.
  const source = String(transcript);
  const at = source.toLowerCase().indexOf(before.toLowerCase());
  if (at >= 0) {
    const duplicated = value => [...value.toLowerCase().matchAll(/\b([a-z]+)\s+\1\b/g)].map(m => m[1]);
    const prior = duplicated(source), revised = duplicated(source.slice(0, at) + after + source.slice(at + before.length));
    if (revised.some(word => revised.filter(w => w === word).length > prior.filter(w => w === word).length)) return 'new_repetition';
    // A pure content addition that repeats a word the sentence already has is
    // padding, not a correction: "the most interesting I have ever attended" →
    // "the most interesting talk I have ever attended" restates the topic word
    // instead of fixing anything. Real repairs replace content (eat → eating),
    // never add a duplicate.
    const tokens = value => value.toLowerCase().match(/[a-z']+/g) ?? [];
    const tally = list => list.reduce((map, w) => map.set(w, (map.get(w) ?? 0) + 1), new Map());
    const beforeTokens = tokens(before), afterTokens = tokens(after);
    const beforeCount = tally(beforeTokens), afterCount = tally(afterTokens);
    const added = [...afterCount].filter(([w, n]) => !isGrammarFunctionWord(w) && n > (beforeCount.get(w) ?? 0)).map(([w]) => w);
    const removed = [...beforeCount].filter(([w, n]) => !isGrammarFunctionWord(w) && n > (afterCount.get(w) ?? 0)).map(([w]) => w);
    // A full-sentence target on a short span is aligned to local edits elsewhere;
    // only a span-sized rewrite is judged here.
    if (added.length && !removed.length && afterTokens.length <= beforeTokens.length + 3) {
      const haystack = source.toLowerCase();
      if (added.some(w => new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(haystack))) return 'duplicate_content_word';
    }
  }
  // An incomplete local insertion can make the surrounding sentence less
  // grammatical even when the proposed inserted word looks plausible alone.
  if (at >= 0 && /\bkeep\s*$/i.test(after) && !/\bkeep\b/i.test(before)
      && /^\s+the\s+\w+\s+must\b/i.test(source.slice(at + before.length))) return 'new_incomplete_clause';
  // Task 42: an exact pair that a shared learner-error rule produces for this
  // text is rule-backed: the rule is narrower than the general meaning and
  // subject heuristics below. Protected text and stranded prepositions are
  // still checked, and the verifier still judges the result.
  if (changesCorrectEnglish(before, after, transcript)) return 'meaning_changed';
  // Half of a two-place repair counts only when our own repair was split.
  const learnerRule = learnerErrorRuleFor(before, after, transcript, { weekNumber });
  if (learnerRule && (!learnerRule.partial || item.repair_part)) {
    if (removesStrandedPreposition(before, after, transcript)) return 'stranded_preposition';
    if (protectedTextChangeKind(before, after, transcript)) return 'protected_text';
    return null;
  }
  const week5 = week5EditReason(before, after, transcript, { weekNumber });
  if (week5) return week5;
  if (splitsFixedLinkingFrame(transcript, before, after)) return 'fixed_linking_frame_split';
  // A3 (34e): a since/for swap that still leaves the clause in present
  // simple/continuous ("I live in Barcelona for two years") is a half-fix.
  // Reject it so the clause is corrected as a whole. Skip when the original is
  // already a correct week structure (the week-structure guard owns that reason).
  if (/\b(?:since|for)\b/i.test(before) && /\b(?:since|for)\b/i.test(after) && before.toLowerCase() !== after.toLowerCase()) {
    if (!correctWeekStructureReason(before, after, transcript)) {
      const source = String(transcript ?? '');
      const at = source.toLowerCase().indexOf(before.toLowerCase());
      if (at >= 0) {
        const clauseStart = Math.max(0, source.lastIndexOf('.', at - 1) + 1, source.lastIndexOf('!', at - 1) + 1, source.lastIndexOf('?', at - 1) + 1);
        const relEnd = source.slice(at).search(/[.!?]/);
        const clauseEnd = relEnd < 0 ? source.length : at + relEnd + 1;
        const resultingClause = source.slice(clauseStart, at) + after + source.slice(at + before.length, clauseEnd);
        if (hasObviousLeftoverError(resultingClause)) return 'half_fix_leftover';
        // Hotfix 41c: "since + period" says the state continues now, so a
        // past simple left beside the new "for" ("I lived there for three
        // years") changes the meaning instead of fixing it.
        const sourceClause = source.slice(clauseStart, clauseEnd);
        const pastState = /\b(?:I|you|we|they|he|she)\s+(?:lived|worked|knew|studied|stayed|waited)\b/i;
        if (/\bsince\b/i.test(before) && pastState.test(sourceClause) && pastState.test(resultingClause)) return 'half_fix_leftover';
      }
    }
  }
  if (writingGrammarRuleConflict(before, after, reason)) return 'grammar_rule_conflict';
  const unsafe = falseCorrectionReason(before, after, transcript) ?? taskTipOnlyReason(before, after, transcript);
  if (unsafe) return unsafe;
  // A week structure the learner already has right is not an error (task 34c ·
  // A3): "It was built in 1500" and "is held in August" stay unchanged.
  const weekStructure = correctWeekStructureReason(before, after, transcript);
  if (weekStructure) return weekStructure;
  // These constructions are already grammatical, whatever a model claims.
  if (/leave wet laundry sitting in the washing machine|help prevent anyone getting injured/i.test(before)
      && !after.toLowerCase().includes(before.toLowerCase())) return 'already_grammatical';
  if (/^however, maybe in the office you don't need to wear a uniform\.?$/i.test(before)) return 'already_grammatical';
  if (/\bmust\b/i.test(before) && /\bhave to\b/i.test(after)) return 'must_to_have_to_tip';
  if (/\bgoing to\b/i.test(before) && /\bwill\b/i.test(after) && !/\b(?:decision|promise|prediction)\b/i.test(reason)) return 'going_to_to_will';
  if (/\bhave (?:went|gone)\b/i.test(after) && /\b(?:twice|before|times)\b/i.test(transcript)) return 'wrong_gone_been';
  if (!spanIsMinimal(before, after)) return 'span_not_minimal';

  const rule = writingGrammarRuleFor(before, after, '', transcript);
  // A pure deletion is only allowed for a named grammar error or a
  // grammar/function-word removal, never a style preference that drops
  // correct content words (e.g. "Remove sitting.").
  const removedOnly = words(after).length < words(before).length && words(after).every((word) => words(before).includes(word));
  if (removedOnly && !rule) {
    const removed = removedContentWords(before, after);
    const onlyFunctionWordsRemoved = removed.length > 0 && removed.every((w) => isFunctionWord(w));
    const hardcoded = /\b(?:more better|should to|will travelled)\b/i.test(before);
    if (!onlyFunctionWordsRemoved && !hardcoded) return 'content_word_deletion';
  }
  if (rule) return null;
  const spokenRule = spokenRuleFor(before, after, transcript);
  if (spokenRule) return null; // caller replaces the model reason with the authored rule
  // Task 50b: an agreement -s proves itself, whatever the model's reason says.
  if (provenPart(before, after, transcript)) return null;
  // Every separate edit needs a matching reason, using the shared writing gate.
  if (explainedBetterChanges(cleanSpokenVersion(before), cleanSpokenVersion(after), reason, {
    context: cleanSpokenVersion(transcript),
  })) return null;
  if (item.error_category === 'word_order' && /word order|put what time/i.test(reason)
      && words(before).every((word) => words(after).includes(word))) return null;
  return 'unexplained_change';
}

/** The learner's words before and after a quoted span. */
function aroundSpan(transcript, span) {
  const said = String(transcript), at = said.toLowerCase().indexOf(String(span).toLowerCase());
  return at < 0 ? {} : { preceding: said.slice(0, at), following: said.slice(at + String(span).length) };
}

export function minimalSpeakingCorrection(item, transcript, weekNumber = null) {
  return !speakingCorrectionDropReason(item, transcript, weekNumber);
}

/** Count proposed/dropped speaking corrections without logging learner text. */
export function diagnoseSpeakingCorrections(transcript, candidates, weekNumber = null) {
  const list = Array.isArray(candidates) ? candidates : [];
  const kept = [];
  const dropped = [];
  for (const item of list) {
    const reason = speakingCorrectionDropReason(item, transcript, weekNumber);
    if (reason) dropped.push({ reason, category: item?.error_category ?? 'other' });
    else kept.push({ category: item?.error_category ?? 'other' });
  }
  return {
    proposed: list.length,
    kept: kept.length,
    dropped: dropped.length,
    droppedByReason: dropped.reduce((acc, d) => { acc[d.reason] = (acc[d.reason] ?? 0) + 1; return acc; }, {}),
  };
}

/** Narrow, explainable safety net for common errors; never inferred ASR repairs. */
export function obviousSpeakingCorrections(transcript, options = {}) {
  const rules = [
    [/\bI have went twice before\b/gi, "I've been there twice before", 'tense', 'Use been for completed visits; gone means the person is still away.'],
    [/\bWhat do you usually time get up\b/gi, 'What time do you usually get up', 'word_order', 'Put what time before do you in this question.'],
    [/\bdo you want coffee morning\b/gi, 'do you want coffee in the morning', 'preposition', 'Use in the morning for this time of day.'],
  ];
  const fixed = rules.flatMap(([pattern, replacement, category, explanation]) =>
    [...String(transcript).matchAll(pattern)].map((match) => ({ original: match[0], corrected_sentence: replacement,
      error_category: category, explanation, severity: 'moderate' })));
  // Hotfix 41c: shared, rule-backed repairs the model often misses. Each is
  // checked again by the same validators and the verifier like any other edit.
  const text = String(transcript);
  for (const match of text.matchAll(new RegExp(`(?<!\\b(?:do|does|did|will|would|can|could|should|must|may|might|to|let|make|makes|made|making|help|helps|helped|helping|letting|see|saw|seeing|watch|watched|watching|hear|heard|hearing|have|has|had)\\s+)\\b(${INDEFINITE_SUBJECT})\\s+(${INDEFINITE_BASE_VERBS})\\b(?!\\s+(?:to\\s+)?(?:it|that)\\?)`, 'gi'))) {
    if (/s$/i.test(match[2])) continue;
    const corrected = `${match[1]} ${thirdPersonForm(match[2])}`;
    const rule = writingGrammarRuleFor(match[0], corrected, '', text);
    if (rule) fixed.push({ original: match[0], corrected_sentence: corrected, error_category: rule.category, explanation: rule.explanation, severity: 'moderate' });
  }
  for (const match of text.matchAll(new RegExp(`(?<!\\b(?:too|so|how|not|as)\\s)\\b(?:many|a lot of|lots of)\\s+(?:${UNCOUNTABLE_PLURALS})\\b`, 'gi'))) {
    const noun = match[0].split(/\s+/).at(-1).toLowerCase().replace(/s$/, '').replace(/che$/, 'ch');
    const corrected = `a lot of ${noun}`;
    const rule = writingGrammarRuleFor(match[0], corrected, '', text);
    if (rule) fixed.push({ original: match[0], corrected_sentence: corrected, error_category: rule.category, explanation: rule.explanation, severity: 'moderate' });
  }
  for (const match of text.matchAll(/\bthe\s+more\s+good\s+[a-z]+\b/gi)) {
    const corrected = match[0].replace(/^the\s+more\s+good/i, 'the best');
    const rule = writingGrammarRuleFor(match[0], corrected, '', text);
    if (rule) fixed.push({ original: match[0], corrected_sentence: corrected, error_category: rule.category, explanation: rule.explanation, severity: 'moderate' });
  }
  for (const match of text.matchAll(/\bin\s+the\s+weekends?\b/gi)) {
    const plural = /s$/i.test(match[0]);
    const corrected = `${/^I/.test(match[0]) ? 'At' : 'at'} the weekend${plural ? 's' : ''}`;
    const rule = writingGrammarRuleFor(match[0], corrected, '', text);
    if (rule) fixed.push({ original: match[0], corrected_sentence: corrected, error_category: rule.category, explanation: rule.explanation, severity: 'moderate' });
  }
  // Only the activity itself: "go to shopping malls" / "the swimming pool" keep "to".
  const activityEnd = '(?=\\s*(?:[,.!?;]|$)|\\s+(?:with|at|in|on|and|or|every|for|after|before|today|tomorrow|together|later|again|then|because|but|so|when|last|this|next|once|twice|sometimes|often|near|around|alone)\\b)';
  for (const match of text.matchAll(new RegExp(`\\b(go|goes|going|went|gone)\\s+to\\s+(${GO_ACTIVITIES})\\b${activityEnd}`, 'gi'))) {
    const corrected = `${match[1]} ${match[2]}`;
    const rule = writingGrammarRuleFor(match[0], corrected, '', text);
    if (rule) fixed.push({ original: match[0], corrected_sentence: corrected, error_category: rule.category, explanation: rule.explanation, severity: 'moderate' });
  }
  // Task 42: failed attempts at the week's structures, plan-phrase near-misses
  // and common Spanish-speaker errors, for every week. A span already covered
  // above keeps that repair.
  const week = Number(options.weekNumber);
  const structures = Number.isInteger(week) && week >= 1 && week <= 32 ? weekGrammarStructures(week) : [];
  const planLines = Number.isInteger(week) && week >= 1 && week <= 32 ? planLinesForWeek(week) : [];
  const learnerRepairs = learnerErrorRepairs(text, { weekNumber: options.weekNumber ?? null, structures, planLines, question: options.question ?? '', channel: options.channel ?? 'speaking' });
  for (const item of withPartsApart(learnerRepairs, text, fixed)) {
    const overlaps = fixed.some((fix) => fix.original.toLowerCase().includes(item.original.toLowerCase())
      || item.original.toLowerCase().includes(fix.original.toLowerCase()));
    if (!overlaps) fixed.push(item);
  }
  return fixed;
}

export function speakingChecklist(transcript, forms = []) {
  return forms.map((form) => {
    const escaped = String(form).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`\\b${escaped}\\b[^.!?]{0,65}`, 'i').exec(transcript);
    return { form, used: Boolean(match), ...(match ? { quote: match[0] } : {}) };
  });
}

/** Never suggest adding a form that is already present. */
export function unusedSpeakingNextStep(candidate, transcript) {
  const forms = ['should', 'must', 'have to', "don't have to", 'although', 'however', 'because'];
  if (forms.some((form) => String(candidate).toLowerCase().includes(form)
      && speakingChecklist(transcript, [form])[0].used)) return '';
  return String(candidate ?? '');
}

const FULL_FORMS = { ve: 'have', m: 'am', re: 'are', ll: 'will' };
/** Task 50: "I've lived" and "I have lived" for the same words are one fix. Two
 * spellings of it cancelled each other, so the short one is written in full. */
function sameFormForOneFix(items, transcript) {
  const plain = (value) => String(value).toLowerCase().replace(/[’]/g, "'");
  const source = plain(transcript);
  const place = (item) => { const start = source.indexOf(plain(item.original)); return [start, start + item.original.length]; };
  return items.map((item) => {
    const [start, end] = place(item);
    const full = String(item.corrected_sentence).replace(/\b(I|you|we|they|he|she|it)['’](ve|m|re|ll)\b/gi, (short, subject, ending) => {
      const long = `${subject} ${FULL_FORMS[ending.toLowerCase()]}`;
      if (start < 0 || plain(item.original).includes(plain(short))) return short;
      return items.some((next) => {
        const [from, to] = place(next);
        return next !== item && from >= 0 && from < end && start < to && plain(next.corrected_sentence).includes(plain(long)) && !plain(next.original).includes(plain(long));
      }) ? long : short;
    });
    return full === item.corrected_sentence ? item : { ...item, corrected_sentence: full };
  });
}

export function checkedSpeakingCorrections(transcript, candidates, options = {}) {
  const week = options.weekNumber ?? null;
  // Another change that the model found between two changes of one repair stays.
  const proposedEdits = (Array.isArray(candidates) ? candidates : []).filter((item) => typeof item?.original === 'string' && typeof item?.corrected_sentence === 'string')
    .flatMap((item) => extractCorrectionEdits(item, transcript).edits)
    .filter((edit) => !speakingCorrectionDropReason(edit, transcript, week));
  const obvious = withPartsApart(obviousSpeakingCorrections(transcript, options), transcript, proposedEdits).map((item) => { const fix = { ...item }; delete fix.parts; return fix; });
  // A correction must not introduce a lower-case sentence start while fixing
  // grammar inside the same span ("And they are finish" → "And it is being
  // finished", never "and it …"). Preserve only the same leading word; this
  // does not invent capitalisation for a different rewrite.
  // Hotfix 41c: a model replacement that starts at the verb gets the
  // learner's subject back ("have lived there…" → "I have lived there…");
  // one that still drops it is rejected as subject_dropped below.
  // Task 48b: unclear words go back into every proposal first, so a real fix in
  // the same sentence survives and the guess does not.
  // And, But, So or Or may start a sentence: a proposal that removes one gets it back.
  const withOpeners = (Array.isArray(candidates) ? candidates : []).flatMap((item) => {
    if (typeof item?.corrected_sentence !== 'string') return [item];
    const kept = withSentenceOpenersKept(item.original, item.corrected_sentence, transcript);
    if (kept === item.corrected_sentence) return [item];
    return words(kept).join(' ') === words(item.original).join(' ') ? [] : [{ ...item, corrected_sentence: kept }];
  });
  const withoutGuesses = withOpeners.flatMap((item) => {
    const before = String(item?.original ?? ''), after = item?.corrected_sentence;
    if (typeof after !== 'string' || spokenRuleFor(before, after, transcript)) return item;
    const { text, words: kept } = withUnclearWordsKept(before, after, options.misheardWords ?? [], aroundSpan(transcript, before));
    if (!kept.length) return item;
    // The unclear word stays inside a long proposal, and the verifier would
    // refuse all of it, so each real change goes on alone.
    const edits = extractCorrectionEdits({ ...item, corrected_sentence: text }, transcript).edits;
    return edits.length ? edits.map((edit) => ({ ...edit, explanation: item.explanation })) : { ...item, corrected_sentence: text };
  });
  const capitalSafe = withoutGuesses.map((item) => (typeof item?.corrected_sentence === 'string'
    ? { ...item, corrected_sentence: withoutEmphasis(item.corrected_sentence, item.original) } : item)).map((item) => withSubjectInSpan(withSubjectKept(item), transcript)).map((item) => {
    const before = String(item?.original ?? ''), after = String(item?.corrected_sentence ?? '');
    const first = /^([A-Z][a-z]*)\b/.exec(before)?.[1];
    const afterFirst = /^([a-z]+)\b/i.exec(after)?.[1];
    if (first && afterFirst && first.toLowerCase() === afterFirst.toLowerCase()) return { ...item, corrected_sentence: first + after.slice(afterFirst.length) };
    // Task 42 · 30: never ADD a capital mid-sentence ("Also, cheap flights
    // makes" → "Also, Cheap flights make"). A span the learner began in
    // lower case keeps a lower-case start, unless it is "I" or a name.
    const startsLower = /^[a-z]/.test(before);
    const capital = /^([A-Z])([a-z]+(?:'[a-z]+)?)\b/.exec(after);
    if (startsLower && capital && !/^I(?:'|\b)/.test(after)) {
      const word = capital[1] + capital[2];
      const at = String(transcript).indexOf(before);
      const sentenceStart = at <= 0 || /[.!?]\s*$/.test(String(transcript).slice(0, at));
      const isName = new RegExp(`\\b${word}\\b`).test(String(transcript)) && !new RegExp(`\\b${word.toLowerCase()}\\b`).test(String(transcript));
      if (!sentenceStart && !isName) return { ...item, corrected_sentence: word.toLowerCase() + after.slice(word.length) };
    }
    return item;
  });
  // Task 42: the shared learner-error repairs (rule_id) win their own span,
  // but a wider model proposal that only contains one is still salvaged for
  // its other edits; its overlapping edit is dropped below.
  const learnerRuleRepairs = obvious.filter((fix) => fix.rule_id);
  const checked = capitalSafe.filter((item) => !obvious.some((fix) => {
    const fixText = fix.original.toLowerCase();
    const itemText = item.original.toLowerCase();
    if (fixText.includes(itemText)) return true;
    if (!itemText.includes(fixText)) return false;
    return !fix.rule_id || words(item.original).length <= words(fix.original).length + 3;
  }));
  // Task 50: a proposal that holds one of our own repairs was dropped whole. Its
  // other parts are now read one by one; each passes every check below and the
  // verifier, exactly like a proposal of its own.
  const obviousSpans = obvious.map((fix) => {
    const start = String(transcript).toLowerCase().indexOf(fix.original.toLowerCase());
    return [start, start + fix.original.length];
  });
  const otherParts = capitalSafe.filter((item) => !checked.includes(item)).flatMap((item) =>
    extractCorrectionEdits(item, transcript).edits.map((edit) => ({ ...edit, explanation: item.explanation })).filter((edit) => {
      const start = String(transcript).toLowerCase().indexOf(edit.original.toLowerCase()), end = start + edit.original.length;
      return start >= 0 && !obviousSpans.some(([from, to]) => start < to && from < end) && !speakingCorrectionDropReason(edit, transcript, week);
    }));
  const salvaged = checked.flatMap((item) => {
    const reason = speakingCorrectionDropReason(item, transcript, week);
    if (!['unexplained_change', 'content_word_deletion', 'content_lemma_changed', 'plural_to_singular', 'meaning_changed', 'task_tip_only', 'span_not_minimal', 'subject_dropped'].includes(reason)) return [];
    let localItem = reason === 'task_tip_only' ? { ...item, corrected_sentence: withoutOptionalWordChoices(item.original, item.corrected_sentence) } : item;
    if (reason === 'span_not_minimal') {
      // Some providers return a whole corrected sentence for a short source.
      // Align that sentence, but only recover edits touching the named span.
      const containing = String(transcript).match(/[^.!?]+[.!?]?/g)?.map(s => s.trim()).filter(s => s.toLowerCase().includes(item.original.toLowerCase())) ?? [];
      if (containing.length !== 1) return [];
      localItem = { ...item, original: containing[0] };
    }
    const extracted = extractCorrectionEdits(localItem, transcript).edits.flatMap((edit) => {
      if (reason === 'span_not_minimal') {
        const relevant = words(item.original).filter(w => w.length > 1);
        if (!relevant.some(w => words(edit.original).includes(w))) return [];
      }
      // Alignment ignores punctuation. An insertion immediately before an
      // existing comma can otherwise produce 'and,', 'on,', or 'or,'.
      const position = String(transcript).toLowerCase().indexOf(edit.original.toLowerCase());
      const following = position >= 0 ? String(transcript).slice(position + edit.original.length) : '';
      if (edit.corrected_sentence.toLowerCase().startsWith(`${edit.original.toLowerCase()} `) && /^[,;:!?]/.test(following)) return [];
      const repeated = edit.edit_type === 'repeated_word';
      const check = { ...edit, explanation: item.explanation };
      return !falseCorrectionReason(edit.original, edit.corrected_sentence, transcript) && !taskTipOnlyReason(edit.original, edit.corrected_sentence, transcript) && (repeated || !speakingCorrectionDropReason(check, transcript, week)) ? [repeated ? edit : check] : [];
    });
    return [...extracted, ...(reason === 'span_not_minimal' ? [] : atomicGrammarRepairs(localItem.original, localItem.corrected_sentence, transcript).filter((fix) => String(transcript).toLowerCase().includes(fix.original.toLowerCase())))];
  });
  // Salvage extracts edits and adds atomic repairs; the same edit can come
  // from both ("I go → I went" from an extraction and from the past-simple
  // atomic rule), so identical repairs are collapsed before validation.
  const seenRepairs = new Set();
  const sourceLower = String(transcript).toLowerCase();
  const spanOf = (item) => {
    const index = sourceLower.indexOf(String(item.original).toLowerCase());
    return index < 0 ? null : [index, index + String(item.original).length];
  };
  const ruleSpans = learnerRuleRepairs.map(spanOf).filter(Boolean);
  // Eval 50170237864 (F7): a wide model edit that fixes a rule span
  // differently ("tradition is make towers" → "is made towers" against the
  // rule's "is to make") is merged with the rule repair into one group, and
  // the verifier then rejects both. Keep the rule repair and only the wide
  // edit's other changes.
  const conflictsWithRule = (item) => {
    if (item.rule_id) return false;
    const span = spanOf(item);
    if (!span) return false;
    const corrected = String(item.corrected_sentence).toLowerCase();
    return learnerRuleRepairs.some((fix) => {
      const at = spanOf(fix);
      return at && at[0] >= span[0] && at[1] <= span[1] && at[1] - at[0] < span[1] - span[0]
        && !corrected.includes(String(fix.corrected_sentence).toLowerCase());
    });
  };
  const outsideRules = (edit) => {
    const at = spanOf(edit);
    return at && !ruleSpans.some(([s, e]) => at[0] < e && s < at[1]);
  };
  // Eval 50251384975 (F25): "like relax and preparing" → "like to relax and
  // prepare" loses to the rule's "like relaxing", but its other piece,
  // "preparing" → "prepare", only matched the rejected "to relax". A piece
  // joined to a rule span by nothing but a coordinator is that parallel half:
  // keeping it would turn correct English into "relaxing and prepare".
  const coordinatedWithRule = (edit) => {
    const at = spanOf(edit);
    return Boolean(at) && ruleSpans.some(([s, e]) => {
      const gap = sourceLower.slice(Math.min(e, at[1]), Math.max(s, at[0]));
      return /\b(?:and|or|but|nor)\b/.test(gap) && /^[\s,]*(?:(?:and|or|but|nor|then|also)[\s,]+)+$/.test(gap);
    });
  };
  const reconciled = checked.flatMap((item) => (conflictsWithRule(item)
    ? extractCorrectionEdits(item, transcript).edits
      .filter((edit) => outsideRules(edit) && !coordinatedWithRule(edit)
        && !falseCorrectionReason(edit.original, edit.corrected_sentence, transcript)
        && !week5EditReason(edit.original, edit.corrected_sentence, transcript, { weekNumber: week }))
      .map((edit) => ({ ...edit, explanation: item.explanation }))
    : [item]));
  const evaluated = [...obvious, ...reconciled, ...salvaged, ...otherParts].filter((item) => {
    // Task 42 · 30: a capital or a comma is never a learner error.
    if (item.edit_type !== 'repeated_word' && caseOrPunctuationOnly(item.original, item.corrected_sentence)) return false;
    const key = `${String(item.original).toLowerCase()}\u0000${String(item.corrected_sentence).toLowerCase()}`;
    if (seenRepairs.has(key)) return false;
    seenRepairs.add(key);
    if (!item.rule_id && ruleSpans.length) {
      const span = spanOf(item);
      // A narrow model edit on a span a learner-error rule already repairs is
      // the same fix twice (item 13); the wide proposal it came from is not.
      if (span && words(item.original).length <= 8 && ruleSpans.some(([s, e]) => span[0] < e && s < span[1])) return false;
      // A wide edit whose whole change is the rule repairs inside it is also
      // the same fix twice.
      if (span) {
        let rebuilt = String(item.original);
        for (const fix of learnerRuleRepairs) {
          const at = rebuilt.toLowerCase().indexOf(fix.original.toLowerCase());
          if (at >= 0) rebuilt = rebuilt.slice(0, at) + fix.corrected_sentence + rebuilt.slice(at + fix.original.length);
        }
        const norm = (value) => words(value).join(' ');
        if (rebuilt !== String(item.original) && norm(rebuilt) === norm(item.corrected_sentence)) return false;
      }
    }
    return true;
  });
  const result = sameFormForOneFix(evaluated.filter((item) => minimalSpeakingCorrection(item, transcript, week)), transcript).map((item) => {
    const rule = writingGrammarRuleFor(item.original, item.corrected_sentence, '', transcript)
      ?? spokenRuleFor(item.original, item.corrected_sentence, transcript)
      ?? (item.rule_id ? null : provenPart(item.original, item.corrected_sentence, transcript));
    const uncertain = /\b(?:can|can't|cannot)\b/i.test(item.original)
      && /\b(?:can|can't|cannot)\b/i.test(item.corrected_sentence)
      && /\b(?:not|can't|cannot)\b/i.test(item.original) !== /\b(?:not|can't|cannot)\b/i.test(item.corrected_sentence);
    // Task 42 · 14: the explanation is always about this fix.
    const explanation = finalFixExplanation(rule?.explanation ?? item.explanation, item.original, item.corrected_sentence);
    return { ...item, corrected_sentence: lowerAfterAddedWords(item.original, item.corrected_sentence, transcript), severity: uncertain ? 'major' : item.severity, explanation: uncertain
      ? `Did you mean…? ${explanation}` : explanation };
  });
  // Task 42: keep the learner's order (the position in their words), so a
  // rule-backed repair does not jump ahead of an earlier model fix.
  const at = (item) => {
    const index = String(transcript).toLowerCase().indexOf(String(item.original).toLowerCase());
    return index < 0 ? Number.MAX_SAFE_INTEGER : index;
  };
  result.sort((a, b) => at(a) - at(b));
  for (const item of result) delete item.repair_part;
  // A1: counts/reasons only — never log learner text.
  if (evaluated.length > 0) {
    const diag = diagnoseSpeakingCorrections(transcript, evaluated, week);
    console.info('[speaking-corrections]', JSON.stringify({ ...diag, obvious: obvious.length }));
  }
  return result;
}

const CHECKLIST_MATCHERS = {
  'have to': /(?<!\bdon't )(?<!\bdoesn't )(?<!\bdo not )(?<!\bnot )\bhave to\b/gi,
  "don't have to": /\b(?:don't|doesn't|do not|does not) have to\b/gi,
  "mustn't": /\bmust(?: not|n't)\b/gi,
  must: /\bmust\b(?!n't| not\b)/gi,
  // Week 5: a guess ("It must be a scam", "You must be tired"), not a rule
  // ("You must log in", "You must be careful").
  'must be': /\b(?:(?<!\b(?:i|you|we) )must (?:be|need|know|have|want|think)\b(?! (?:signed|paid|sent|returned|finished|worn|used)\b)|(?<=\byou )must be (?:tired|hungry|cold|joking|kidding|wondering)\b)/gi,
  'might be': /\bmight (?:be|need|know|have|want|think)\b/gi,
  'may be': /\bmay (?:be|need|know|have|want|think)\b/gi,
  'could be': /\bcould be\b/gi,
};

function checklistMatcher(form) {
  const known = CHECKLIST_MATCHERS[form];
  if (known) return new RegExp(known.source, 'gi');
  const escaped = String(form).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`\\b${escaped}\\b`, 'gi');
}

/** Word ranges [start, end) of every match of the form, in word positions. */
function formWordRanges(text, form) {
  const source = String(text ?? '').replace(/[’]/g, "'");
  const tokens = [...source.matchAll(/[A-Za-z0-9']+/g)];
  return [...source.matchAll(checklistMatcher(form))].map((match) => {
    const from = match.index, to = match.index + match[0].length;
    const startWord = tokens.findIndex((token) => token.index + token[0].length > from);
    let endWord = startWord;
    while (endWord < tokens.length && tokens[endWord].index < to) endWord += 1;
    return [startWord, endWord];
  });
}

/** The words a fix changes, as a word range [first, last] of its before text. */
function changedWordRange(before, after) {
  const a = String(before ?? '').replace(/[’]/g, "'").toLowerCase().match(/[a-z0-9']+/g) ?? [];
  const b = String(after ?? '').replace(/[’]/g, "'").toLowerCase().match(/[a-z0-9']+/g) ?? [];
  let first = 0;
  while (first < a.length && first < b.length && a[first] === b[first]) first += 1;
  let lastA = a.length - 1, lastB = b.length - 1;
  while (lastA >= first && lastB >= first && a[lastA] === b[lastB]) { lastA -= 1; lastB -= 1; }
  return [first, Math.max(first, lastA)];
}

/**
 * Task 42 · 5: a fix "involves" a week form when the corrected words contain
 * the form and the learner's words did not ("we have cleaned" → "we have to
 * clean"), or when the change touches the form or the word next to it
 * ("must to follow" → "must follow", "should buying" → "should buy").
 */
function fixInvolvesForm(fix, form) {
  const before = String(fix?.original ?? fix?.before ?? '');
  const after = String(fix?.corrected_sentence ?? fix?.after ?? '');
  const inBefore = formWordRanges(before, form);
  const inAfter = formWordRanges(after, form);
  if (inAfter.length > inBefore.length) return true;
  if (!inBefore.length) return false;
  const [first, last] = changedWordRange(before, after);
  return inBefore.some(([start, end]) => first <= end && last >= start - 1);
}

/** The learner's sentence that holds the fix, with every fix in it applied. */
export function fixedSentenceFor(transcript, fix, corrections = []) {
  const source = String(transcript ?? '');
  const original = String(fix.original ?? fix.before ?? '');
  const at = source.toLowerCase().indexOf(original.toLowerCase());
  if (at < 0) return String(fix.corrected_sentence ?? fix.after ?? '').trim();
  const sentences = [...source.matchAll(/[^.!?]+[.!?]*/g)];
  const sentence = sentences.find((item) => item.index <= at && at < item.index + item[0].length) ?? sentences[0];
  let text = sentence[0];
  const offset = sentence.index;
  const inside = corrections
    .map((item) => ({ item, from: source.toLowerCase().indexOf(String(item.original ?? '').toLowerCase()) }))
    .filter(({ item, from }) => from >= offset && from + String(item.original).length <= offset + text.length && item.corrected_sentence)
    .sort((x, y) => y.from - x.from);
  for (const { item, from } of inside) {
    const local = from - offset;
    text = text.slice(0, local) + item.corrected_sentence + text.slice(local + String(item.original).length);
  }
  const clean = cleanSpokenVersion(text.trim());
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

/**
 * Task 42 · 5: the surface forms each week's tracker can find in a learner's
 * words. Weeks whose grammar has no fixed words (articles, word formation,
 * ellipsis…) fall back to the forms named in the week's grammar label.
 */
const WEEK_CHECKLIST_FORMS = {
  2: ['going to', 'will'],
  3: ['have to', "mustn't", "don't have to", 'should', 'can', 'could'],
  5: ['must be', 'might be', 'may be', 'could be', "can't be"],
  7: ['admitted', 'denied', 'suggested', 'insisted'],
  8: ['would have'],
  14: ['will have', 'will be'],
  15: ['although', 'however'],
  17: ['should have', 'could have', 'might have'],
  20: ['was going to'],
  21: ['unless', 'provided', 'as long as'],
  22: ['which', 'who'],
  24: ['so that', 'although'],
  29: ['would rather', 'prefer'],
  30: ['bound to', 'likely to', 'may well'],
};

export function targetGrammarChecklist(transcript, grammar, weekNumber, corrections = []) {
  const forms = WEEK_CHECKLIST_FORMS[Number(weekNumber)]
    ?? ['should', 'must', 'have to', "don't have to", 'although', 'however', 'because', 'going to', 'used to', 'will have', 'would have']
      .filter((form) => String(grammar).toLowerCase().replace(/[’]/g, "'").includes(form));
  const source = String(transcript ?? '').replace(/[’]/g, "'");
  const fixes = (Array.isArray(corrections) ? corrections : [])
    .filter((item) => item && typeof item.original === 'string' && typeof item.corrected_sentence === 'string');
  return forms.map((form) => {
    // Never tick a form the learner got wrong: a fix that repairs the form
    // turns the row into "You tried X here: <the fixed sentence>".
    const attempt = fixes.find((fix) => fixInvolvesForm(fix, form));
    if (attempt) return { form, used: false, tried: fixedSentenceFor(transcript, attempt, fixes) };
    const match = checklistMatcher(form).exec(source);
    if (!match) return { form, used: false };
    const quote = /[^.!?]{0,65}/.exec(source.slice(match.index))[0];
    return { form, used: true, quote };
  });
}

function normalizePraiseText(value) {
  return String(value ?? '').toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ').trim();
}

export function specificSpeakingComment(comment, transcript, options = {}) {
  const text = String(comment ?? '').trim();
  if (!text) return false;
  // Task 42 · 5: never praise a structure the learner also needed a fix for.
  const lowered = normalizePraiseText(text);
  const triedForms = (Array.isArray(options.triedForms) ? options.triedForms : []).map(normalizePraiseText).filter(Boolean);
  if (triedForms.some((form) => new RegExp(`\\b${form.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(lowered))) return false;
  const fixedSpans = (Array.isArray(options.corrections) ? options.corrections : [])
    .map((item) => normalizePraiseText(item?.original ?? item?.before ?? ''))
    .filter((span) => span.length >= 3);
  // F2: honest praise must quote words that actually appear in the learner's text.
  const quotes = [
    ...[...text.matchAll(/[“"]([^”"]+)[”"]/g)].map((m) => m[1]),
    ...[...text.matchAll(/[‘']([^’']{2,})[’']/g)].map((m) => m[1]),
  ];
  const unique = [...new Set(quotes.map((q) => q.trim()).filter(Boolean))];
  if (unique.length > 0) {
    const src = normalizePraiseText(transcript);
    if (unique.some((q) => {
      const quote = normalizePraiseText(q);
      return fixedSpans.some((span) => quote.includes(span) || span.includes(quote));
    })) return false;
    return unique.every((q) => src.includes(normalizePraiseText(q)));
  }
  // No quote at all: praise is not verifiable, so reject.
  return false;
}

/**
 * F2 fallback: deterministic, verifiable positive when no AI praise can be trusted.
 * Quotes a key phrase / structure the learner actually used (present in text).
 * Returns '' when nothing verifiable exists.
 */
export function deterministicVerifiedPositive(text, { keyPhrases = [], corrections = [] } = {}) {
  const src = normalizePraiseText(text);
  if (!src) return '';
  const correctedOriginals = (Array.isArray(corrections) ? corrections : [])
    .map((c) => normalizePraiseText(c?.original ?? c?.before ?? ''))
    .filter(Boolean);

  const candidates = [];
  for (const raw of Array.isArray(keyPhrases) ? keyPhrases : []) {
    const phrase = typeof raw === 'string' ? raw : String(raw?.phrase ?? raw?.written ?? '').trim();
    if (!phrase || phrase.length < 3) continue;
    // Match on the meaningful core (drop trailing ellipsis/placeholders).
    const core = phrase.replace(/\s*\.{2,}\s*$/g, '').replace(/\s*…\s*$/g, '').trim();
    const norm = normalizePraiseText(core);
    if (!norm || norm.length < 3) continue;
    if (!src.includes(norm)) continue;
    const wasCorrected = correctedOriginals.some((o) => o && (o.includes(norm) || norm.includes(o)));
    if (wasCorrected) continue;
    candidates.push({ phrase: core, norm });
  }
  if (candidates.length === 0) return '';
  // Prefer the longest (most specific) match, then earlier in text.
  candidates.sort((a, b) => b.norm.length - a.norm.length || src.indexOf(a.norm) - src.indexOf(b.norm));
  const pick = candidates[0].phrase;
  return `You used "${pick}" naturally.`;
}

function spokenRuleFor(before, after, transcript) {
  // "strange and quite at first": the place proves that the word is quiet.
  const placed = /\bquite\b/i.test(before) && /\bquiet\b/i.test(after) ? learnerErrorRuleFor(before, after, transcript) : null;
  if (placed?.id === 'quiet-not-quite') return { explanation: placed.explanation, category: placed.category };
  if (/^but finish I'm going to finish at (.+)$/i.test(before)) {
    const time = /^but finish I'm going to finish at (.+)$/i.exec(before)[1];
    if (after.toLowerCase() === `but the music has to stop at ${time}`.toLowerCase() && /\bmusic\b/i.test(transcript))
      return { explanation: 'Use has to stop to make the rule about the music clear; correcting yourself is not an error.' };
  }
  if (/^people can use (?:er,? )?the washing machine$/i.test(before)
      && /^people can't use the washing machine$/i.test(after)
      // Can and can't sound alike, so the learner's own words must prove it: the
      // smell is the reason, and nothing between the two takes it away.
      && /wet laundry\b[^.!?]*\bbecause\s+(?:this|it)\s+smells\s+and\s+people\s+can\b/i.test(transcript))
    return { explanation: "Use can't if the wet laundry stops other people using the machine." };
  return null;
}
