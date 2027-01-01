/**
 * Order Use it feedback by meaning, the target grammar, structure, vocabulary,
 * then surface details. A Better version may contain only changes that have a
 * concrete B1 explanation on screen. When the model explains a change badly, a
 * fixed rule or the edit itself (proven-edits.mjs) can prove it and explain it.
 * Every other unexplained model edit is discarded.
 */
import { changeHunks, diffWords, explainedBetterChanges, falseFriendFix, neighbourMeansArea, targetProfile } from '../b1b2/writing-feedback-quality.mjs';
import { hasSpecificB1Rule, isGrammarFunctionWord } from '../b1b2/ai-review-card-filter.mjs';
import { changesMeToo, changesTenseAfterSaid } from '../b1b2/correct-english-guard.mjs';
import { lowerAfterAddedWords } from '../b1b2/added-words-case.mjs';
import { learnerErrorRepairs } from './learner-error-repairs.mjs';
import { WEEK5_RULES, WEEK5_START, week5EditReason } from './week5-grammar-rules.mjs';
import { provenEditPoint } from './proven-edits.mjs';
import { isBaseVerb } from './grammar-use-it-target-check.mjs';
import { C1_BLOCKED_WORDS } from '../b1b2/c1-blocked-words.mjs';
import { acceptedParticipleForms, isRecognisedPassiveParticiple, participleFor, pastForms, regularPastForm, verbForPast } from './past-participles.mjs';

const normal = (value) => String(value ?? '').toLocaleLowerCase('en-GB').replace(/[^\p{L}\p{N}]+/gu, '');
const words = (value) => String(value ?? '').toLocaleLowerCase('en-GB').match(/[\p{L}\p{N}]+/gu) ?? [];
const escape = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function mentionsTarget(point, profile) {
  const found = targetProfile(point);
  return [...found.keywords].some((keyword) => profile.keywords.has(keyword));
}

function pointTier(point, profile) {
  const text = String(point ?? '');
  if (/\b(?:boring|bored)\b/i.test(text) && /\b(?:means|feel|people)\b/i.test(text)) return 0;
  if (/\b(?:meaning|means|false friend|different word|wrong word)\b/i.test(text)) return 0;
  if (/\b(spell(?:ing|ed|t)?|capital(?:s|isation|ization)?|punctuation)\b/i.test(text)) return 4;
  if (mentionsTarget(text, profile)) return 1;
  if (/\b(vocabulary|collocation|word choice)\b/i.test(text)) return 3;
  if (/\b(full stop|comma)\b/i.test(text) && !/\b(sentence|clause|join|splice|two)\b/i.test(text)) return 4;
  return 2;
}

function correctParticiple(verb, participle) {
  const entry = participleFor(verb) ?? verbForPast(verb);
  if (entry) return acceptedParticipleForms(entry).includes(participle);
  return regularPastForm(verb) === participle;
}

/** Only recognise a passive repair if the same agent, verb and object occur in
 * the same learner sentence. A stylistic alternative or invented subject must
 * never overturn a correct verdict. */
function passiveRepairs(answer, corrected) {
  const sources = String(answer ?? '').split(/(?<=[.!?])\s+|\n+/u);
  const repairs = [];
  for (const sentence of String(corrected ?? '').split(/(?<=[.!?])\s+|\n+/u)) {
    const passive = /^\s*([\p{L}\p{N} ]{1,80}?)\s+(am|is|are|was|were)\s+(?:[\p{L}]+ly\s+)?([\p{L}]+)\b/iu.exec(sentence);
    if (!passive) continue;
    const subject = passive[1].trim();
    const participle = passive[3].toLocaleLowerCase('en-GB');
    const already = new RegExp(`\\b(?:am|is|are|was|were|be|been|being|get|gets|got)\\s+(?:[a-z]+ly\\s+)?${escape(participle)}\\b`, 'i');
    if (already.test(answer)) continue;
    const source = sources.find((part) => {
      const active = /\b(?:people|they|someone|somebody)\s+([\p{L}]+)\s+(.+)/iu.exec(part);
      if (!active || !correctParticiple(active[1].toLowerCase(), participle)) return false;
      return new RegExp(`\\b${escape(subject)}\\b`, 'i').test(active[2]);
    });
    if (source) repairs.push(`${subject} ${passive[2]} ${passive[3]}`);
  }
  return repairs;
}

/** Do not reject an already-complete answer for an optional stylistic passive. */
function lacksRequiredPassive(answer, target) {
  const found = { present: false, past: false };
  const pattern = /(?:\b(am|is|are|was|were)\b|(['’](?:s|re|m))\b)\s+(?:(?:not|always|often|usually|[\p{L}]+ly)\s+)*([\p{L}]+)\b/giu;
  for (const match of String(answer ?? '').matchAll(pattern)) {
    if (!isRecognisedPassiveParticiple(match[3])) continue;
    const aux = (match[1] ?? match[2]).toLowerCase();
    if (aux === 'was' || aux === 'were') found.past = true;
    else found.present = true;
  }
  const present = /\bpresent\b/i.test(target);
  const past = /\bpast\b(?!\s+participle)/i.test(target);
  if (present || past) return (present && !found.present) || (past && !found.past);
  return !found.present && !found.past;
}

function difference(left, right) {
  const remaining = [...right];
  const only = [];
  for (const word of left) {
    const index = remaining.indexOf(word);
    if (index < 0) only.push(word);
    else remaining.splice(index, 1);
  }
  return only;
}

/** Keep paragraph breaks when a safe passive rewrite moves whole clauses. */
function preservePunctuationSpacing(before, after) {
  const spaces = [...String(before).matchAll(/[.,!?;:]([\t\r\n ]*)/g)].map((match) => match[1]);
  let index = 0;
  return String(after).replace(/[.,!?;:]([\t\r\n ]*)/g, (match, space) => {
    const punctuation = match[0];
    return punctuation + (spaces[index++] ?? space);
  });
}

/** A moved word can change case only at a sentence boundary. */
function safePassiveCaseChanges(before, after) {
  const collect = (text) => {
    const byWord = new Map();
    for (const match of String(text).matchAll(/[\p{L}]+/gu)) {
      const word = match[0];
      const key = word.toLocaleLowerCase('en-GB');
      const initial = /(?:^|[.!?])\s*$/u.test(String(text).slice(0, match.index));
      if (!byWord.has(key)) byWord.set(key, []);
      byWord.get(key).push({ word, initial });
    }
    return byWord;
  };
  const from = collect(before);
  const to = collect(after);
  for (const [key, targets] of to) {
    const sources = [...(from.get(key) ?? [])];
    const remaining = [];
    for (const target of targets) {
      const exact = sources.findIndex((source) => source.word === target.word);
      if (exact >= 0) sources.splice(exact, 1);
      else remaining.push(target);
    }
    for (const target of remaining) {
      const index = sources.findIndex((source) => {
        const capital = (word) => word[0].toLocaleUpperCase('en-GB') + word.slice(1);
        return (target.initial && target.word === capital(source.word))
          || (source.initial && source.word === capital(target.word));
      });
      if (index < 0 && sources.length) return false;
      if (index >= 0) sources.splice(index, 1);
    }
  }
  return true;
}

/** Check each passive against its own clause, not just the bag of words in the
 * whole answer. This prevents moving a place or object into another sentence. */
function samePassiveClauses(before, after) {
  const sentences = (text) => String(text).split(/(?<=[.!?])\s+|\n+/u).filter(Boolean);
  const sources = sentences(before);
  const targets = sentences(after);
  if (sources.length !== targets.length) return false;
  const tidy = (value) => String(value).replace(/\s+/g, ' ').trim().toLocaleLowerCase('en-GB');
  return sources.every((source, index) => {
    const revised = targets[index];
    if (tidy(source) === tidy(revised)) return true;
    const active = /^\s*(?:people|they|someone|somebody)\s+([\p{L}]+)\s+(.+)$/iu.exec(source);
    const passive = /^\s*([\p{L}\p{N} '’\-]{1,80}?)\s+(am|is|are|was|were)\s+([\p{L}]+)(.*)$/iu.exec(revised);
    if (!active || !passive) return false;
    const verb = active[1].toLocaleLowerCase('en-GB');
    const part = passive[3].toLocaleLowerCase('en-GB');
    if (!correctParticiple(verb, part)) return false;
    const entry = participleFor(verb) ?? verbForPast(verb);
    const isBase = entry ? entry.base === verb : true;
    const isPast = entry ? pastForms(entry).includes(verb) : false;
    const pastAuxiliary = /^(?:was|were)$/i.test(passive[2]);
    if ((isPast && !isBase && !pastAuxiliary) || (isBase && !isPast && pastAuxiliary)) return false;
    const remainder = tidy(active[2]);
    const subject = tidy(passive[1]);
    if (!remainder.startsWith(subject) || !/^(?:$|\s|[.,!?;:])/.test(remainder.slice(subject.length))) return false;
    const originalTail = remainder.slice(subject.length).trim();
    const revisedTail = tidy(passive[4]);
    if (originalTail === revisedTail) return true;
    const year = missingYearPreposition(source, revised)?.match(/\b(?:1\d{3}|20\d{2})\b/)?.[0];
    return Boolean(year && originalTail.replace(new RegExp(`\\b${year}\\b`), `in ${year}`) === revisedTail);
  });
}

/** Only accept a whole active→passive rewrite when every other token is either
 * moved, the agent, the matching verb, an auxiliary or a known year fix. */
function safePassiveRewrite(answer, corrected, repairs) {
  if (!repairs.length || !safePassiveCaseChanges(answer, corrected) || !samePassiveClauses(answer, corrected)) return false;
  // The passive explanation does not justify changing unrelated punctuation.
  const punctuation = (value) => (String(value).match(/[.,!?;:]/g) ?? []).join('');
  if (punctuation(answer) !== punctuation(corrected)) return false;
  const before = words(answer);
  const after = words(corrected);
  const removed = difference(before, after);
  const added = difference(after, before);
  const auxiliaries = new Set(['am', 'is', 'are', 'was', 'were', 'be', 'been', 'being']);
  const agents = new Set(['people', 'they', 'someone', 'somebody']);
  const verbPairs = removed.filter((word) => added.some((participle) => correctParticiple(word, participle)));
  const addedParticiples = new Set(added.filter((word) => verbPairs.some((base) => correctParticiple(base, word))));
  const yearAdded = added.includes('in') && /\bin\s+(?:1\d{3}|20\d{2})\b/i.test(corrected);
  return removed.every((word) => agents.has(word) || verbPairs.includes(word))
    && added.every((word) => auxiliaries.has(word) || addedParticiples.has(word) || (word === 'in' && yearAdded));
}

function passiveCaseNote(answer, corrected) {
  const original = String(answer ?? '').match(/[\p{L}]+/gu) ?? [];
  const revised = String(corrected ?? '').match(/[\p{L}]+/gu) ?? [];
  const originalByWord = new Map(original.map((word) => [word.toLocaleLowerCase('en-GB'), word]));
  return revised.some((word) => {
    const source = originalByWord.get(word.toLocaleLowerCase('en-GB'));
    return source && source !== word && source.toLocaleLowerCase('en-GB') === word.toLocaleLowerCase('en-GB');
  }) ? 'Also: start each sentence with a capital letter.' : undefined;
}

function missingYearPreposition(answer, corrected) {
  for (const match of String(answer ?? '').matchAll(/\b(?:1\d{3}|20\d{2})\b/g)) {
    const year = match[0];
    const before = String(answer).slice(0, match.index);
    if (/\b(?:in|since|during|before|after|around|about|by|until|from|between|circa|of)\s*$/i.test(before)) continue;
    if (new RegExp(`\\bin\\s+${year}\\b`, 'i').test(String(corrected ?? ''))) return `Use in ${year}.`;
  }
  return null;
}

/** A sequence of unchanged tokens and independent changed runs. */
function segmentsFor(answer, corrected) {
  const segments = [];
  let changed = null;
  for (const token of diffWords(answer, corrected)) {
    if (token.type === 'same') {
      if (changed) segments.push(changed);
      changed = null;
      segments.push({ type: 'same', text: token.text });
    } else {
      if (!changed) changed = { type: 'change', removed: [], added: [] };
      changed[token.type === 'removed' ? 'removed' : 'added'].push(token.text);
    }
  }
  if (changed) segments.push(changed);
  return segments;
}

/** Apply approved token edits without flattening the learner's paragraphs. */
function rebuildFromOriginal(answer, segments, allowed) {
  const source = String(answer ?? '');
  const tokens = [...source.matchAll(/\S+/gu)];
  let tokenIndex = 0;
  let cursor = 0;
  let output = '';
  segments.forEach((segment, index) => {
    if (segment.type === 'same') {
      const token = tokens[tokenIndex++];
      if (!token) return;
      const end = token.index + token[0].length;
      output += source.slice(cursor, end);
      cursor = end;
      return;
    }
    const count = segment.removed.length;
    if (count) {
      const first = tokens[tokenIndex];
      const last = tokens[tokenIndex + count - 1];
      if (!first || !last) return;
      const end = last.index + last[0].length;
      output += source.slice(cursor, first.index);
      output += allowed.has(index) ? segment.added.join(' ') : source.slice(first.index, end);
      cursor = end;
      tokenIndex += count;
    } else if (allowed.has(index)) {
      const next = tokens[tokenIndex];
      if (next) {
        output += source.slice(cursor, next.index) + segment.added.join(' ') + ' ';
        cursor = next.index;
      } else {
        output += (source.slice(cursor) || ' ') + segment.added.join(' ');
        cursor = source.length;
      }
    }
  });
  return output + source.slice(cursor);
}

function namedIn(point, word) {
  return word && new RegExp(`(?:^|[^\\p{L}\\p{N}])${escape(word)}(?=$|[^\\p{L}\\p{N}])`, 'iu').test(point);
}

const BARE_OTHER = /\bthan\s+other(?=\s*(?:[.!?,;]|$)|\s+one\b)/i;
const COMPARATIVE_THAT_OTHER = /\b(?:[\p{L}]+er|more\s+[\p{L}]+|less\s+[\p{L}]+)\s+that\s+other(?=\s*(?:[.!?,;]|$)|\s+one\b)/iu;
const LOVE_LIVE_PLACE = /\blove\s+live(?=\s+(?:here|there|in|with|near|by|at|on|abroad)\b)/i;

/** Known teaching points are more reliable than a model's vague explanation. */
function knownPoint(segment, answer, corrected, target, prompt) {
  const from = segment.removed.map(normal).filter(Boolean).join(' ');
  const to = segment.added.map(normal).filter(Boolean).join(' ');
  const friend = falseFriendFix(from, to);
  if (friend?.id === 'neighbour-neighbourhood' && neighbourMeansArea(answer, target, prompt)) {
    return { text: friend.note, tier: 0, certain: true };
  }
  if (friend?.id === 'camping' && /\b(?:a|the|at|in|to|our)\s+camping\b/i.test(answer)) {
    return { text: friend.note, tier: 0, certain: true };
  }
  if (/\bthan\s+the\s+other\b/i.test(corrected)
      && (BARE_OTHER.test(answer) || COMPARATIVE_THAT_OTHER.test(answer))
      && ((from === '' && to === 'the') || (from === 'that' && to === 'than the') || (from === 'that' && to === 'than'))) {
    return { text: 'Use than the other to compare the two.', tier: 1, certain: true };
  }
  if (LOVE_LIVE_PLACE.test(answer) && /\blove\s+living\b/i.test(corrected)
      && from === 'live' && to === 'living') {
    return { text: 'After love, use living: love living.', tier: 3, certain: true };
  }
  if (/\bused\s+(?!to\b)[\p{L}]+/iu.test(answer) && /\bused\s+to\b/i.test(corrected)
      && from === '' && to === 'to') {
    return { text: 'After used, add to before the verb.', tier: 1, certain: true };
  }
  if (from === '' && to === 'in') {
    const year = missingYearPreposition(answer, corrected);
    if (year) return { text: year, tier: 2, certain: true };
  }
  return null;
}

/** The model may explain a different, concrete change. Require the changed
 * words and nearby context in a specific rule; generic prose is not coverage. */
function modelPoint(segment, points, context, profile) {
  const removed = segment.removed.map(normal).filter(Boolean);
  const added = segment.added.map(normal).filter(Boolean);
  const changed = [...removed, ...added];
  const content = (items) => items.filter((word) => !isGrammarFunctionWord(word));
  // An explained grammar fix still must not add a new idea or filler.
  if (content(added).length > content(removed).length) return null;
  const neighbours = context.map(normal).filter((word) => word.length > 2 && !changed.includes(word));
  for (const point of points) {
    if (!hasSpecificB1Rule(point) || words(point).some((word) => C1_BLOCKED_WORDS.has(word))) continue;
    if (point.split(/(?<=[.!?])\s+/u).some((sentence) => words(sentence).length > 20)) continue;
    if (removed.length && !added.length && !/\b(?:remove|delete|leave out|not|don't|do not|instead of)\b/i.test(point)) continue;
    if (!changed.some((word) => namedIn(point, word))) continue;
    if (!neighbours.some((word) => namedIn(point, word))) continue;
    const longChanged = changed.filter((word) => word.length > 3);
    if (longChanged.length > 1 && !longChanged.every((word) => namedIn(point, word))) continue;
    return { text: point, tier: pointTier(point, profile) };
  }
  return null;
}

/** A model point counts only when it explains this change; else look further. */
const explainedPoint = (point, before, after) => (point && explainedBetterChanges(before, after, point.text) ? point : null);

/** The learner's words around a change, to tell two equal words apart. */
const nearbyWords = (answer, at, length) => (String(answer).match(/\S+/gu) ?? []).slice(Math.max(0, at - 12), at + length + 12).join(' ');

/** Repair a few unambiguous, teacher-specified errors even when the model
 * missed them. Never turn a person into an area without place context. */
function completeKnownEdits(answer, proposed, target, prompt) {
  let corrected = proposed || answer;
  if (neighbourMeansArea(answer, target, prompt)) {
    corrected = corrected.replace(/\b((?:my|our|the)\s+)neighbou?r\b/i, '$1neighbourhood');
  }
  if (BARE_OTHER.test(answer)) {
    corrected = corrected.replace(BARE_OTHER, 'than the other');
  } else if (COMPARATIVE_THAT_OTHER.test(answer)) {
    corrected = corrected.replace(/\bthat\s+other(?=\s*(?:[.!?,;]|$)|\s+one\b)/i, 'than the other');
  }
  if (LOVE_LIVE_PLACE.test(answer)) corrected = corrected.replace(LOVE_LIVE_PLACE, 'love living');
  return corrected;
}

const TYPED_RULES = new Set([...WEEK5_RULES.map((rule) => rule.id), 'modal-base-verb']);
/** Rules that are certain enough to overrule a model that called the answer right. */
const SURE_RULES = new Set(['used-to-ing', 'before-change-past']);
const including = (text, part) => text.toLowerCase().includes(part.toLowerCase());

/**
 * Our own fixed-rule repairs of this answer. No second AI check reads a typed
 * answer, so a repair is used only when it is certain (`SURE_RULES`) or when the
 * model made the same change.
 */
function ownRepairs(answer, suggestion, weekNumber) {
  const week5 = Number(weekNumber) >= WEEK5_START;
  return learnerErrorRepairs(answer, { weekNumber, channel: 'writing' }).flatMap((item) => {
    if (week5 && TYPED_RULES.has(item.rule_id)) {
      const agreed = ['might', 'may', 'could'].map((modal) => ({ ...item, corrected_sentence: item.corrected_sentence.replace(/\bmight\b/, modal) }))
        .filter((option) => including(suggestion, option.corrected_sentence)).slice(0, 1);
      return agreed.length || item.contextual ? agreed : [item];
    }
    if (SURE_RULES.has(item.rule_id) && !item.contextual) return [item];
    return including(suggestion, item.corrected_sentence) && !including(suggestion, item.original) ? [{ ...item, general: true }] : [];
  });
}
/** Each change of a repair alone: one repair can change two places. */
const repairParts = (item) => item.parts ?? [item];
const replaceOnce = (text, from, to) => {
  // The model often made the same repair already.
  if (text.toLowerCase().includes(to.toLowerCase())) return text;
  const at = text.toLowerCase().indexOf(from.toLowerCase());
  return at < 0 ? text : text.slice(0, at) + to + text.slice(at + from.length);
};
const sentencesOf = (text) => String(text).split(/(?<=[.!?])\s+|\n+/u).filter(Boolean);

/** Put our repairs into the model's version. Where the model wrote a sentence in
 * other words, that sentence is the learner's own with our repairs. */
function withOwnRepairs(answer, proposed, items) {
  const parts = items.flatMap(repairParts);
  const own = sentencesOf(answer), model = sentencesOf(proposed);
  if (!parts.length || own.length !== model.length) return parts.reduce((text, part) => replaceOnce(text, part.original, part.corrected_sentence), proposed);
  return model.map((sentence, index) => {
    const mine = parts.filter((part) => including(own[index], part.original));
    const made = mine.reduce((text, part) => replaceOnce(text, part.original, part.corrected_sentence), sentence);
    return mine.every((part) => including(made, part.corrected_sentence)) ? made
      : mine.reduce((text, part) => replaceOnce(text, part.original, part.corrected_sentence), own[index]);
  }).join(' ');
}

/** An early, single repair of the weekly form keeps our other certain repairs. */
function withCertain(result, answer, weekNumber) {
  const more = certainSentenceRepairs({ answer, corrected: result.feedback.corrected, weekNumber });
  return !more ? result : { ...result, feedback: { ...result.feedback, corrected: more.corrected, otherPoints: [...result.feedback.otherPoints, ...more.explanations].slice(0, 2) } };
}

/** The same repairs for a vocabulary sentence: its corrected version with our
 * certain changes, and why. Null when there is nothing to add.
 * @param {{ answer: string, corrected?: string, weekNumber?: number|null }} input */
export function certainSentenceRepairs({ answer, corrected, weekNumber = null }) {
  const items = ownRepairs(answer, '', weekNumber).filter((item) => SURE_RULES.has(item.rule_id));
  if (!items.length) return null;
  return { corrected: withOwnRepairs(answer, corrected || answer, items), explanation: items[0].explanation, explanations: items.map((item) => item.explanation) };
}

const changeKey = (segment) => [segment.removed, segment.added].map((list) => list.map(normal).filter(Boolean).join(' ')).join('>');
/** Every change a repair makes, for example "said>told". */
function changedWords(before, after) {
  return segmentsFor(before, after).filter((segment) => segment.type === 'change').map(changeKey);
}

/** The change adds no capital letter and no punctuation of its own. */
function onlyWordsChange(segment) {
  const marks = (list) => list.join(' ').replace(/[\p{L}\p{N}\s'’]/gu, '');
  const capital = (list) => list.filter((word) => /^\p{Lu}/u.test(word) && !/^I\b/.test(word)).length;
  return marks(segment.removed) === marks(segment.added) && capital(segment.removed) === capital(segment.added);
}

/** Describe only word-level edits that actually appear between the two tries.
 * Case and punctuation are ignored so they cannot be praised as improvements. */
export function summariseUseItRevision(previous, current) {
  const wordsOnly = (value) => String(value ?? '').split(/\s+/u)
    .filter((token) => /[\p{L}\p{N}]/u.test(token)).join(' ');
  const displayWords = (tokens) => tokens.join(' ')
    .replace(/[^\p{L}\p{N}'’\- ]/gu, '').replace(/\s+/gu, ' ').trim();
  const hunks = changeHunks(diffWords(wordsOnly(previous), wordsOnly(current), { strict: false }));
  if (!hunks.length) return 'No word changes yet.';

  const phrases = hunks.slice(0, 3).map(({ removed, added }) => {
    const before = displayWords(removed);
    const after = displayWords(added);
    if (!before) return `added “${after}”`;
    if (!after) return `removed “${before}”`;
    return `changed “${before}” to “${after}”`;
  });
  const summary = phrases.length === 1
    ? `You ${phrases[0]}.`
    : `You ${phrases.slice(0, -1).join(', ')} and ${phrases.at(-1)}.`;
  return summary.length <= 200 ? summary : 'Your second answer contains word changes.';
}

/** "going to + place" is the present continuous of go. Only a base verb
 * after to makes the going-to future. Repair this in shared feedback so a
 * model cannot turn the malformed future into a vague weekly-rule message. */
function goingToVerbRepair(answer, target) {
  if (!/\b(?:plan|going\s+to)\b/i.test(target)) return null;
  // A correct future anywhere meets this part of a plan/arrangement task.
  if (/(?:(?:\p{L}+\s+(?:am|is|are)|\p{L}?['’](?:m|re|s))|(?:am|is|are))\s+(?:(?:also|not|probably|definitely)\s+)?going\s+to\s+\p{L}+/iu.test(answer)
      && String(answer).match(/(?:(?:\p{L}+\s+(?:am|is|are)|\p{L}?['’](?:m|re|s))|(?:am|is|are))\s+(?:(?:also|not|probably|definitely)\s+)?going\s+to\s+(\p{L}+)/giu)
        .some((match) => isBaseVerb(match.match(/(\p{L}+)$/u)[1]))) return null;
  const bad = /((?:(?:\p{L}+\s+(?:am|is|are)|\p{L}?['’](?:m|re|s))|(?:am|is|are))\s+(?:(?:also|not|probably|definitely)\s+)?going\s+to\s+)([\p{L}]+)/iu.exec(answer);
  if (!bad || isBaseVerb(bad[2])) return null;
  const word = bad[2];
  let replacement;
  if (/ing$/iu.test(word)) {
    const stem = word.slice(0, -3);
    replacement = [stem, `${stem}e`].find((base) => isBaseVerb(base));
  }
  // A destination/activity noun needs the learner's intended verb. The model
  // may supply it, but never add visit to an arbitrary malformed verb.
  const place = /^(?:[A-Z][\p{L}-]*|(?:the|my|our|a)\s+\p{L}+)$/u.test(word);
  if (!replacement && place) replacement = 'visit';
  if (!replacement) return null;
  const phrase = `${bad[1]}${replacement}${place ? ` ${word}` : ''}`;
  const corrected = answer.replace(bad[0], `${phrase}${/[.!?]\s*$/u.test(answer) ? '' : '.'}`);
  const end = /[.!?]\s*$/u.test(answer) ? '' : '.';
  const fix = `${bad[0]} uses go, not going to + verb. For a plan, add a verb: ${phrase}${end}`;
  return { corrected, fix, learnerPhrase: bad[0] };
}

function arrangementPraise(answer, target) {
  if (!/\b(?:arrangement|present continuous)\b/i.test(target)) return null;
  const continuous = /((?:(?:\p{L}+\s+(?:am|is|are)|\p{L}?['’](?:m|re|s))|(?:am|is|are))\s+(?!going\b)[\p{L}]+ing\b[^.!?\n]*)/giu;
  const time = /\b(?:on|at|this|next)\s+(?:\p{L}+|\d+)/iu;
  for (const match of answer.matchAll(continuous)) {
    if (!time.test(match[1])) continue;
    return `Good: “${match[1].trim()}” is an arrangement.`;
  }
  return null;
}

/** A missing "to" after used is a small, observable repair. Keep the
 * learner's own words on both sides of the arrow. */
function usedToRepair(answer, target) {
  if (!/\b(?:used\s+to|past\s+habit)\b/i.test(target)) return null;
  const bad = /\bused\s+(?!to\b)([\p{L}]+)/iu.exec(answer);
  if (!bad) return null;
  const word = bad[1];
  let base = isBaseVerb(word) ? word : verbForPast(word)?.base;
  if (!base && /ing$/iu.test(word)) base = [word.slice(0, -3), `${word.slice(0, -3)}e`].find((value) => isBaseVerb(value));
  if (!base) return null;
  const phrase = `used to ${base}`;
  const corrected = `${answer.replace(bad[0], phrase)}${/[.!?]\s*$/u.test(answer) ? '' : '.'}`;
  return { corrected, fix: `${bad[0]} → ${phrase}. Use used to for a past habit.` };
}

const CONDITIONAL_MAIN_CLAUSE = /\bif\b[^.!?\n]*?(?=\b(?:i|you|he|she|it|we|they)\s+(?:will|would)\b)/giu;
const LOWERCASE_I = /(^|[^\p{L}])i(?=[^\p{L}]|$)/gu;

/** Keep the learner's own words in each fix. A second conditional needs would
 * in the result clause, even when the if clause already has the right past. */
function secondConditionalRepair(answer, target) {
  if (!/\bsecond conditional\b/i.test(target)) return null;
  if (!/\bif\b[^.!?\n]*?\b(?:had|were|did|[\p{L}]+ed)\b/iu.test(answer)) return null;
  const matches = [...answer.matchAll(/\b(i|you|he|she|it|we|they)\s+will\s+([\p{L}]+)/giu)];
  if (!matches.length) return null;
  const selected = matches.slice(0, 2);
  const fixes = selected.map((match) => `${match[1]} will ${match[2]} → ${match[1].toLocaleLowerCase('en-GB') === 'i' ? 'I' : match[1]} would ${match[2]}`);
  const capitalI = LOWERCASE_I.test(answer);
  let count = 0;
  let corrected = answer.replace(/\b(i|you|he|she|it|we|they)\s+will\s+([\p{L}]+)/giu,
    (match, subject, verb) => count++ < 2 ? `${subject.toLocaleLowerCase('en-GB') === 'i' ? 'I' : subject} would ${verb}` : match);
  corrected = corrected.replace(LOWERCASE_I, '$1I');

  let missingComma = false;
  corrected = corrected.replace(CONDITIONAL_MAIN_CLAUSE, (clause) => {
    if (/[,;]\s*$/u.test(clause)) return clause;
    missingComma = true;
    return `${clause.trimEnd()}, `;
  });
  if (!/[.!?]\s*$/u.test(corrected)) corrected += '.';

  const ifClause = String(answer).match(CONDITIONAL_MAIN_CLAUSE)?.[0]
    .replace(/[,;]\s*$/u, '').trim();
  const good = ifClause ? `Good: “${ifClause.replace(LOWERCASE_I, '$1I')}” uses the past after if.` : null;
  const notes = [];
  if (capitalI && missingComma) notes.push('Remember: capital I and a comma after the if clause.');
  else if (capitalI) notes.push('Remember: capital I.');
  else if (missingComma) notes.push('Remember: a comma after the if clause.');
  return { corrected, fixes, good, note: notes.join(' ') || null };
}

/**
 * Returns the ordered, explainable correction and whether a high-confidence
 * passive or meaning mistake contradicts the model's positive verdict.
 */
/** @param {{ target: string, prompt?: string, answer: string, feedback: any, weekNumber?: number|null }} input */
export function prioritiseGrammarUseItFeedback({ target, prompt = '', answer, feedback, weekNumber = null }) {
  const profile = targetProfile(target);
  const originalPoints = [feedback.target, ...(Array.isArray(feedback.otherPoints) ? feedback.otherPoints : [])]
    .filter((point) => typeof point === 'string' && point.trim())
    .map((point) => point.trim());
  const meaningPoint = originalPoints.find((point) => /\b(?:boring|bored)\b/i.test(point) && /\b(?:means|feel|people)\b/i.test(point));
  const usedToFix = usedToRepair(answer, target);
  if (usedToFix && !meaningPoint) {
    return withCertain({
      feedback: { ...feedback, target: usedToFix.fix, otherPoints: [], good: null, also: undefined, corrected: usedToFix.corrected },
      targetError: true,
      meaningError: false,
      knownError: true,
      hasChanges: true,
    }, answer, weekNumber);
  }
  const conditionalRepair = secondConditionalRepair(answer, target);
  if (conditionalRepair) {
    return withCertain({
      feedback: {
        ...feedback,
        target: conditionalRepair.fixes[0],
        otherPoints: conditionalRepair.fixes.slice(1),
        good: conditionalRepair.good,
        note: conditionalRepair.note,
        also: undefined,
        corrected: conditionalRepair.corrected,
      },
      targetError: true,
      meaningError: false,
      knownError: true,
      hasChanges: true,
    }, answer, weekNumber);
  }
  const goingToRepair = goingToVerbRepair(answer, target);
  if (goingToRepair) {
    const praise = arrangementPraise(answer, target);
    return withCertain({
      feedback: {
        ...feedback,
        target: goingToRepair.fix,
        otherPoints: [],
        good: praise,
        also: undefined,
        corrected: goingToRepair.corrected,
      },
      targetError: true,
      meaningError: false,
      knownError: true,
      hasChanges: true,
    }, answer, weekNumber);
  }

  const points = [feedback.target, ...(Array.isArray(feedback.otherPoints) ? feedback.otherPoints : [])]
    .filter((point) => typeof point === 'string' && point.trim())
    .map((point) => point.trim());
  if (meaningPoint) points.unshift(meaningPoint);
  const modelCorrection = typeof feedback.corrected === 'string' ? feedback.corrected.trim() : '';
  const ownFixes = ownRepairs(answer, modelCorrection, weekNumber);
  const proposed = withOwnRepairs(answer, completeKnownEdits(answer, modelCorrection, target, prompt), ownFixes);
  const passiveProposal = preservePunctuationSpacing(answer, proposed);
  const repairs = profile.keywords.has('passive') ? passiveRepairs(answer, passiveProposal) : [];
  if (lacksRequiredPassive(answer, target) && safePassiveRewrite(answer, passiveProposal, repairs)) {
    const targetPoint = `Use the passive: ${repairs.join('; ')}.`;
    const year = missingYearPreposition(answer, passiveProposal);
    return {
      feedback: { ...feedback, target: targetPoint, otherPoints: year ? [year] : [], also: passiveCaseNote(answer, passiveProposal), corrected: passiveProposal },
      targetError: true,
      meaningError: false,
      knownError: true,
      hasChanges: true,
    };
  }

  const segments = segmentsFor(answer, proposed || answer);
  const entries = [];
  // Correct English that the model changed: it never counts as a mistake.
  let correctEnglish = 0;
  let wordChanges = 0;
  let wordsBefore = 0;
  segments.forEach((segment, index) => {
    const tokenAt = wordsBefore;
    wordsBefore += segment.type === 'same' ? 1 : segment.removed.length;
    if (segment.type !== 'change') return;
    const from = segment.removed.map(normal).filter(Boolean);
    const to = segment.added.map(normal).filter(Boolean);
    // Case/punctuation-only edits belong in the existing capital note, not in
    // Better. Keeping the original also avoids unexplained surface changes.
    if (from.join(' ') === to.join(' ')) return;
    wordChanges += 1;
    const friend = falseFriendFix(from.join(' '), to.join(' '));
    // A model explanation cannot establish by itself that a real neighbour is
    // a place. If the surrounding task/text do not support it, keep the word.
    if (friend?.id === 'neighbour-neighbourhood' && !neighbourMeansArea(answer, target, prompt)) return;
    const context = [segments[index - 1]?.text, segments[index + 1]?.text].filter(Boolean);
    const beforeWords = [segments[index - 1]?.text, ...segment.removed, segments[index + 1]?.text].filter(Boolean).join(' ');
    const afterWords = [segments[index - 1]?.text, ...segment.added, segments[index + 1]?.text].filter(Boolean).join(' ');
    const ours = onlyWordsChange(segment) || Number(weekNumber) >= WEEK5_START
      ? ownFixes.find((item) => repairParts(item).some((part) => changedWords(part.original, part.corrected_sentence).includes(changeKey(segment)) && including(nearbyWords(answer, tokenAt, segment.removed.length), part.original))) : null;
    if (!ours && (changesTenseAfterSaid(beforeWords, afterWords, answer) || changesMeToo(beforeWords, afterWords, answer) || week5EditReason(beforeWords, afterWords, answer, { weekNumber, channel: 'writing' }))) {
      correctEnglish += 1;
      return;
    }
    const proven = onlyWordsChange(segment) ? provenEditPoint({ answer, tokenAt, removed: segment.removed, added: segment.added }) : null;
    const fixedRule = ours && { text: ours.explanation, tier: ours.general ? pointTier(ours.explanation, profile) : 1, certain: true };
    // The model's own explanation stays when it is a good one.
    const point = (fixedRule && !ours.general ? fixedRule : null) ?? knownPoint(segment, answer, proposed, target, prompt)
      ?? explainedPoint(modelPoint(segment, points, context, profile), beforeWords, afterWords) ?? fixedRule ?? (proven && { text: proven, tier: pointTier(proven, profile), proven: true });
    // A changed word can carry an unrelated new capital or punctuation mark in
    // the same diff hunk. The word rule alone does not explain those edits.
    if (point && (point === fixedRule || point.proven || explainedBetterChanges(beforeWords, afterWords, point.text))) {
      entries.push({ ...point, index });
    }
  });
  entries.sort((a, b) => a.tier - b.tier || a.index - b.index);
  const unique = [];
  for (const entry of entries) {
    const existing = unique.find((item) => item.text === entry.text);
    if (existing) existing.indices.push(entry.index);
    else unique.push({ ...entry, indices: [entry.index] });
  }
  const main = unique.slice(0, 3);
  // Any additional visible changes must fit in one short Also line. Do not
  // apply a change if its explanation cannot be shown in that line.
  const extras = [];
  for (const entry of unique.slice(3)) {
    if ([...extras, entry.text].join(' ').length > 160) break;
    extras.push(entry.text);
  }
  const allowed = new Set([...main, ...unique.slice(3, 3 + extras.length)].flatMap((entry) => entry.indices));
  const rebuilt = rebuildFromOriginal(answer, segments, allowed);
  // "must to be" → "must be": no second space where to was.
  const spaced = ownFixes.length && !/ {2}/.test(answer) ? rebuilt.replace(/ {2,}/g, ' ') : rebuilt;
  const corrected = lowerAfterAddedWords(answer, spaced);
  // From Week 5: our certain corrections are shown even when the model used
  // other words. Then only our corrections are shown.
  const certainFixes = ownFixes.filter((item) => !item.contextual);
  if (certainFixes.flatMap(repairParts).some((part) => !normal(corrected).includes(normal(part.corrected_sentence)))) {
    const own = withOwnRepairs(answer, answer, certainFixes);
    if (own !== modelCorrection) {
      return prioritiseGrammarUseItFeedback({ target, prompt, answer, weekNumber, feedback: { ...feedback, target: '', otherPoints: [], corrected: own } });
    }
  }
  const mainPoints = main.map((entry) => entry.text);
  const hasChanges = allowed.size > 0;
  const meaningError = main.some((entry) => entry.tier === 0);
  const knownError = entries.some((entry) => entry.certain && allowed.has(entry.index));
  return {
    feedback: {
      ...feedback,
      target: mainPoints[0] ?? points[0] ?? "Check this week's grammar.",
      otherPoints: mainPoints.slice(1),
      corrected,
      ...(extras.length ? { also: `Also: ${extras.join(' ')}` } : { also: undefined }),
    },
    targetError: false,
    meaningError,
    knownError,
    hasChanges,
    // The model's only changes were to correct English, so nothing is wrong.
    onlyCorrectEnglish: correctEnglish > 0 && correctEnglish === wordChanges,
  };
}
