/**
 * Task 44 · 1–3: every writing correction as its own small edit.
 *
 * Before this module a proposal was accepted or dropped as a whole. A sentence
 * with three errors came back as one rewrite, failed the "at most two changes"
 * or "one explanation covers every change" check, and all three errors stayed.
 * Here a proposal is split into single changes; each is checked, explained,
 * verified and (if necessary) dropped on its own.
 *
 * Three sources, in this order of trust:
 *   1. the shared learner-error rules and week structures (the speaking ones,
 *      plus the `channel: 'writing'` rules), run on the whole text;
 *   2. the British spelling check, run on the whole text;
 *   3. the model's proposals, split into single changes.
 *
 * Every edit carries `at`, its position in the learner's own text, so paragraph
 * breaks are never touched and a repeated word never makes an edit ambiguous.
 *
 * Pure functions, no I/O. Server only (it uses the full dictionary).
 */
import { changesCorrectEnglish } from './correct-english-guard.mjs';
import { extractCorrectionEdits, sentenceParts, withSentenceOpenersKept } from './correction-edits.mjs';
import { ingForm, participleFor, pastForms, regularPastForm, verbForParticiple, verbForPast } from '../curriculum/past-participles.mjs';
import { separatedByOthers, thirdPersonOf } from '../curriculum/learner-error-repairs.mjs';
import { atomicGrammarRepairs } from '../curriculum/atomic-grammar-repairs.mjs';
import { keyPhrasesForWeek, planLinesForWeek } from '../curriculum/phrase-error-finders.mjs';
import { UNCOUNTABLE_PLURALS, writingGrammarRuleFor } from '../curriculum/writing-grammar-rules.mjs';
import { correctWeekStructureReason, falseCorrectionReason, taskTipOnlyReason, withoutOptionalWordChoices } from './false-correction-guard.mjs';
import { finalFixExplanation, explanationMatchesFix } from './feedback-display.mjs';
import { withoutEmphasis } from './format-only-change.mjs';
import { obviousSpeakingCorrections } from './speaking-quality.mjs';
import { britishFormOf, editDistance, isKnownWord, isSpellingPair, spellingFindings } from './spelling-check.mjs';
import { lowerAfterAddedWords } from './added-words-case.mjs';
import { WEEK5_START, week5EditReason } from '../curriculum/week5-grammar-rules.mjs';
import {
  capitaliseText, changeHunks, diffWords, explainedBetterChanges, falseFriendFix, isAddedIdea, isC1Text, isMeaningChange, pointTier, selectCorrections, writingLines,
} from './writing-feedback-quality.mjs';

/** Rejections that are about the whole proposal, not about each change in it. */
const NOT_SALVAGED = new Set(['missing_field', 'not_in_text', 'no_change', 'capitals_only', 'ambiguous_neighbour', 'false_friend_wrong_fix', 'fixed_linking_frame_split', 'overlap']);

const lower = (value) => String(value ?? '').toLowerCase().replace(/[’‘]/g, "'");
const tokensOf = (value) => lower(value).match(/[\p{L}\p{N}]+(?:'[\p{L}]+)*/gu) ?? [];
const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const overlaps = (a, b) => a.at < b.end && b.at < a.end;

/** Every place a quoted phrase stands in the learner's text, whatever the
 * spacing or line breaks, as whole words. */
export function phraseSpans(text, phrase) {
  const parts = String(phrase ?? '').trim().split(/\s+/).filter(Boolean).map((part) => escapeRegExp(part).replace(/['’‘]/g, "['’‘]"));
  if (!parts.length) return [];
  const wordStart = /^[\p{L}\p{N}]/u.test(String(phrase).trim()) ? '(?<![\\p{L}\\p{N}])' : '';
  const wordEnd = /[\p{L}\p{N}]$/u.test(String(phrase).trim()) ? '(?![\\p{L}\\p{N}])' : '';
  return [...String(text).matchAll(new RegExp(`${wordStart}${parts.join('\\s+')}${wordEnd}`, 'giu'))]
    .map((match) => ({ at: match.index, end: match.index + match[0].length }));
}

/** "informations" → "information" is a grammar slip, not a spelling one. */
const isUncountablePlural = (original, corrected) => new RegExp(`^(?:${UNCOUNTABLE_PLURALS})$`, 'i').test(original) && `${lower(corrected)}s` === lower(original);
const uncountableReason = (word) => `${word.charAt(0).toUpperCase()}${word.slice(1)} is uncountable, so it has no plural -s.`;

/** Clean a model proposal: no Markdown, and the learner's British word stays when a larger rewrite makes it American
 * ("practise to send" → "practice sending" keeps "practise"). The noun is
 * practice, so "a practise" can still be corrected. */
function cleanProposal(proposal) {
  const field = ['corrected_sentence', 'alternative', 'corrected'].find((key) => typeof proposal[key] === 'string');
  if (!field) return proposal;
  // Bold or italic marks around the change are not part of the learner's sentence.
  proposal = { ...proposal, [field]: withoutEmphasis(proposal[field], proposal.original) };
  const words = tokensOf(proposal.original), kept = new Set(tokensOf(proposal[field]));
  const verb = !/\b(?:an?|the|my|your|our|their|his|her|its|some|more|much|any|no|of|enough|good|regular|daily|in|for|with) practise\b/i.test(lower(proposal.original));
  const fixed = proposal[field].replace(/[\p{L}]+/gu, (word) => {
    const american = lower(word);
    const british = /^practic(?:ing|ed)$/.test(american) || american === 'practice' && verb ? american.replace('practic', 'practis') : britishFormOf(american);
    if (!british || !words.includes(british) || words.includes(american) || kept.has(british)) return word;
    return /^\p{Lu}/u.test(word) ? british.charAt(0).toUpperCase() + british.slice(1) : british;
  });
  return fixed === proposal[field] ? proposal : { ...proposal, [field]: fixed };
}

/** Keep a sentence start's capital and never add one inside a sentence. */
function sameCase(original, replacement) {
  if (/^\p{Lu}/u.test(original) && /^\p{Ll}/u.test(replacement)) return replacement.charAt(0).toUpperCase() + replacement.slice(1);
  if (/^\p{Ll}/u.test(original) && /^\p{Lu}\p{Ll}/u.test(replacement)
    && lower(original.split(/\s+/)[0]) !== lower(replacement.split(/\s+/)[0]) && !/^(?:January|February|March|April|May|June|July|August|September|October|November|December|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|Spanish|English|British|Spain)\b/.test(replacement)) {
    return replacement.charAt(0).toLowerCase() + replacement.slice(1);
  }
  return replacement;
}

/** A model rewrite of two neighbouring words with one slip each is two edits. */
function splitNeighbours(edit) {
  const from = edit.original.split(/\s+/), to = edit.corrected_sentence.split(/\s+/);
  if (from.length < 2 || from.length !== to.length) return [edit];
  const bare = (word) => lower(word).replace(/[^\p{L}\p{N}']/gu, '');
  const paired = from.every((word, i) => bare(word) === bare(to[i]) || editDistance(bare(word), bare(to[i]), 3) <= Math.max(1, Math.floor(bare(word).length / 2.5)));
  const changed = from.filter((word, i) => bare(word) !== bare(to[i])).length;
  if (!paired || changed < 2) return [edit];
  const out = [];
  let at = edit.at;
  from.forEach((word, i) => {
    const start = edit.source.indexOf(word, at);
    if (bare(word) !== bare(to[i])) out.push({ ...edit, original: word, corrected_sentence: to[i], at: start, end: start + word.length });
    at = start + word.length;
  });
  return out;
}

/** Words a model reason may quote: the change itself and its neighbours. */
function reasonFits(model, edit, text) {
  if (model.length > 160) return false;
  const near = new Set([...tokensOf(edit.original), ...tokensOf(edit.corrected_sentence)]);
  if (Number.isInteger(edit.at)) {
    for (const word of tokensOf(text.slice(0, edit.at)).slice(-3)) near.add(word);
    for (const word of tokensOf(text.slice(edit.end)).slice(0, 2)) near.add(word);
  }
  const quoted = [...model.matchAll(/(?:^|[\s(])['‘“"]([^'’”"]+)['’”"]/g)].flatMap((match) => tokensOf(match[1]));
  return quoted.every((word) => near.has(word) || /^(?:to|ing|s|will|if)$/.test(word));
}

/** A placeholder reason ("Use this form of the word here.") says nothing. */
const PLACEHOLDER_REASON = /^Use this (?:verb )?(?:form|preposition)\b.*$/i;

/** The display layer puts "Use" in front of a label. In front of a sentence
 * ("Use the verb 'depend' collocates with …") the model's own words read better. */
function wellFormed(shown, model) {
  const prefixed = /^Use /.test(shown) && !/^use\b/i.test(model) && model.split(/\s+/).length > 5;
  if (!prefixed || !/^[\p{Lu}'"‘“]/u.test(model)) return shown;
  return /^(?:after|before|with|when|if|in|the (?:verb|noun|adjective|phrase|word) ['"‘“])/i.test(model) ? `${model.replace(/[.\s]+$/, '')}.` : shown;
}

/** A short, B1 reason written from the change itself. */
export function atomExplanation(edit, modelExplanation, text) {
  const { original, corrected_sentence: corrected } = edit;
  if (edit.kind === 'spelling') return `The correct spelling is ${corrected}.`;
  const authored = writingGrammarRuleFor(original, corrected, '', text);
  if (authored) return authored.explanation;
  const model = String(modelExplanation ?? '').replace(/\*\*/g, '').trim().replace(PLACEHOLDER_REASON, '');
  const removed = tokensOf(original), added = tokensOf(corrected);
  const gained = added.filter((word) => !removed.includes(word));
  const lost = removed.filter((word) => !added.includes(word));
  const [to = '', from = ''] = [gained[0], lost[0]];
  const before = Number.isInteger(edit.at) ? tokensOf(text.slice(0, edit.at)) : [];
  // The word before the first changed word, inside the pair or just before it.
  const changedAt = removed.findIndex((word) => lost.includes(word));
  const lead = changedAt > 0 ? removed[changedAt - 1] : before.at(-1) ?? '';
  const sentence = Number.isInteger(edit.at) ? /[^.!?\n]*$/.exec(text.slice(0, edit.at))[0] + /^[^.!?\n]*/.exec(text.slice(edit.at))[0] : original;
  // 1. Common patterns, each with its own rule.
  if (lost.length === 1 && gained.length === 1 && isUncountablePlural(from, to)) return uncountableReason(to);
  if (lost.length === 2 && lost.includes('to') && to.endsWith('ing')) return `After ${lead}, use the -ing form: ${lead} ${to}.`;
  if (!gained.length && lost.length === 1 && from === 'to' && /^(?:start|stop|finish|keep|avoid|enjoy|begin|began|kept)/.test(lead) && removed.at(-1).endsWith('ing')) return `After ${lead}, use the -ing form without to: ${corrected}.`;
  if (lost.length === 1 && to.endsWith('ing') && /^(?:of|for|about|without|by|after|before|in|at|with|on)$/.test(lead)) return `After a preposition like ${lead}, use the -ing form: ${lead} ${to}.`;
  if (lost.length === 1 && from.endsWith('ing') && gained.length === 1 && lead === 'to') return `After to, use the base verb here: to ${to}.`;
  if (lost.length === 1 && gained.length === 1 && from === 'me' && to === 'i') return 'Use I, not me, for the subject of a sentence.';
  if (lost.length === 1 && gained.length === 1 && from === 'less' && to === 'fewer') return 'Use fewer with things you can count; use less with things you cannot count.';
  if (lost.length === 1 && gained.length === 1 && /^(?:which|who)$/.test(from) && /^(?:which|who)$/.test(to)) return to === 'who' ? 'Use who for a person, not which.' : 'Use which for a thing, not who.';
  if (lost.length === 1 && from === 'for' && to === 'to') return 'Use to + verb to say why, or after time and money: time to do something.';
  if (/^(?:haven't|hasn't|have|has|i've|we've|they've|you've|he's|she's|it's)$/.test(to) && /\bsince\b/i.test(sentence)) return `Since means from then until now, so use the present perfect: ${corrected}.`;
  if (!gained.length && lost.length === 1 && /^(?:have|has)$/.test(from)) return `This is finished, so use the past simple without ${from}: ${corrected}.`;
  if (lost.some((word) => /^(?:will|won't)$/.test(word)) && !gained.includes('will') && /\b(?:if|when|as soon as|until)\b/i.test(sentence)) return `After if or when, use the present simple, not will: ${corrected}.`;
  if (!gained.length && lost.length === 1 && from === 'to' && /\b(?:make|makes|made|let|lets) (?:me|you|him|her|it|us|them|people|[a-z]+s?)$/.test(before.concat(removed.slice(0, Math.max(0, changedAt))).join(' '))) return `After make or let + person, use the verb without to: ${corrected}.`;
  if (gained.length === 1 && lost.length === 1 && /^(?:i|you|we|they)$/.test(lead) && (from === `${to}s` || from === `${to}es`)) return `After ${lead === 'i' ? 'I' : lead}, the verb has no -s: ${corrected}.`;
  if (!gained.length && lost.length === 1 && /^(?:would|will)$/.test(from) && /\b(?:if|when)\b/i.test(sentence)) return `Do not use ${from} after if or when: ${corrected}.`;
  if (/^(?:will|[a-z]+'ll)$/.test(to) && gained.length === 1 && /\bif\b/i.test(sentence)) return `Use will in the main clause when the if clause is in the present: ${corrected}.`;
  if (gained.length === 1 && lost.length && lost.includes('would') && /\bif\b/i.test(sentence)) return `After if, use the past for an imagined situation, not would: ${corrected}.`;
  // 2. The model's reason, if it is about this very change.
  const names = (word) => new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(word)}(?![\\p{L}\\p{N}])`, 'iu').test(lower(model));
  if (model && explanationMatchesFix(model, original, corrected)) {
    if (gained.length && gained.every(names) && explainedBetterChanges(original, corrected, model, { context: text })) return wellFormed(finalFixExplanation(model, original, corrected), model);
    if (reasonFits(model, edit, text) && ([...gained, ...lost].some(names) || /-ing\b|\binfinitive\b|\bplural\b|\bsingular\b|\bpast simple\b|\bpresent perfect\b/i.test(model))) return wellFormed(finalFixExplanation(model, original, corrected), model);
  }
  // 3. A plain reason from the kind of change.
  const article = gained.find((word) => /^(?:a|an|the)$/.test(word));
  if (article && !lost.length) return `Use ${article} before this noun: ${corrected}.`;
  if (!gained.length && lost.length === 1 && /^(?:a|an|the)$/.test(from)) return `Do not use ${from} here: say ${corrected}.`;
  if (!gained.length && lost.length) return `Leave out "${lost.join(' ')}" here: ${corrected}.`;
  if (gained.length === 1 && lost.length <= 1) {
    if (/^(?:is|are|was|were|has|have|does|do|don't|doesn't)$/.test(to) && from) return `Make the verb agree with its subject: use ${to}, not ${from}.`;
    if (/^(?:in|on|at|to|for|with|of|from|by|about|into|since|during)$/.test(to)) return `Use the preposition ${to} here: ${corrected}.`;
    if (from && (to === `${from}s` || to === `${from}es`)) return `Add -s here: ${corrected}.`;
    if (from && (from === `${to}s` || from === `${to}es`)) return `Do not use -s here: ${corrected}.`;
    if (to.endsWith('ing') && from) return `Use the -ing form here: ${corrected}.`;
    if (from && (/ed$/.test(to) || pastForms(participleFor(from)).includes(to))) return `Use the past simple here: ${corrected}.`;
  }
  return finalFixExplanation('', original, corrected);
}

const GRAMMAR_WORD = /^(?:a|an|the|i|you|he|she|it|we|they|me|him|her|us|them|my|your|his|its|our|their|this|that|these|those|am|is|are|was|were|be|been|being|have|has|had|do|does|did|don't|doesn't|didn't|will|would|can|could|should|must|may|might|to|of|in|on|at|for|from|with|by|about|into|than|as|not|no|any|some|much|many|more|most|who|which|where|when|what|there|and|or|but|because|so|if|while|since|during|until|every|each|other|others|another|anything|nothing|anybody|nobody|anyone|i'm|i've|it's|there's|too|very)$/;

/** The change is about form (grammar words, endings, spelling), not content. */
function changesFormOnly(edit) {
  if (edit.kind === 'spelling') return true;
  const hunks = changeHunks(diffWords(lower(edit.original), lower(edit.corrected_sentence), { strict: false }));
  if (isAddedIdea(hunks)) return false;
  const FORM = GRAMMAR_WORD;
  return hunks.every(({ removed, added }) => {
    const from = removed.flatMap(tokensOf).filter((word) => !FORM.test(word));
    const to = added.flatMap(tokensOf).filter((word) => !FORM.test(word));
    if (!to.length) return !from.length;
    return to.every((word) => from.some((other) => {
      const shared = [...word].findIndex((ch, i) => ch !== other[i]);
      const prefix = shared < 0 ? word.length : shared;
      return prefix >= Math.min(3, Math.min(word.length, other.length)) && prefix >= Math.min(word.length, other.length) - 4
        || editDistance(word, other, 2) <= (Math.min(word.length, other.length) > 4 ? 2 : 1);
    }) || Boolean(writingGrammarRuleFor(edit.original, edit.corrected_sentence, '', edit.source)));
  });
}

/** "because it's loud" → "it is loud": the word that joins two ideas is only
 * taken out, not corrected. The model does this when it quotes half a sentence
 * and calls it a fragment. A replacement ("if" → "whether") is still allowed. */
function losesLink({ original, corrected_sentence: corrected }) {
  const from = tokensOf(original), to = tokensOf(corrected);
  const lost = from.filter((word) => !to.includes(word)), gained = to.filter((word) => !from.includes(word));
  return lost.some((word) => /^(?:because|although|though|unless|until|while|if|when|instead|without)$/.test(word))
    && gained.every((word) => /^(?:i|you|he|she|it|we|they|this|that's|there|am|is|are|was|were|it's|i'm)$/.test(word));
}

const HELPER = /^(?:haven't|hasn't|hadn't|won't|wouldn't|can't|couldn't|shouldn't|isn't|aren't|wasn't|weren't|i'll|you'll|we'll|they'll|he'll|she'll|it'll|you've|we've|they've|he's|she's|you're|we're|they're)$/;

/** Irregular pasts ("go" → "went") share no letters; the verb table knows them. */
function verbForm(edit, isSameVerb) {
  const from = tokensOf(edit.original), to = tokensOf(edit.corrected_sentence);
  const lost = from.filter((word) => !to.includes(word)), gained = to.filter((word) => !from.includes(word));
  // "would think" → "thought", "didn't waste" → "haven't wasted": one verb and
  // its helpers. Every content word on both sides must be that same verb.
  const verbs = lost.filter((word) => !GRAMMAR_WORD.test(word) && !HELPER.test(word));
  if (verbs.length > 1 || !lost.length) return false;
  // "you" → "you'll", "I" → "I've": only a helper is added to the same subject.
  if (!verbs.length && gained.length && gained.every((word) => HELPER.test(word) && lost.includes(word.split("'")[0]))) return true;
  const verb = verbs[0] ?? lost[0];
  return gained.some((word) => isSameVerb(verb, word))
    && gained.every((word) => isSameVerb(verb, word) || GRAMMAR_WORD.test(word) || HELPER.test(word));
}

const NEGATIVE_VERB = /\b(?:[a-z]+n't|not|cannot|never)\b/;
const NEGATIVE_PRONOUN = /\b(?:nobody|no one|nothing|nowhere)\b/;
const ANY_PRONOUN = /\b(?:anybody|anyone|anything|anywhere)\b/;

/** The halves of "I wait for nobody" → "I don't wait for anyone", by sentence,
 * with the first complete pair. A sentence that is already negative ("I don't
 * know nothing") only needs its pronoun changed, so it is left alone. */
function halfNegatives(edits, source) {
  const groups = [];
  for (const match of source.matchAll(/[^.!?\n]+/g)) {
    const from = match.index, to = from + match[0].length, sentence = lower(match[0]);
    if (!NEGATIVE_PRONOUN.test(sentence) || NEGATIVE_VERB.test(sentence)) continue;
    const inside = edits.filter((edit) => edit.at >= from && edit.end <= to);
    const verbs = inside.filter((edit) => NEGATIVE_VERB.test(lower(edit.corrected_sentence)) && !ANY_PRONOUN.test(lower(edit.corrected_sentence)));
    const pronouns = inside.filter((edit) => NEGATIVE_PRONOUN.test(lower(edit.original)) && ANY_PRONOUN.test(lower(edit.corrected_sentence)) && !NEGATIVE_VERB.test(lower(edit.corrected_sentence)));
    if (!verbs.length && !pronouns.length) continue;
    const pair = verbs.flatMap((verb) => pronouns.filter((pronoun) => pronoun.at >= verb.end && !/[,;:]/.test(source.slice(verb.end, pronoun.at))).map((pronoun) => [verb, pronoun]))[0];
    groups.push({ halves: [...verbs, ...pronouns], pair });
  }
  return groups;
}

/** Why one single change must not be made, or null. */
export function atomRejection(edit, { text, explanation = '', isSameVerb = () => false }) {
  const { original, corrected_sentence: corrected } = edit;
  if (lower(original).replace(/[^\p{L}\p{N}']+/gu, ' ').trim() === lower(corrected).replace(/[^\p{L}\p{N}']+/gu, ' ').trim()) return 'no_change';
  // American spelling and vocabulary are a British tip, never an error (item 23).
  const lost = tokensOf(original).filter((word) => !tokensOf(corrected).includes(word));
  if (lost.length === 1 && britishFormOf(lost[0]) && tokensOf(corrected).includes(tokensOf(britishFormOf(lost[0]))[0])) return 'task_tip_only';
  // …and a correct British spelling is never made American.
  const gained = tokensOf(corrected).filter((word) => !tokensOf(original).includes(word));
  if (gained.length === 1 && lost.length === 1 && britishFormOf(gained[0]) === lost[0]) return 'task_tip_only';
  if (edit.kind === 'spelling') return null;
  const unsafe = falseCorrectionReason(original, corrected, text, Number.isInteger(edit.at) ? edit.at : null) ?? taskTipOnlyReason(original, corrected, text);
  if (unsafe) return unsafe;
  const structure = correctWeekStructureReason(original, corrected, text);
  if (structure) return structure;
  if (isC1Text(corrected) && !isC1Text(original)) return 'not_b1_words';
  if (gained.some((word) => word.length > 3 && !isKnownWord(word))) return 'unknown_word';
  if (!changesFormOnly(edit) && !verbForm(edit, isSameVerb) && !falseFriendFix(original, corrected)
    && !(explanation && explainedBetterChanges(original, corrected, explanation, { context: text }))) return 'unexplained_change';
  return null;
}

/** Position map from a text with its spelling corrected back to the original. */
function correctedSpelling(text, findings) {
  let out = '', from = 0;
  const marks = [];
  for (const item of findings) {
    out += text.slice(from, item.start);
    marks.push({ start: out.length, end: out.length + item.replacement.length, source: item });
    out += item.replacement;
    from = item.end;
  }
  out += text.slice(from);
  const back = (index, side) => {
    let shift = 0;
    for (const mark of marks) {
      if (index >= mark.end) { shift = mark.source.end - mark.end; continue; }
      if (index > mark.start) return side === 'end' ? mark.source.end : mark.source.start;
      break;
    }
    return index + shift;
  };
  return { text: out, start: (index) => back(index, 'start'), end: (index) => back(index, 'end') };
}

const CATEGORY = { article: 'article', preposition: 'preposition', agreement: 'subject_verb', verb_form: 'tense', word_form: 'other', repeated_word: 'other' };

const SUBJECT = /^(?:i|you|he|she|it|we|they|this|that|these|those|there)$/;
/** Verbs that stand before their subject in a question: "Is it late?" */
const QUESTION_VERB = /^(?:am|is|are|was|were|have|has|had|do|does|did|can|could|will|would|shall|should|may|might|must|(?:is|are|was|were|have|has|had|do|does|did|ca|could|wo|would|should|must)n't)$/;
const SHORT_VERBS = { "'s": ['is', 'has'], "'re": ['are'], "'m": ['am'], "'ve": ['have'], "'ll": ['will'], "'d": ['had', 'would'] };

/** The suggestion only adds a subject: "Is" → "It is" or "It's", "Went" → "I went". */
function addsSubjectOnly(original, corrected) {
  const from = tokensOf(original);
  let to = tokensOf(corrected);
  const cut = to.findIndex((word) => SHORT_VERBS[word.slice(word.indexOf("'"))]?.includes(from[0]) && SUBJECT.test(word.split("'")[0]));
  if (cut >= 0) to = [...to.slice(0, cut), to[cut].split("'")[0], from[0], ...to.slice(cut + 1)];
  const added = to.length - from.length;
  if (!from.length || added < 1 || from.some((word, i) => word !== to[added + i])) return false;
  // "Is" → "The city is": a noun is a subject too, but "which" and "and" are not.
  return SUBJECT.test(to[added - 1])
    || /^(?:am|is|are|was|were|has|does)$/.test(from[0]) && !/^(?:which|who|what|where|when|how|why|and|but|so|or|because|if|as|than|not|also)$/.test(to[added - 1]);
}

/**
 * The place a suggestion is about. Quoted words that stand in the text more than
 * once ("My name is Ana. Is a nice name.") are not always the first ones.
 * Returns null when there is no safe place.
 */
function spanFor(text, original, corrected) {
  const spans = phraseSpans(text, original);
  if (spans.length < 2) return spans[0] ?? null;
  const plain = (value) => String(value).trim().replace(/\s+/g, ' ').replace(/[’‘]/g, "'");
  const same = spans.filter((span) => plain(text.slice(span.at, span.end)) === plain(original));
  if (!addsSubjectOnly(original, corrected)) return same[0] ?? spans[0];
  const starts = spans.filter((span) => {
    if (!/(?:^|[.!?…\n])[^\p{L}\p{N}]*$/u.test(text.slice(0, span.at))) return false;
    // "Is it late?" has its subject.
    const rest = text.slice(span.end), words = tokensOf(original);
    return !/^[^.!?…\n]*\?/.test(rest) && !(words.length === 1 && QUESTION_VERB.test(words[0]) && SUBJECT.test(tokensOf(rest.split(/[.!?…\n]/)[0])[0] ?? ''));
  });
  // The exact quote stands only inside a sentence: it is not about a sentence start.
  const possible = same.length ? starts.filter((span) => same.includes(span)) : starts;
  return possible.length === 1 ? possible[0] : null;
}

/** Put a pair's words back into the learner's text at one known place. */
function place(text, item) {
  const span = spanFor(text, item.original, item.corrected_sentence);
  if (!span) return null;
  return { ...item, source: text, at: span.at, end: span.end, original: text.slice(span.at, span.end) };
}

/** The model repairs "she make" with a present -s ("she makes"). In a sentence
 * told in the past ("When we started running, she always make me go out") the
 * verb belongs to the story, so the same repair is made in the past. */
function storyTense(edit, text) {
  if (edit.kind !== 'words') return edit;
  const from = tokensOf(edit.original), to = tokensOf(edit.corrected_sentence);
  const lost = from.filter((word) => !to.includes(word)), gained = to.filter((word) => !from.includes(word));
  if (lost.length !== 1 || gained.length !== 1 || thirdPersonOf(lost[0]) !== gained[0] || /^(?:be|have|do)$/.test(lost[0])) return edit;
  const start = edit.at - /[^.!?\n]*$/.exec(text.slice(0, edit.at))[0].length;
  const lead = text.slice(start, edit.at), sentence = lead + /^[^.!?\n]*/.exec(text.slice(edit.at))[0];
  if (/\b(?:now|nowadays|today|these days|currently|still|every (?:day|week|month|year)|that|which|who|because|think|know)\b/i.test(sentence)) return edit;
  const pastVerb = tokensOf(lead).some((word) => /^(?:was|were|had|did|went|came|started|decided|arrived|moved)$/.test(word)
    || Boolean(verbForPast(word)) && !participleFor(word) || /[a-z]{3}ed$/.test(word));
  if (!pastVerb || !/\b(?:when|then|later|after that|one day|suddenly)\b/i.test(lead)) return edit;
  const past = pastForms(participleFor(lost[0]))[0] ?? regularPastForm(lost[0]);
  return { ...edit, corrected_sentence: edit.corrected_sentence.replace(new RegExp(`\\b${escapeRegExp(gained[0])}\\b`, 'i'), past),
    error_category: 'tense', explanation: undefined, modelReason: '', storyPast: past };
}

/** Make a one-word pair readable ("is" → "are" says little on its own) and
 * unique, without touching the next edit, a sentence end or a line break. */
function readable(edit, text, others) {
  const words = tokensOf(edit.original), fixedWords = tokensOf(edit.corrected_sentence);
  const short = words.length === 1 || words.length > fixedWords.length && fixedWords.length === 1
    || words.at(-1) !== fixedWords.at(-1) && /^(?:to|for|have|has|will|would)$/.test(words.at(-1) ?? '');
  const repeated = phraseSpans(text, edit.original).length > 1;
  if (edit.kind === 'spelling' || edit.kind === 'capital' || edit.kind === 'structure' || (!short && !repeated)) return edit;
  let next = edit;
  for (let step = 0; step < 4; step += 1) {
    if (step > 0 && phraseSpans(text, next.original).length === 1) break;
    const left = /([\p{L}\p{N}'’]+)([ \t]+)$/u.exec(text.slice(0, next.at));
    const right = /^([ \t]+)([\p{L}\p{N}'’]+)/u.exec(text.slice(next.end));
    const tryLeft = left && { ...next, at: next.at - left[0].length, original: left[0] + next.original, corrected_sentence: left[0] + next.corrected_sentence };
    const tryRight = right && { ...next, end: next.end + right[0].length, original: next.original + right[0], corrected_sentence: next.corrected_sentence + right[0] };
    // "we have → we" says nothing: a deleted or little word is shown with the
    // word after it ("we have stayed → we stayed", "time for speak → to speak").
    const last = tokensOf(next.original).at(-1), lastNew = tokensOf(next.corrected_sentence).at(-1);
    const hanging = step === 0 && (last !== lastNew && /^(?:to|for|have|has|had|will|would|a|an|the|of|at|in|on)$/.test(last ?? '') || /^(?:to|for|of|at|in|on|will|a|an|the)$/.test(lastNew ?? ''));
    const option = (hanging ? [tryRight, tryLeft] : [tryLeft, tryRight]).find((candidate) => candidate && !others.some((other) => other !== edit && overlaps(candidate, other)));
    if (!option) break;
    next = option;
  }
  return next;
}

/** Is `to` a form of the verb `from`? Uses the shared verb table only. */
function sameVerb(from, to) {
  const base = (word) => verbForPast(word)?.base ?? verbForParticiple(word)?.base ?? word;
  const a = base(from), b = base(to);
  if (a === b) return true;
  const known = participleFor(a);
  return Boolean(known && pastForms(known).includes(to)) || ingForm(a) === to || thirdPersonOf(a) === to
    || (!known && regularPastForm(a) === to) || ingForm(b) === from || thirdPersonOf(b) === from;
}

const BE_FORMS = new Set(['am', 'is', 'are', 'was', 'were', 'be', 'been', 'being']);
const isSameVerb = (from, to) => sameVerb(from, to) || BE_FORMS.has(from) && BE_FORMS.has(to);

/** Changed words of a rewrite, each with one neighbour when words are added. */
function plainHunks(original, corrected) {
  const words = (value) => [...String(value).matchAll(/[\p{L}\p{N}]+(?:['’][\p{L}]+)*/gu)].map((m) => ({ key: lower(m[0]), at: m.index, end: m.index + m[0].length }));
  const a = words(original), b = words(corrected), n = a.length, m = b.length;
  if (n > 100 || m > 100) return [];
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i -= 1) for (let j = m - 1; j >= 0; j -= 1) dp[i][j] = a[i].key === b[j].key ? 1 + dp[i + 1][j + 1] : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out = [];
  let i = 0, j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i].key === b[j].key) { i += 1; j += 1; continue; }
    const from = i, to = j;
    while (i < n || j < m) {
      if (i < n && j < m && a[i].key === b[j].key) break;
      if (j < m && (i === n || dp[i][j + 1] > dp[i + 1][j])) j += 1; else if (i < n) i += 1; else j += 1;
    }
    const place = (list) => list.map((word) => ({ start: word.at, end: word.end }));
    const parts = sentenceParts({ text: original, words: place(a), from, to: i }, { text: corrected, words: place(b), from: to, to: j });
    for (const part of parts ?? []) {
      let startA = part.from, endA = part.to, startB = part.newFrom, endB = part.newTo;
      if (startA === endA || startB === endB) {
        if (!part.afterEnd && startA > 0 && startB > 0) { startA -= 1; startB -= 1; } else if (endA < n && endB < m) { endA += 1; endB += 1; }
      }
      if (startA === endA || startB === endB || endA - startA > 4 || endB - startB > 5) continue;
      out.push({ original: original.slice(a[startA].at, a[endA - 1].end), corrected_sentence: corrected.slice(b[startB].at, b[endB - 1].end), at: a[startA].at });
    }
  }
  return out;
}

/** The changed words alone, when the wider pair touches another fix. */
function trimmed(edit) {
  const from = [...edit.original.matchAll(/\S+/g)], to = [...edit.corrected_sentence.matchAll(/\S+/g)];
  let head = 0, tail = 0;
  while (head < from.length - 1 && head < to.length - 1 && from[head][0] === to[head][0]) head += 1;
  while (tail < from.length - head - 1 && tail < to.length - head - 1 && from.at(-1 - tail)[0] === to.at(-1 - tail)[0]) tail += 1;
  if (!head && !tail) return null;
  const start = from[head].index, stop = from.at(-1 - tail).index + from.at(-1 - tail)[0].length;
  const newStart = to[head].index, newStop = to.at(-1 - tail).index + to.at(-1 - tail)[0].length;
  return { ...edit, original: edit.original.slice(start, stop), corrected_sentence: edit.corrected_sentence.slice(newStart, newStop), at: edit.at + start, end: edit.at + stop };
}

/** Only the server may mark an edit as certain or rule-backed. */
function modelItem({ original, corrected_sentence, at, end, source, explanation, error_category, severity, ruleId, targetPriority }, kind) {
  return { original, corrected_sentence, at, end, source, kind, explanation, error_category, severity, ruleId, targetPriority };
}

const NEGATIVE = /^(?:no|not|never|none|nobody|nothing|nowhere|neither|nor|cannot|without|hardly|.+n't|(?:do|does|did|is|are|was|were|have|has|had|ca|wo|could|would|should|must)nt)$/;
/** A negative that nothing in the learner's sentence asks for. */
function addsNegative({ original, corrected_sentence: corrected, at, end }, source) {
  if (!tokensOf(corrected).some((word) => NEGATIVE.test(word))) return false;
  const start = Math.max(...['.', '!', '?', '\n'].map((mark) => source.lastIndexOf(mark, Math.max(0, at - 1)))) + 1;
  const stop = source.slice(end).search(/[.!?\n]/);
  return !tokensOf(`${source.slice(start, at)} ${original} ${source.slice(end, stop < 0 ? undefined : end + stop)}`).some((word) => NEGATIVE.test(word));
}

/** Sentence number of a position, for the count-only log. */
function sentenceIndex(text, at) {
  return (text.slice(0, at).match(/[.!?](?=\s)|\n+/g) ?? []).length + 1;
}

/**
 * All corrections for one written text.
 *
 * @param {string} text the learner's text, paragraphs included
 * @param {any[]} proposals raw model proposals
 * @param {{ weekNumber?: number|null, targetGrammar?: string, prompt?: string, targetCategories?: any[], candidateSpans?: string[], boundaries?: any[], settled?: string[] }} [options]
 */
export function collectWritingEdits(text, proposals = [], options = {}) {
  const source = String(text ?? '');
  const { weekNumber = null, targetGrammar = '', prompt = '', targetCategories = [], candidateSpans = [], boundaries = [], settled = [] } = options;
  /** @type {Map<number, { proposed: number, kept: number, dropped: Record<string, number> }>} */
  const trace = new Map();
  const row = (at) => {
    const key = sentenceIndex(source, Math.max(0, at));
    if (!trace.has(key)) trace.set(key, { proposed: 0, kept: 0, dropped: {} });
    return trace.get(key);
  };
  const drop = (at, reason) => { const r = row(at); r.dropped[reason] = (r.dropped[reason] ?? 0) + 1; };

  // 1. Spelling over the whole text.
  const findings = spellingFindings(source);
  const spelling = findings.map((item) => ({
    original: item.original, corrected_sentence: item.replacement, at: item.start, end: item.end, source,
    kind: 'spelling', error_category: 'spelling', severity: 'minor', trusted: item.certain,
    explanation: `The correct spelling is ${item.replacement}.`,
    ...(isUncountablePlural(item.original, item.replacement) ? { kind: 'words', error_category: 'other', severity: 'moderate', explanation: uncountableReason(item.replacement) } : {}),
  }));

  // 2. Shared rules and week structures, on the text with its spelling fixed,
  // so "Eventualy, I find" is still seen as "Eventually, I find".
  const clean = correctedSpelling(source, findings);
  const asRule = (item) => {
    const start = clean.text.toLowerCase().indexOf(item.original.toLowerCase());
    if (start < 0) return [];
    let [a, b] = [start, start + item.original.length];
    let corrected = item.corrected_sentence;
    let at = clean.start(a), end = clean.end(b);
    if (findings.some((slip) => slip.start < end && at < slip.end)) {
      // The rule's span holds a misspelled word: keep only the rule's change.
      const parts = extractCorrectionEdits({ original: item.original, corrected_sentence: corrected }, item.original).edits;
      if (parts.length === 1) {
        a = start + item.original.toLowerCase().indexOf(parts[0].original.toLowerCase());
        b = a + parts[0].original.length;
        corrected = parts[0].corrected_sentence;
        at = clean.start(a); end = clean.end(b);
      }
    }
    return [{
      original: source.slice(at, end), corrected_sentence: corrected, at, end, source, kind: 'words',
      error_category: item.error_category, severity: item.severity ?? 'moderate', explanation: item.explanation,
      ruleId: item.rule_id ?? 'shared', ruleBacked: true, intentRepair: Boolean(item.intent_repair), contextual: Boolean(item.contextual),
      ...(item.parts ? { parts: item.parts.flatMap((part) => asRule({ ...item, parts: undefined, ...part })) } : {}),
    }];
  };
  let rules = obviousSpeakingCorrections(clean.text, { weekNumber, question: prompt, channel: 'writing' }).flatMap(asRule);

  // 3. The model's proposals: whole when they are one clean change, otherwise
  // one edit for each change in them.
  const model = [];
  const rejected = [];
  // Task 49: what was refused, so a possible mistake is not called correct.
  const refuse = (reason, item, raw = item) => rejected.push({ reason, original: String(item?.original ?? ''),
    corrected: String(item?.corrected_sentence ?? item?.alternative ?? item?.corrected ?? ''),
    explanation: String(raw?.modelReason || raw?.explanation || raw?.reason || ''), severity: String(raw?.severity ?? ''),
    ...(Number.isInteger(item?.at) && Number.isInteger(item?.end) ? { at: item.at, end: item.end } : {}) });
  const explained = (list) => selectCorrections(list, { learnerText: source, targetGrammar, prompt, targetCategories, candidateSpans, limit: 64 });
  const split = (raw, reason) => {
    const placed = place(source, { original: String(raw?.original ?? ''), corrected_sentence: raw?.corrected_sentence });
    if (!placed) return [];
    const target = reason === 'task_tip_only' ? withoutOptionalWordChoices(raw.original, raw.corrected_sentence) : String(raw.corrected_sentence ?? '');
    // The aligner widens a span until it is unique in the text it is given;
    // inside the quoted words alone the change stays as small as possible.
    const aligned = extractCorrectionEdits({ original: placed.original, corrected_sentence: target }, placed.original);
    // The shared aligner leaves out an insertion that makes a contraction
    // ("I apply" → "I'll apply"); a plain word alignment finds it.
    const inner = aligned.rejected.length ? plainHunks(placed.original, target) : aligned.edits;
    const atomic = atomicGrammarRepairs(placed.original, target, source)
      .filter((fix) => placed.original.toLowerCase().includes(fix.original.toLowerCase()));
    const locate = (edit) => {
      const within = Number.isInteger(edit.at) ? edit.at : placed.original.toLowerCase().indexOf(edit.original.toLowerCase());
      const at = placed.at + Math.max(0, within);
      return { ...edit, source, at, end: at + edit.original.length, original: source.slice(at, at + edit.original.length) };
    };
    const authored = atomic.map(locate).map((edit) => ({ ...edit, atomic: true }));
    const plain = inner.map(locate).filter((edit) => !authored.some((known) => overlaps(known, edit)));
    return [...authored, ...plain.flatMap(splitNeighbours)].map((edit) => ({ ...edit, targetPriority: raw.targetPriority }));
  };
  const seen = new Set();
  for (const proposal of (Array.isArray(proposals) ? proposals : []).slice(0, 64)) {
    if (!proposal || typeof proposal !== 'object') continue;
    const cleaned = cleanProposal(proposal);
    const field = ['corrected_sentence', 'alternative', 'corrected'].find((name) => typeof cleaned[name] === 'string');
    const opened = field ? withSentenceOpenersKept(cleaned.original, cleaned[field], source) : '';
    const raw = field && opened !== cleaned[field] ? { ...cleaned, [field]: opened } : cleaned;
    // Its only change was to remove And, But, So or Or at the start of a sentence.
    if (raw !== cleaned && tokensOf(opened).join(' ') === tokensOf(raw.original).join(' ')) continue;
    const key = `${lower(raw.original)}\u0000${lower(raw.corrected_sentence ?? raw.alternative ?? raw.corrected)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const whole = explained([raw]);
    const [item] = whole.accepted;
    const span = spanFor(source, raw.original, raw.corrected_sentence ?? raw.alternative ?? raw.corrected);
    const at = span?.at ?? phraseSpans(source, raw.original)[0]?.at ?? 0;
    const reason = whole.rejected[0]?.reason ?? null;
    if (reason && NOT_SALVAGED.has(reason)) {
      row(at).proposed += 1; drop(at, reason);
      refuse(reason, raw);
      continue;
    }
    // The words stand in the text more than once, and none is a safe place.
    if (!span && phraseSpans(source, raw.original).length) {
      row(at).proposed += 1; drop(at, 'ambiguous_place');
      refuse('ambiguous_place', raw);
      continue;
    }
    // A sentence boundary, a comma or a false friend stays one edit.
    if (!reason && item && (item.kind === 'structure' || item.kind === 'punctuation' || falseFriendFix(item.original, item.corrected_sentence))) {
      const placed = place(source, item);
      if (placed) { row(placed.at).proposed += 1; model.push(modelItem(placed, item.kind)); }
      continue;
    }
    const parts = split({ ...raw, corrected_sentence: raw.corrected_sentence ?? raw.alternative ?? raw.corrected, targetPriority: item?.targetPriority }, reason);
    if (!parts.length && item) {
      const placed = place(source, item);
      if (placed) { row(placed.at).proposed += 1; model.push(modelItem(placed, item.kind)); }
      continue;
    }
    if (!parts.length) {
      row(at).proposed += 1; drop(at, reason ?? 'not_aligned');
      refuse(reason ?? 'not_aligned', raw);
      continue;
    }
    // Words that only move ("I to work usually go") are one change of order.
    const lostWords = parts.flatMap((edit) => tokensOf(edit.original).filter((word) => !tokensOf(edit.corrected_sentence).includes(word)));
    const gainedWords = parts.flatMap((edit) => tokensOf(edit.corrected_sentence).filter((word) => !tokensOf(edit.original).includes(word)));
    // "If you will buy it, you pay" → "…, you will pay" is two changes.
    const oneClause = !/[,;:.!?]/.test(source.slice(Math.min(...parts.map((edit) => edit.at)), Math.max(...parts.map((edit) => edit.end))));
    const moved = parts.length > 1 && oneClause && lostWords.some((word) => gainedWords.includes(word));
    if (moved || (parts.length === 1 && item && (item.ruleId || tokensOf(item.original).length <= 5))) {
      if (item) {
        const placed = place(source, item);
        if (placed) { row(placed.at).proposed += 1; model.push(modelItem(placed, item.kind)); }
      } else {
        row(at).proposed += 1; drop(at, reason ?? 'word_order');
        refuse(reason ?? 'word_order', raw);
      }
      continue;
    }
    const kept = [];
    let failed = 0;
    for (const part of parts) {
      row(part.at).proposed += 1;
      const edit = { ...part, corrected_sentence: sameCase(part.original, part.corrected_sentence) };
      if (isSpellingPair(edit.original, edit.corrected_sentence) && !isUncountablePlural(edit.original, edit.corrected_sentence)) { edit.kind = 'spelling'; edit.error_category = 'spelling'; } else edit.kind = 'words';
      const why = edit.atomic ? changesCorrectEnglish(edit.original, edit.corrected_sentence, source) && 'meaning_changed' : atomRejection(edit, { text: source, explanation: raw.explanation ?? raw.reason, isSameVerb });
      if (why) { drop(part.at, why); if (why !== 'no_change') { failed += 1; refuse(why, edit, raw); } continue; }
      const rule = writingGrammarRuleFor(edit.original, edit.corrected_sentence, targetGrammar, source);
      const category = edit.kind === 'spelling' ? 'spelling' : rule?.category
        ?? (parts.length === 1 && raw.error_category && raw.error_category !== 'spelling' ? raw.error_category : CATEGORY[edit.edit_type] ?? edit.error_category ?? 'other');
      kept.push({
        original: edit.original, corrected_sentence: edit.corrected_sentence, at: edit.at, end: edit.end, source,
        kind: edit.kind, error_category: category, severity: raw.severity === 'major' && parts.length > 1 ? 'moderate' : raw.severity ?? 'moderate',
        explanation: edit.atomic && edit.explanation ? edit.explanation : atomExplanation(edit, raw.explanation ?? raw.reason, source),
        ...(edit.atomic && edit.explanation ? {} : { modelReason: String(raw.explanation ?? raw.reason ?? '') }),
        ...(edit.kind !== 'spelling' && (rule || Number.isInteger(edit.targetPriority)) ? { ruleId: rule?.id, targetPriority: rule?.targetPriority ?? edit.targetPriority } : {}),
      });
    }
    // The pieces of an accepted two-part repair stand or fall together only if
    // a piece fails: then the whole, already explained proposal is kept.
    if (failed && item) {
      const placed = place(source, item);
      if (placed) { model.push(modelItem(placed, item.kind)); continue; }
    }
    model.push(...kept);
  }

  // Task 44b: "I did, until …" → "I didn't, until …" says the opposite. Only a
  // sentence with a negative word of its own can need one.
  for (let i = model.length - 1; i >= 0; i -= 1) {
    if (!addsNegative(model[i], source)) continue;
    drop(model[i].at, 'meaning_changed');
    refuse('meaning_changed', model[i]);
    model.splice(i, 1);
  }

  // Task 48a (F21): "I wait for nobody" → "I don't wait for anyone" is one
  // change in two places. One half alone is a new mistake ("I don't wait for
  // nobody") or says the opposite ("I wait for anyone"), so they become one edit
  // and the verifier keeps or refuses both.
  for (const group of halfNegatives(model, source)) {
    for (const half of group.halves) {
      model.splice(model.indexOf(half), 1);
      if (!group.pair?.includes(half)) { drop(half.at, 'meaning_changed'); refuse('meaning_changed', half); }
    }
    if (!group.pair) continue;
    const [first, second] = group.pair;
    model.push({ ...first, end: second.end, original: source.slice(first.at, second.end),
      corrected_sentence: `${first.corrected_sentence}${source.slice(first.end, second.at)}${second.corrected_sentence}` });
  }

  // From Week 5: a correct guess, a rule with mustn't and a general can stay.
  if (Number(weekNumber) >= WEEK5_START) {
    for (const edit of [...model]) {
      // A subject added after a full stop belongs to the next sentence:
      // "message. Must be" → "message. It must be", never "message It. Must".
      const next = /^([.!?]+\s+)(Must|Might|May|Could|Can['’]t)\b/.exec(source.slice(edit.end));
      const added = lower(edit.corrected_sentence).startsWith(`${lower(edit.original)} `) && edit.corrected_sentence.slice(edit.original.length + 1);
      if (next && /^(?:it|this|that|he|she|they|there|you)$/i.test(added || '')) {
        const at = edit.end + next[1].length;
        Object.assign(edit, { at, end: at + next[2].length, original: next[2], corrected_sentence: `${added.charAt(0).toUpperCase()}${added.slice(1)} ${next[2]}` });
      }
      const reason = week5EditReason(edit.original, edit.corrected_sentence, source, { weekNumber, channel: 'writing', at: edit.at });
      if (reason) { model.splice(model.indexOf(edit), 1); drop(edit.at, reason); refuse(reason, edit); continue; }
    }
  }

  // A repair that changes two places lets another fix between them through.
  const placeOf = ({ at, end }) => ({ start: at, end });
  rules = rules.flatMap((rule) => (rule.parts && separatedByOthers(placeOf(rule), rule.parts.map(placeOf), [...spelling, ...model].map(placeOf)) ? rule.parts : [rule]));

  // 4. Capitals are certain: "i", a sentence start, a day, a language.
  const capitals = [];
  const fixedCase = capitaliseText(source);
  // The Catalan "i" (and) inside a name: "Vilanova i la Geltrú", "Puig i Cadafalch".
  const catalanAnd = new Set([...source.matchAll(/(?<=\p{Lu}[\p{L}'’]+ )i(?= (?:(?:la|el|els|les|de|del) |[ld]['’])?\p{Lu}[\p{Ll}])/gu)].map((match) => match.index));
  if (fixedCase.length === source.length) {
    for (const match of source.matchAll(/[\p{L}]+(?:['’][\p{L}]+)*/gu)) {
      const next = fixedCase.slice(match.index, match.index + match[0].length);
      if (next === match[0] || catalanAnd.has(match.index) || /[@/._-]$/.test(source.slice(0, match.index)) || /^(?:\.[a-z]|@|\/)/.test(source.slice(match.index + match[0].length))) continue;
      capitals.push({ original: match[0], corrected_sentence: next, at: match.index, end: match.index + match[0].length, source,
        kind: 'capital', error_category: 'punctuation', severity: 'minor', trusted: true, explanation: `Write ${next} with a capital letter.` });
    }
  }

  // 5. One correction for each stretch of text. A rule beats the model on its
  // own words; a certain spelling beats a guess; a model spelling beats a
  // dictionary guess for the same word.
  const placedBoundaries = boundaries.flatMap((item) => {
    const span = Number.isInteger(item.at) ? { at: item.at, end: item.end } : phraseSpans(source, item.original).at(item.final ? -1 : 0);
    return span ? [{ ...item, at: span.at, end: span.end, original: source.slice(span.at, span.end), source }] : [];
  });
  // Item 22: words the learner copied from Better are settled. The app never
  // asks for a second change to its own correction.
  const settledSpans = settled.flatMap((phrase) => tokensOf(phrase).length ? phraseSpans(source, phrase) : []);
  // Items 4 and 14: a line break is the learner's own layout, and a greeting, a
  // sign-off, a name or a title is not a sentence that needs a full stop.
  const frames = writingLines(source).filter((line) => line.frame);
  const breaksLayout = (edit) => {
    const breaks = (value) => (String(value).match(/\n+/g) ?? []).join('|');
    if (breaks(edit.original) !== breaks(edit.corrected_sentence)) return true;
    // A broken model pair ("If we would" → "If we think" before "think").
    const next = tokensOf(source.slice(edit.end, edit.end + 40))[0], last = tokensOf(edit.corrected_sentence).at(-1);
    if (next && next === last && tokensOf(edit.original).at(-1) !== last && !/^(?:that|had)$/.test(next)) return true;
    // "used to walk" → "used to walked": to is never followed by a past form.
    const pastAfterTo = /\b(?:to|did|didn't|can|can't|could|couldn't|will|won't|would|wouldn't|must|should) ([a-z]+)\b/gi;
    const near = `${source.slice(0, edit.at).split(/[.!?\n]/).at(-1)}${edit.corrected_sentence}`;
    for (const [, word] of near.slice(-edit.corrected_sentence.length - 9).matchAll(pastAfterTo)) {
      const base = verbForPast(word.toLowerCase())?.base ?? (/[a-z]{2}ed$/i.test(word) && [word.slice(0, -2), word.slice(0, -1)].map(lower).find((stem) => tokensOf(edit.original).includes(stem) && regularPastForm(stem) === lower(word)));
      if (base && base !== lower(word) && tokensOf(edit.original).includes(base)) return true;
    }
    // "tired of" → "tired of to": no preposition stands before to + verb.
    const strayTo = /\b(?:of|for|about|with|without|at|on|from|by) to\b/i;
    if (strayTo.test(edit.corrected_sentence) && !strayTo.test(edit.original)) return true;
    const stops = (value) => (String(value).match(/[.!?]/g) ?? []).length;
    return stops(edit.corrected_sentence) > stops(edit.original) && frames.some((line) => overlaps({ at: line.start, end: line.end }, edit));
  };
  /** @type {any[]} */
  const chosen = [];
  // "for speak" can become "to speak" or "for speaking", never "to speaking".
  // Two neighbouring model changes are kept together only if one proposal made
  // both, or if no proposal looked at both places.
  const said = (Array.isArray(proposals) ? proposals : []).filter((item) => item && typeof item === 'object')
    .map((item) => ({ from: ` ${tokensOf(item.original).join(' ')} `, to: ` ${tokensOf(item.corrected_sentence ?? item.alternative ?? item.corrected).join(' ')} ` }));
  const mixesAlternatives = (edit, other) => {
    if (edit.kind !== 'words' || other.kind !== 'words' || !model.includes(edit) && !edit.fromModel || !model.includes(other) && !other.fromModel) return false;
    const [first, second] = edit.at < other.at ? [edit, other] : [other, edit];
    if (first.end > second.at || !/^[ \t]+$/.test(source.slice(first.end, second.at))) return false;
    const phrase = (key) => ` ${tokensOf(`${first[key]} ${second[key]}`).join(' ')} `;
    const both = said.filter(({ from }) => from.includes(phrase('original')));
    return both.length > 0 && !both.some(({ to }) => to.includes(phrase('corrected_sentence')));
  };
  const consider = (list, onOverlap = 'overlap') => {
    for (const proposal of list) {
      let edit = proposal;
      if (settledSpans.some((span) => edit.at >= span.at && edit.end <= span.end)) { drop(edit.at, 'already_fixed'); refuse('already_fixed', edit); continue; }
      if (breaksLayout(edit)) { drop(edit.at, 'layout'); refuse('layout', edit); continue; }
      if (losesLink(edit)) { drop(edit.at, 'link_removed'); refuse('link_removed', edit); continue; }
      let clash = chosen.filter((other) => overlaps(edit, other));
      if (clash.length && edit.kind === 'words') {
        const core = trimmed(edit);
        if (core && !chosen.some((other) => overlaps(core, other))) { edit = { ...core, fromModel: model.includes(proposal) }; clash = []; }
      }
      if (!clash.length) clash = chosen.filter((other) => mixesAlternatives(edit, other));
      if (clash.length) {
        const same = clash.some((other) => lower(other.corrected_sentence) === lower(edit.corrected_sentence));
        // The full stop after the last word joins the fix of that word.
        if (edit.final && clash.length === 1 && clash[0].end === edit.end) { clash[0].corrected_sentence += '.'; continue; }
        // A wide, whole model fix gives way to the exact ones inside it, and
        // the exact one keeps the weight the model gave this error.
        for (const other of clash) {
          if (other.kind === 'spelling' || other.kind === 'capital' || !model.includes(proposal)) continue;
          if (edit.severity === 'major' && clash.length === 1) other.severity = 'major';
        }
        if (!same) { drop(edit.at, onOverlap); refuse('overlap', edit); }
        continue;
      }
      chosen.push(edit);
    }
  };
  const widthOf = (edit) => edit.end - edit.at;
  // A run-together sentence first, whole; then the rules, spelling and model.
  consider(placedBoundaries.filter((edit) => !edit.final));
  consider(rules);
  consider(spelling.filter((edit) => edit.trusted));
  consider(model.filter((edit) => edit.kind === 'structure' || edit.kind === 'punctuation'));
  consider(model.filter((edit) => !['structure', 'punctuation'].includes(edit.kind)).sort((a, b) => widthOf(a) - widthOf(b)));
  consider(spelling.filter((edit) => !edit.trusted));
  consider(capitals, 'capital_inside_fix');
  consider(placedBoundaries.filter((edit) => edit.final));
  chosen.sort((a, b) => a.at - b.at);

  // One at a time: two edits must never borrow the same word between them
  // ("who was" and "was builded"), or Better could not be built.
  const wide = chosen.map((edit) => storyTense(edit, source));
  wide.forEach((edit, index) => { wide[index] = readable(edit, source, wide); });
  const accepted = wide.map((edit) => {
    const item = { ...edit };
    if (item.modelReason === undefined && PLACEHOLDER_REASON.test(item.explanation ?? '')) item.modelReason = '';
    if (item.modelReason !== undefined) item.explanation = atomExplanation(edit, item.modelReason, source);
    if (item.storyPast) item.explanation = `The rest of the sentence is in the past, so use the past simple: ${item.storyPast}.`;
    delete item.source;
    delete item.fromModel;
    delete item.modelReason;
    delete item.storyPast;
    const cased = item.kind === 'words' ? sameCase(item.original, item.corrected_sentence) : item.corrected_sentence;
    return { ...item, corrected_sentence: item.kind === 'capital' ? cased : lowerAfterAddedWords(item.original, cased, source, item.at), position: item.at };
  });
  for (const edit of accepted) row(edit.at).kept += 1;
  for (const entry of trace.values()) entry.proposed = Math.max(entry.proposed, entry.kept);
  return {
    accepted, rejected,
    trace: [...trace.entries()].sort((a, b) => a[0] - b[0]).map(([sentence, value]) => ({ sentence, ...value })),
  };
}

/** Apply edits at their own positions; everything else, paragraph breaks
 * included, is the learner's text exactly as written. */
export function applyWritingEdits(text, edits = []) {
  let out = String(text ?? '');
  let limit = Infinity;
  for (const edit of [...edits].sort((a, b) => b.at - a.at)) {
    if (edit.end > limit || out.slice(edit.at, edit.end) !== edit.original) return { text: String(text ?? ''), complete: false };
    out = out.slice(0, edit.at) + edit.corrected_sentence + out.slice(edit.end);
    limit = edit.at;
  }
  return { text: out, complete: true };
}

const phraseKey = (value) => lower(value).match(/[a-z0-9]+(?:'[a-z]+)?/g) ?? [];

/** The week's own phrases: 2 for a key phrase, 1 for a plan line. A slash or
 * "…" marks a gap, so only the fixed words between the gaps are compared. */
function weekPhraseFrames(weekNumber) {
  const frames = (list, weight) => list.flatMap((phrase) => String(phrase).split(/…|\.{3}|\/|\[[^\]]*\]/))
    .map((part) => ({ words: phraseKey(part), weight })).filter(({ words }) => words.length >= 2);
  return [...frames(keyPhrasesForWeek(weekNumber), 2), ...frames(planLinesForWeek(weekNumber), 1)];
}

/**
 * The fixes to teach first (item 7): this week's structures and errors that
 * change the meaning, then other grammar, then words, and spelling last. One
 * line for each different change.
 *
 * @param {string} text
 * @param {any[]} edits
 * @param {{ weekNumber?: number|null, limit?: number, targetCategories?: string[] }} [options]
 */
export function rankWritingEdits(text, edits, { weekNumber = null, limit = 3, targetCategories = [] } = {}) {
  const source = String(text ?? '');
  const sorted = [...edits].sort((a, b) => a.at - b.at);
  const corrected = applyWritingEdits(source, sorted);
  const frames = corrected.complete && weekNumber ? weekPhraseFrames(weekNumber) : [];
  const words = [...corrected.text.matchAll(/[\p{L}\p{N}]+(?:['’][\p{L}]+)*/gu)].map((m) => ({ key: lower(m[0]), at: m.index, end: m.index + m[0].length }));
  let shift = 0;
  const scored = sorted.map((edit) => {
    const at = edit.at + shift, end = at + edit.corrected_sentence.length;
    shift += edit.corrected_sentence.length - (edit.end - edit.at);
    let phrase = 0;
    for (const frame of frames) {
      if (frame.words.length < 3 || frame.weight <= phrase) continue;
      for (let i = 0; i + frame.words.length <= words.length; i += 1) {
        if (words[i].at >= end || words[i + frame.words.length - 1].end <= at) continue;
        if (frame.words.every((word, k) => words[i + k].key === word)) { phrase = frame.weight; break; }
      }
    }
    const meaning = falseFriendFix(edit.original, edit.corrected_sentence) || edit.severity === 'major' || isMeaningChange(edit);
    const targeted = !edit.ruleBacked && Number.isInteger(edit.targetPriority);
    const small = edit.ruleId === 'every-day-adverb' || ['collocation', 'word_choice', 'other', 'spelling', 'punctuation'].includes(edit.error_category);
    const level = edit.kind === 'spelling' ? 5
      : phrase || meaning || edit.intentRepair || targeted ? 0
        : edit.kind === 'structure' ? 1
          : small ? 3 : 2;
    return { edit, level, phrase, week: phrase > 0 || targeted, meaning: meaning ? 0 : 1 };
  }).filter(({ edit }) => edit.kind !== 'capital');
  scored.sort((a, b) => a.level - b.level || b.phrase - a.phrase || a.meaning - b.meaning
    || (a.edit.targetPriority ?? 9) - (b.edit.targetPriority ?? 9)
    || Number(targetCategories.includes(b.edit.error_category)) - Number(targetCategories.includes(a.edit.error_category))
    || pointTier(a.edit) - pointTier(b.edit) || a.edit.at - b.edit.at);
  const changeOf = ({ original, corrected_sentence }) => {
    const from = phraseKey(original), to = phraseKey(corrected_sentence);
    return `${from.filter((word) => !to.includes(word)).join(' ')}>${to.filter((word) => !from.includes(word)).join(' ')}`;
  };
  const seen = new Set();
  const different = scored.filter((item) => {
    const change = changeOf(item.edit);
    if (change === '>') return true;
    if (seen.has(change)) return false;
    seen.add(change);
    return true;
  });
  // The week's own points always lead. After them, one fix of each kind comes
  // before a second fix of the same kind; small word slips and spelling last.
  const groupOf = ({ edit }) => edit.kind === 'structure' ? 'sentences'
    : ['tense', 'subject_verb', 'modal_verb'].includes(edit.error_category) ? 'verbs' : edit.error_category;
  const groups = new Set();
  const chosen = different.filter((item) => {
    if (item.level > 2 || (!item.week && groups.has(groupOf(item)))) return false;
    groups.add(groupOf(item));
    return true;
  });
  return [...chosen, ...different.filter((item) => !chosen.includes(item))].slice(0, Math.max(0, limit)).map(({ edit }) => edit);
}

/**
 * Item 22: what the learner did with Draft 1's fixes. Every kept edit counts,
 * not only the three shown under "Fix these".
 *
 * @param {string} draft1
 * @param {string} draft2
 * @param {{ original: string, corrected_sentence: string, error_category?: string }[]} edits
 */
export function draftProgress(draft1, draft2, edits = []) {
  const list = (Array.isArray(edits) ? edits : []).filter((edit) => edit?.original && edit?.corrected_sentence);
  if (!list.length) return null;
  const count = (text, phrase) => phraseSpans(text, phrase).length;
  const words = [...new Set(tokensOf(draft2))];
  const left = new Map();
  const still = [];
  for (const edit of list) {
    const key = lower(edit.original);
    const capital = key === lower(edit.corrected_sentence);
    if (capital) {
      if (String(draft2).includes(edit.original) && !String(draft2).includes(edit.corrected_sentence)) still.push(edit);
      continue;
    }
    if (!left.has(key)) {
      // The same words can be right somewhere else ("I live here now"): only
      // the wrong ones count. A fix that keeps the words ("anywhere" →
      // "anywhere.") is judged by its corrected form.
      const wrong = list.filter((other) => lower(other.original) === key).length;
      const inFix = phraseSpans(edit.corrected_sentence, edit.original).length ? count(draft2, edit.corrected_sentence) : 0;
      const right = Math.max(0, count(draft1, edit.original) - wrong);
      left.set(key, Math.max(0, count(draft2, edit.original) - inFix - right));
    }
    const open = left.get(key);
    if (open > 0) { left.set(key, open - 1); still.push(edit); continue; }
    // "chalenge" → "chalange" is still a spelling to check.
    if (edit.error_category === 'spelling' && !count(draft2, edit.corrected_sentence)
      && words.some((word) => !isKnownWord(word) && isSpellingPair(word, edit.corrected_sentence))) still.push(edit);
  }
  const total = list.length, fixed = total - still.length;
  const shown = still.slice(0, 3).map((edit) => `'${edit.original}' → '${edit.corrected_sentence}'`);
  const more = still.length - shown.length;
  return {
    fixed, total,
    still: still.map(({ original, corrected_sentence }) => ({ original, corrected_sentence })),
    message: still.length
      ? `You fixed ${fixed} of ${total}. Still check: ${shown.join(', ')}${more > 0 ? ` and ${more} more` : ''}.`
      : total === 1 ? 'You fixed the one thing to check from Draft 1.' : `You fixed all ${total} things from Draft 1.`,
  };
}
