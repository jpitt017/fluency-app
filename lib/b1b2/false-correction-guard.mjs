/** Meaning protection is intentionally evidence-based, not a POS guesser.
 * Without evidence that the source is grammatical, leave the proposal to the
 * existing grammar, spelling and collocation validators. */
import { droppedSubject } from './subject-guard.mjs';
import { completesFragment, losesWentTo } from './unclear-words.mjs';
import { changesCorrectEnglish } from './correct-english-guard.mjs';
import { protectedTextChangeKind } from './protected-text-guard.mjs';
import { rewordsPlanPhrase } from './plan-phrase-guard.mjs';
import { correctFormReason, fixesPastResult } from './correct-form-guards.mjs';
import { withoutNounTimes } from '../curriculum/noun-time.mjs';
import { PAST_PARTICIPLES as IRREGULAR_PAST_PARTICIPLES, regularPastForm } from '../curriculum/past-participles.mjs';

const tokenize = value => String(value ?? '').toLowerCase().replace(/[’]/g, "'").match(/[a-z]+(?:'[a-z]+)?/g) ?? [];
function hunks(a, b) {
  const dp = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--)
    dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const changes = []; let i = 0, j = 0, change = null;
  const flush = () => { if (change) changes.push(change); change = null; };
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { flush(); i++; j++; continue; }
    change ??= { removed: [], added: [] };
    if (j < b.length && (i === a.length || dp[i][j + 1] > dp[i + 1][j])) change.added.push(b[j++]);
    else if (i < a.length) change.removed.push(a[i++]);
  }
  flush(); return changes;
}

const ARTICLES = new Set(['a', 'an', 'the']);
const MEAL_AND_EVENT_NOUNS = new Set([
  'breakfast', 'brunch', 'lunch', 'dinner', 'supper', 'party', 'meeting', 'wedding',
  'funeral', 'concert', 'conference', 'appointment', 'interview', 'ceremony', 'celebration',
]);
function sentencePairForEdit(before, after, context) {
  const source = String(context ?? '');
  const needle = String(before ?? '').trim();
  if (!source || !needle) return null;
  const at = source.toLowerCase().indexOf(needle.toLowerCase());
  if (at < 0 || source.toLowerCase().indexOf(needle.toLowerCase(), at + needle.length) >= 0) return null;
  let start = 0, end = source.length;
  for (const match of source.matchAll(/[.!?\n]/g)) {
    if (match.index < at) start = match.index + 1;
    else { end = match.index; break; }
  }
  const sourceSentence = source.slice(start, end);
  const localAt = at - start;
  const targetSentence = sourceSentence.slice(0, localAt) + String(after ?? '') + sourceSentence.slice(localAt + needle.length);
  return { source: sourceSentence, target: targetSentence };
}
function changedArticleTokens(before, after) {
  return hunks(tokenize(before), tokenize(after)).flatMap(({ removed, added }) => ({
    removed: removed.filter((word) => ARTICLES.has(word)),
    added: added.filter((word) => ARTICLES.has(word)),
  })).reduce((all, change) => ({
    removed: [...all.removed, ...change.removed],
    added: [...all.added, ...change.added],
  }), { removed: [], added: [] });
}
function articlePronunciationError(text) {
  const words = tokenize(text);
  for (let i = 0; i + 1 < words.length; i++) {
    const [article, next] = words.slice(i, i + 2);
    if (article !== 'a' && article !== 'an') continue;
    const consonantSoundVowelSpelling = /^(?:uni(?:vers|t|form|corn)|use|usual|user|euro|one|once|ewe|eul)/.test(next);
    const silentH = /^(?:honest|honour|honor|hour|heir)/.test(next);
    const initialismVowel = /^(?:mba|fbi|faq|x-ray)/.test(next);
    if (article === 'a' && ((/^[aeiou]/.test(next) && !consonantSoundVowelSpelling) || silentH || initialismVowel)) {
      return { article, next, correct: 'an' };
    }
    if (article === 'an' && (consonantSoundVowelSpelling || (/^[b-df-hj-np-tv-z]/.test(next) && !silentH && !initialismVowel))) {
      return { article, next, correct: 'a' };
    }
  }
  return null;
}
function fixesIndefiniteArticle(before, after, context) {
  const pairs = [
    { source: String(before ?? ''), target: String(after ?? '') },
    sentencePairForEdit(before, after, context),
  ].filter(Boolean);
  return pairs.some(({ source, target }) => {
    const wrong = articlePronunciationError(source);
    if (!wrong) return false;
    const corrected = articlePronunciationError(target);
    const targetWords = tokenize(target);
    const targetIndex = targetWords.indexOf(wrong.correct);
    return !corrected && targetIndex >= 0 && targetWords[targetIndex + 1] === wrong.next;
  });
}
function fixesRepeatedArticle(before, after, context) {
  const pair = sentencePairForEdit(before, after, context) ?? { source: String(before ?? ''), target: String(after ?? '') };
  const source = tokenize(pair.source), target = tokenize(pair.target);
  for (let i = 0; i + 1 < source.length; i++) {
    if (!ARTICLES.has(source[i]) || source[i] !== source[i + 1]) continue;
    const expected = [...source];
    expected.splice(i + 1, 1);
    if (expected.length === target.length && expected.every((word, index) => word === target[index])) return true;
  }
  return false;
}
function fixesBedtimeArticle(before, after, context) {
  const pair = sentencePairForEdit(before, after, context) ?? { source: String(before ?? ''), target: String(after ?? '') };
  const source = pair.source.toLowerCase().replace(/[’]/g, "'");
  const target = pair.target.toLowerCase().replace(/[’]/g, "'");
  const bedtime = /\b(?:go|goes|went|going)\s+to\s+the\s+bed\b/;
  const noArticle = /\b(?:go|goes|went|going)\s+to\s+bed\b/;
  if (!bedtime.test(source) || !noArticle.test(target)) return false;
  return !/\bbed\s+(?:by|near|beside|next to|in the corner|which|that|with|under)\b/.test(source);
}
function addsFixedTimeArticle(before, after, context) {
  const pair = sentencePairForEdit(before, after, context) ?? { source: String(before ?? ''), target: String(after ?? '') };
  const source = pair.source.toLowerCase();
  const target = pair.target.toLowerCase();
  return ['morning', 'afternoon', 'evening'].some((period) =>
    new RegExp(`\\b(?:coffee|tea|breakfast|lunch|dinner|work|get up|wake up)\\b[^,.!?]{0,24}\\b${period}\\b`).test(source)
      && !new RegExp(`\\bin the ${period}\\b`).test(source)
      && new RegExp(`\\bin the ${period}\\b`).test(target));
}
function contextDependentArticleChange(before, after, context) {
  const changedHunks = hunks(tokenize(before), tokenize(after));
  const changed = changedArticleTokens(before, after);
  if (!changed.removed.length && !changed.added.length) return false;
  const pair = sentencePairForEdit(before, after, context);
  const source = String(pair?.source ?? before).toLowerCase();
  const target = String(pair?.target ?? after).toLowerCase();
  if (/\bthan other\b/.test(source) && /\bthan the other\b/.test(target)) return false;
  if (fixesIndefiniteArticle(before, after, context)
      || fixesRepeatedArticle(before, after, context)
      || fixesBedtimeArticle(before, after, context)
      || addsFixedTimeArticle(before, after, context)) return false;
  // Keep this guard scoped to article-only edits. A changed verb or noun may
  // be an independently justified repair, and should be handled by the other
  // meaning/content checks rather than blocked just because it also contains
  // an article.
  if (changedHunks.some(({ removed, added }) => [...removed, ...added].some((word) => !ARTICLES.has(word)))) return false;
  const mentionedHead = [...MEAL_AND_EVENT_NOUNS].some((noun) =>
    new RegExp(`\\b(?:a|an|the)?\\s*${noun}\\b`).test(source)
      || new RegExp(`\\b(?:a|an|the)?\\s*${noun}\\b`).test(target));
  const articleWasPresent = changed.removed.length > 0;
  const addsDefinite = changed.added.includes('the');
  const addsIndefinite = changed.added.some((word) => word === 'a' || word === 'an');
  // A bare meal noun is already grammatical ("come to dinner"). Adding or
  // removing a determiner changes whether the event is generic or specific.
  if (mentionedHead && (articleWasPresent || addsDefinite || addsIndefinite)) return true;
  // In general, a/the before a noun is contextual information. Only the
  // explicit clear-error exceptions above may alter an article already used.
  return articleWasPresent || addsDefinite;
}

const MODAL_ACTION = /\b(can|could|may|might|must|shall|should|will|would|need to|needs to|have to|has to|had to)\s+(not\s+)?(?:to\s+)?([a-z]+)\b/g;
const modalActions = (text) => [...String(text ?? '').toLowerCase().replace(/[’]/g, "'").matchAll(MODAL_ACTION)]
  .map((match) => ({ modal: match[1], negative: Boolean(match[2]), verb: match[3] }));
const modalForceChanged = (before, after) => {
  const original = modalActions(before), corrected = modalActions(after);
  return original.some((oldAction) => corrected.some((newAction) => oldAction.verb === newAction.verb
    && oldAction.negative === newAction.negative && oldAction.modal !== newAction.modal));
};
/** Task 50: "I wish I can speak" → "could speak" repairs the form after wish. */
const WISH_CAN = /(\b(?:wish|wishes|if only)\s+(?:that\s+)?(?:i|you|he|she|it|we|they|(?:my|your|his|her|our|their|the)\s+[a-z]+|people)\s+)can(?=\s)/g;
function modalForceChangedWithContext(before, after, context) {
  const source = String(context ?? '').toLowerCase().replace(/[’]/g, "'");
  const needle = String(before ?? '').toLowerCase().replace(/[’]/g, "'");
  const startAt = source.indexOf(needle);
  if (!needle || startAt < 0 || source.indexOf(needle, startAt + needle.length) >= 0) return modalForceChanged(before, after);
  const sentenceStart = Math.max(source.lastIndexOf('.', startAt - 1), source.lastIndexOf('!', startAt - 1),
    source.lastIndexOf('?', startAt - 1), source.lastIndexOf('\n', startAt - 1)) + 1;
  const endOffset = source.slice(startAt + needle.length).search(/[.!?\n]/);
  const sentenceEnd = endOffset < 0 ? source.length : startAt + needle.length + endOffset + 1;
  const sentence = source.slice(sentenceStart, sentenceEnd);
  const localAt = startAt - sentenceStart;
  const correctedSentence = sentence.slice(0, localAt) + after + sentence.slice(localAt + needle.length);
  const wished = sentence.replace(WISH_CAN, '$1could');
  const could = wished === sentence ? null : /\b(?:wish|wishes|if only)\b.*?\bcould\b/.exec(wished)?.[0];
  if (could && correctedSentence.toLowerCase().includes(could)) return modalForceChanged(wished, correctedSentence.toLowerCase());
  return modalForceChanged(before, after) || modalForceChanged(sentence, correctedSentence);
}

const RELATION_CONNECTOR_GROUP = new Map([
  ['as', 'cause'], ['because', 'cause'], ['since', 'cause'],
  ['if', 'condition'], ['unless', 'exception'],
  ['but', 'contrast'], ['although', 'contrast'], ['though', 'contrast'], ['while', 'contrast'],
  ['whereas', 'contrast'], ['however', 'contrast'], ['yet', 'contrast'],
  ['and', 'addition'], ['or', 'alternative'],
  ['so', 'result'], ['therefore', 'result'], ['thus', 'result'], ['consequently', 'result'],
]);
function leadingRelationGroup(text) {
  const opening = String(text ?? '').toLowerCase().replace(/[’]/g, "'").trim()
    .replace(/^(?:(?:er|erm|um|uh)[,\s]+)+/, '');
  const connector = opening.match(/^(as|because|since|if|unless|but|although|though|while|whereas|however|yet|and|or|so|therefore|thus|consequently)\b/);
  return connector ? RELATION_CONNECTOR_GROUP.get(connector[1]) ?? null : null;
}
function relationForceChangedWithContext(before, after, context) {
  const sourceGroup = leadingRelationGroup(before);
  const targetGroup = leadingRelationGroup(after);
  if (sourceGroup && targetGroup && sourceGroup !== targetGroup) return true;

  // Model corrections often target just the first few words ("as maybe" →
  // "but maybe") rather than the whole sentence. Reapply a unique edit at its
  // source offset so the same relation check also covers those split spans.
  const source = String(context ?? '').toLowerCase().replace(/[’]/g, "'");
  const needle = String(before ?? '').toLowerCase().replace(/[’]/g, "'");
  const startAt = source.indexOf(needle);
  if (!needle || startAt < 0 || source.indexOf(needle, startAt + needle.length) >= 0) return false;
  const sentenceStart = Math.max(source.lastIndexOf('.', startAt - 1), source.lastIndexOf('!', startAt - 1),
    source.lastIndexOf('?', startAt - 1), source.lastIndexOf('\n', startAt - 1)) + 1;
  const endOffset = source.slice(startAt + needle.length).search(/[.!?\n]/);
  const sentenceEnd = endOffset < 0 ? source.length : startAt + needle.length + endOffset + 1;
  const sentence = source.slice(sentenceStart, sentenceEnd);
  const localAt = startAt - sentenceStart;
  const correctedSentence = sentence.slice(0, localAt) + after + sentence.slice(localAt + needle.length);
  const sourceSentenceGroup = leadingRelationGroup(sentence);
  const correctedSentenceGroup = leadingRelationGroup(correctedSentence);
  return Boolean(sourceSentenceGroup && correctedSentenceGroup && sourceSentenceGroup !== correctedSentenceGroup);
}

/**
 * Task 42 · item 26: a preposition that ends a relative clause is correct
 * English — "the square that I go to almost every week", "the flat I live
 * in", "the people I work with" — and an edit may never remove it. Returns
 * the source offsets of every stranded preposition in `text`.
 */
const STRANDABLE = /^(?:to|in|with|at|for|on|about|from|of|into|after|by|through)$/i;
const AFTER_STRANDED = /^(?:\s*(?:[,.;:!?)]|$)|\s+(?:almost|nearly|every|each|most|often|always|usually|sometimes|now|today|yesterday|last|this|next|regularly|quite|all|a lot|twice|once|again|these days|at the weekend|at weekends|when|because|and|but|so|is|are|was|were|has|have|had|will|would|can|could|seems?|looks?|feels?|still|too|as well|years ago|before|then|later|together|anymore|any more)\b)/i;
const RELATIVE_HEAD = /(?:\b(?:that|which|who|whom|where)\b|\b(?:place|places|square|flat|town|city|house|room|one|thing|things|person|people|something|anything|everything|someone|somebody|anyone|everyone|nobody|somewhere|what|company|school|street|friend|friends|job|area|park|café|cafe|restaurant|shop|bar|beach|museum|club|team|group)\s+(?:i|you|we|they|he|she)\b)/i;
export function strandedPrepositions(text) {
  const source = String(text ?? '');
  const out = [];
  for (const match of source.matchAll(/\b([a-z]+)\b/gi)) {
    const word = match[1].toLowerCase();
    if (!STRANDABLE.test(word)) continue;
    const at = match.index;
    const tail = source.slice(at + match[1].length);
    if (!AFTER_STRANDED.test(tail)) continue;
    // The head: the same clause, up to 70 characters back.
    let head = source.slice(Math.max(0, at - 70), at);
    const cut = Math.max(head.lastIndexOf('.'), head.lastIndexOf('!'), head.lastIndexOf('?'), head.lastIndexOf(','), head.lastIndexOf(';'));
    if (cut >= 0) head = head.slice(cut + 1);
    // A verb (or adjective) right before the preposition, not a noun phrase
    // ("the end of", "a lot of" have their object before the comma? no).
    const prior = /([a-z']+)\s*$/i.exec(head)?.[1]?.toLowerCase();
    if (!prior || /^(?:the|a|an|my|your|our|their|his|her|this|that|of|to|in|on|at|for|with)$/.test(prior)) continue;
    if (!RELATIVE_HEAD.test(head)) continue;
    out.push({ at, word });
  }
  return out;
}

/** True when an edit in `context` removes a stranded preposition. */
export function removesStrandedPreposition(before, after, context = '') {
  const source = String(context || before);
  const needle = String(before ?? '');
  const start = source.toLowerCase().indexOf(needle.toLowerCase());
  if (start < 0 || !needle.trim()) return false;
  const end = start + needle.length;
  const count = (text, word) => (String(text).toLowerCase().match(new RegExp(`\\b${word}\\b`, 'g')) ?? []).length;
  return strandedPrepositions(source).some(({ at, word }) => at >= start && at < end && count(after, word) < count(before, word));
}

// The up-to-four words before each place `before` occurs in the transcript
// (or '' when it is not found), so a narrowed edit is judged in its phrase.
function precedingWordsInContext(before, context) {
  const needle = String(before ?? '').toLowerCase().replace(/[’]/g, "'").trim();
  const text = String(context ?? '').toLowerCase().replace(/[’]/g, "'");
  const leads = [''];
  if (!needle || !text) return leads;
  for (let at = text.indexOf(needle); at >= 0; at = text.indexOf(needle, at + 1)) {
    leads.push((text.slice(0, at).match(/[a-z']+/g) ?? []).slice(-4).join(' '));
  }
  return leads;
}

// "the most important thing" / "the best idea" → plural: only the noun's
// number changed after a superlative, which was already correct English.
function superlativeNounMadePlural(before, after) {
  const words = value => value.match(/[a-z']+/g) ?? [];
  const a = words(before), b = words(after);
  if (a.length !== b.length) return false;
  const changed = a.map((word, i) => (word === b[i] ? -1 : i)).filter(i => i >= 0);
  if (changed.length !== 1) return false;
  const i = changed[0];
  if (b[i] !== `${a[i]}s` && b[i] !== `${a[i]}es`) return false;
  const lead = a.slice(Math.max(0, i - 3), i).join(' ');
  return /\bthe (?:most|least) [a-z]+$|\bthe (?:[a-z]+est|best|worst|only|main|first|last)$/.test(lead);
}

// --- Task 43: general meaning guards --------------------------------------

const PRESENT_AUX = new Set(['do', 'does', "don't", 'dont', "doesn't", 'doesnt', 'am', 'is', 'are', "isn't", "aren't", "'m", "'re", "'s"]);
const FUTURE_AUX = new Set(['will', "won't", 'wont', "'ll", 'shall', "shan't"]);
// Words that make "will/won't" the right tense, not a change of meaning.
const FUTURE_MARKER = /\b(?:tomorrow|tonight|next (?:day|week|weekend|month|year|summer|winter|spring|autumn|time|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|later|soon|in the future|one day|someday|in (?:a|an|one|two|three|four|five|ten|a few|\d+) (?:minutes?|hours?|days?|weeks?|months?|years?)|by the end of|promise|probably|definitely|i(?:'m| am) sure|i think|i hope|i expect|going to)\b/i;

function wordList(value) {
  return String(value ?? '').toLowerCase().replace(/[’‘]/g, "'")
    .match(/[a-z]+(?:'[a-z]+)?|'[a-z]+/g) ?? [];
}

// The sentence of `context` that contains `before`, or `before` itself.
function sentenceAround(before, context) {
  const text = String(context ?? '');
  const needle = String(before ?? '').trim();
  const at = needle ? text.toLowerCase().indexOf(needle.toLowerCase()) : -1;
  if (at < 0) return String(before ?? '');
  const start = Math.max(text.lastIndexOf('.', at), text.lastIndexOf('!', at), text.lastIndexOf('?', at)) + 1;
  const rest = text.slice(at + needle.length);
  const stop = rest.search(/[.!?]/);
  return text.slice(start, stop < 0 ? text.length : at + needle.length + stop + 1);
}

// Task 43 (eval 50267147704, F28 run 2): "because our neighbours work early"
// → "because the neighbours". A possessive and an article are both correct
// there; swapping one for the other changes whose neighbours they are.
const POSSESSIVES = new Set(['my', 'our', 'your', 'his', 'her', 'their', 'its']);
const SWAP_ARTICLES = new Set(['the', 'a', 'an']);
// Spanish and Catalan use the article with body parts ("me rompí el brazo"):
// "the arm" → "my arm" is a real repair, so only that direction is allowed.
const BODY_PARTS = new Set(['arm', 'arms', 'leg', 'legs', 'hand', 'hands', 'head', 'hair', 'face', 'eye', 'eyes', 'ear', 'ears',
  'nose', 'mouth', 'tooth', 'teeth', 'foot', 'feet', 'back', 'knee', 'knees', 'finger', 'fingers', 'neck', 'shoulder', 'shoulders',
  'ankle', 'wrist', 'stomach', 'throat', 'lip', 'lips', 'toe', 'toes', 'elbow', 'skin', 'chest']);

/** True when the edit swaps a possessive for an article, or the reverse, in place. */
export function swapsPossessiveAndArticle(before, after) {
  const a = tokenize(before), b = tokenize(after);
  for (const change of hunks(a, b)) {
    if (change.removed.length !== 1 || change.added.length !== 1) continue;
    const [was] = change.removed, [now] = change.added;
    const toArticle = POSSESSIVES.has(was) && SWAP_ARTICLES.has(now);
    const toPossessive = SWAP_ARTICLES.has(was) && POSSESSIVES.has(now);
    if (!toArticle && !toPossessive) continue;
    if (toPossessive) {
      // The noun after the swapped word, in the edited text.
      const at = b.findIndex((word, k) => word === now && (k === 0 || a.includes(b[k - 1])));
      if (BODY_PARTS.has(b[at + 1])) continue;
    }
    return true;
  }
  return false;
}

// Task 43 (eval 50267147704, F21): "more funny" → "more enjoyable" replaces
// the learner's word when its own form already fixes the sentence ("more
// fun"). In a form-error frame (more/most/less/very/so/too + word) the word
// may change form ("quieter", "fun", "flexible") but not become another word.
const FORM_FRAME = new Set(['more', 'most', 'less', 'least', 'very', 'so', 'too', 'really', 'quite']);
const SUPPLETIVE = new Map([
  ['good', ['better', 'best', 'well']], ['well', ['better', 'best']], ['bad', ['worse', 'worst', 'badly']],
  ['far', ['further', 'furthest', 'farther', 'farthest']], ['much', ['more', 'most']], ['many', ['more', 'most']],
  ['little', ['less', 'least']],
]);
const FRAME_FUNCTION = new Set(['a', 'an', 'the', 'and', 'or', 'but', 'than', 'to', 'of', 'in', 'on', 'at', 'for', 'with',
  'it', 'is', 'are', 'was', 'were', 'be', 'been', 'i', 'you', 'we', 'they', 'he', 'she', 'that', 'this', 'not', 'much']);
function sameStem(x, y) {
  if (x === y) return true;
  if (SUPPLETIVE.get(x)?.includes(y) || SUPPLETIVE.get(y)?.includes(x)) return true;
  let k = 0;
  while (k < x.length && k < y.length && x[k] === y[k]) k += 1;
  return k >= 3 && k >= Math.min(x.length, y.length) - 2;
}

/** True when the edit replaces a word in a form-error frame with an unrelated word. */
export function swapsWordInFormFrame(before, after) {
  const a = tokenize(before), b = tokenize(after);
  let i = 0;
  for (const change of hunks(a, b)) {
    const removed = change.removed.filter((w) => !FORM_FRAME.has(w));
    const added = change.added.filter((w) => !FORM_FRAME.has(w));
    if (removed.length !== 1 || added.length !== 1) continue;
    const [was] = removed, [now] = added;
    if (FRAME_FUNCTION.has(was) || FRAME_FUNCTION.has(now) || sameStem(was, now)) continue;
    // The learner's word must sit in the frame: "more funny", "very flexibility".
    const at = a.indexOf(was, i);
    i = at + 1;
    if (at > 0 && FORM_FRAME.has(a[at - 1])) return true;
  }
  return false;
}

/**
 * Task 43 (eval 50244649973, F8): "we don't have nowhere to go" → "we won't
 * have anywhere": fixing the double negative is right, but moving a present
 * verb into the future changes what the learner said. A present auxiliary
 * swapped for will/won't is a meaning change unless the sentence is about the
 * future (tomorrow, next week, in two years, I promise …).
 */
export function presentMovedToFuture(before, after, context = '') {
  const a = wordList(before), b = wordList(after);
  // "will do": a word straight after will/won't is the main verb, not a present auxiliary.
  const presentAux = (words) => words.filter((word, i) => PRESENT_AUX.has(word) && !FUTURE_AUX.has(words[i - 1])).length;
  const lostPresent = presentAux(a) > 0 && presentAux(a) > presentAux(b);
  const gainedFuture = b.filter((word) => FUTURE_AUX.has(word)).length > a.filter((word) => FUTURE_AUX.has(word)).length;
  if (!lostPresent || !gainedFuture) return false;
  return !FUTURE_MARKER.test(sentenceAround(before, context)) && !FUTURE_MARKER.test(String(before ?? ''));
}

const OBJECT_GROUPS = [['it'], ['them', 'they'], ['him', 'he'], ['her', 'she'], ['me', 'i'], ['us', 'we']];
const ALL_PRONOUNS = new Set([...OBJECT_GROUPS.flat(), "it's", 'you']);
const SUBJECT_IT_NEXT = /^(?:is|was|has|had|'s|will|would|can|could|does|did|doesn't|didn't|isn't|wasn't|must|should|may|might|seems|looks|makes|takes|gets|means|costs|feels|sounds|starts|opens|closes|depends|rains|snows|[a-z]+s)$/;
const FOLLOWS_AS_NOUN_PHRASE = /^(?:the|a|an|this|that|these|those|my|your|his|her|our|their|its)$/;
const RELATIVE = /\b(?:which|that|who|whom|where|what)\b/i;

// Object uses of each group's object form in a word list ("finish it today",
// "help them"), skipping a subject "it" ("it is"), a possessive "her mother",
// a doubled object ("I like it the film") and a repeated word ("it it").
function objectCounts(words) {
  return OBJECT_GROUPS.map(([object]) => words.filter((word, i) => {
    if (word !== object && !(object === 'it' && word === "it's")) return false;
    const next = words[i + 1] ?? '';
    if (next === word) return false;
    if (object === 'it' && (word === "it's" || SUBJECT_IT_NEXT.test(next))) return false;
    if (object === 'her' && next && !/^(?:to|for|with|at|in|on|and|but|because|again|today|now|yesterday|every|very|too|so|or|about|from|after|before)$/.test(next)) return false;
    if (FOLLOWS_AS_NOUN_PHRASE.test(next)) return false;
    return true;
  }).length);
}

/**
 * Task 43 (eval 50244649973, F7): "they are still finish it" → "they are still
 * being finished": the object "it" disappears and "they" becomes the thing
 * being finished. An edit that removes an object pronoun without keeping it
 * anywhere (for example as the subject of a passive, "it is being finished")
 * changes the meaning. A resumptive pronoun after a relative word ("the film
 * that I watched it") and a doubled object ("I like it the film") are real
 * learner errors and stay fixable.
 */
export function dropsObjectPronoun(before, after, context = '') {
  // Fillers go; a word repeated or restarted within three words ("I clean it
  // it", "because it, er, cause it does") counts once.
  const FILLER = /^(?:er|erm|um|umm|uh|ah|hmm|mm)$/;
  const once = (words) => words.filter((word) => !FILLER.test(word))
    .filter((word, i, list) => !list.slice(i + 1, i + 4).includes(word) || !ALL_PRONOUNS.has(word) ? word !== list[i - 1] : false);
  const a = once(wordList(before)), b = once(wordList(after));
  const objects = objectCounts(a);
  // "put it" → "put them" swaps one pronoun for another: nothing is dropped.
  const pronouns = (words) => words.filter((word) => ALL_PRONOUNS.has(word)).length;
  if (pronouns(b) >= pronouns(a)) return false;
  return OBJECT_GROUPS.some((group, g) => {
    if (!objects[g]) return false;
    const count = (words) => words.filter((word) => group.includes(word) || (group[0] === 'it' && word === "it's")).length;
    if (count(b) >= count(a)) return false;
    // "the film that I watched it" → "that I watched": resumptive pronoun.
    const sentence = sentenceAround(before, context).toLowerCase();
    const at = sentence.search(new RegExp(`\\b${group[0]}\\b`));
    if (at > 0 && RELATIVE.test(sentence.slice(0, at))) return false;
    // "It has many shops" → "There are many shops" is handled above (subject
    // "it"); a dummy object replaced by "there" is allowed as well.
    if (b.filter((word) => word === 'there').length > a.filter((word) => word === 'there').length) return false;
    return true;
  });
}

const TIME_WORD = '(?:day|week|weekend|month|year|morning|afternoon|evening|night|summer|winter|spring|autumn|term|time|(?:mon|tues|wednes|thurs|fri|satur|sun)day|january|february|march|april|may|june|july|august|september|october|november|december)s?';
const normalWords = (value) => String(value ?? '').toLowerCase().replace(/[’]/g, "'").replace(/\s+/g, ' ').trim();

/** Task 44 · 16: "this/next/last/every + day/week/month" never takes "on":
 * "moving in this Saturday" is correct and must not become "on Saturday".
 * Taking a wrong preposition out ("on last Saturday") is still allowed. */
export function addsPrepositionToTimePhrase(before, after, context = '') {
  const left = normalWords(before), right = normalWords(after), around = normalWords(context || before);
  const gains = (word) => (right.match(new RegExp(`\\b${word}\\b`, 'g')) ?? []).length > (left.match(new RegExp(`\\b${word}\\b`, 'g')) ?? []).length;
  if (!['on', 'in', 'at'].some(gains)) return false;
  // "depends of this week" → "on this week" swaps the verb's own preposition.
  if (/\b(?:of|for|from|to|with|about|by) (?:this|next|last|every)\b/.test(left)) return false;
  if (['on', 'in', 'at'].some((word) => new RegExp(`\\b${word} (?:this|next|last|every) ${TIME_WORD}\\b`).test(right)
    && !new RegExp(`\\b${word} (?:this|next|last|every) ${TIME_WORD}\\b`).test(left))) return true;
  // The edit can stop just before the phrase: "moving in" → "moving in on".
  const added = /^(.*) (on|in|at)$/.exec(right);
  if (added && left && !new RegExp(`\\b${added[2]}$`).test(left)
    && new RegExp(`\\b${left.replace(/[^\w' ]/g, '').trim()} (?:this|next|last|every) ${TIME_WORD}\\b`).test(around)
    && !/\b(?:of|for|from|to|with|about|by)$/.test(left)) return true;
  // The edit can arrive narrowed: "in this" → "in on this", "this" → "on".
  const lead = /\b(this|next|last|every)\b/.exec(left)?.[1];
  const phrase = lead && new RegExp(`\\b${lead} ${TIME_WORD}\\b`);
  if (!lead || !(phrase.test(left) || new RegExp(`${left.replace(/[^\w' ]/g, '').trim()} ${TIME_WORD}\\b`).test(around))) return false;
  if (['on', 'in', 'at'].some((word) => new RegExp(`\\b${word} ${lead}\\b`).test(right) && !new RegExp(`\\b${word} ${lead}\\b`).test(left))) return true;
  return !new RegExp(`\\b${lead}\\b`).test(right) && gains('on');
}

// Task 44 · 9: in British English a group of people takes a singular or a
// plural verb: "my family were far away" and "my family was" are both right.
const GROUP_OF_PEOPLE = '(?:family|team|staff|class|government|company|group|band|crew|audience|couple|committee|council|public|club|army|orchestra|choir|management|population|community|department|squad|jury|press|crowd|firm|school|bbc|police)';
const TO_SINGULAR = { were: 'was', are: 'is', have: 'has', do: 'does', "weren't": "wasn't", "aren't": "isn't", "haven't": "hasn't", "don't": "doesn't" };
export function changesGroupNounVerb(before, after, context = '') {
  const tokensOf = (value) => normalWords(value).match(/[a-z]+(?:'[a-z]+)?/g) ?? [];
  const from = tokensOf(before), to = tokensOf(after);
  const lost = from.filter((word) => !to.includes(word)), gained = to.filter((word) => !from.includes(word));
  const pair = Object.entries(TO_SINGULAR).find(([plural, singular]) =>
    (lost.includes(plural) && gained.includes(singular)) || (lost.includes(singular) && gained.includes(plural)));
  if (!pair) return false;
  const verb = lost.find((word) => pair.includes(word));
  const toPlural = verb === pair[1];
  const subject = new RegExp(`\\b${toPlural ? GROUP_OF_PEOPLE.replace('|police', '') : GROUP_OF_PEOPLE}(?: (?:always|also|often|never|usually|still|all|both|there|here))? ${verb}\\b`);
  return subject.test(normalWords(before))
    || precedingWordsInContext(before, context).some((lead) => subject.test(normalWords(`${lead} ${before}`)));
}

const CLOCK = "(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|noon|midnight|\\d{1,2})";
/** "by three o'clock" (not later than) and "love it here" are correct: another
 * preposition or pronoun says something else, not something more correct. */
function changesCorrectMeaning(before, after, context) {
  const left = normalWords(before), right = normalWords(after);
  const lost = left.split(' ').filter((word) => !right.split(' ').includes(word));
  const gained = right.split(' ').filter((word) => !left.split(' ').includes(word));
  if (lost.length !== 1 || gained.length !== 1) return false;
  const around = normalWords(context) || left;
  if (lost[0] === 'by' && /^(?:at|in|on|until)$/.test(gained[0])) {
    return new RegExp(`\\bby ${CLOCK}\\b`).test(left) || left === 'by' && new RegExp(`\\bby ${CLOCK}\\b`).test(around);
  }
  return lost[0] === 'it' && gained[0] === 'them' && (left === 'it' || /\b(?:love|like|enjoy) it$/.test(left))
    && /\bpeople\b.*\b(?:love|like|enjoy) it\b/.test(around) && (around.match(/\bit\b/g) ?? []).length === 1;
}

/**
 * Task 48a · eval 51285375418 (F26): "a small museum or cafe" is correct.
 * One article covers both nouns, so adding a second one ("or a cafe") is only
 * a choice. The edit can be narrow ("cafe" → "a cafe"), so the learner's own
 * sentence is read for the "a … or" before it.
 */
export function addsArticleAfterOr(before, after, context = '') {
  const plain = value => String(value ?? '').toLowerCase().replace(/[’]/g, "'");
  const left = plain(before), right = plain(after);
  for (const [, word] of plain(context || before).matchAll(/\ban?\s+(?:[a-z'-]+\s+){1,3}or\s+(?!an?\b|the\b)([a-z'-]+)/g)) {
    const added = new RegExp(`(?:\\bor|^)\\s*an?\\s+${word}\\b`);
    if (new RegExp(`(?:\\bor\\s+|^\\s*)${word}\\b`).test(left) && added.test(right) && !added.test(left)) return true;
  }
  return false;
}

/**
 * Task 48a · eval 51291617957 (F23): "I want to relax and talk with people" is
 * correct. One "to" covers both verbs, so a second one is only a choice.
 */
export function repeatsOptionalTo(before, after, context = '') {
  const plain = value => String(value ?? '').toLowerCase().replace(/[’]/g, "'").trim();
  const left = plain(before), right = plain(after);
  for (const sentence of plain(context || before).split(/[.!?\n]+/)) {
    for (const match of sentence.matchAll(/\b(and|or) (?!to\b)([a-z]+)\b/g)) {
      if (!/\bto [a-z]+\b/.test(sentence.slice(0, match.index))) continue;
      const [, link, verb] = match;
      if (new RegExp(`\\b${link} ${verb}\\b`).test(left) && new RegExp(`\\b${link} to ${verb}\\b`).test(right) && !new RegExp(`\\b${link} to ${verb}\\b`).test(left)) return true;
      if (new RegExp(`^${verb}\\b`).test(left) && new RegExp(`^to ${verb}\\b`).test(right)) return true;
      if (new RegExp(`\\b${link}$`).test(left) && new RegExp(`\\b${link} to$`).test(right)) return true;
    }
  }
  return false;
}

/** Task 48a · eval 51291617957 (F21): "nobody" and "no one" mean the same, so
 * swapping them (or everybody/everyone, …) corrects nothing. */
export function swapsEqualPronoun(before, after) {
  const plain = value => String(value ?? '').toLowerCase().replace(/[^a-z']+/g, ' ').trim();
  const same = value => plain(value).replace(/\bno one\b/g, 'nobody').replace(/\b(every|any|some)one\b/g, '$1body');
  return plain(before) !== plain(after) && same(before) === same(after);
}

/**
 * Task 48a · eval 51285375418 (F12): "recommend visit" → "recommend to visit"
 * swaps one mistake for another. After recommend and suggest, use -ing.
 */
export function addsToAfterRecommend(before, after, context = '') {
  const plain = value => String(value ?? '').toLowerCase().replace(/[’]/g, "'").trim();
  const left = plain(before), right = plain(after);
  const notAVerb = '(?!(?:to|me|you|him|her|us|them|my|your|his|our|their|the|an?|people|everyone|anyone)\\b)';
  const toVerb = new RegExp(`\\b(?:recommend|suggest)(?:s|ed|ing)?\\s+to\\s+${notAVerb}[a-z]+`);
  if (toVerb.test(right) && !toVerb.test(left)) return true;
  // Narrow edits: "recommend" → "recommend to", or "visit" → "to visit".
  for (const [, lead, verb] of plain(context).matchAll(new RegExp(`\\b((?:recommend|suggest)(?:s|ed|ing)?)\\s+${notAVerb}([a-z]+)`, 'g'))) {
    if (new RegExp(`\\b${lead}$`).test(left) && new RegExp(`\\b${lead} to$`).test(right)) return true;
    if (new RegExp(`^${verb}\\b`).test(left) && new RegExp(`^to ${verb}\\b`).test(right)) return true;
  }
  return false;
}

/** @param {string} before @param {string} after @param {string} [context] @param {number | null} [at] where `before` starts in the text, if known */
export function falseCorrectionReason(before, after, context = '', at = null) {
  const correctForm = correctFormReason(before, after, context, at);
  if (correctForm) return correctForm;
  if (changesCorrectEnglish(before, after, context)) return 'meaning_changed';
  if (addsArticleAfterOr(before, after, context)) return 'meaning_changed';
  if (addsToAfterRecommend(before, after, context)) return 'meaning_changed';
  if (repeatsOptionalTo(before, after, context)) return 'meaning_changed';
  if (swapsEqualPronoun(before, after)) return 'meaning_changed';
  if (changesCorrectMeaning(before, after, context)) return 'meaning_changed';
  if (addsPrepositionToTimePhrase(before, after, context)) return 'time_phrase_no_preposition';
  if (changesGroupNounVerb(before, after, context)) return 'group_noun_verb';
  if (removesStrandedPreposition(before, after, context)) return 'stranded_preposition';
  if (presentMovedToFuture(before, after, context)) return 'meaning_changed';
  if (dropsObjectPronoun(before, after, context)) return 'meaning_changed';
  if (rewordsPlanPhrase(before, after, context)) return 'meaning_changed';
  if (swapsPossessiveAndArticle(before, after)) return 'meaning_changed';
  if (swapsWordInFormFrame(before, after)) return 'meaning_changed';
  // Task 42 · eval 50163805653: two correct phrases the model rewrote.
  //   "So shall we go with the historic town" → "go to": "go with" is the
  //   decision phrase (choose), not movement.
  //   "Something optional is cooking dinner" → "is to cook": an -ing
  //   complement after be is correct English.
  //   Eval 50170237864 showed the edit can arrive narrowed ("cooking" →
  //   "to cook"), so the words just before it in the transcript are read too.
  //   "the most important thing" → "things": a superlative + singular noun is
  //   correct, whatever the verb before it.
  for (const lead of precedingWordsInContext(before, context)) {
    const lowerBefore = `${lead} ${String(before ?? '').toLowerCase().replace(/[’]/g, "'")}`.trim();
    const lowerAfter = `${lead} ${String(after ?? '').toLowerCase().replace(/[’]/g, "'")}`.trim();
    if (/\b(?:shall|should|let'?s|could|can) we go with\b|\blet'?s go with\b/.test(lowerBefore) && !/\bgo with\b/.test(lowerAfter)) return 'meaning_changed';
    const ingComplement = /\b(is|was) ([a-z]+ing)\b/.exec(lowerBefore);
    if (ingComplement && new RegExp(`\\b${ingComplement[1]} to ${ingComplement[2].replace(/ing$/, '')}`).test(lowerAfter)) return 'meaning_changed';
    if (superlativeNounMadePlural(lowerBefore, lowerAfter)) return 'meaning_changed';
    // Eval 50182805085 (F26): "We decided to go for the historic town" →
    // "go to": "go for" (= choose) is correct and means something else.
    if (/\b(?:go|goes|going|went|gone) for\b/.test(lowerBefore) && !/\b(?:go|goes|going|went|gone) for\b/.test(lowerAfter)
      && /\b(?:go|goes|going|went|gone) to\b/.test(lowerAfter)) return 'meaning_changed';
  }
  // Eval 50182805085 (F32): "one local tradition is …" → "a local tradition":
  // "one" before a noun phrase is correct English, never an error to fix.
  {
    const wordsOf = value => String(value ?? '').toLowerCase().match(/[a-z']+/g) ?? [];
    const a = wordsOf(before), b = wordsOf(after);
    if (a.includes('one') && !b.includes('one') && a.some((word, i) => word === 'one' && b.includes(a[i + 1] ?? '\u0000') && ['a', 'an'].some(art => b[b.indexOf(a[i + 1]) - 1] === art || b.includes(art)))) return 'meaning_changed';
    // Eval 50251384975 (F33): a salvaged edit can be narrowed to "First, one"
    // → "First, a", so the noun after "one" is not in it. Compare the words
    // removed and added instead: losing "one" while gaining "a"/"an" is the
    // same swap however narrow the edit is.
    const removed = [...a], added = [];
    for (const word of b) {
      const at = removed.indexOf(word);
      if (at >= 0) removed.splice(at, 1); else added.push(word);
    }
    if (removed.includes('one') && added.some(word => word === 'a' || word === 'an')) return 'meaning_changed';
  }
  // A correctly formed first conditional is complete protected text, not an
  // invitation to replace its present/simple or will clauses independently.
  // Source offsets let this catch a full-sentence rewrite and split edits alike.
  if (protectedTextChangeKind(before, after, context) === 'first_conditional') return 'meaning_changed';
  const left = String(before ?? '').toLowerCase().replace(/[’]/g, "'");
  const right = String(after ?? '').toLowerCase().replace(/[’]/g, "'");
  const surrounding = String(context || before).toLowerCase();
  // A/the often identifies a particular meal, event, or object. Keep that
  // information unless the source has a clear a/an sound mismatch, an idiomatic
  // bedtime phrase, or a fixed "in the morning" time expression.
  const articleContext = String(context ?? '');
  const articleNeedle = String(before ?? '').trim();
  if ((!articleContext.trim() || articleContext.toLowerCase().includes(articleNeedle.toLowerCase()))
      && contextDependentArticleChange(before, after, context)) return 'meaning_changed';
  // A modal is part of the meaning, not just verb grammar: changing "can use"
  // into "need to use" turns permission/ability into obligation. A short edit
  // such as `can` → `need to` is checked against its complete source sentence.
  if (modalForceChangedWithContext(left, right, context)) return 'meaning_changed';
  // Clause-opening relations carry meaning. A causal "as/because/since"
  // cannot silently become conditional, contrastive, coordinating, or result
  // language (and vice versa), even when the replacement sounds more fluent.
  // Check source offsets too: a model may propose only "as maybe" → "but maybe"
  // while the complete spoken sentence begins with a filler such as "Um,".
  if (relationForceChangedWithContext(left, right, context)) return 'meaning_changed';
  // Task 48b: no new meaning for a fragment, and "went to stay" is not "stayed".
  if (completesFragment(before, after, context) || losesWentTo(before, after, context)) return 'meaning_changed';
  // These complete constructions are already grammatical; deleting 'for'
  // changes when the rest happens rather than correcting grammar.
  const preparationPurpose = /\b(?:prepar(?:e|ing)|practis(?:e|ing)|practic(?:e|ing)|rest(?:ing)?|relax(?:ing)?|stud(?:y|ying)|train(?:ing)?) for (?:tomorrow|the next day|[a-z]+(?:day|night|morning|afternoon|evening)|(?:an?|the|my|your|our|their) [a-z]+)\b/;
  if (preparationPurpose.test(surrounding) && /\b(?:prepar(?:e|ing)|practis(?:e|ing)|practic(?:e|ing)|rest(?:ing)?|relax(?:ing)?|stud(?:y|ying)|train(?:ing)?) for\b/.test(left)
      && !/\b(?:prepar(?:e|ing)|practis(?:e|ing)|practic(?:e|ing)|rest(?:ing)?|relax(?:ing)?|stud(?:y|ying)|train(?:ing)?) for\b/.test(right)) return 'meaning_changed';
  // 'Partway' is a real word; 'partly' is not a spelling correction.
  if (/\bpartway\b/.test(left) && /\bpartly\b/.test(right) && !/\bpartway\b/.test(right)) return 'meaning_changed';
  // Exact times and deadlines differ; a model explanation cannot justify
  // changing a learner's agreed time into a deadline.
  const clockTime = /\b(?:at )?(?:\d{1,2}(?::|\.)\d{2}|\d{1,2}(?:\s*o'clock)?|\d{1,2}\s*(?:a\.?m\.?|p\.?m\.?)|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)(?:\s*o'clock)?\b/;
  if (/\b(?:finish(?:es)?|end(?:s)?|stop(?:s)?|close(?:s)?|arrive(?:s)?|leave(?:s)?) at\b/.test(left)
      && /\b(?:finish(?:es)?|end(?:s)?|stop(?:s)?|close(?:s)?|arrive(?:s)?|leave(?:s)?) by\b/.test(right) && clockTime.test(surrounding)) return 'meaning_changed';
  // Substituting a pronoun in an already coherent causal claim can change
  // its referent; it is not necessary to repair a spoken contraction.
  if (/\b(?:because|cause)\s+it\s+(?:does|is|has|can|will|would)\b/.test(left)
      && /\bbecause\s+they\s+(?:do|are|have|can|will|would)\b/.test(right)) return 'meaning_changed';
  // A correct present main clause after when can describe a routine. Adding
  // will silently turns it into one future event; that is not a grammar repair.
  if (!/\bwill\b/.test(left) && /\bwill\b/.test(right)
      && /\bwhen\b[^,.!?]{1,70},\s*(?:i|you|we|they|he|she|it)\s+(?!will\b)[a-z]+/i.test(surrounding)) return 'meaning_changed';
  // Spoken topic markers are valid fragments. Adding “as” invents a role, and
  // deleting a coordinating conjunction between two clauses creates a run-on.
  if (/^(?:a|an|the)\s+[a-z]+(?:\s+[a-z]+){0,3}$/i.test(left.trim())
      && right.trim().toLowerCase() === `as ${left.trim().toLowerCase()}`
      && /(?:^|[.!?]\s+)(?:er|erm|um|uh)?[,]?\s*(?:a|an|the)\s+[a-z]+(?:\s+[a-z]+){0,3},/i.test(surrounding)) return 'meaning_changed';
  if (/\b(?:and|but|or)\s+(?:i|you|we|they|he|she|it|people)\b/i.test(left)
      && !/\b(?:and|but|or)\b/i.test(right)
      && /\b(?:is|are|was|were|smells?|works?|happens?)\s+(?:and|but|or)\s+(?:i|you|we|they|he|she|it|people)\s+(?:can|could|will|would|is|are|was|were|have|has|[a-z]+s)\b/i.test(surrounding)) return 'meaning_changed';
  // Aspectual verbs (beginning, stopping, continuing or finishing an action)
  // convey event structure and may not be silently removed in a rewrite.
  const aspectFamilies = [
    /\b(?:start|starts|started|starting|begin|begins|began|begun|beginning)\b/,
    /\b(?:stop|stops|stopped|stopping|cease|ceases|ceased|ceasing|finish|finishes|finished|finishing|end|ends|ended|ending)\b/,
    /\b(?:continue|continues|continued|continuing)\b/,
  ];
  if (aspectFamilies.some(family => family.test(left) && !family.test(right))) return 'meaning_changed';
  // Both complements are already grammatical after start/begin/continue;
  // changing their form is an optional rewrite, even alongside a real fix.
  if (/\b(?:start|starts|started|begin|begins|began|continue|continues|continued)\s+\w+ing\b/.test(left)
      && /\b(?:start|starts|started|begin|begins|began|continue|continues|continued)\s+to\s+\w+\b/.test(right)) return 'meaning_changed';
  // Do not intensify an ungrammatical double comparative: "more better"
  // warrants "better", not "much better" (which asserts a larger degree).
  if ((/\bmore\s+(?:better|worse)\b/.test(left) && /\bmuch\s+(?:better|worse)\b/.test(right))
      || (/\bmore\s+(?:better|worse)\b/.test(surrounding) && /\bmore\b/.test(left) && /\bmuch\b/.test(right))) return 'meaning_changed';
  // F21 (13 Dec live essay): "the exercise is more funny when we share it"
  // means enjoyable, not amusing. Rewriting it as "funnier" swaps the meaning
  // (and "more funnier" is a double comparative), so while the draft contains
  // "more funny" no correction may produce "funnier" from it.
  if (/\bmore\s+funny\b/.test(surrounding) && /\bfunnier\b/.test(right)) return 'meaning_changed';
  // A capitalised name occurring away from a sentence boundary is learner
  // data, not a spelling mistake to replace with a different entity.
  const rawContext = String(context || before);
  const rawBefore = String(before ?? '');
  for (const match of rawContext.matchAll(/\b[A-Z][a-z]{2,}\b/g)) {
    const prefix = rawContext.slice(0, match.index).trimEnd();
    if (!prefix || /[.!?]$/.test(prefix)) continue;
    const suffix = rawContext.slice(match.index + match[0].length);
    if (!/^\s+(?:neighbou?rhood|district|street|city|town|village|park|river|mountain)\b/i.test(suffix) && !/\b(?:called|named)\s+$/.test(rawContext.slice(0, match.index))) continue;
    const name = match[0];
    if (new RegExp(`\\b${name}\\b`).test(rawBefore)
      && !new RegExp(`\\b${name}\\b`, 'i').test(String(after ?? ''))) return 'meaning_changed';
  }
  // Modality changes certainty rather than repairing a form.
  if (/\bhas\b/.test(left) && /\bmay\s+have\b/.test(right) && !/\bmay\s+have\b/.test(left)) return 'meaning_changed';
  // A bare action verb after was/were is a verb-form error, not evidence of a
  // profession. Adding an article changes the intended action into a role;
  // allow the real repair to the progressive ("was cooking/helping").
  const bareActionContext = /\b(?:was|were)\s+(?:cook|clean|drive|help|paint|teach|translate|work)\s+(?:for|with|at|in|on)\b/;
  const articleRole = /\b(?:was|were)\s+(?:a|an|the)\s+(?:cook|clean|drive|help|paint|teach|translate|work)\b/;
  const tinyArticleRole = /\b(?:a|an|the)\s+(?:cook|clean|drive|help|paint|teach|translate|work)\b/;
  const actionSpan = /\b(?:cook|clean|drive|help|paint|teach|translate|work)\b/;
  if ((bareActionContext.test(left) && articleRole.test(right))
      || (bareActionContext.test(surrounding) && tinyArticleRole.test(right) && actionSpan.test(left))) return 'meaning_changed';
  const functionWords = new Set('a an the i me my we our you your he she it they their this that these those is am are was were be been being have has had do does did will would can could should must may might to of in on at for from with and or but if when than as by not no into up who which where'.split(' '));
  for (const { removed, added } of hunks(tokenize(left), tokenize(right))) {
    // These replacements alter a valid content lemma, not a listed collocation,
    // spelling, agreement, or inflection. Other cases remain with the existing
    // validators: we cannot infer grammatical fit from category labels alone.
    if (removed.includes('job') && /\b(?:a|an|the|my|your|our|their|his|her|shared|new|old|current)\s+(?:[a-z]+\s+){0,2}job\b|\bjob\s+(?:is|was|has|seems)\b/.test(surrounding)
      && !added.some(word => word === 'job' || word === 'jobs') && added.some(word => !functionWords.has(word))
      || removed.includes('day') && added.join(' ').includes('last minute')
      || removed.includes('late') && added.includes('delayed')) return 'content_lemma_changed';
    if (removed.includes('areas') && added.includes('area')
      && (/\bone of the\b[^.!?]*\bareas\b/.test(surrounding)
        || /\bareas\s+(?:are|were|have)\b/.test(surrounding))) return 'plural_to_singular';
  }
  // Hotfix 41c: a replacement may never drop the clause's subject
  // ("I lived there since three years" → "have lived there for three years").
  if (droppedSubject(before, after)) return 'subject_dropped';
  return null;
}

/** Correct English and dialect choices belong in task tips, not Better. This
 * is separate from the meaning guard: e.g. practise is the same lemma. */
export function taskTipOnlyReason(before, after, context = '') {
  // Protect the grammatical age wording by the source offsets it occupies.
  // This catches a model's split insertion/deletion edits, not only a rewrite
  // that includes the complete phrase in `before`.
  if (protectedTextChangeKind(before, after, context) === 'age_tip') return 'task_tip_only';
  const left = String(before ?? '').toLowerCase().replace(/[’]/g, "'");
  const right = String(after ?? '').toLowerCase().replace(/[’]/g, "'");
  const surroundings = String(context || before).toLowerCase();
  // Both article choices are grammatical for seasons in standard English.
  if (/\bin (?:spring|summer|autumn|fall|winter)\b/.test(surroundings)
      && /\b(spring|summer|autumn|fall|winter)\b/.test(left)
      && /\bthe (?:spring|summer|autumn|fall|winter)\b/.test(right) && !/\bthe (?:spring|summer|autumn|fall|winter)\b/.test(left)) return 'task_tip_only';
  // A bare duration is grammatical; adding "for" is optional, not a fix.
  if (/\b(?:practice|practise|work|study|exercise|train|sleep|wait)\s+(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:minutes?|hours?|days?|weeks?)\b/.test(left)
      && /\bfor\s+(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:minutes?|hours?|days?|weeks?)\b/.test(right)) return 'task_tip_only';
  if (/\bbook (?:a |the )?table before\b/.test(surroundings) && /\bbefore\b/.test(left) && /\b(?:in advance|beforehand)\b/.test(right)) return 'task_tip_only';
  if (/\bprevent anyone getting injured\b/.test(left) && /\bprevent anyone from getting injured\b/.test(right)) return 'task_tip_only';
  if (/\bon a weekend\b/.test(left) && /\bon weekends\b/.test(right)) return 'task_tip_only';
  if (/\b(?:on|during|throughout) the day\b/.test(left) && /\b(?:on|during|throughout) that day\b/.test(right)) return 'task_tip_only';
  if (/\bdon't like the stress\b/.test(left) && /\bdon't like stress\b/.test(right)) return 'task_tip_only';
  // E7: acceptable informal flat comparative adverbs ("settle quicker") are not errors.
  if (/\b(quicker|slower|cheaper|easier|simpler|nicer|softer|louder|quieter)\b/.test(left)
    && /\b(more\s+quickly|more\s+slowly|more\s+cheaply|more\s+easily|more\s+simply|more\s+nicely|more\s+softly|more\s+loudly|more\s+quietly|quickly|slowly|cheaply|easily|simply|nicely|softly|loudly|quietly)\b/.test(right)
    && !/\b(quicker|slower|cheaper|easier|simpler|nicer|softer|louder|quieter)\b/.test(right)) return 'task_tip_only';
  if (/\bon the weekend\b/.test(surroundings) && /\bon\b/.test(left) && /\bat\b/.test(right) && !/\bon\b/.test(right)) return 'task_tip_only';
  if (/\blike\b/.test(left) && /\bsuch as\b/.test(right) && !/\blike\b/.test(right)) return 'task_tip_only';
  if (/\btake a rest\b/.test(left) && /\brest\b/.test(right) && !/\btake a rest\b/.test(right)) return 'task_tip_only';
  if (/\bi already paid\b/.test(left) && /\b(?:i've|i have) already paid\b/.test(right)
    || /\bi meet\b/.test(left) && /\b(?:i'm|i am) meeting\b/.test(right)
    || /\bi (?:take a rest|stay home)\b/.test(left) && /\b(?:i'll|i will) (?:take a rest|stay home)\b/.test(right)
    || /\bon the weekend\b/.test(left) && /\bat the weekend\b/.test(right)
    || /\bbook (?:a |the )?table before\b/.test(left) && /\bin advance\b/.test(right)) return 'task_tip_only';
  const pairs = [['movie','film'], ['movies','films'], ['apartment','flat'], ['apartments','flats'], ['neighborhood','neighbourhood'], ['neighborhoods','neighbourhoods'], ['practice','practise'], ['practices','practises'], ['practicing','practising'], ['neighbor','neighbour'], ['neighbors','neighbours'], ['color','colour'], ['colors','colours'], ['colorful','colourful'], ['center','centre'], ['centers','centres'], ['theater','theatre'], ['favorite','favourite'], ['vacation','holiday'], ['vacations','holidays'], ['elevator','lift'], ['sidewalk','pavement'], ['subway','underground'], ['regional','local'], ['habit','custom'], ['gotten','got']];
  for (const [from, to] of pairs) if (new RegExp(`\\b${from}\\b`).test(left) && new RegExp(`\\b${to}\\b`).test(right) && !new RegExp(`\\b${from}\\b`).test(right)) return 'task_tip_only';
  // "at 20 years old" is correct English; "at the age of 20" or "when she was
  // 20" are only more natural alternatives, so they belong in tips, never in
  // Better (task 34c · F9 regression: the live run rewrote it as fix 1). The
  // model splits the rewrite into differently sized spans, so every form is
  // caught through the transcript context: the whole phrase, the "… at"
  // deletion, "at 20" → "when she was 20", and the insertion before
  // "years old".
  const agePhrase = /\bat\s+(?:\d+|[a-z]+(?:-[a-z]+)?)\s+years?\s+old\b/;
  if (agePhrase.test(left) && !agePhrase.test(right)) return 'task_tip_only';
  if (agePhrase.test(surroundings)) {
    if (/\bat\s*$/.test(left.trim()) && !/\bat\b/.test(right)) return 'task_tip_only';
    if (/\bat\s+(?:\d+|[a-z]+(?:-[a-z]+)?)\b/.test(left) && !/\bat\b/.test(right)) return 'task_tip_only';
    if (/years?\s+old\b/.test(left) && !/\bat\b/.test(left)
        && /\bwhen\b[^.!?]*\bwas\b/.test(right)) return 'task_tip_only';
  }
  return null;
}

/** Before partial alignment, undo an optional dialect/word choice so that an
 * adjacent genuine error can still be checked independently. */
export function withoutOptionalWordChoices(before, after) {
  let text = String(after ?? '');
  if (/\bprevent anyone getting injured\b/i.test(String(before ?? ''))) text = text.replace(/\bprevent anyone from getting injured\b/gi, 'prevent anyone getting injured');
  if (/\bon a weekend\b/i.test(String(before ?? ''))) text = text.replace(/\bon weekends\b/gi, 'on a weekend');
  if (/\bdon't like the stress\b/i.test(String(before ?? ''))) text = text.replace(/\bdon't like stress\b/gi, "don't like the stress");
  if (/\bon the weekend\b/i.test(String(before ?? ''))) text = text.replace(/\bat the weekend\b/gi, 'on the weekend');
  if (/\blike\b/i.test(String(before ?? '')) && /\bsuch as\b/i.test(text)) text = text.replace(/\bsuch as\b/gi, 'like');
  for (const [from, to] of [['practice','practise'], ['practices','practises'], ['practicing','practising'], ['neighborhood','neighbourhood'], ['movie','film'], ['apartment','flat'], ['apartments','flats'], ['regional','local'], ['habit','custom'], ['gotten','got']]) {
    if (new RegExp(`\\b${from}\\b`, 'i').test(String(before ?? '')) && !new RegExp(`\\b${from}\\b`, 'i').test(text)) {
      text = text.replace(new RegExp(`\\b${to}\\b`, 'gi'), from);
    }
  }
  return text;
}

/* ------------------------------------------------------------------------ */
/* Task 34c · A3 — a week structure used correctly must never be "fixed"    */
/* ------------------------------------------------------------------------ */

const PAST_PARTICIPLES = new Set([
  'built', 'held', 'made', 'known', 'seen', 'given', 'taken', 'written', 'found', 'called', 'shown', 'showed',
  'kept', 'told', 'done', 'eaten', 'drunk', 'spoken', 'broken', 'chosen', 'brought', 'bought',
  'caught', 'taught', 'thought', 'sent', 'spent', 'lost', 'met', 'paid', 'read', 'sold', 'won',
  'begun', 'grown', 'driven', 'ridden', 'risen', 'fallen', 'forgotten', 'hidden', 'beaten', 'worn',
  'torn', 'stolen', 'frozen', 'drawn', 'blown', 'thrown', 'flown', 'swum', 'sung', 'rung', 'run',
]);

// Do not treat over-regularised forms of listed irregular verbs as valid
// participles ("was builded" is still a learner error, not a passive to
// preserve). Keep listed regular alternatives such as "learned" and the
// teacher-accepted "showed" intact.
const INVALID_REGULARISED_PARTICIPLES = new Set(IRREGULAR_PAST_PARTICIPLES
  .map(({ base, participle }) => ({ form: regularPastForm(base), accepted: participle.split(' / ') }))
  .filter(({ form, accepted }) => form && !accepted.includes(form) && !PAST_PARTICIPLES.has(form))
  .map(({ form }) => form));

const SHORT_ADJECTIVES = new Set([
  'cheap', 'quiet', 'nice', 'big', 'small', 'easy', 'pretty', 'happy', 'busy', 'cold', 'warm',
  'loud', 'fast', 'slow', 'young', 'old', 'new', 'clean', 'dirty', 'safe', 'strong', 'weak',
  'long', 'short', 'high', 'low', 'hot', 'cool', 'rich', 'poor', 'hard', 'soft', 'bright', 'dark', 'wide',
]);
const DOUBLE_FINAL_ADJECTIVES = new Set(['big', 'hot']);
function shortDegreeForm(adjective, suffix) {
  if (adjective.endsWith('y')) return `${adjective.slice(0, -1)}i${suffix}`;
  if (adjective.endsWith('e')) return `${adjective}${suffix === 'er' ? 'r' : 'st'}`;
  if (DOUBLE_FINAL_ADJECTIVES.has(adjective)) return `${adjective}${adjective.at(-1)}${suffix}`;
  return `${adjective}${suffix}`;
}
const isShortAdjectiveDegreeForm = (word) => [...SHORT_ADJECTIVES].some((adjective) =>
  word === shortDegreeForm(adjective, 'er') || word === shortDegreeForm(adjective, 'est'));
const SHORT_SUPERLATIVES = new Set([...SHORT_ADJECTIVES].map((adjective) => shortDegreeForm(adjective, 'est')));

// Forms where the participle looks exactly like the base verb ("is run",
// "is set"). They are only treated as a passive when a "by" phrase follows,
// so "My goal is run a race" is still corrected to "is to run".
const AMBIGUOUS_PARTICIPLES = new Set([
  'run', 'set', 'put', 'cut', 'hit', 'let', 'read', 'shut', 'spread', 'cost', 'hurt', 'bet',
  'split', 'quit', 'burst', 'cast', 'rid', 'fit', 'shed', 'upset',
]);

// A regular participle ("lived", "cooked", "studied"). Base verbs ending in
// -eed ("need", "feed") are not participles, and "need" alone used to slip in.
const isParticiple = (word) => PAST_PARTICIPLES.has(word)
  || (/^[a-z]{3,}ed$/.test(word) && !/eed$/.test(word) && !INVALID_REGULARISED_PARTICIPLES.has(word));

// "better/worse" and friends are the very -er forms week4 corrects, so a bare
// one before a noun does not prove the learner's structure survived. Two-way
// comparison words around it do: "the better of the two" still protects.
const IRREGULAR_COMPARATIVES = new Set(['better', 'worse', 'greater', 'lesser', 'further', 'elder']);
const TWO_WAY_COMPARATIVE = /\b(?:of the|of a|between|than|either|both)\b/;

/**
 * The week's own target structures, when the learner already has them right.
 *
 * The live retest kept "It was built in 1500" and "is held in August"
 * unchanged, and that is the requirement: a correct passive, comparative,
 * superlative, used-to/would habit or present perfect is not an error. This
 * guard refuses a proposal that removes or rewrites one, while still allowing
 * a genuinely broken form ("was build", "is hold", "more cheap", "get used to
 * live") to be corrected — those never match a correct pattern below.
 *
 * @returns {string|null} a drop reason, or null when the proposal may proceed.
 */
export function correctWeekStructureReason(before, after, contextText = '') {
  const left = String(before ?? '').toLowerCase().replace(/[’]/g, "'");
  const right = String(after ?? '').toLowerCase().replace(/[’]/g, "'");
  if (!left.trim() || !right.trim()) return null;
  const fullText = String(contextText || before).toLowerCase().replace(/[’]/g, "'");
  const leftAt = fullText.indexOf(left);
  const leftIsUnique = leftAt >= 0 && fullText.indexOf(left, leftAt + left.length) < 0;
  const patterns = [];

  // Passive: be + past participle ("was built", "is held", "has been made").
  for (const match of left.matchAll(/\b(is|are|was|were|be|been|being)\s+([a-z]+)\b/g)) {
    if (!isParticiple(match[2])) continue;
    if (AMBIGUOUS_PARTICIPLES.has(match[2])) {
      // "it is run by volunteers" is a passive; "my goal is run a race" is not.
      const after = left.slice((match.index ?? 0) + match[0].length);
      if (!/^\s+by\b/.test(after)) continue;
    }
    patterns.push(match[0]);
  }
  // Comparatives and superlatives that are already well formed.
  for (const match of left.matchAll(/\b([a-z]{3,})(er|est)\s+(?:than|in|of|for|city|town|place|area|one)\b/g)) {
    // `most/least + -er/-est` is the malformed double form we need to repair,
    // not a correctly used comparative/superlative to preserve.
    if (/\b(?:most|least)\s+$/.test(left.slice(0, match.index ?? 0))) continue;
    if (IRREGULAR_COMPARATIVES.has(`${match[1]}${match[2]}`.toLowerCase())) {
      // "the better city" alone is not the structure; let it reach the
      // the-better→the-best repair. "the better of the two" still protects.
      const around = left.slice(Math.max(0, (match.index ?? 0) - 24), (match.index ?? 0) + match[0].length + 20);
      if (!TWO_WAY_COMPARATIVE.test(around)) continue;
    }
    patterns.push(match[0]);
  }
  // Include -e/-y and irregularly doubled forms when a short superlative is
  // followed by its noun ("one of the nicest places", "the widest spaces").
  // This still excludes the learner error "most nicest" above it.
  for (const match of left.matchAll(/(?=\b([a-z]+)\s+([a-z]+)\b)/g)) {
    if (!SHORT_SUPERLATIVES.has(match[1])) continue;
    const prefix = left.slice(0, match.index ?? 0);
    if (/\b(?:the|one of the)\s+$/.test(prefix) && !/\b(?:most|least)\s+$/.test(prefix)) {
      patterns.push(`${match[1]} ${match[2]}`);
    }
  }
  for (const match of left.matchAll(/\b(?:one of )?the\s+(most|least)\s+([a-z]+)\b/g)) {
    if (!SHORT_ADJECTIVES.has(match[2]) && !isShortAdjectiveDegreeForm(match[2])) patterns.push(match[0]);
  }
  // Past habits: "used to live", "we would eat" — but never "get used to live"
  // or "I used to it", which are the very errors this week teaches.
  const NOT_A_BASE_VERB = /^(?:it|them|him|her|me|us|you|the|a|an|this|that|these|those|my|your|his|our|their|one|two|so|too|not|no|very|more|much|all|and|but|or|for|with|in|on|at|to|of|from|about)$/;
  const looksLikeBaseVerb = (word) => Boolean(word) && word.length > 1
    && !/(?:ing|ed)$/.test(word) && !NOT_A_BASE_VERB.test(word);
  for (const match of left.matchAll(/\b([a-z]+)\s+used\s+to\s+([a-z]+)\b/g)) {
    if (!/^(?:get|gets|got|getting|be|is|am|are|was|were)$/.test(match[1]) && looksLikeBaseVerb(match[2])) patterns.push(match[0]);
  }
  for (const match of left.matchAll(/\bwould\s+([a-z]+)\b/g)) {
    if (!looksLikeBaseVerb(match[1]) || fixesPastResult(before, after, contextText)) continue;
    // "if I would have known" and "wish I would have" are the errors the
    // conditional weeks teach, not a past habit. When would directly follows
    // if or wish plus a subject, the habit protection must not block the fix;
    // "…earlier, because I would travel…" still protects its real habit.
    const origin = leftAt >= 0 ? fullText : left;
    const start = (leftAt >= 0 ? leftAt : 0) + (match.index ?? 0);
    if (/\b(?:if|if only|wish)(?:\s+[a-z']+){1,2}\s+$/i.test(origin.slice(Math.max(0, start - 30), start))) continue;
    patterns.push(match[0]);
  }
  // Present perfect: have/has/had + past participle, including the contracted
  // "I've lived" and "she's lived".
  const FINISHED_TIME_MARKER = /\b(?:yesterday|ago|last\s+(?:night|week|month|year|summer|winter|spring|autumn|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|in\s+(?:19|20)\d{2}|on\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday))\b/i;
  for (const match of left.matchAll(/\b(have|has|had)\s+([a-z]+)\b/g)) {
    if (!isParticiple(match[2])) continue;
    // "If I would have known" is the third-conditional error the conditional
    // weeks teach, not a present perfect to protect: would + have straight
    // after if or wish is exactly what the fix removes.
    const perfectOrigin = leftAt >= 0 ? fullText : left;
    const perfectAt = (leftAt >= 0 ? leftAt : 0) + (match.index ?? 0);
    if (/\b(?:if|if only|wish)(?:\s+[a-z']+){1,2}\s+would\s+$/i.test(perfectOrigin.slice(Math.max(0, perfectAt - 40), perfectAt))) continue;
    // A present perfect used with a finished-time marker ("in 2023", "last year",
    // "yesterday") is wrong, not a structure to protect (D1/W1-F1).
    if (FINISHED_TIME_MARKER.test(withoutNounTimes(left))) continue;
    patterns.push(`${match[1]} ${match[2]}`);
  }
  for (const match of left.matchAll(/\b([a-z]+)'(ve|s)\s+([a-z]+)\b/g)) {
    if (isParticiple(match[3])) {
      if (FINISHED_TIME_MARKER.test(withoutNounTimes(left))) continue;
      patterns.push(`${match[1]}'${match[2]} ${match[3]}`);
    }
  }

  // A structure "survives" only as whole words: "the most interesting" is gone
  // when the text now says "the most interestingest".
  const survives = (pattern) => {
    const escaped = pattern.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`(^|[^a-z])${escaped}([^a-z]|$)`, 'i').test(right)) return true;
    const perfect = pattern.trim().match(/^(have|has|had) ([a-z]+)$/);
    if (!perfect || !leftIsUnique) return false;
    const [, auxiliary, participle] = perfect;
    const movedAdverb = right.match(new RegExp(`(^|[^a-z])${auxiliary}\\s+(never|ever|already|just|still|always|often|rarely|recently|previously)\\s+${participle}([^a-z]|$)`, 'i'));
    if (!movedAdverb) return false;
    const sentenceStart = Math.max(fullText.lastIndexOf('.', leftAt - 1), fullText.lastIndexOf('!', leftAt - 1),
      fullText.lastIndexOf('?', leftAt - 1), fullText.lastIndexOf('\n', leftAt - 1)) + 1;
    const sourceTail = fullText.slice(leftAt + left.length);
    const endOffset = sourceTail.search(/[.!?\n]/);
    const sentenceEnd = endOffset < 0 ? fullText.length : leftAt + left.length + endOffset;
    const sourceSentence = fullText.slice(sentenceStart, sentenceEnd);
    const adverb = movedAdverb[2];
    return new RegExp(`\\b${adverb}\\b[^.!?\\n]{0,60}\\b${auxiliary}\\s+${participle}\\b`, 'i').test(sourceSentence);
  };
  // A different error inside the same span may still be corrected, as long as
  // the correct structure survives: only a removed structure is a false fix.
  const removed = patterns.filter((pattern) => pattern.trim() && !survives(pattern));
  if (!removed.length) return null;
  return 'week_structure_correct';
}
