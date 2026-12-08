/**
 * Writing feedback quality gate (Task 13).
 *
 * The model proposes corrections and B2 upgrades; this module decides what the
 * learner actually sees. Every rule here is deterministic, so the same text and
 * the same model output always give the same feedback, and every rule can be
 * tested offline (tests/unit/writing-feedback-quality.test.mjs).
 *
 * Rules for a main point ("Your words → Better"):
 *  - the correction fixes a real error in the learner's own text;
 *  - it is the smallest change (at most 4 changed words, at most 2 separate changes);
 *  - it keeps the learner's meaning (no new content words added);
 *  - it names a specific rule in B1 words, and names the Spanish word when the
 *    mistake comes from Spanish (e.g. "un camping" = a campsite, never "camp");
 *  - it uses British English.
 * A correction that fails any rule is discarded, not shown.
 *
 * Priority of main points: (1) mistakes that change meaning, including false
 * friends; (2) the week's target grammar; (3) sentence structure; (4) other
 * vocabulary and collocations; (5) spelling and capitals in one short note.
 */
import { toBritishEnglish } from './british-english.mjs';
import { C1_BLOCKED_WORDS } from './c1-blocked-words.mjs';

/** Same limit as level-guard's MAX_B1B2_SENTENCE_WORDS (kept here so client code stays light). */
const MAX_B1B2_SENTENCE_WORDS = 20;
import { hasSpecificB1Rule, isGrammarFunctionWord } from './ai-review-card-filter.mjs';
import { ingForm, participleFor, pastForms, regularPastForm } from '../curriculum/past-participles.mjs';

export const MAX_MAIN_POINTS = 3;
export const MAX_CHANGED_WORDS = 4;
export const MAX_HUNKS = 2;
export const CAPITALS_NOTE = 'Remember capital letters for I, names and the start of sentences.';

/** Spanish false friends the model must not "fix" in the wrong way. */
export const FALSE_FRIENDS = [
  {
    id: 'camping',
    learner: /\bcamping\b/i,
    fixMust: /\bcampsite\b/i,
    forbidden: [/\bcamp\b(?!\s*site)/i],
    note: 'Careful: Spanish un camping = a campsite.',
  },
  {
    id: 'neighbour-neighbourhood',
    learner: /\bneighbou?r\b/i,
    fixMust: /\bneighbou?rhood\b/i,
    forbidden: [],
    // A neighbour really can be a person. Only apply this rule when the
    // correction actually changes the word to the area, never just because the
    // learner used the perfectly valid word "neighbour" elsewhere.
    onlyWhenFixed: true,
    note: 'A neighbour is a person (vecino); the area is your neighbourhood (barrio).',
  },
];

/** Proper nouns whose lower-case form is a capital-letter error. */
const PROPER_NOUNS = [
  'Pamplona', 'Barcelona', 'Madrid', 'Spain', 'Spanish', 'English', 'England',
  'London', 'Britain', 'British', 'Seville', 'Valencia', 'Bilbao', 'Sevilla',
  'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday',
  'January', 'February', 'March', 'April', 'June', 'July', 'August', 'September',
  'October', 'November', 'December', 'San Fermin',
];

/** Target grammar keyword → error categories it can fall under. */
const TARGET_KEYWORDS = [
  [/\bpassive|is held|was built|was made/i, ['tense', 'word_order', 'other'], 'passive'],
  [/\brelative|which|where|who\b/i, ['word_order', 'connector'], 'relative'],
  [/\bcompar|superlative|than\b/i, [], 'comparative'],
  [/\blinker|connector|however|although|set off|all in all|to begin with|because/i, ['connector'], 'linker'],
  [/\bmodal|must|should|have to|can\b/i, ['modal_verb'], 'modal'],
  [/\barticle|\ba\/an\b|\bthe\b/i, ['article'], 'article'],
  [/\btense|past|present|perfect|continuous|going to|used to|conditional/i, ['tense'], 'tense'],
  [/\bpreposition/i, ['preposition'], 'preposition'],
  [/\bcountable/i, ['countable_uncountable'], 'countable'],
  [/\bsubject|agreement/i, ['subject_verb'], 'agreement'],
  [/\bcollocation|vocabulary/i, ['collocation', 'word_choice'], 'vocabulary'],
];

const GRAMMAR_CATEGORIES = new Set([
  'tense', 'modal_verb', 'article', 'preposition', 'word_order', 'connector',
  'subject_verb', 'countable_uncountable', 'other',
]);
const VOCAB_CATEGORIES = new Set(['collocation', 'word_choice']);
const NOTE_CATEGORIES = new Set(['spelling', 'punctuation']);

function collapse(text) {
  return String(text ?? '').replace(/\s+/g, ' ').trim();
}

/** Keep only an actionable next step which names what to change. */
export function specificWritingNextStep(value, { prompt = '' } = {}) {
  const tip = collapse(value);
  if (!tip || wordsOf(tip).length > MAX_B1B2_SENTENCE_WORDS) return false;
  // Greetings and sign-offs belong to messages, not a story, article or review.
  const emailTask = /\b(?:e-?mail|letter|write\s+(?:a\s+)?message\s+to|reply\s+to)\b/i.test(prompt);
  if (!emailTask && /\b(?:greeting|salutation|sign[ -]?off|sign\s+off|dear\s+\w+|closing\s+(?:line|question)|recipient)\b/i.test(tip)) return false;
  const action = /\b(?:add|change|replace|remove|delete|write|use|put|move|join|split|start|give|tell|explain|include|describe|mention|say|correct)\b/i.test(tip);
  if (!action) return false;
  // A named word or phrase, an explicit replacement, a particular linker, or
  // a concrete question to answer identifies the work. "Check the wording in
  // the last sentence" and "Add more detail" do not.
  const quotes = [...tip.matchAll(/(?:"([^"]{1,80})"|“([^”]{1,80})”|‘([^’]{1,80})’|(?:^|\s)'([^']{1,80})')/gu)]
    .map((match) => (match[1] ?? match[2] ?? match[3] ?? match[4]).trim());
  const vague = /^(?:(?:the|your|a|an|this|that|first|last|next|final|more|some)\s+)*(?:wording|grammar|spelling|language|vocabulary|style|tone|structure|sentences?|paragraphs?|words?|phrases?|ideas?|details?|examples?|linkers?|something)(?:\s+(?:in|of|for)\b.*)?$/i;
  const quoted = quotes.some((phrase) => !vague.test(phrase));
  const swap = tip.match(/\b(?:change|replace)\s+(.+?)\s+(?:to|with|for|into)\s+([^.!?]+)/i);
  const replacement = Boolean(swap && !vague.test(swap[1].trim()) && !vague.test(swap[2].trim())
    && !/^(?:make|improve|check|fix|be)\b/i.test(swap[2].trim()));
  const linker = /\b(?:use|add|write|put)\s+(?:(?:the\s+)?(?:word|phrase|linker)\s+)?(?:because|although|however|which|where|who|since then|eventually|to begin with|all in all|for example)\b/i.test(tip);
  const concreteDetail = /\b(?:add|say|describe|explain|include|mention|tell)\s+(?:what|when|where|why|how|who|which)\b/i.test(tip);
  const exactSentence = /\b(?:add|write|include)\s+(?:one|a)\s+(?:short\s+)?sentence\s+(?:saying|explaining|about)\s+(?:what|when|where|why|how|who|which)\b/i.test(tip);
  return quoted || replacement || linker || concreteDetail || exactSentence;
}

/** Remove vague or inappropriate advice from a mixed praise/feedback text. */
export function filterWritingAdvice(value, { prompt = '' } = {}) {
  const text = collapse(value);
  if (!text) return '';
  const sentences = text.match(/[^.!?]+[.!?]?/g) ?? [];
  return sentences.map((sentence) => sentence.trim()).filter((sentence) => {
    const advice = /\b(?:next step|you (?:should|could|need to)|try to|remember to)\b/i.test(sentence)
      || /^(?:please\s+)?(?:add|change|replace|remove|delete|write|use|put|move|join|split|start|give|tell|explain|include|describe|mention|say|correct|check|watch|improve|review)\b/i.test(sentence);
    return !advice || specificWritingNextStep(sentence, { prompt });
  }).join(' ');
}

const PARAGRAPH_MATCH_STOP_WORDS = new Set([
  'add', 'say', 'write', 'include', 'mention', 'sentence', 'paragraph', 'point', 'idea',
  'with', 'your', 'this', 'that', 'from', 'into', 'before', 'after', 'thing', 'one',
]);

function adviceWithParagraph(advice, paragraphPlan = []) {
  const text = collapse(advice);
  const plan = Array.isArray(paragraphPlan) ? paragraphPlan.slice(0, 4) : [];
  if (!text || plan.length !== 4) return text;

  const named = /\b(?:P\s*|Paragraph\s*)([1-4])\b/i.exec(text);
  if (named) {
    const withoutLabel = text
      .replace(named[0], '')
      .replace(/^\s*[:.\-–—]\s*/, '')
      .trim();
    return `P${named[1]}: ${withoutLabel}`.slice(0, 260);
  }

  const tokens = (value) => (String(value).toLowerCase().match(/[\p{L}\p{N}]+/gu) || [])
    .map(stemOf)
    .filter((word) => word.length > 2 && !PARAGRAPH_MATCH_STOP_WORDS.has(word));
  const adviceTokens = tokens(text);
  const scored = plan.map((entry, index) => {
    const source = entry && typeof entry === 'object'
      ? `${entry.whatToSay ?? ''} ${(Array.isArray(entry.language) ? entry.language : []).join(' ')}`
      : String(entry ?? '');
    const planTokens = new Set(tokens(source));
    const score = adviceTokens.reduce((sum, token) => sum + (planTokens.has(token) ? 1 : 0), 0);
    return { paragraph: index + 1, score };
  });
  scored.sort((a, b) => b.score - a.score || a.paragraph - b.paragraph);
  let paragraph = scored[0]?.score > 0 ? scored[0].paragraph : null;
  if (!paragraph && /\b(?:final|last|close|closing|end|recommend|who would enjoy)\b/i.test(text)) paragraph = 4;
  if (!paragraph && /\b(?:first|opening|greeting|introduce|begin)\b/i.test(text)) paragraph = 1;
  // The model is explicitly required to name P1–P4. This final fallback keeps
  // the learner-facing point in the promised shape if a provider omits it.
  if (!paragraph) paragraph = 1;
  return `P${paragraph}: ${text}`.slice(0, 260);
}

/**
 * Reserve one of the three main points for a real Content or Organisation
 * problem. The area score is the evidence that there is a problem; the advice
 * must also name a concrete change, so generic model comments never become a
 * learner-facing point.
 */
export function writingDevelopmentPoint(areas, {
  prompt = '',
  targetLevel = 'B1',
  paragraphPlan = /** @type {any[]} */ ([]),
} = {}) {
  const source = areas && typeof areas === 'object' ? areas : {};
  const candidates = ['content', 'organisation'].map((area) => {
    const item = source[area] && typeof source[area] === 'object' ? source[area] : {};
    const score = Number(item.score);
    const advice = collapse(item.improvement);
    return { area, score, advice };
  }).filter((item) => Number.isFinite(item.score) && item.score <= 3
    && specificWritingNextStep(item.advice, { prompt }));
  if (!candidates.length) return null;

  // Deal with the weakest area first. Content wins a tie because an omitted
  // task point cannot be repaired by smoother linking alone.
  candidates.sort((a, b) => a.score - b.score || (a.area === 'content' ? -1 : 1));
  const chosen = candidates[0];
  const advice = adviceWithParagraph(chosen.advice, paragraphPlan);
  const isB2 = targetLevel === 'B2';
  if (chosen.area === 'content') {
    return {
      area: 'content',
      label: isB2 ? 'Task completion and development' : 'Task completion',
      advice,
      reason: isB2
        ? 'Develop every required point for the reader and purpose.'
        : 'Answer every part of the task.',
    };
  }
  return {
    area: 'organisation',
    label: isB2 ? 'Cohesion' : 'Paragraphs and basic linkers',
    advice,
    reason: isB2
      ? 'Connect ideas clearly across sentences and paragraphs.'
      : 'Help the reader follow your ideas.',
  };
}

function wordsOf(text) {
  return collapse(text).split(' ').filter(Boolean);
}

function lenientKey(token) {
  return token.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

/**
 * Word diff over whitespace tokens. `strict` compares exact tokens (case and
 * punctuation matter), so "family," → "family." and "we" → "We" both show up.
 */
export function diffWords(before, after, { strict = true } = {}) {
  const a = wordsOf(before);
  const b = wordsOf(after);
  const key = strict ? (t) => t : lenientKey;
  const ka = a.map(key);
  const kb = b.map(key);
  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i -= 1) {
    for (let j = n - 1; j >= 0; j -= 1) {
      dp[i][j] = ka[i] === kb[j] && ka[i] !== ''
        ? dp[i + 1][j + 1] + 1
        : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const out = [];
  let i = 0;
  let j = 0;
  while (i < m || j < n) {
    if (i < m && j < n && ka[i] === kb[j] && ka[i] !== '') {
      out.push({ type: 'same', text: b[j] });
      i += 1;
      j += 1;
    } else if (j < n && (i >= m || dp[i][j + 1] >= dp[i + 1][j])) {
      out.push({ type: 'added', text: b[j] });
      j += 1;
    } else {
      out.push({ type: 'removed', text: a[i] });
      i += 1;
    }
  }
  // Group each changed run so removed words come before added words.
  const grouped = [];
  let removed = [];
  let added = [];
  const flush = () => {
    grouped.push(...removed, ...added);
    removed = [];
    added = [];
  };
  for (const token of out) {
    if (token.type === 'same') {
      flush();
      grouped.push(token);
    } else if (token.type === 'removed') {
      removed.push(token);
    } else {
      added.push(token);
    }
  }
  flush();
  return grouped;
}

/** Contiguous changed runs: { removed: [], added: [] }. */
export function changeHunks(diff) {
  const hunks = [];
  let current = null;
  for (const token of diff) {
    if (token.type === 'same') {
      if (current) hunks.push(current);
      current = null;
      continue;
    }
    if (!current) current = { removed: [], added: [] };
    if (token.type === 'removed') current.removed.push(token.text);
    else current.added.push(token.text);
  }
  if (current) hunks.push(current);
  return hunks;
}

/** Classify what kind of change a correction makes to the learner's wording. */
export function changeKind(original, corrected) {
  const a = collapse(original);
  const b = collapse(corrected);
  if (a === b) return 'none';
  if (a.toLowerCase() === b.toLowerCase()) return 'capitals';
  const letters = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}\s]+/gu, '').replace(/\s+/g, ' ').trim();
  if (letters(a) === letters(b)) {
    const hunks = changeHunks(diffWords(a, b));
    const splice = hunks.some((h) =>
      h.removed.some((w) => /[,;]$/.test(w)) && h.added.some((w) => /\.$/.test(w)),
    );
    return splice ? 'comma_splice' : 'punctuation';
  }
  return 'words';
}

function countChangedWords(hunks) {
  return hunks.reduce((sum, h) => sum + Math.max(h.removed.length, h.added.length), 0);
}

/** A hunk may only add a content word if it also removes one (no new ideas). */
function addsNewIdeas(hunks) {
  return hunks.some((h) => {
    const removedContent = h.removed.map(lenientKey).filter((w) => w && !isGrammarFunctionWord(w));
    const addedContent = h.added.map(lenientKey).filter((w) => w && !isGrammarFunctionWord(w));
    return addedContent.length > removedContent.length;
  });
}

function containsC1Word(text) {
  return wordsOf(text).some((w) => C1_BLOCKED_WORDS.has(lenientKey(w)));
}

/** Structure rule in B1 words: names the sentence, the full stop or the linking word. */
export function hasStructureRule(explanation) {
  const text = collapse(explanation);
  if (text.length < 12) return false;
  return /\b(sentence|clause|full stop|linking word|joins?|join|two)\b/i.test(text);
}

export function hasSpellingRule(explanation) {
  return /\b(spell|spelled|spelt|spelling|written|write|letter|capital)\w*/i.test(String(explanation ?? ''));
}

/** Do not turn a real person into an area on the strength of the model alone. */
export function neighbourMeansArea(answer, target = '', prompt = '') {
  const text = String(answer ?? '');
  if (/\b(?:he|she|him|her|his|hers|himself|herself)\b/i.test(text)
      || /\b(?:than|as)\s+(?:i|me|you|he|him|she|her|we|us|they|them)\b/i.test(text)
      || /\b(?:other|another|my|your|our|their)\s+neighbou?rs?\b/i.test(text.replace(/\bmy\s+neighbou?r\b/i, ''))) return false;
  const comparison = /\b(?:my|our|the)\s+neighbou?r\s+(?:is|was)\s+(?:(?:much|far|a lot)\s+)?(?:[\p{L}]+er|more\s+[\p{L}]+|less\s+[\p{L}]+)\b/iu.test(text);
  if (!comparison) return false;
  const explicitPlace = /\b(?:town|city|area|street|village|neighbou?rhood|where i live)\b/i.test(text);
  const placeTask = /\bcompar\w*\b/i.test(`${target} ${prompt}`) && /\b(?:town|city|places?|areas?)\b/i.test(prompt);
  const otherPlace = /\b(?:than|that)\s+(?:the\s+)?other(?:\s+(?:one|place|town|city|area))?(?=\s*(?:[.!?,;]|$))/i.test(text);
  return explicitPlace || (placeTask && otherPlace && /\b(?:here|live|living)\b/i.test(text));
}

/** The Spanish false-friend rules for one correction. */
export function falseFriendFix(original, corrected) {
  return FALSE_FRIENDS.find((friend) => {
    if (!friend.learner.test(original) || !friend.fixMust.test(corrected)) return false;
    if (!friend.onlyWhenFixed) return true;
    const count = (text, pattern) => (String(text ?? '').match(new RegExp(pattern.source, 'gi')) ?? []).length;
    return count(original, friend.learner) > count(corrected, friend.learner)
      && count(original, friend.fixMust) < count(corrected, friend.fixMust);
  }) ?? null;
}

function checkFalseFriends(original, corrected, explanation) {
  for (const friend of FALSE_FRIENDS) {
    if (!friend.learner.test(original)) continue;
    if (friend.onlyWhenFixed && falseFriendFix(original, corrected)?.id !== friend.id) continue;
    if (!friend.fixMust.test(corrected)) return { ok: false, reason: 'false_friend_wrong_fix' };
    if (friend.forbidden.some((pattern) => pattern.test(corrected))) {
      return { ok: false, reason: 'false_friend_wrong_fix' };
    }
    if (friend.onlyWhenFixed) return { ok: true, explanation: friend.note };
    return { ok: true, explanation: /\bspanish\b/i.test(explanation)
      ? explanation
      : `${collapse(explanation).replace(/[.!?]*$/, '.')} ${friend.note}` };
  }
  return { ok: true, explanation };
}

/** Keep at most two plain sentences (the rule, plus a Spanish "Careful:" note). */
function oneSentence(text) {
  const kept = collapse(text).split(/(?<=[.!?])\s+/).filter(Boolean).slice(0, 2).join(' ');
  return /[.!?]$/.test(kept) ? kept : `${kept}.`;
}

/** Do not convert British spelling in unchanged context around a correction. */
function britishChangedWords(original, corrected) {
  return diffWords(original, corrected, { strict: false })
    .filter((token) => token.type !== 'removed')
    .map((token) => token.type === 'added' ? toBritishEnglish(token.text) : token.text)
    .join(' ');
}

function namesWord(explanation, word) {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return Boolean(word) && new RegExp(`(?:^|[^\\p{L}\\p{N}])${escaped}(?=$|[^\\p{L}\\p{N}])`, 'iu').test(explanation);
}

/**
 * Fail closed if even one separate change in a Better sentence is not covered
 * by its displayed explanation. This is deliberately conservative: a model's
 * generic rule does not justify a second, unrelated word or punctuation edit.
 */
export function explainedBetterChanges(original, corrected, explanation, { structure = false, spelling = false } = {}) {
  const before = String(original ?? '');
  const after = String(corrected ?? '');
  const reason = String(explanation ?? '');
  const punctuation = (text) => (text.match(/[.,!?;:]/g) ?? []).join('');
  if (punctuation(before) !== punctuation(after)
      && !/\b(?:comma|full stop|punctuation|question mark|exclamation|semicolon|colon)\b/i.test(reason)) return false;

  // When words themselves did not change, a case edit needs a capital note.
  // Spelling-only corrections do not appear as Better and use the closing note.
  const strictHunks = changeHunks(diffWords(before, after));
  for (const hunk of strictHunks) {
    const from = hunk.removed.map(lenientKey).filter(Boolean);
    const to = hunk.added.map(lenientKey).filter(Boolean);
    if (from.join(' ') === to.join(' ')) {
      const changedCase = hunk.removed.join(' ').toLowerCase() === hunk.added.join(' ').toLowerCase()
        && hunk.removed.join(' ') !== hunk.added.join(' ');
      if (changedCase && !structure && !spelling && !/\bcapital\w*\b/i.test(reason)) return false;
    } else if (hunk.removed.length === 1 && hunk.added.length === 1) {
      const oldWord = hunk.removed[0].match(/\p{L}/u)?.[0];
      const newWord = hunk.added[0].match(/\p{L}/u)?.[0];
      if (oldWord && newWord && (oldWord === oldWord.toUpperCase()) !== (newWord === newWord.toUpperCase())
          && !structure && !spelling && !/\bcapital\w*\b/i.test(reason)) return false;
    }
  }

  const diff = diffWords(before, after, { strict: false });
  const runs = [];
  for (let index = 0; index < diff.length;) {
    if (diff[index].type === 'same') { index += 1; continue; }
    const start = index;
    const removed = [];
    const added = [];
    while (index < diff.length && diff[index].type !== 'same') {
      const token = diff[index];
      (token.type === 'removed' ? removed : added).push(lenientKey(token.text));
      index += 1;
    }
    const neighbours = [diff[start - 1], diff[index]].filter((token) => token?.type === 'same').map((token) => lenientKey(token.text));
    const following = diff.slice(index).filter((token) => token.type !== 'removed').slice(0, 2).map((token) => lenientKey(token.text));
    runs.push({ removed: removed.filter(Boolean), added: added.filter(Boolean), neighbours, following });
  }
  return runs.every(({ removed, added, neighbours, following }) => {
    if (!added.length) {
      return removed.every((word) => namesWord(reason, word))
        && /\b(?:remove|delete|leave out|without|not|don't|do not|instead of)\b/i.test(reason);
    }
    const coveredAdded = added.every((word) => namesWord(reason, word));
    if (coveredAdded) {
      // Function words such as "the" appear in many unrelated explanations.
      // Require nearby context or an explicit phrase, not that coincidence.
      const onlyFunctionWords = [...removed, ...added].every(isGrammarFunctionWord);
      const anchored = neighbours.some((word) => word.length > 2 && namesWord(reason, word))
        || (following.length > 0 && collapse(reason).toLowerCase().includes([...added, ...following].join(' ')))
        || added.every((word) => new RegExp(`["“‘']${word}["”’']`, 'i').test(reason));
      if ((!onlyFunctionWords || anchored)
          && (removed.length <= 1 || removed.every((word) => namesWord(reason, word)))) return true;
    }
    if (removed.length === 1 && added.length === 1) {
      const [from] = removed;
      const [to] = added;
      if (/\b(?:ing|gerund)\b/i.test(reason) && ingForm(from) === to
          && wordsOf(before).some((word) => namesWord(reason, lenientKey(word)))) return true;
      if (/\bpast (?:simple|tense)\b/i.test(reason)) {
        const known = participleFor(from);
        if ((known && pastForms(known).includes(to)) || (!known && regularPastForm(from) === to)) return true;
      }
      if (/\b(?:add|use)\s+(?:-?s|an? s)\b/i.test(reason) && (to === `${from}s` || to === `${from}es`)) return true;
    }
    return false;
  });
}

/**
 * Check one proposed main point against the learner's text.
 * Returns { ok: true, item } or { ok: false, reason }.
 */
export function checkMainPoint(raw, { learnerText = '', targetGrammar = '', prompt = '' } = {}) {
  const rec = raw && typeof raw === 'object' ? raw : {};
  let original = collapse(rec.original);
  const rawCorrected = collapse(rec.corrected_sentence ?? rec.alternative ?? rec.corrected);
  const rawExplanation = collapse(rec.explanation ?? rec.reason);
  const category = typeof rec.error_category === 'string' ? rec.error_category : 'other';
  const severity = ['minor', 'moderate', 'major'].includes(rec.severity) ? rec.severity : 'moderate';

  if (!original || !rawCorrected || !rawExplanation) return { ok: false, reason: 'missing_field' };
  const actual = findPhrase(learnerText, original);
  if (!actual) return { ok: false, reason: 'not_in_text' };
  original = actual;

  const kind = changeKind(original, rawCorrected);
  if (kind === 'none') return { ok: false, reason: 'no_change' };
  if (kind === 'capitals') return { ok: false, reason: 'capitals_only' };
  if (kind === 'punctuation') return { ok: false, reason: 'punctuation_only' };

  const corrected = collapse(britishChangedWords(original, rawCorrected));
  const hunks = changeHunks(diffWords(original, corrected));
  if (hunks.length === 0) return { ok: false, reason: 'no_change' };
  if (kind === 'words') {
    if (hunks.length > MAX_HUNKS) return { ok: false, reason: 'multi_point' };
    if (countChangedWords(hunks) > MAX_CHANGED_WORDS) return { ok: false, reason: 'too_many_words' };
    if (addsNewIdeas(hunks)) return { ok: false, reason: 'meaning_changed' };
  }
  if (wordsOf(corrected).length > MAX_B1B2_SENTENCE_WORDS + 5 || wordsOf(original).length > 25) {
    return { ok: false, reason: 'too_long' };
  }
  if (containsC1Word(corrected) || containsC1Word(rawExplanation)) {
    return { ok: false, reason: 'not_b1_words' };
  }

  const detectedFriend = falseFriendFix(original, corrected);
  if (detectedFriend?.id === 'neighbour-neighbourhood' && !neighbourMeansArea(learnerText, targetGrammar, prompt)) {
    return { ok: false, reason: 'ambiguous_neighbour' };
  }
  const friend = checkFalseFriends(original, corrected, rawExplanation);
  if (!friend.ok) return { ok: false, reason: friend.reason };

  const isStructure = kind === 'comma_splice';
  const isSpelling = category === 'spelling';
  let explanation = friend.explanation;
  if (isStructure) {
    if (!hasStructureRule(explanation)) return { ok: false, reason: 'missing_rule' };
  } else if (isSpelling) {
    if (!hasSpellingRule(explanation)) return { ok: false, reason: 'missing_rule' };
  } else if (!hasSpecificB1Rule(explanation) && !/\bspanish\b/i.test(explanation)) {
    return { ok: false, reason: 'missing_rule' };
  }
  // The common false-friend fix changes both the place word and its preposition.
  if (detectedFriend?.id === 'camping' && /\bin\s+a\s+camping\b/i.test(original)
      && /\bat\s+a\s+campsite\b/i.test(corrected)) {
    explanation = `Use at a campsite for the place. ${detectedFriend.note}`;
  }
  // Name the exact comparison and verb form, rather than a generic rule.
  if (/\b(?:than|that)\s+other\b/i.test(original) && /\bthan\s+the\s+other\b/i.test(corrected)) {
    explanation = 'Use than the other to compare the two.';
  }
  if (/\blove\s+live\b/i.test(original) && /\blove\s+living\b/i.test(corrected)) {
    explanation = 'After love, use living: love living.';
  }
  // A comma splice also changes the capital after the new full stop.
  if (isStructure) explanation = 'Two full sentences need a full stop, then a capital letter.';
  explanation = oneSentence(explanation);
  if (!explainedBetterChanges(original, corrected, explanation, { structure: isStructure, spelling: isSpelling })) {
    return { ok: false, reason: 'unexplained_change' };
  }

  return {
    ok: true,
    item: {
      original,
      corrected_sentence: corrected,
      explanation,
      error_category: category,
      severity,
      kind: isStructure ? 'structure' : isSpelling ? 'spelling' : 'words',
      position: collapse(learnerText).indexOf(original),
    },
  };
}

/** Which week grammar this text targets, as error categories + keywords. */
export function targetProfile(grammarText = '', extraCategories = /** @type {any[]} */ ([])) {
  const text = collapse(grammarText);
  const categories = new Set(extraCategories);
  const keywords = new Set();
  for (const [pattern, cats, keyword] of TARGET_KEYWORDS) {
    if (text && pattern.test(text)) {
      cats.forEach((c) => categories.add(c));
      keywords.add(keyword);
    }
  }
  return { categories, keywords, text };
}

/**
 * Find a phrase in the learner's text. The model often quotes a phrase with
 * different capitals (e.g. "we stayed" when the text now starts "We stayed"),
 * so match ignoring case and return the text's own wording.
 */
export function findPhrase(source, phrase) {
  const text = collapse(source);
  const wanted = collapse(phrase);
  if (!wanted) return null;
  if (text.includes(wanted)) return wanted;
  const index = text.toLowerCase().indexOf(wanted.toLowerCase());
  return index >= 0 ? text.slice(index, index + wanted.length) : null;
}

/** Meaning-changing word errors take precedence even over target grammar. */
export function isMeaningChange(item) {
  if (falseFriendFix(item.original, item.corrected_sentence)) return true;
  return VOCAB_CATEGORIES.has(item.error_category) && (
    item.severity === 'major' || /\b(?:meaning|means|false friend|different word|wrong word|person|place|area)\b/i.test(item.explanation)
  );
}

/** Priority 0-4 of a checked point (see module comment). */
export function pointTier(item, profile = targetProfile()) {
  if (isMeaningChange(item)) return 0;
  if (item.kind === 'spelling' || NOTE_CATEGORIES.has(item.error_category)) return 4;
  if (item.kind === 'structure') return 2;
  const explanationKeywords = TARGET_KEYWORDS
    .filter(([pattern]) => pattern.test(item.explanation))
    .map(([, , keyword]) => keyword);
  const targetHit = profile.categories.has(item.error_category)
    || explanationKeywords.some((k) => profile.keywords.has(k));
  if (targetHit) return 1;
  if (item.severity === 'major' && GRAMMAR_CATEGORIES.has(item.error_category)) return 1;
  if (VOCAB_CATEGORIES.has(item.error_category)) return 3;
  return 2;
}

/**
 * Capital-letter problems in the learner's text, deterministically:
 * lower-case "i", a sentence starting in lower case, or a known proper noun.
 */
export function capitalIssues(text) {
  const source = String(text ?? '');
  const lonelyI = /(^|[\s"'(])i(?=$|[\s.,!?;:'’)])/.test(source) || /(^|\s)i(?=['’]\w)/.test(source);
  const lowerStart = /(^|[.!?]\s+)[a-z]/.test(source.trim());
  // A proper noun counts as wrong only when the learner wrote it in lower case
  // and never with a capital letter.
  const properNouns = PROPER_NOUNS.filter((name) => {
    if (name.includes(' ')) return false;
    const lower = name.toLowerCase();
    const lowerWritten = new RegExp(`\\b${lower}\\b`).test(source);
    const capitalWritten = new RegExp(`\\b${name}\\b`).test(source);
    return lowerWritten && !capitalWritten;
  });
  return { lonelyI, lowerStart, properNouns, any: lonelyI || lowerStart || properNouns.length > 0 };
}

/** Fix capitals only: the "I", the start of sentences and known proper nouns. */
export function capitaliseText(text) {
  let out = String(text ?? '');
  out = out.replace(/(^|[\s"'(])i(?=$|[\s.,!?;:)])/g, '$1I');
  out = out.replace(/(^|[\s"'(])i(?=['’]\w)/g, '$1I');
  out = out.replace(/(^|[.!?]\s+)([a-z])/g, (m, lead, ch) => `${lead}${ch.toUpperCase()}`);
  for (const name of PROPER_NOUNS) {
    if (name.includes(' ')) continue;
    out = out.replace(new RegExp(`\\b${name.toLowerCase()}\\b`, 'g'), name);
  }
  return out;
}

/** The learner's text with the accepted corrections and capitals applied. */
export function buildCorrectedText(learnerText, accepted = /** @type {any[]} */ ([])) {
  let text = collapse(learnerText);
  for (const item of accepted) {
    const index = text.indexOf(item.original);
    if (index < 0) continue;
    text = `${text.slice(0, index)}${item.corrected_sentence}${text.slice(index + item.original.length)}`;
  }
  return capitaliseText(text);
}

const BRITISH_SPELLING_EXAMPLES = new Map([
  ['realized', 'realised'], ['realised', 'realised'],
  ['organize', 'organise'], ['organise', 'organise'],
  ['organized', 'organised'], ['organised', 'organised'],
  ['color', 'colour'], ['colour', 'colour'],
  ['colors', 'colours'], ['colours', 'colours'],
]);

/** A neutral British-style note, not a claim that correct UK forms are errors. */
export function britishSpellingNote(learnerText) {
  const shown = new Map();
  for (const match of String(learnerText ?? '').matchAll(/\b[\p{L}]+\b/gu)) {
    const word = match[0].toLowerCase();
    const british = BRITISH_SPELLING_EXAMPLES.get(word);
    if (!british || shown.has(british)) continue;
    shown.set(british, word === british ? british : `${word} → ${british}`);
  }
  return shown.size ? `British spelling: ${[...shown.values()].join(', ')}.` : null;
}

/** One short closing note: spelling first, capitals always last. */
export function closingNote({ spellingItems = /** @type {any[]} */ ([]), learnerText = '' }) {
  const parts = [];
  if (spellingItems.length) {
    const pairs = spellingItems.map((item) => {
      // Show only the word that changed spelling, not a capital-letter change.
      const hunks = changeHunks(diffWords(item.original, item.corrected_sentence))
        .filter((h) => h.removed.join(' ').toLowerCase() !== h.added.join(' ').toLowerCase());
      const from = hunks.map((h) => h.removed.join(' ')).filter(Boolean).join(' ');
      const to = hunks.map((h) => h.added.join(' ')).filter(Boolean).join(' ');
      return `'${from || item.original}' → '${to || item.corrected_sentence}'`;
    });
    parts.push(`Check these spellings: ${pairs.join(', ')}.`);
  }
  const british = britishSpellingNote(learnerText);
  if (british) parts.push(british);
  if (capitalIssues(learnerText).any) parts.push(CAPITALS_NOTE);
  return parts.length ? parts.join(' ') : null;
}

/**
 * Turn the model's corrections into at most 3 accepted points, ordered by
 * priority. Capital-only fixes never become points; they feed the closing note.
 */
export function selectCorrections(rawList, { learnerText = '', targetGrammar = '', prompt = '', targetCategories = /** @type {any[]} */ ([]) } = {}) {
  const list = Array.isArray(rawList) ? rawList : [];
  const profile = targetProfile(targetGrammar, targetCategories);
  /** @type {any[]} */
  const checked = [];
  /** @type {any[]} */
  const rejected = [];
  for (const raw of list.slice(0, 12)) {
    const result = checkMainPoint(raw, { learnerText, targetGrammar, prompt });
    if (result.ok) checked.push(result.item);
    else rejected.push({ reason: result.reason, original: collapse(raw?.original) });
  }
  // Keep the first accepted point for each stretch of learner text.
  /** @type {any[]} */
  const unique = [];
  for (const item of checked) {
    if (unique.some((u) => u.original === item.original || u.original.includes(item.original) || item.original.includes(u.original))) {
      rejected.push({ reason: 'overlap', original: item.original });
      continue;
    }
    unique.push(item);
  }
  const ranked = unique
    .map((item) => ({ item, tier: pointTier(item, profile) }))
    .sort((a, b) => a.tier - b.tier || a.item.position - b.item.position);
  const accepted = ranked.slice(0, MAX_MAIN_POINTS).map(({ item, tier }) => ({ ...item, tier }));
  return { accepted, rejected };
}

/** A main point's words for the learner: "Your words → Better". */
export function mainPointsOf(corrections) {
  return corrections.filter((item) => item.kind !== 'spelling').slice(0, MAX_MAIN_POINTS);
}

/* ------------------------------------------------------------------------ */
/* Make it B2                                                                */
/* ------------------------------------------------------------------------ */

export const MAX_B2_UPGRADES = 3;
const PASSIVE_PATTERN = /\b(?:am|is|are|was|were|be|been|being)\s+(?:\w+\s+)?(?:\w+(?:ed|en)|built|held|made|known|seen|given|taken|written|found|called|shown|kept|told|run|done|watched)\b/i;
const RELATIVE_PATTERN = /\b(?:which|who|whose|where|that)\b/i;
const COMPARATIVE_PATTERN = /\b(?:\w+er\s+than|more\s+\w+\s+than|less\s+\w+\s+than|(?:the\s+)?(?:most|least)\s+\w+|\w+est\b)/i;
const LINKER_PATTERN = /\b(?:to begin with|all in all|set off|on the other hand|in addition|as a result|for example|however|therefore|although|because|while|in contrast|for this reason|first|then|finally)\b/i;
const PARTICIPLE_WORDS = new Set([
  'held', 'built', 'known', 'made', 'given', 'taken', 'written', 'seen', 'shown', 'told',
  'found', 'kept', 'called', 'watched', 'run', 'done', 'chosen', 'brought', 'bought',
  'which', 'who', 'whose', 'where', 'that', 'than', 'more', 'less', 'most', 'least',
  'was', 'were', 'is', 'are', 'am', 'be', 'been', 'being', 'set', 'off', 'begin', 'sum',
  'all', 'in', 'to', 'by', 'of', 'the', 'a', 'an', 'as', 'one', 'it', 'they', 'them',
  'their', 'there', 'and', 'or', 'but', 'so', 'because', 'when', 'while', 'if',
]);
const MODEL_STRUCTURE_WORDS = new Set([
  ...PARTICIPLE_WORDS,
  'however', 'therefore', 'although', 'finally', 'first', 'then', 'also', 'addition',
  'result', 'contrast', 'example', 'overall', 'instead', 'since', 'eventually', 'before',
  'after', 'during', 'now', 'still', 'already', 'yet', 'would', 'could', 'should', 'will',
  'have', 'has', 'had', 'do', 'does', 'did', 'not', 'never', 'ever',
]);

function stemOf(word) {
  let w = lenientKey(word);
  for (const suffix of ['ing', 'ied', 'ed', 'es', 'est', 'er', 'en', 'ly', 's', 'd']) {
    if (w.length > suffix.length + 2 && w.endsWith(suffix)) {
      return suffix === 'ied' ? `${w.slice(0, -3)}y` : w.slice(0, -suffix.length);
    }
  }
  return w;
}

/**
 * A generated free-Labs comparison may reorganise the safe B2 text and add
 * grammar/linking words, but it may not introduce a new content word, name,
 * place, date or number. Unsafe output is discarded in favour of `b2Text`.
 */
export function modelAnswerKeepsFacts(modelAnswer, safeSource) {
  const model = collapse(modelAnswer);
  const source = collapse(safeSource);
  if (!model || !source) return false;
  const tokens = (value) => String(value).toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  const sourceTokens = tokens(source);
  const sourceWords = new Set(sourceTokens.map(lenientKey));
  const sourceStems = new Set(sourceTokens.map(stemOf));
  return tokens(model).every((raw) => {
    const word = lenientKey(raw);
    if (!word || isGrammarFunctionWord(word) || MODEL_STRUCTURE_WORDS.has(word)) return true;
    return sourceWords.has(word) || sourceStems.has(stemOf(word));
  });
}

/** Why an upgrade counts as C1 (never shown), or null when it is B2. */
export function c1StructureReason(text) {
  const t = collapse(text);
  if (/^(?:never|rarely|seldom|hardly|scarcely|only then|not only|no sooner|under no circumstances|nowhere|on no account)\b/i.test(t)) {
    return 'inversion';
  }
  if (/^(?:had|were|should)\s+(?:i|we|you|they|he|she)\b/i.test(t)) return 'inversion';
  if (/\b(?:what|all|the thing|the reason)\s+(?:i|we|you|they|he|she)\s+\w+(?:\s+\w+)?\s+(?:is|was|were|are)\b/i.test(t)) {
    return 'cleft';
  }
  if (/\bit\s+(?:is|was)\s+(?:not\s+)?\w+\s+(?:that|who)\b/i.test(t)) return 'cleft';
  if (containsC1Word(t)) return 'c1_word';
  return null;
}

/** Which B2 kinds an upgrade shows, from its new words (never from the model's label). */
export function upgradeKind(original, b2) {
  const added = diffWords(original, b2).filter((t) => t.type === 'added').map((t) => t.text).join(' ');
  if (LINKER_PATTERN.test(b2) && !LINKER_PATTERN.test(original)) return 'linker';
  if (PASSIVE_PATTERN.test(b2) && !PASSIVE_PATTERN.test(original)) return 'passive';
  if (RELATIVE_PATTERN.test(b2) && !RELATIVE_PATTERN.test(original)) return 'relative';
  if (COMPARATIVE_PATTERN.test(b2) && !COMPARATIVE_PATTERN.test(original)) return 'comparative';
  return added ? 'vocabulary' : 'other';
}

/** Kinds of target language taught for a week, in the order to prefer them. */
export function targetKindsFor(grammarText = '', linkers = /** @type {any[]} */ ([])) {
  const text = `${collapse(grammarText)} ${linkers.join(' ')}`;
  const kinds = [];
  if (/\bpassive/i.test(text)) kinds.push('passive');
  if (/\brelative/i.test(text)) kinds.push('relative');
  if (/\bcompar|superlative/i.test(text)) kinds.push('comparative');
  if (linkers.length || /\blinker|connector|set off|all in all|to begin with/i.test(text)) kinds.push('linker');
  return kinds;
}

/**
 * A B2 vocabulary upgrade may replace a vague content word with one more exact
 * word. It may not simply add descriptive content: every changed run needs at
 * least as many removed content words as new content words, and the reason must
 * explicitly teach precision.
 */
function isPreciseVocabularySwap(original, b2, reason) {
  if (!/\b(?:precise|exact|specific|clearer|stronger)\b/i.test(reason)) return false;
  const hunks = changeHunks(diffWords(original, b2, { strict: false }));
  if (!hunks.length || hunks.length > 2) return false;
  let changedContent = 0;
  for (const hunk of hunks) {
    const removed = hunk.removed.map(lenientKey).filter((word) => word && !isGrammarFunctionWord(word));
    const added = hunk.added.map(lenientKey).filter((word) => word && !isGrammarFunctionWord(word));
    if (!removed.length || !added.length || added.length > removed.length) return false;
    changedContent += added.length;
  }
  return changedContent > 0 && changedContent <= 2;
}

/**
 * Check the model's upgrades against the corrected text. Each upgrade must
 * start from a real phrase, use B2 language, keep the learner's facts, and
 * stay out of C1 structures. Returns up to 3, target language first.
 */
export function selectB2Upgrades(rawList, { correctedText = '', targetKinds = /** @type {any[]} */ ([]) } = {}) {
  const list = Array.isArray(rawList) ? rawList : [];
  const sourceWords = wordsOf(correctedText);
  const sourceStems = new Set(sourceWords.map(stemOf));
  const sourceLower = new Set(sourceWords.map(lenientKey));
  /** @type {any[]} */
  const accepted = [];
  for (const raw of list.slice(0, 8)) {
    const rec = raw && typeof raw === 'object' ? raw : {};
    let b2 = collapse(rec.b2 ?? rec.upgraded ?? rec.b2_version);
    const reason = collapse(rec.reason);
    const original = findPhrase(correctedText, rec.original);
    if (!original || !b2 || !reason) continue;
    // Keep the capital of the phrase being replaced ("We stayed" stays "We …").
    const b2Cased = /^[A-Z]/.test(original) ? b2.replace(/^[a-z]/, (ch) => ch.toUpperCase()) : b2;
    b2 = b2Cased;
    if (original === b2) continue;
    if (wordsOf(b2).length > 30) continue;
    const c1 = c1StructureReason(b2);
    if (c1) continue;
    const newWords = diffWords(original, b2).filter((t) => t.type === 'added');
    if (newWords.length === 0) continue;
    const kind = upgradeKind(original, b2);
    if (kind === 'vocabulary' && !/\b(?:precise|exact|specific|clearer|stronger)\b/i.test(reason)) continue;
    // New content is normally an invented fact and is rejected. The one safe
    // exception is a balanced vocabulary replacement (for example, vague
    // "good" → precise "welcoming"), explicitly explained as precision.
    const invented = wordsOf(b2).some((w) => {
      const key = lenientKey(w);
      if (!key || isGrammarFunctionWord(key) || PARTICIPLE_WORDS.has(key)) return false;
      return !sourceLower.has(key) && !sourceStems.has(stemOf(key));
    });
    if (invented && !(kind === 'vocabulary' && isPreciseVocabularySwap(original, b2, reason))) continue;
    accepted.push({
      original,
      b2,
      reason: oneSentence(reason),
      kind,
      newLanguage: newWords.map((t) => t.text).join(' '),
    });
  }
  const rank = (kind) => {
    const index = targetKinds.indexOf(kind);
    if (index !== -1) return index;
    if (kind === 'linker') return targetKinds.length;
    if (kind === 'vocabulary') return targetKinds.length + 1;
    return targetKinds.length + 2;
  };
  // Keep the first upgrade for each overlapping phrase.
  /** @type {any[]} */
  const unique = [];
  for (const item of accepted) {
    if (unique.some((u) => u.original.includes(item.original) || item.original.includes(u.original))) continue;
    unique.push(item);
  }
  return unique
    .map((item, index) => ({ item, index }))
    .sort((a, b) => rank(a.item.kind) - rank(b.item.kind) || a.index - b.index)
    .slice(0, MAX_B2_UPGRADES)
    .map(({ item }) => item);
}

/** The learner's corrected text with the B2 upgrades applied ("Your text at B2"). */
export function buildB2Text(correctedText, upgrades = /** @type {any[]} */ ([])) {
  let text = collapse(correctedText);
  for (const upgrade of upgrades) {
    const index = text.indexOf(upgrade.original);
    if (index < 0) continue;
    text = `${text.slice(0, index)}${upgrade.b2}${text.slice(index + upgrade.original.length)}`;
  }
  return text;
}

export { collapse as normaliseSpaces };
