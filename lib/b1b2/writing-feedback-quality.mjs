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
 * Priority of main points: (1) sentence boundaries and meaning-changing
 * mistakes; (2) verb forms; (3) prepositions; (4) organisation; (5) other
 * vocabulary; (6) spelling and capitals in one short note. Every verified fix
 * is applied to Corrected, even though only three points are taught first.
 */
export { CONTENT_CAP_SCORE, CONTENT_CAP_WORDS } from '../curriculum/week-writing-support.mjs';
import { splitsInvertedConditional } from './correct-form-guards.mjs';
import { correctWeekStructureReason, falseCorrectionReason, taskTipOnlyReason, withoutOptionalWordChoices } from './false-correction-guard.mjs';
import { atomicGrammarRepairs } from '../curriculum/atomic-grammar-repairs.mjs';
import { withSubjectKept } from './subject-guard.mjs';
import { extractCorrectionEdits } from './correction-edits.mjs';
import { C1_BLOCKED_WORDS } from './c1-blocked-words.mjs';
import { explainedCommonGrammarRepair } from './explained-grammar-changes.mjs';

/** Same limit as level-guard's MAX_B1B2_SENTENCE_WORDS (kept here so client code stays light). */
const MAX_B1B2_SENTENCE_WORDS = 20;
import { hasSpecificB1Rule, isGrammarFunctionWord } from './ai-review-card-filter.mjs';

function isFunctionWord(word) {
  const w = String(word ?? '').toLowerCase().replace(/[’']/g, "'");
  if (isGrammarFunctionWord(w)) return true;
  return /^(?:i'm|i've|i'll|i'd|we're|we've|we'll|we'd|they're|they've|they'll|they'd|he's|he'll|he'd|she's|she'll|she'd|it's|it'll|it'd|you're|you've|you'll|you'd|that's|there's|there'll|there'd|who's|what's|let's|can't|won't|don't|doesn't|didn't|isn't|aren't|wasn't|weren't|hasn't|haven't|hadn't|shouldn't|wouldn't|couldn't|mustn't|mightn't|needn't|shan't|cannot)$/.test(w);
}
import { ingForm, participleFor, pastForms, regularPastForm } from '../curriculum/past-participles.mjs';
import { writingGrammarRuleConflict, writingGrammarRuleFor } from '../curriculum/writing-grammar-rules.mjs';
import { isOpeningClause } from '../curriculum/opening-clause.mjs';

export const MAX_MAIN_POINTS = 3;
export const MAX_CHANGED_WORDS = 4;
export const MAX_HUNKS = 2;
export const MAX_CORRECTION_CANDIDATES = 32;

/** Linkers already count as cohesion, including the Week 1 phrase "Since then". */
const LINKER_PATTERN = /\b(?:to begin with|all in all|set off|on the other hand|in addition|as a result|for example|however|therefore|although|because|while|in contrast|for this reason|since then|eventually|afterwards|meanwhile|firstly|secondly|finally|then|now|before|after)\b/i;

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

const SIGN_OFF = '(?:many thanks|thanks(?: again| in advance| a lot| so much)?|thank you|best wishes|best regards|kind regards|warm regards|with best wishes|regards|best|all the best|yours(?: sincerely| faithfully| truly)?|(?:lots of |with )?love|cheers|see you(?: soon| later| then| there)?|take care|speak soon|talk soon|write soon|bye(?: for now)?|hugs|a big hug|xx+)';
const NAME = "\\p{Lu}[\\p{L}'’.-]*(?:\\s+(?:and\\s+|de\\s+|la\\s+)?\\p{Lu}[\\p{L}'’.-]*){0,3}";
const GREETING_LINE = /^(?:dear|hi|hello|hey|good (?:morning|afternoon|evening))\b[^.!?\n]{0,40}[,:!]?$/iu;
const SIGN_OFF_LINE = new RegExp(`^${SIGN_OFF}[,.!]?$`, 'iu');
const SIGN_OFF_AND_NAME = new RegExp(`(?:^|[\\s,.!?])${SIGN_OFF.replace('|best|', '|')}\\s*[,!.]?\\s+(?:from\\s+)?[\\p{Lu}][\\p{L}'’-]*(?:\\s+[\\p{Lu}][\\p{L}'’-]*)?$`, 'u');
const NAME_LINE = new RegExp(`^(?:from\\s+)?${NAME},?$`, 'u');

/** Task 44 · 14: greetings, sign-offs, names and a title are not sentences.
 * They never need a full stop and never join the sentence next to them.
 * @returns {{ start: number, end: number, text: string, frame: boolean }[]} */
export function writingLines(text) {
  const source = String(text ?? '');
  const lines = [...source.matchAll(/[^\n]+/g)]
    .map((match) => ({ start: match.index ?? 0, end: (match.index ?? 0) + match[0].length, text: match[0], frame: false }))
    .filter((line) => line.text.trim());
  lines.forEach((line, index) => {
    const value = collapse(line.text);
    const words = value.split(' ').length;
    line.frame = GREETING_LINE.test(value) && lines.length > 1
      || SIGN_OFF_LINE.test(value)
      || (lines.length > 1 && words <= 6 && new RegExp(`^${SIGN_OFF}[,!]?\\s+${NAME}$`, 'iu').test(value) && /[A-Z][^\s]*$/.test(value))
      || (index === lines.length - 1 && lines.length > 1 && words <= 4 && NAME_LINE.test(value))
      || (index === 0 && lines.length > 2 && words <= 12 && !/[.!?,;:]$/.test(value) && /^\p{Lu}/u.test(value) && /\n\s*\n/.test(source.slice(line.end, lines[1].start)));
  });
  return lines;
}

/** Three or more developed paragraphs, separated by the learner. */
export function hasClearParagraphs(text) {
  const lines = writingLines(text);
  return lines.filter((line) => !line.frame && collapse(line.text).split(' ').length >= 8).length >= 3;
}

/** A name after a question, an exclamation or a sign-off is a letter
 * signature, not a sentence that needs another full stop. */
function endsWithUnpunctuatedSignature(text) {
  const value = collapse(text);
  return /[!?][”’"')]*\s+[A-Z][\p{L}'’-]*$/u.test(value) || SIGN_OFF_AND_NAME.test(value)
    || new RegExp(`[.!?]\\s+${SIGN_OFF}[,!]?$`, 'iu').test(value);
}

/** Remove internal paragraph codes from anything shown to a learner. */
export function learnerFacingText(value) {
  return collapse(value)
    .replace(/\b(?:P|Paragraph)\s*([1-4])\s*[:.\-–—]\s*/gi, (_match, number) => {
      return `In paragraph ${number}, `;
    })
    .replace(/\bIn paragraph ([1-4]), ([A-Z])/g, (match, number, first) => {
      return first === 'I' ? match : `In paragraph ${number}, ${first.toLowerCase()}`;
    })
    .trim();
}

const CALIBRATION_STOP_WORDS = new Set(['about', 'after', 'again', 'also', 'and', 'are', 'been', 'before', 'but', 'can', 'could', 'did', 'does', 'for', 'from', 'had', 'has', 'have', 'how', 'into', 'its', 'not', 'now', 'one', 'our', 'out', 'she', 'that', 'the', 'their', 'them', 'then', 'there', 'they', 'this', 'was', 'were', 'what', 'when', 'which', 'who', 'why', 'will', 'with', 'write', 'you', 'your']);

/**
 * A safety net against a provider flattening every band to 1 for an otherwise
 * substantial, connected B1 answer. It never invents a high band: only a flat
 * 1–2 profile is raised to the B1 middle, and only for a clearly personal
 * narrative or a prompt with at least two shared content words.
 */
export function calibrateFlatB1Bands(areas, learnerText, prompt = '') {
  const text = collapse(learnerText);
  const words = (text.toLowerCase().match(/[a-z]+(?:'[a-z]+)?/g) || []);
  const distinct = new Set(words.filter((word) => !CALIBRATION_STOP_WORDS.has(word)));
  const tokens = (value) => (String(value).toLowerCase().match(/[a-z]{4,}/g) || [])
    .filter((word) => !CALIBRATION_STOP_WORDS.has(word)).map((word) => word.replace(/(?:ing|ed|s)$/, ''));
  const promptWords = new Set(tokens(prompt));
  const overlap = [...distinct].filter((word) => promptWords.has(word.replace(/(?:ing|ed|s)$/, ''))).length;
  const personalNarrative = /\b(?:story|life|experience)\b/i.test(prompt) && /^when i\b/i.test(text);
  const connected = (text.match(/\b(?:before|after|then|since|eventually|now|because|but|so)\b/gi) || []).length >= 1;
  if (words.length < 45 || distinct.size < 25 || !connected || (!personalNarrative && overlap < 2)) return areas;
  if (!Object.values(areas).every((area) => area.score <= 2)) return areas;
  return Object.fromEntries(Object.entries(areas).map(([key, area]) => [key, {
    ...area,
    score: Math.max(area.score, key === 'language' ? 2 : 3),
  }]));
}

/** A short, exact piece of the learner's own language for a Good note. */
function evidenceQuote(text, start, length = 7, usable = (_quote) => true) {
  // A whole clause reads better than six words cut from two sentences.
  const clauses = String(text).split(/[.!?,;:—()]+\s*/).map(collapse).filter((clause) => {
    const size = clause.split(' ').length;
    return size >= 3 && size <= 9 && !/^(?:hi|hello|dear|thanks|best|yours|kind|and|but|so|because|if|or|then)\b/i.test(clause) && usable(clause);
  });
  const whole = clauses[start ? 1 : 0] ?? clauses[0];
  if (whole) return whole;
  const words = collapse(text).match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)?/gu) ?? [];
  return words.slice(start, start + length).join(' ') || collapse(text).slice(0, 60);
}

/**
 * Good notes must name real learner language, not generic praise. Prefer a
 * linker or tense the learner actually used, and never reuse a quote.
 */
export function specificAreaStrengths(learnerText, prompt = '', usable = (_quote) => true) {
  const text = collapse(learnerText);
  const used = new Set();
  const take = (phrase) => {
    const index = text.toLowerCase().indexOf(phrase.toLowerCase());
    if (index < 0 || used.has(phrase.toLowerCase())) return null;
    used.add(phrase.toLowerCase());
    return text.slice(index, index + phrase.length);
  };
  const quote = take('Since then') || take('Eventually') || take('After that') || take('The next day')
    || take('When I finish') || take('next step') || take('back-up plan') || take('Last weekend') || take('last month') || take('Before');
  const languageQuote = take("I've been living") || take('I have been living') || take('I live');
  const contentQuote = take('lived away from my family') || take('moving away from my family')
    || take('visited Pamplona') || evidenceQuote(text, 2, 6, usable);
  const personalStory = /\b(?:story|life|experience|yourself)\b/i.test(prompt);
  const styleQuote = take('I visited Pamplona') || take('I moved to Australia') || evidenceQuote(text, 0, 6, usable);
  return {
    content: contentQuote ? `You mention “${contentQuote}” in your answer.` : 'You answer the main topic.',
    communicative_achievement: styleQuote
      ? `${personalStory ? 'Your personal story includes' : 'You address the reader with'} “${styleQuote}”.`
      : 'You express your ideas for the reader.',
    organisation: quote
      ? `You use “${quote}” to connect events.`
      : 'Your ideas follow a sensible order.',
    language: languageQuote
      ? `You use “${languageQuote}” to describe an ongoing situation.`
      : `You communicate with “${evidenceQuote(text, 0, 6, usable)}”.`,
  };
}

/** Praise must quote actual learner words and avoid every flagged span. */
const LINKERS = ['in fact', 'apart from that', 'on the other hand', 'as a result', 'for example', 'for instance', 'in addition', 'however', 'although', 'in contrast', 'to begin with', 'first of all', 'in my opinion', 'all in all', 'since then', 'eventually', 'after that', 'in the end', 'gradually', 'therefore', 'for this reason', 'at first'];
const STRUCTURE = /\b(?:(?:I|you|we|they|he|she|people) (?:don't have to|doesn't have to|have to|has to|mustn't|must|should|shouldn't|used to|needn't)|(?:I|we|they|you)(?:'ve| have) been [a-z]+ing) ?/i;

/** Task 44 · 19: the week's own linkers and structures, used correctly, come
 * before any other praise. `safe` keeps out every sentence with a fix in it. */
function weekStrengths(text, weekPhrases, targetLinkers, safe) {
  const lower = text.toLowerCase().replace(/[’]/g, "'");
  const find = (phrase) => {
    const key = collapse(phrase).toLowerCase().replace(/[’]/g, "'").replace(/[\s,.!?:]+$/g, '');
    if (key.length < 4) return null;
    const match = new RegExp(`(?<![a-z'])${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z'])`).exec(lower);
    return match ? text.slice(match.index, match.index + key.length) : null;
  };
  const parts = weekPhrases.flatMap((phrase) => String(phrase).split(/…|\.{3}|\/|\[[^\]]*\]/)).map(collapse).filter(Boolean);
  const isLinker = (part) => LINKERS.includes(part.toLowerCase().replace(/[,.]+$/, ''));
  const linker = [...targetLinkers.map(collapse), ...parts.filter(isLinker), ...LINKERS]
    .filter((part) => !/^(?:before|and|but|so|because|then|also|now)$/i.test(part)).map(find).find((quote) => quote && safe(quote)) ?? null;
  // A structure is quoted with the verb it needs: "have to keep".
  const structures = parts.filter((part) => STRUCTURE.test(part)).map((part) => STRUCTURE.exec(part)[0].trim())
    .concat(["you mustn't", "you don't have to", 'we have to', 'you have to', 'I used to']);
  let structure = null;
  for (const part of structures) {
    const quote = find(part);
    if (!quote) continue;
    const at = text.indexOf(quote);
    const next = /^\s+([a-z]+)/.exec(text.slice(at + quote.length))?.[1];
    const full = /ing$/.test(quote) ? quote : next ? `${quote} ${next}` : null;
    if (full && safe(full)) { structure = full; break; }
  }
  return { linker, structure };
}

/** The strongest praise first: a week structure, a linker, then the rest. */
export function orderedStrengths(areas) {
  const list = ['language', 'organisation', 'content', 'communicative_achievement'].map((key) => String(areas?.[key]?.strength ?? '').trim()).filter(Boolean);
  const weight = (value) => /correctly\.$/.test(value) ? 0 : /to link your ideas\.$/.test(value) ? 1 : /^You (?:mention|use)/.test(value) ? 2 : 3;
  return list.map((value, index) => ({ value, index })).sort((a, b) => weight(a.value) - weight(b.value) || a.index - b.index).map(({ value }) => value)
    // The same words are praised once: the strongest line about them stays.
    .filter((value, index, all) => !all.slice(0, index).some((earlier) => sameQuote(earlier, value)));
}

function sameQuote(a, b) {
  const [first, second] = [a, b].map((value) => (/“([^”]+)”/.exec(value)?.[1] ?? '').toLowerCase().match(/[\p{L}\p{N}'’]+/gu) ?? []);
  if (!first.length || !second.length) return false;
  if (first.join(' ') === second.join(' ')) return true;
  const runs = first.slice(0, -2).map((_, at) => first.slice(at, at + 3).join(' '));
  return runs.some((run) => ` ${second.join(' ')} `.includes(` ${run} `));
}

/** Phrases that may be praised: never one in a sentence that has a grammar fix
 * ("Since then, I made" → the linker is not praised while the verb is wrong). */
export function praisablePhrases(learnerText, phrases, edits) {
  const plain = (value) => collapse(value).toLowerCase().replace(/[’]/g, "'");
  const wrong = [...plain(learnerText).matchAll(/[^.!?]+(?:[.!?]+|$)/g)].map(([sentence]) => sentence)
    .filter((sentence) => (edits ?? []).some((edit) => edit?.error_category !== 'spelling' && sentence.includes(plain(edit?.original))));
  return (phrases ?? []).filter((phrase) => {
    const key = plain(typeof phrase === 'string' ? phrase : phrase?.phrase).replace(/\s*(?:…|\.{2,})\s*$/, '');
    return !wrong.some((sentence) => sentence.includes(key));
  });
}

export function checkedWritingStrengths(learnerText, prompt, flagged, { weekPhrases = /** @type {string[]} */ ([]), targetLinkers = /** @type {string[]} */ ([]) } = {}) {
  const text = collapse(learnerText);
  const lower = text.toLowerCase();
  const ranges = flagged.flatMap(({ original }) => {
    const phrase = collapse(original).toLowerCase();
    if (!phrase) return [];
    const matches = [];
    for (let at = lower.indexOf(phrase); at >= 0; at = lower.indexOf(phrase, at + phrase.length)) {
      matches.push([at, at + phrase.length]);
    }
    return matches;
  });
  // Task 44 · 5: "Since then" is not praised while the verb after it is wrong,
  // so a sentence with a grammar fix in it is never quoted as good.
  const sentences = [...text.matchAll(/[^.!?]+(?:[.!?]+|$)/g)].map((match) => [match.index ?? 0, (match.index ?? 0) + match[0].length]);
  const wrongSentences = sentences.filter(([start, end]) => flagged.some((item) => item.kind !== 'spelling' && item.kind !== 'capital'
    && lower.slice(start, end).includes(collapse(item.original).toLowerCase())));
  const outsideFixes = (quote) => {
    const at = lower.indexOf(quote.toLowerCase());
    return at >= 0 && !ranges.some(([start, end]) => at < end && at + quote.length > start);
  };
  const safe = (quote) => {
    const at = lower.indexOf(quote.toLowerCase());
    return outsideFixes(quote) && !wrongSentences.some(([start, end]) => at < end && at + quote.length > start);
  };
  const fallback = [...text.matchAll(/\b(?:get on with each other|(?:since then|on the other hand|apart from that)(?=,)|have to [a-z]+|don't have to [a-z]+)\b/gi)]
    .map(([quote]) => quote).find(safe);
  const strengths = specificAreaStrengths(text, prompt, safe);
  for (const key of Object.keys(strengths)) {
    const quote = /“([^”]+)”/.exec(strengths[key])?.[1];
    // Content and style quote what was said; linkers and grammar quote a form.
    const good = key === 'content' || key === 'communicative_achievement' ? outsideFixes : safe;
    strengths[key] = quote && good(quote) ? strengths[key] : '';
  }
  if (fallback && !strengths.language) strengths.language = `You use “${fallback}” correctly.`;
  const week = weekStrengths(text, weekPhrases, targetLinkers, safe);
  if (week.structure) strengths.language = `You use “${week.structure}” correctly.`;
  if (week.linker) strengths.organisation = `You use “${week.linker}” to link your ideas.`;
  return strengths;
}

/** Whether the learner already uses at least one basic linking word. */
export function hasLinker(text) {
  return LINKER_PATTERN.test(String(text ?? ''));
}

const ADVICE_TARGET_PHRASES = [
  'in order to', 'since then', 'eventually', 'however', 'although', 'because',
  'therefore', 'for example', 'to begin with', 'all in all', 'on the other hand',
  'firstly', 'secondly', 'finally', 'should i', 'my goal is to', "i'm going to",
  "i'll", "if i don't", 'when i finish',
];

function advicePhraseKey(value) {
  return String(value ?? '').toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
}

function containsAdvicePhrase(text, phrase) {
  const key = advicePhraseKey(phrase);
  if (!key) return false;
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|[^\\p{L}\\p{N}])${escaped}(?=$|[^\\p{L}\\p{N}])`, 'iu').test(advicePhraseKey(text));
}

/** Do not ask the learner to add a word or phrase that is already present. */
function adviceAddsExistingText(tip, learnerText) {
  if (!/\b(?:add|include|use|put|write)\b/i.test(tip)) return false;
  if (/\b(?:don't|do not|never|avoid)\s+(?:add|include|use|put|write)\b/i.test(tip)) return false;
  const source = advicePhraseKey(learnerText);
  if (!source) return false;
  const quoted = [...tip.matchAll(/(?:"([^"]{1,80})"|“([^”]{1,80})”|‘([^’]{1,80})’|(?:^|\s)'([^']{1,80})')/gu)]
    .map((match) => (match[1] ?? match[2] ?? match[3] ?? match[4]).trim());
  if (quoted.some((phrase) => containsAdvicePhrase(source, phrase))) return true;
  const lowerTip = advicePhraseKey(tip);
  return ADVICE_TARGET_PHRASES.some((phrase) => lowerTip.includes(phrase) && containsAdvicePhrase(source, phrase));
}

/** Keep only an actionable next step which names what to change. */
export function specificWritingNextStep(value, { prompt = '', learnerText = '' } = {}) {
  const tip = learnerFacingText(value);
  if (!tip || wordsOf(tip).length > MAX_B1B2_SENTENCE_WORDS) return false;
  if (adviceAddsExistingText(tip, learnerText)) return false;
  if (hasLinker(learnerText) && /\b(?:add|use|include|put|write)\b[^.!?]{0,50}\b(?:linkers?|linking\s+words?|connectors?|connecting\s+(?:words?|phrases?))\b/i.test(tip)) {
    return false;
  }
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
  const punctuation = /\b(?:add|put|use)\s+(?:a\s+)?(?:full stop|comma|question mark|exclamation mark|capital letter)\b/i.test(tip);
  return quoted || replacement || linker || concreteDetail || exactSentence || punctuation;
}

/** Remove vague or inappropriate advice from a mixed praise/feedback text. */
export function filterWritingAdvice(value, { prompt = '', learnerText = '' } = {}) {
  const text = learnerFacingText(value);
  if (!text) return '';
  const sentences = text.match(/[^.!?]+[.!?]?/g) ?? [];
  return sentences.map((sentence) => sentence.trim()).filter((sentence) => {
    const advice = /\b(?:next step|you (?:should|could|need to)|try to|remember to)\b/i.test(sentence)
      || /^(?:please\s+)?(?:add|change|replace|remove|delete|write|use|put|move|join|split|start|give|tell|explain|include|describe|mention|say|correct|check|watch|improve|review)\b/i.test(sentence);
    return !advice || specificWritingNextStep(sentence, { prompt, learnerText });
  }).join(' ');
}

const PARAGRAPH_MATCH_STOP_WORDS = new Set([
  'add', 'say', 'write', 'include', 'mention', 'sentence', 'paragraph', 'point', 'idea',
  'with', 'your', 'this', 'that', 'from', 'into', 'before', 'after', 'thing', 'one',
]);

function adviceWithParagraph(advice, paragraphPlan = []) {
  const text = learnerFacingText(advice);
  const plan = Array.isArray(paragraphPlan) ? paragraphPlan.slice(0, 4) : [];
  if (!text || plan.length !== 4) return text;

  const named = /\bIn paragraph\s*([1-4])\b/i.exec(text);
  if (named) return text.slice(0, 260);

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
  // A plain paragraph number is useful to the learner; internal P-codes are not.
  if (!paragraph) paragraph = 1;
  const lowerStart = text.replace(/^([A-Z])/, (first) => first === 'I' ? first : first.toLowerCase());
  return `In paragraph ${paragraph}, ${lowerStart}`.slice(0, 260);
}

/**
 * Reserve one of the three main points for a real Content or Organisation
 * problem. The area score is the evidence that there is a problem; the advice
 * must also name a concrete change, so generic model comments never become a
 * learner-facing point.
 */
export function writingDevelopmentPoint(areas, {
  prompt = '',
  learnerText = '',
  targetLevel = 'B1',
  paragraphPlan = /** @type {any[]} */ ([]),
} = {}) {
  const source = areas && typeof areas === 'object' ? areas : {};
  const candidates = ['content', 'organisation'].map((area) => {
    const item = source[area] && typeof source[area] === 'object' ? source[area] : {};
    // No mark (null) is not a low mark.
    const score = item.score === null ? NaN : Number(item.score);
    const advice = collapse(item.improvement);
    return { area, score, advice };
  }).filter((item) => Number.isFinite(item.score) && item.score <= 3
    && specificWritingNextStep(item.advice, { prompt, learnerText }));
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

function diffTokens(text, { preserveBreaks = false } = {}) {
  const normalized = String(text ?? '').replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').trim();
  if (!normalized) return [];
  if (!preserveBreaks) return normalized.split(/\s+/).filter(Boolean);
  // Keep paragraph/line breaks as standalone tokens so diffs and the corrected
  // display preserve the learner's paragraph breaks (F6).
  return normalized.split(/(\n{2,}|\n)/).flatMap((part) => {
    if (!part) return [];
    if (/^\n{2,}$/.test(part)) return ['\n\n'];
    if (part === '\n') return ['\n'];
    return part.trim().split(' ').filter(Boolean);
  });
}

function lenientKey(token) {
  // Preserve apostrophes so contractions ("I'll") don't collapse into real
  // words ("ill") and so "don't"/"doesn't" stay recognisable in rule checks.
  return token.toLowerCase().replace(/[’‘]/g, "'").replace(/[^\p{L}\p{N}']+/gu, '');
}

/**
 * Word diff over whitespace tokens. `strict` compares exact tokens (case and
 * punctuation matter), so "family," → "family." and "we" → "We" both show up.
 */
export function diffWords(before, after, { strict = true, preserveBreaks = false } = {}) {
  const a = diffTokens(before, { preserveBreaks });
  const b = diffTokens(after, { preserveBreaks });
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

function letterWords(text) {
  return collapse(text).toLowerCase().replace(/[^\p{L}\p{N}\s]+/gu, '').replace(/\s+/g, ' ').trim();
}

/** A full stop that separates words the learner ran together. */
export function isSentenceBoundaryChange(original, corrected) {
  const before = collapse(original);
  const after = collapse(corrected);
  if (letterWords(before) !== letterWords(after)) return false;
  return changeHunks(diffWords(before, after)).some((hunk) => {
    const addsStop = hunk.added.some((word) => /[.!?]$/.test(word));
    if (!addsStop) return false;
    if (hunk.removed.some((word) => /[,;:]$/.test(word))) return true;
    if (hunk.removed.length === 1 && hunk.added.length === 1) {
      const from = hunk.removed[0].replace(/[^\p{L}\p{N}]+/gu, '');
      const to = hunk.added[0].replace(/[^\p{L}\p{N}]+/gu, '');
      return from.toLowerCase() === to.toLowerCase() && !/[.!?]$/.test(hunk.removed[0]);
    }
    return hunk.removed.length === 0;
  });
}

/** Classify what kind of change a correction makes to the learner's wording. */
export function changeKind(original, corrected) {
  const a = collapse(original);
  const b = collapse(corrected);
  if (a === b) return 'none';
  if (a.toLowerCase() === b.toLowerCase()) return 'capitals';
  if (letterWords(a) === letterWords(b)) {
    const hunks = changeHunks(diffWords(a, b));
    const splice = hunks.some((h) =>
      h.removed.some((w) => /[,;]$/.test(w)) && h.added.some((w) => /\.$/.test(w)),
    );
    if (splice) return 'comma_splice';
    if (isSentenceBoundaryChange(a, b)) return 'sentence_boundary';
    return 'punctuation';
  }
  return 'words';
}

function countChangedWords(hunks) {
  return hunks.reduce((sum, h) => sum + Math.max(h.removed.length, h.added.length), 0);
}

/** A hunk may only add a content word if it also removes one (no new ideas). */
function addsNewIdeas(hunks) {
  return hunks.some((h) => {
    const removedContent = h.removed.map(lenientKey).filter((w) => w && !isFunctionWord(w));
    const addedContent = h.added.map(lenientKey).filter((w) => w && !isFunctionWord(w));
    return addedContent.length > removedContent.length;
  });
}

/** Shared with the single-edit checks (Task 44). */
export const isAddedIdea = (hunks) => addsNewIdeas(hunks);
export const isC1Text = (text) => containsC1Word(text);

function containsC1Word(text) {
  return wordsOf(text).some((w) => C1_BLOCKED_WORDS.has(lenientKey(w)));
}

/** Structure rule in B1 words: names the sentence, the full stop or the linking word. */
export function hasStructureRule(explanation) {
  const text = collapse(explanation);
  if (text.length < 12) return false;
  return /\b(sentence|clause|full stop|comma|punctuation|linking word|joins?|join|two)\b/i.test(text);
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

function namesWord(explanation, word) {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return Boolean(word) && new RegExp(`(?:^|[^\\p{L}\\p{N}])${escaped}(?=$|[^\\p{L}\\p{N}])`, 'iu').test(explanation);
}

/**
 * Fail closed if even one separate change in a Better sentence is not covered
 * by its displayed explanation. This is deliberately conservative: a model's
 * generic rule does not justify a second, unrelated word or punctuation edit.
 */
export function explainedBetterChanges(original, corrected, explanation, { structure = false, spelling = false, context = original } = {}) {
  const before = String(original ?? '');
  const after = String(corrected ?? '');
  const reason = String(explanation ?? '');
  const commonGrammarRepair = explainedCommonGrammarRepair(before, after, reason, context);
  const punctuation = (text) => (text.match(/[.,!?;:]/g) ?? []).join('');
  // "Ever since I moved here. I sleep better.": "This is a fragment" explains the
  // join as well as "use a comma" does, when no word changes (task 50).
  const sameWords = (text) => text.toLowerCase().replace(/[.,]/g, '').replace(/\s+/g, ' ').trim();
  const joinsFragment = sameWords(before) === sameWords(after) && /\b(?:fragment|(?:main|dependent|subordinate) clause|incomplete sentence|stand alone)\b/i.test(reason);
  if (punctuation(before) !== punctuation(after) && !commonGrammarRepair && !joinsFragment
      && !/\b(?:comma|full stop|punctuation|question mark|exclamation|semicolon|colon)\b/i.test(reason)) return false;

  // A single explicitly explained article insertion preserves all existing
  // words. Unlike free-form rewrites it cannot introduce a new idea.
  const lexical = text => (String(text).toLowerCase().match(/[a-z]+(?:['’][a-z]+)?/g) ?? []);
  const left = lexical(before), right = lexical(after);
  if (/\barticle\b/i.test(reason) && /\b(?:singular|countable)\b/i.test(reason)
      && right.length === left.length + 1 && right.some((word, i) => /^(?:a|an)$/.test(word)
        && i < right.length - 1 && right.filter((_, n) => n !== i).join(' ') === left.join(' '))) return true;
  // Model-proposed same-lemma gerunds after a preposition: verify every
  // changed content word is its -ing form, not an unrelated substitution.
  if (/\b(?:gerunds?|\-ing|ing form)\b/i.test(reason) && /\bfor\b/i.test(before)
      && left.length === right.length && left.some((word, i) => word !== right[i])
      && left.every((word, i) => word === right[i] || ingForm(word) === right[i])) return true;
  // A past-time sentence with an impossible "will + past" only loses will.
  if (/\bpast\b/i.test(reason) && /\bwill\s+[a-z]+ed\b/i.test(before)
      && before.replace(/\bwill\s+(?=[a-z]+ed\b)/i, '').toLowerCase() === after.toLowerCase()) return true;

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

  // Recognise a small set of common same-meaning form repairs from both the
  // candidate and its source sentence. All changed hunks still need an
  // explicit, matching grammar explanation; content substitutions do not pass.
  if (commonGrammarRepair) return true;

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
    // Function words (including contractions) may be added by grammar fixes
    // without being named literally in the reason ("build up my stamina").
    const coveredAdded = added.every((word) => namesWord(reason, word) || isFunctionWord(word));
    const reasonRule = hasSpecificB1Rule(reason);
    const grammarSignal = /\b(?:singular|plural|subject|negative|question|past|present|future|tense|verb|modal|article|preposition|agreement|comparative|superlative|conditional|clause|word order|contraction|auxiliary|infinitive|meaning|collocation)\b/i.test(reason);
    if (coveredAdded) {
      // Function words such as "the" appear in many unrelated explanations.
      // Require nearby context or an explicit phrase, not that coincidence.
      const onlyFunctionWords = [...removed, ...added].every(isFunctionWord);
      const anchored = neighbours.some((word) => word.length >= 2 && namesWord(reason, word))
        || (following.length > 0 && collapse(reason).toLowerCase().includes([...added, ...following].join(' ')))
        || added.every((word) => new RegExp(`["“‘']${word}["”’']`, 'i').test(reason));
      const removedNamedOrFunction = removed.length <= 1
        || removed.every((word) => namesWord(reason, word))
        || removed.every((word) => isFunctionWord(word));
      // Function-word swaps (is/are, was/were, I/it) are safe when the added
      // word is named and the reason gives a clear grammar signal.
      // Pure function-word insertions with no named anchor are suspicious
      // ("go work" -> "go the work" explained by an unrelated reason).
      const suspiciousInsertion = removed.length === 0 && added.length >= 1
        && added.every((w) => isFunctionWord(w))
        && !anchored;
      if ((!onlyFunctionWords || anchored || (coveredAdded && grammarSignal && !suspiciousInsertion))
          && removedNamedOrFunction) return true;
      // A small fix where the added word is named and removed content is
      // stem-related to the added content ("more hard" -> "harder") is
      // explained by the rule even when removed tokens aren't quoted literally.
      if (reasonRule) {
        const removedContent = removed.filter((w) => !isFunctionWord(w));
        const addedContent = added.filter((w) => !isFunctionWord(w));
        const removedStemsMatch = removedContent.length === 0 || removedContent.every((rw) =>
          addedContent.some((aw) => aw === rw || aw.startsWith(rw) || rw.startsWith(aw) || aw.includes(rw) || rw.includes(aw)));
        const small = removed.length <= 3 && added.length <= 3;
        // Pure insertions with no anchor are too easy to justify by accident.
        if (small && removedStemsMatch && (removed.length > 0 || anchored)) return true;
        // Named added words + specific rule + removed tokens are function
        // words or named (e.g. "I don't work out" -> "it doesn't work out").
        const removedOk = removed.every((w) => isFunctionWord(w) || namesWord(reason, w) || removedStemsMatch);
        if (small && removedOk && (removed.length > 0 || anchored)) return true;
      }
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
      // Will/future contraction: "I" -> "I'll" explained as will/future.
      const toNorm = to.replace(/[’']/g, "'");
      if (/\b(?:will|future|going to|'ll)\b/i.test(reason) && (toNorm.endsWith("'ll") || toNorm === 'will')) return true;
    }
    // Present continuous / going-to / will insertion: "meet" -> "I'm meeting",
    // "I meet" -> "I'm meeting", "I stay" -> "I'll stay" (1-2 removed, 2-3 added).
    if (removed.length >= 1 && removed.length <= 2 && added.length >= 2 && added.length <= 3) {
      const from = removed[removed.length - 1];
      const addedNorm = added.map((w) => w.replace(/[’']/g, "'"));
      if (/\b(?:present continuous|continuous|fixed arrangement|right now|at the moment)\b/i.test(reason)
          && addedNorm.some((w) => /^(?:am|'m|is|'s|are|'re)$/.test(w) || w === ingForm(from) || w.endsWith('ing'))
          && reasonRule) return true;
      if (/\b(?:going to|gonna)\b/i.test(reason) && addedNorm.some((w) => w === 'going') && reasonRule) return true;
      if (/\b(?:will|future|'ll)\b/i.test(reason) && addedNorm.some((w) => w.endsWith("'ll") || w === 'will') && reasonRule) return true;
    }
    // 2+ removed, 2+ added: pronoun/aux swaps ("I don't" -> "it doesn't") or
    // small meaning-changing fixes when the rule is specific and the added
    // words are named by the reason.
    if (removed.length >= 1 && removed.length <= 3 && added.length >= 1 && added.length <= 3) {
      const coveredAddedCount = added.filter((word) => namesWord(reason, word)).length;
      const onlyFunctionWords = [...removed, ...added].every(isFunctionWord);
      if (coveredAddedCount === added.length && onlyFunctionWords && grammarSignal && reasonRule) return true;
      if (coveredAddedCount === added.length && reasonRule) {
        const removedContent = removed.filter((w) => !isFunctionWord(w));
        const addedContent = added.filter((w) => !isFunctionWord(w));
        const sameOrStem = removedContent.length === 0 || removedContent.every((rw) =>
          addedContent.some((aw) => aw === rw || aw.startsWith(rw) || rw.startsWith(aw) || aw.includes(rw) || rw.includes(aw) || (rw.length >= 4 && aw.length >= 4 && aw.slice(0, 4) === rw.slice(0, 4))));
        const removedOk = removed.every((w) => isFunctionWord(w) || namesWord(reason, w) || sameOrStem);
        if (removedOk) return true;
      }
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
  let rawCorrected = collapse(rec.corrected_sentence ?? rec.alternative ?? rec.corrected);
  // Hotfix 41c: a replacement that starts at the verb keeps the learner's subject.
  rawCorrected = collapse(withSubjectKept({ original, corrected_sentence: rawCorrected }).corrected_sentence);
  if (/\bhave went\b/i.test(original) && /\b(?:twice|before|times)\b/i.test(`${original} ${learnerText}`)) {
    rawCorrected = original.replace(/\bhave went\b/gi, 'have been');
  }
  const rawExplanation = learnerFacingText(rec.explanation ?? rec.reason);
  const rawCategory = typeof rec.error_category === 'string' ? rec.error_category : 'other';
  const severity = ['minor', 'moderate', 'major'].includes(rec.severity) ? rec.severity : 'moderate';

  if (!original || !rawCorrected || !rawExplanation) return { ok: false, reason: 'missing_field' };
  const unsafe = falseCorrectionReason(original, rawCorrected, learnerText) ?? taskTipOnlyReason(original, rawCorrected, learnerText);
  if (unsafe) return { ok: false, reason: unsafe };
  // The week's grammar used correctly is never a correction (task 34c · A3).
  const weekStructure = correctWeekStructureReason(original, rawCorrected, learnerText);
  if (weekStructure) return { ok: false, reason: weekStructure };
  const actual = findPhrase(learnerText, original);
  if (!actual) return { ok: false, reason: 'not_in_text' };
  original = actual;

  const kind = changeKind(original, rawCorrected);
  if (kind === 'none') return { ok: false, reason: 'no_change' };
  if (kind === 'capitals') return { ok: false, reason: 'capitals_only' };

  const corrected = rawCorrected;
  const authoredRule = writingGrammarRuleFor(original, corrected, targetGrammar, learnerText);
  if (!authoredRule && writingGrammarRuleConflict(original, corrected, rawExplanation)) {
    return { ok: false, reason: 'wrong_rule' };
  }
  const category = authoredRule?.category ?? rawCategory;
  const hunks = changeHunks(diffWords(original, corrected));
  if (hunks.length === 0) return { ok: false, reason: 'no_change' };
  if (kind === 'words') {
    if (hunks.length > MAX_HUNKS) return { ok: false, reason: 'multi_point' };
    if (countChangedWords(hunks) > MAX_CHANGED_WORDS) return { ok: false, reason: 'too_many_words' };
    const getsUsedTo = /\bused\s+to\b/i.test(original) && /\bgot\s+used\s+to\b/i.test(corrected)
      && letterWords(original).replace(/\bused to\b/, 'got used to') === letterWords(corrected);
    if (addsNewIdeas(hunks) && !getsUsedTo && !authoredRule) return { ok: false, reason: 'meaning_changed' };
  }
  if (wordsOf(corrected).length > MAX_B1B2_SENTENCE_WORDS + 5 || wordsOf(original).length > 25) {
    return { ok: false, reason: 'too_long' };
  }
  if (containsC1Word(corrected) || containsC1Word(authoredRule?.explanation ?? rawExplanation)) {
    return { ok: false, reason: 'not_b1_words' };
  }

  const detectedFriend = falseFriendFix(original, corrected);
  if (detectedFriend?.id === 'neighbour-neighbourhood' && !neighbourMeansArea(learnerText, targetGrammar, prompt)) {
    return { ok: false, reason: 'ambiguous_neighbour' };
  }
  const friend = checkFalseFriends(original, corrected, rawExplanation);
  if (!friend.ok) return { ok: false, reason: friend.reason };

  const isBoundary = kind === 'sentence_boundary' || kind === 'comma_splice';
  const isStructure = isBoundary || kind === 'punctuation';
  const isSpelling = category === 'spelling';
  // Task 34 F5: never turn a correct task-frame/linking phrase into wrong
  // English by inserting a full stop inside it ("To begin with, ..." must stay
  // one sentence opening).
  if (splitsFixedLinkingFrame(learnerText, original, corrected)) {
    return { ok: false, kind, reason: 'fixed_linking_frame_split' };
  }
  let explanation = authoredRule?.explanation ?? friend.explanation;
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
  // A sentence boundary also changes the capital after the new full stop.
  if (kind === 'comma_splice' || (kind === 'sentence_boundary' && /[,;:]\s*\S/.test(original))) {
    explanation = 'Two full sentences need a full stop, then a capital letter.';
  } else if (kind === 'sentence_boundary') {
    explanation = 'Use a full stop between two complete sentences, then start the next sentence with a capital letter.';
  }
  explanation = oneSentence(explanation);
  if (!authoredRule && !explainedBetterChanges(original, corrected, explanation, {
    structure: isStructure, spelling: isSpelling, context: learnerText,
  })) {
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
      kind: authoredRule?.kind ?? (isBoundary ? 'structure' : kind === 'punctuation' ? 'punctuation' : isSpelling ? 'spelling' : 'words'),
      position: collapse(learnerText).indexOf(original),
      ...(authoredRule ? { ruleId: authoredRule.id, targetPriority: authoredRule.targetPriority } : {}),
    },
  };
}

const FIXED_LINKING_FRAMES = [
  'to begin with', 'all in all', 'in my opinion', 'on the other hand', 'on the one hand',
  'in conclusion', 'to sum up', 'to summarise', 'to summarize', 'first of all',
  'for example', 'for instance', 'as a result', 'in addition',
  'for this reason', 'in contrast', 'apart from that', 'on top of that',
  'at the same time', 'as i see it', 'from my point of view', 'in my view',
  'last but not least',
];

function isBareFrameEnding(text) {
  const raw = String(text ?? '');
  if (!raw.trim()) return false;
  // Check the last paragraph (blank-line separated) first.
  const paragraphs = raw.split(/\n\s*\n/).map((p) => collapse(p)).filter(Boolean);
  const lastPara = paragraphs[paragraphs.length - 1] || collapse(raw);
  const strippedPara = lastPara.toLowerCase().replace(/[\s,.:;!?"'()\[\]]+$/g, '').trim();
  if (FIXED_LINKING_FRAMES.some((frame) => strippedPara === frame)) return true;
  // Also check the last line alone (a bare frame on its own line).
  const lines = raw.split(/\n/).map((l) => collapse(l)).filter(Boolean);
  const lastLine = lines[lines.length - 1] || '';
  const strippedLine = lastLine.toLowerCase().replace(/[\s,.:;!?"'()\[\]]+$/g, '').trim();
  return FIXED_LINKING_FRAMES.some((frame) => strippedLine === frame);
}

/** True when a correction inserts a sentence boundary inside a fixed linking
 * frame supplied by the task/Use buttons (Task 34 F5). */
export function splitsFixedLinkingFrame(learnerText, original, corrected) {
  const addsStop = /[.!?]/.test(String(corrected)) && !/[.!?]\s*$/.test(String(original).trim());
  if (!addsStop) return false;
  const source = collapse(learnerText);
  const idx = source.toLowerCase().indexOf(collapse(original).toLowerCase());
  if (idx < 0) return false;
  const windowStart = Math.max(0, idx - 60);
  const window = source.slice(windowStart, idx + original.length).toLowerCase();
  return FIXED_LINKING_FRAMES.some((frame) => {
    const frameIdx = window.indexOf(frame);
    if (frameIdx < 0) return false;
    const frameEnd = windowStart + frameIdx + frame.length;
    const splitPos = idx + original.length;
    const originalCoversFrameEnd = idx <= frameEnd && splitPos >= frameEnd;
    if (!originalCoversFrameEnd) return false;
    const afterFrame = source.slice(frameEnd, frameEnd + 5);
    // Splits "To begin with, we..." into "To begin with. We..." (bad) OR
    // turns a bare frame ending "All in all" into "All in all." (also bad).
    return /^[,;:\s]/.test(afterFrame) || afterFrame.trim() === '';
  });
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

const SENTENCE_START_WORDS = new Set([
  'i', "i've", "i'm", "i'd", "i'll", 'we', "we've", "we're", "we'd", "we'll",
  'they', "they've", "they're", 'he', "he's", 'she', "she's", 'it', "it's",
  'now', 'then', 'since', 'eventually', 'however', 'therefore', 'before', 'after',
  'when', 'although', 'because', 'in', 'on', 'at', 'the', 'this', 'that', 'these',
  'those', 'there', 'here', 'firstly', 'secondly', 'finally', 'also',
]);
const GREETING_WORDS = new Set(['hi', 'hello', 'dear']);
const BOUNDARY_LEFT_STOP_WORDS = new Set([
  'when', 'before', 'after', 'since', 'although', 'though', 'while', 'because', 'if', 'until',
  'eventually', 'then', 'now', 'first', 'firstly', 'secondly', 'finally', 'also', 'however', 'therefore',
]);

/**
 * Find unmistakable run-together sentences without guessing at grammar. A
 * capitalised sentence starter after an unpunctuated word, or a pronoun after
 * a comma, is enough evidence to teach a full stop.
 */
export function sentenceBoundaryIssues(text) {
  // Paragraph by paragraph: a line break already ends the sentence before it.
  return writingLines(text).filter((line) => !line.frame).flatMap((line) => lineBoundaryIssues(line.text).map((issue) => {
    const at = line.start + issue.position;
    return { ...issue, original: collapse(issue.original), at, end: at + issue.original.length, position: at };
  }));
}

/** An opening phrase ("On Saturday", "Looking back") is not a full sentence:
 * its comma is right. Only a clause with its own subject and verb can end. */
function isFullClause(clause) {
  const value = collapse(clause).toLowerCase().replace(/[’]/g, "'");
  if (/^(?:the )?(?:next|last|first|second|every|each|any) time\b|^(?:the moment|once|whether|as|since|given|by the time)\b/.test(value)) return false;
  return /\b(?:i|you|we|they|he|she|it|there|this|that)\s+(?:[a-z]+ly\s+)?[a-z']+\b/.test(value)
    || /\b(?:i|you|we|they|he|she|it|there)'(?:m|re|ve|s|d|ll)\b/.test(value)
    || /\S\s+(?:is|are|was|were|has|have|had|can|will|would|could|should|must|don't|doesn't|didn't|isn't|wasn't)\b/.test(value);
}

function lineBoundaryIssues(source) {
  const tokens = [...source.matchAll(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)?/gu)];
  const issues = [];
  for (let index = 0; index < tokens.length - 1; index += 1) {
    const left = tokens[index];
    const right = tokens[index + 1];
    const between = source.slice((left.index ?? 0) + left[0].length, right.index);
    if (/[.!?][”’"')]*\s*$/.test(between)) continue;
    const rightKey = right[0].toLowerCase();
    const leftKey = left[0].toLowerCase();
    const pronoun = /^(?:i|we|they|he|she|it)(?:['’](?:ve|re|d|m|ll))?$/.test(rightKey);
    const pronounContraction = pronoun && /['’]/.test(right[0]);
    const pronounAfterComma = /,\s*$/.test(between) && pronoun;
    const capitalStart = /^[A-Z]/.test(right[0]) && SENTENCE_START_WORDS.has(rightKey)
      && (!pronoun || pronounContraction || (
        /\bwelcom[e]?\s+to\b/i.test(source.slice(Math.max(0, (left.index ?? 0) - 60), right.index))
        && /^(?:I|We|They|He|She)\s+(?:am|are|is|was|were)\b/.test(source.slice(right.index))
      ));
    if (['but', 'and', 'so'].includes(rightKey) || ['but', 'and', 'so'].includes(leftKey)) continue;
    if (!pronounAfterComma && !capitalStart) continue;
    if (BOUNDARY_LEFT_STOP_WORDS.has(leftKey)) continue;
    // Never split immediately after a subordinate clause. Its comma introduces
    // the main clause; replacing it with a full stop leaves a fragment.
    const subordinateLead = /\b(?:when|if|as soon as|after|before|although|though|even though|while|because|until|unless|provided that|as long as|wherever|whenever)\b/i;
    const beforeBoundary = source.slice(0, right.index);
    const currentClause = beforeBoundary.split(/[.!?]|\s+(?:but|and|so)\s+/i).at(-1);
    if (subordinateLead.test(currentClause)) continue;
    // "Now that I live here, I …": the comma is right (task 50).
    if (pronounAfterComma && isOpeningClause(beforeBoundary.split(/[.!?]/).at(-1).replace(/,\s*$/, ''))) continue;
    // A single introductory word before a comma ("Later, we...") is not an
    // independent clause; splitting it creates a fragment.
    if (pronounAfterComma) {
      const clauseWords = collapse(currentClause || '').split(/\s+/).filter(Boolean);
      if (clauseWords.length <= 1 || !isFullClause(currentClause)) continue;
    }
    if (/[,;:]\s*$/.test(between) && /^(?:but|and|so)\b/i.test(rightKey)) continue;
    const previous = tokens[index - 1]?.[0].toLowerCase();
    if (GREETING_WORDS.has(previous) && /[,]\s*$/.test(between) && rightKey === 'i') continue;
    const start = left.index ?? 0;
    let end = (right.index ?? 0) + right[0].length;
    const nextWord = right[0].replace(/^[a-z]/, (first) => first.toUpperCase());
    let next = nextWord;
    if (rightKey === 'since' && tokens[index + 2]?.[0].toLowerCase() === 'then') {
      end = (tokens[index + 2].index ?? 0) + tokens[index + 2][0].length;
      next += ' then';
    }
    const original = source.slice(start, end);
    issues.push({
      original,
      corrected_sentence: `${left[0]}. ${next}`,
      explanation: 'Use a full stop between two complete sentences, then start the next sentence with a capital letter.',
      error_category: 'punctuation',
      severity: 'major',
      kind: 'structure',
      position: start,
      needsCapital: right[0] !== nextWord,
    });
  }
  return issues;
}

/** Safe deterministic corrections for boundaries the model may not mention. */
export function sentenceBoundaryCorrections(text) {
  const issues = sentenceBoundaryIssues(text).filter(
    (issue) => !splitsFixedLinkingFrame(text, issue.original, issue.corrected_sentence)
      && !splitsInvertedConditional(issue.original, issue.corrected_sentence, text),
  );
  const missing = missingFinalStop(text);
  if (missing) {
    issues.push({
      original: missing.word,
      corrected_sentence: `${missing.word}.`,
      explanation: 'Finish the sentence with a full stop.',
      error_category: 'punctuation',
      severity: 'moderate',
      kind: 'structure',
      position: missing.at,
      at: missing.at,
      end: missing.at + missing.word.length,
      needsCapital: false,
      final: true,
    });
  }
  return issues;
}

/** The last word of the learner's last sentence when its full stop is missing.
 * Names, sign-offs and a bare linking frame ("All in all") never count. */
export function missingFinalStop(text) {
  const line = writingLines(text).filter((entry) => !entry.frame).at(-1);
  if (!line) return null;
  const value = line.text.trimEnd();
  if (/[.!?…][”’"')\]]*$/.test(value) || endsWithUnpunctuatedSignature(value) || isBareFrameEnding(value)) return null;
  const last = [...value.matchAll(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)?/gu)].at(-1);
  if (!last) return null;
  const rest = value.slice((last.index ?? 0) + last[0].length);
  if (/[,;:)\]]/.test(rest)) return null;
  return { word: last[0], at: line.start + (last.index ?? 0) };
}

/** Meaning-changing word errors take precedence even over target grammar. */
export function isMeaningChange(item) {
  if (falseFriendFix(item.original, item.corrected_sentence)) return true;
  return VOCAB_CATEGORIES.has(item.error_category) && (
    item.severity === 'major' || /\b(?:meaning|means|false friend|different word|wrong word|person|place|area)\b/i.test(item.explanation)
  );
}

/** Priority 0-5 of a checked point (see module comment). */
export function pointTier(item, profile = targetProfile()) {
  if (item.kind === 'structure') return 0;
  if (Number.isInteger(item.targetPriority)) return Math.max(0, item.targetPriority);
  if (isMeaningChange(item)) return 0;
  if (item.kind === 'spelling' || NOTE_CATEGORIES.has(item.error_category)) return 5;
  if (['tense', 'subject_verb', 'modal_verb'].includes(item.error_category)) return 1;
  if (item.error_category === 'preposition') return 2;
  if (item.error_category === 'connector' || item.kind === 'punctuation') return 3;
  const explanationKeywords = TARGET_KEYWORDS
    .filter(([pattern]) => pattern.test(item.explanation))
    .map(([, , keyword]) => keyword);
  const targetHit = profile.categories.has(item.error_category)
    || explanationKeywords.some((k) => profile.keywords.has(k));
  if (targetHit && explanationKeywords.some((keyword) => ['passive', 'tense', 'modal', 'agreement'].includes(keyword))) return 1;
  if (targetHit && GRAMMAR_CATEGORIES.has(item.error_category)) return 3;
  if (item.severity === 'major' && GRAMMAR_CATEGORIES.has(item.error_category)) return 1;
  if (VOCAB_CATEGORIES.has(item.error_category)) return 4;
  return 3;
}

/** Offsets of sentences that start with a small letter. A stop inside an
 * abbreviation ("after 10 p.m. because") does not end a sentence. */
function lowerSentenceStarts(text) {
  return [...String(text ?? '').matchAll(/(^|[.!?]\s+|\n\s*\n\s*)([a-z])/g)]
    .filter((match) => !/(?:\b[a-z]\.[a-z]|\b(?:etc|approx|vs|no|mr|mrs|ms|dr|st|min|max))$/i.test(text.slice(0, match.index)) && !/\.\.$/.test(text.slice(0, match.index)))
    .map((match) => (match.index ?? 0) + match[1].length);
}

/**
 * Capital-letter problems in the learner's text, deterministically:
 * lower-case "i", a sentence starting in lower case, or a known proper noun.
 */
export function capitalIssues(text) {
  const source = String(text ?? '');
  const lonelyI = /(^|[\s"'(])i(?=$|[\s.,!?;:'’)])/.test(source) || /(^|\s)i(?=['’]\w)/.test(source);
  const lowerStart = lowerSentenceStarts(source.trim()).length > 0;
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
/** Each word whose capital letter is missing, once: [["i", "I"]]. */
export function capitalPairs(text) {
  const source = String(text ?? ''), fixed = capitaliseText(source);
  const pairs = new Map();
  if (fixed.length !== source.length) return [];
  for (const match of source.matchAll(/[\p{L}]+(?:['’][\p{L}]+)*/gu)) {
    const next = fixed.slice(match.index, (match.index ?? 0) + match[0].length);
    if (next !== match[0] && !/[@/_]$/.test(source.slice(0, match.index))) pairs.set(match[0], next);
  }
  return [...pairs];
}

export function capitaliseText(text) {
  let out = String(text ?? '');
  out = out.replace(/(^|[\s"'(])i(?=$|[\s.,!?;:)])/g, '$1I');
  out = out.replace(/(^|[\s"'(])i(?=['’]\w)/g, '$1I');
  for (const at of lowerSentenceStarts(out)) out = out.slice(0, at) + out[at].toUpperCase() + out.slice(at + 1);
  for (const name of PROPER_NOUNS) {
    if (name.includes(' ')) continue;
    out = out.replace(new RegExp(`\\b${name.toLowerCase()}\\b`, 'g'), name);
  }
  return out;
}

/** Collapse duplicate sentence-ending punctuation, including around closing quotes. */
export function normaliseSentencePunctuation(text) {
  let out = String(text ?? '');
  // Keep one sentence mark and one closing quote: .". -> ."
  out = out.replace(/([.!?])([”’"')]+)\1/g, '$1$2');
  // A full stop after a question/exclamation mark is redundant.
  out = out.replace(/([!?])([”’"')]*)\./g, '$1$2');
  out = out.replace(/([!?])\.([”’"')]*)/g, '$1$2');
  out = out.replace(/([!?])((?:\1)+)/g, '$1');
  // Collapse duplicate full stops outside quotes, but preserve an intentional
  // ellipsis and a quoted sentence that already has its own punctuation.
  out = out.replace(/([”’"')])\.{2,}/g, '$1.');
  out = out.replace(/(?<!\.)\.\.(?!\.)/g, '.');
  // Duplicate collapse can expose another mark outside a closing quote.
  out = out.replace(/([.!?])([”’"')]+)\./g, '$1$2');
  return out;
}

/**
 * The learner's paragraph breaks, kept through correction (task 34c · F5).
 * A paragraph break is encoded as a sentinel while the edits are applied, so
 * collapse() cannot turn the corrected draft into one block, and restored at
 * the end. A correction never spans a paragraph break.
 */
const PARAGRAPH = '\u0000';

function withParagraphs(text) {
  return String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => collapse(line))
    .filter((line, index, lines) => line || (index > 0 && index < lines.length - 1))
    .join(PARAGRAPH);
}

function restoreParagraphs(text) {
  return String(text ?? '').replace(/ +/g, (run) => '\n\n'.slice(0, Math.max(1, Math.min(2, run.length))));
}

/** Apply every accepted fix from right to left so no position goes stale. */
export function applyCorrections(learnerText, accepted = /** @type {any[]} */ ([])) {
  const source = withParagraphs(learnerText);
  const replacements = accepted.map((item) => {
    const index = source.indexOf(item.original);
    return index < 0 ? null : { ...item, index };
  });
  const complete = replacements.every(Boolean);
  let text = source;
  for (const item of replacements.filter(Boolean).sort((a, b) => b.index - a.index)) {
    text = `${text.slice(0, item.index)}${item.corrected_sentence}${text.slice(item.index + item.original.length)}`;
  }
  text = normaliseSentencePunctuation(capitaliseText(restoreParagraphs(text)));
  if (text && !/[.!?][”’"')]*$/.test(text) && !endsWithUnpunctuatedSignature(text)) text = `${text}.`;
  return { text, complete };
}

/** The learner's text with every accepted correction and capitals applied. */
export function buildCorrectedText(learnerText, accepted = /** @type {any[]} */ ([])) {
  return applyCorrections(learnerText, accepted).text;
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
export function closingNote({ spellingItems = /** @type {any[]} */ ([]), learnerText = '', correctedText = '', britishTip = /** @type {string|null|undefined} */ (undefined) }) {
  const parts = [];
  if (spellingItems.length) {
    // One pair for each word (Task 44 · 15): "gole" → "goal", "carear" →
    // "career", each shown once and never joined together.
    const seen = new Set();
    const pairs = spellingItems.flatMap((item) => {
      const hunks = changeHunks(diffWords(item.original, item.corrected_sentence))
        .filter((h) => h.removed.join(' ').toLowerCase() !== h.added.join(' ').toLowerCase());
      const wordsOnly = (value) => String(value).match(/[\p{L}]+(?:['’][\p{L}]+)*/gu) ?? [];
      const found = hunks.flatMap((h) => {
        const from = wordsOnly(h.removed.join(' ')), to = wordsOnly(h.added.join(' '));
        return from.length === to.length ? from.map((word, i) => [word, to[i]]) : [[from.join(' '), to.join(' ')]];
      }).filter(([from, to]) => from && to && from.toLowerCase() !== to.toLowerCase());
      return found.length ? found : [[wordsOnly(item.original).join(' '), wordsOnly(item.corrected_sentence).join(' ')]];
    }).filter(([from]) => { const key = from.toLowerCase(); if (seen.has(key)) return false; seen.add(key); return true; })
      .map(([from, to]) => `'${from}' → '${to}'`);
    parts.push(`Check these spellings: ${pairs.join(', ')}.`);
  }
  const british = britishTip === undefined ? britishSpellingNote(learnerText) : britishTip;
  if (british) parts.push(british);
  // Task 44 · 18: punctuation and capitals are only mentioned when this text
  // really has the error, and the learner's own words are quoted.
  const corrected = collapse(correctedText);
  const boundary = sentenceBoundaryIssues(learnerText).find((issue) => !corrected || !corrected.includes(collapse(issue.original)));
  if (boundary) parts.push(`Two sentences run together here: “${collapse(boundary.original)}” → “${collapse(boundary.corrected_sentence)}”.`);
  const missing = missingFinalStop(learnerText);
  if (missing) parts.push(`Add a full stop after your last sentence: “${missing.word}.”`);
  const capitals = capitalPairs(learnerText).slice(0, 3);
  if (capitals.length) parts.push(`Use a capital letter: ${capitals.map(([from, to]) => `“${from}” → “${to}”`).join(', ')}.`);
  return parts.length ? parts.join(' ') : null;
}

/**
 * Turn the model's corrections into at most 3 accepted points, ordered by
 * priority. Capital-only fixes never become points; they feed the closing note.
 */
const TARGET_WORD_CONFUSIONS = new Map([
  ['local', ['regional', 'region', 'native', 'locals']],
  ['custom', ['habit', 'costume', 'routine', 'habitude']],
  ['destination', ['destiny', 'destinaton', 'place']],
  ['tradition', ['traditional', 'culture', 'costum']],
  ['habit', ['custom', 'habbit', 'hobby']],
  ['set off', ['leave', 'depart', 'went out', 'go out']],
  ['memories', ['souvenirs', 'memory', 'rememberings']],
  ['souvenirs', ['memories', 'memory', 'souvenir']],
]);

function escapeReWord(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function tokenInflectionPattern(token) {
  const t = String(token ?? '').toLowerCase();
  if (!t) return '';
  const irregulars = {
    get: '(?:get|gets|got|gotten|getting)',
    be: '(?:be|am|is|are|was|were|been|being)',
    have: '(?:have|has|had|having)',
    do: '(?:do|does|did|done|doing)',
    go: '(?:go|goes|went|gone|going)',
    make: '(?:make|makes|made|making)',
    take: '(?:take|takes|took|taken|taking)',
    come: '(?:come|comes|came|coming)',
    see: '(?:see|sees|saw|seen|seeing)',
    sit: '(?:sit|sits|sat|sitting)',
    run: '(?:run|runs|ran|running)',
    set: '(?:set|sets|setting)',
    begin: '(?:begin|begins|began|begun|beginning)',
    know: '(?:know|knows|knew|known|knowing)',
    write: '(?:write|writes|wrote|written|writing)',
    speak: '(?:speak|speaks|spoke|spoken|speaking)',
    meet: '(?:meet|meets|met|meeting)',
    keep: '(?:keep|keeps|kept|keeping)',
    leave: '(?:leave|leaves|left|leaving)',
    feel: '(?:feel|feels|felt|feeling)',
    build: '(?:build|builds|built|building)',
    find: '(?:find|finds|found|finding)',
    hold: '(?:hold|holds|held|holding)',
    tell: '(?:tell|tells|told|telling)',
    become: '(?:become|becomes|became|becoming)',
    eat: '(?:eat|eats|ate|eaten|eating)',
    give: '(?:give|gives|gave|given|giving)',
    drive: '(?:drive|drives|drove|driven|driving)',
    choose: '(?:choose|chooses|chose|chosen|choosing)',
    wear: '(?:wear|wears|wore|worn|wearing)',
    think: '(?:think|thinks|thought|thinking)',
    buy: '(?:buy|buys|bought|buying)',
    bring: '(?:bring|brings|brought|bringing)',
    catch: '(?:catch|catches|caught|catching)',
    teach: '(?:teach|teaches|taught|teaching)',
    spend: '(?:spend|spends|spent|spending)',
    send: '(?:send|sends|sent|sending)',
    understand: '(?:understand|understands|understood|understanding)',
    break: '(?:break|breaks|broke|broken|breaking)',
    grow: '(?:grow|grows|grew|grown|growing)',
    lose: '(?:lose|loses|lost|losing)',
    pay: '(?:pay|pays|paid|paying)',
    put: '(?:put|puts|putting)',
    read: '(?:read|reads|reading)',
    rise: '(?:rise|rises|rose|risen|rising)',
    sell: '(?:sell|sells|sold|selling)',
    show: '(?:show|shows|showed|shown|showing)',
    sing: '(?:sing|sings|sang|sung|singing)',
    sleep: '(?:sleep|sleeps|slept|sleeping)',
    swim: '(?:swim|swims|swam|swum|swimming)',
    win: '(?:win|wins|won|winning)',
    face: '(?:face|faces|faced|facing)',
    use: '(?:use|uses|used|using)',
    move: '(?:move|moves|moved|moving)',
    live: '(?:live|lives|lived|living)',
    arrive: '(?:arrive|arrives|arrived|arriving)',
    like: '(?:like|likes|liked|liking)',
    love: '(?:love|loves|loved|loving)',
    hope: '(?:hope|hopes|hoped|hoping)',
    decide: '(?:decide|decides|decided|deciding)',
    invite: '(?:invite|invites|invited|inviting)',
    improve: '(?:improve|improves|improved|improving)',
    practise: '(?:practise|practises|practised|practising)',
    practice: '(?:practice|practices|practiced|practicing)',
    prepare: '(?:prepare|prepares|prepared|preparing)',
  };
  if (irregulars[t]) return irregulars[t];
  const esc = escapeReWord(t);
  if (t.endsWith('ie')) {
    const base = escapeReWord(t.slice(0, -2));
    return `(?:${esc}|${esc}s|${esc}d|${base}ying)`;
  }
  if (t.endsWith('e') && !t.endsWith('ee') && !t.endsWith('oe')) {
    const base = escapeReWord(t.slice(0, -1));
    return `(?:${esc}|${esc}s|${base}ed|${base}ing)`;
  }
  if (t.endsWith('y') && !/[aeiou]y$/.test(t)) {
    const base = escapeReWord(t.slice(0, -1));
    return `(?:${esc}|${base}ies|${base}ied|${esc}ing)`;
  }
  if (/[^aeiou][aeiou][bcdfghlmnprstvwz]$/.test(t) && !/(?:w|x|y)$/.test(t)) {
    const dbl = escapeReWord(t + t.slice(-1));
    return `(?:${esc}|${esc}s|${esc}es|${esc}ed|${dbl}ed|${esc}ing|${dbl}ing)`;
  }
  return `(?:${esc}|${esc}s|${esc}es|${esc}ed|${esc}ing)`;
}

function phraseMatchPattern(needle) {
  const tokens = collapse(needle).toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return '';
  // Inflect the first token (main verb) and allow a simple plural on the last noun token.
  return tokens.map((tok, i) => {
    if (i === 0) return tokenInflectionPattern(tok);
    if (i === tokens.length - 1 && tokens.length > 1) {
      // noun-ish tail: allow simple plural/singular alternation
      const esc = escapeReWord(tok);
      if (tok.endsWith('s')) return `(?:${esc}|${escapeReWord(tok.slice(0, -1))})`;
      return `(?:${esc}|${esc}s|${esc}es)`;
    }
    return escapeReWord(tok);
  }).join('\\s+');
}

function matchesTargetPhrase(text, phrase) {
  const source = collapse(text).toLowerCase();
  const needle = collapse(phrase).toLowerCase();
  if (!needle) return false;
  const body = phraseMatchPattern(needle);
  if (!body) return false;
  const re = new RegExp(`(^|[^\\p{L}\\p{N}_])${body}(?=$|[^\\p{L}\\p{N}_])`, 'iu');
  return re.test(source);
}

function hasWholeWord(text, word) {
  const source = collapse(text).toLowerCase();
  const needle = collapse(word).toLowerCase();
  if (!needle) return false;
  const re = new RegExp(`(^|[^\\p{L}\\p{N}_])${escapeReWord(needle)}(?:s|es)?(?=$|[^\\p{L}\\p{N}_])`, 'iu');
  return re.test(source);
}

function findConfusionInText(text, target) {
  const source = collapse(text).toLowerCase();
  const confusions = TARGET_WORD_CONFUSIONS.get(collapse(target).toLowerCase()) ?? [];
  for (const candidate of confusions) {
    const re = new RegExp(`(^|[^\\p{L}\\p{N}_])${escapeReWord(candidate)}(?=$|[^\\p{L}\\p{N}_])`, 'iu');
    const m = source.match(re);
    if (m) {
      // return the actual-cased form from the original text
      const origRe = new RegExp(`(^|[^\\p{L}\\p{N}_])(${escapeReWord(candidate)})(?=$|[^\\p{L}\\p{N}_])`, 'iu');
      const om = collapse(text).match(origRe);
      return om ? om[2] : candidate;
    }
  }
  return null;
}

/**
 * Deterministic target-word report (Task 34 F5). Counts task target words used
 * correctly and suggests swaps for missing/confused ones.
 */

/**
 * F5: detect a clearly missing required "now" part (e.g. final "how things are now" sentence).
 * Conservative: only flags when a required point asks for a present/now ending and the tail
 * of the text contains no now marker and no present-life closing.
 */
export function missingRequiredNowPart(text, requiredPoints = []) {
  const points = Array.isArray(requiredPoints) ? requiredPoints : [];
  if (points.length === 0) return [];
  const source = String(text ?? '');
  const lower = source.toLowerCase();
  const sentences = source.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
  const tail = sentences.slice(-2).join(' ').toLowerCase();
  const tailChars = lower.slice(Math.floor(lower.length * 0.6));
  const missing = [];
  for (const rp of points) {
    const p = String(rp ?? '').trim();
    if (!p) continue;
    const pl = p.toLowerCase();
    if (/\bnow\b|\bthese days\b|\bnowadays\b|\bat the moment\b|\btoday\b|\bpresent\b/.test(pl)
      && /how things|final|end|close|paragraph|sentence|life now|what .* do now|right now/.test(pl)) {
      const hasNowMarker = /\b(now|these days|nowadays|at the moment|at present|today|currently|right now|at this moment)\b/i.test(tail)
        || /\b(now|these days|nowadays|at the moment|at present|today|currently|right now|at this moment)\b/i.test(tailChars);
      const hasPresentClose = /\b(i (?:am|'m|live|work|study|have|feel|enjoy|love|like|go|try|keep|don't|do n't)|my life is|things are|we (?:live|are|have))\b/i.test(tail);
      if (!hasNowMarker && !hasPresentClose) missing.push(p);
    }
  }
  return missing;
}
/** Where a text uses every main word of a target phrase close together, in any
 * order and form: "the biggest challenge I faced" uses "face a challenge". */
function targetPhraseUse(text, target) {
  const main = (collapse(target).toLowerCase().match(/[a-z']+/g) ?? [])
    .filter((word) => !/^(?:a|an|the|to|of|in|on|at|for|with|my|your|someone|something|sb|sth|be|and|or)$/.test(word));
  if (main.length < 2) return null;
  for (const sentence of collapse(text).match(/[^.!?]+/g) ?? []) {
    const words = [...sentence.matchAll(/[\p{L}]+(?:['’][\p{L}]+)*/gu)];
    const places = main.map((word) => words.findIndex((match) => match[0].toLowerCase() === word || hasWholeWord(match[0], word) || sameWordStem(match[0].toLowerCase(), word) || matchesTargetPhrase(match[0], word)));
    if (places.some((place) => place < 0) || new Set(places).size < places.length) continue;
    const last = Math.max(...places);
    let first = Math.min(...places);
    if (last - first > 5) continue;
    // Quote the whole noun phrase: "the biggest challenge I faced".
    for (let step = 1; step <= 2; step += 1) if (/^(?:the|a|an|my|our|your|their)$/i.test(words[first - step]?.[0] ?? '')) { first -= step; break; }
    return collapse(sentence.slice(words[first].index, (words[last].index ?? 0) + words[last][0].length));
  }
  return null;
}

/** A short quote of the corrected words around a one-word target. */
function wordInContext(text, target) {
  const source = collapse(text);
  const match = new RegExp(`(?:\\b(?:the|a|an|my|our|your|their)\\s+(?:[\\p{L}]+\\s+)?)?${phraseMatchPattern(collapse(target).toLowerCase())}(?![\\p{L}])`, 'iu').exec(source);
  return match ? match[0].trim() : collapse(target);
}

/**
 * @param {string} learnerText
 * @param {string[]} [targetKeywords]
 * @param {any[]} [corrections]
 * @param {{ correctedText?: string }} [options] the text with every kept fix, so
 *   a target word used with a slip still counts as used (Task 44 · 6)
 */
export function targetWordFeedback(learnerText, targetKeywords = [], corrections = [], { correctedText = '' } = {}) {
  const words = (Array.isArray(targetKeywords) ? targetKeywords : [])
    .map((w) => collapse(w).toLowerCase())
    .filter(Boolean);
  // Dedupe while preserving order.
  const seen = new Set();
  const unique = [];
  for (const w of words) { if (!seen.has(w)) { seen.add(w); unique.push(w); } }
  if (unique.length === 0) return null;

  const text = collapse(learnerText);
  const textWords = text.toLowerCase().match(/[a-z']+/g) ?? [];
  const used = [];
  const missing = [];
  // H4: the learner's own wrong form, found directly in their text.
  const ownNearMiss = new Map();
  const checkForm = [];
  for (const word of unique) {
    // F3: accept inflected word/phrase forms too (faced/facing a challenge; got used to).
    const own = targetPhraseUse(text, word);
    if (hasWholeWord(text, word) || matchesTargetPhrase(text, word) || own) {
      used.push(word);
      // Used, but a fix falls inside it: "chalenge I face" → "challenge I faced".
      const better = correctedText && own ? targetPhraseUse(correctedText, word) : null;
      if (better && collapse(better).toLowerCase() !== collapse(own).toLowerCase()) checkForm.push([word, better]);
      continue;
    }
    if (correctedText && !findConfusionInText(text, word)) {
      const better = targetPhraseUse(correctedText, word)
        ?? (matchesTargetPhrase(correctedText, word) || hasWholeWord(correctedText, word) ? wordInContext(correctedText, word) : null);
      if (better) {
        used.push(word);
        checkForm.push([word, better]);
        continue;
      }
    }
    // Known confusion word present in the text is a swap, never a use — it is
    // checked first so "destiny" cannot count as the family of "destination".
    if (findConfusionInText(text, word)) {
      missing.push(word);
      continue;
    }
    // H4: a wrong derivation of a missing target (motivate for the noun
    // motivation) is named as the learner's near-miss, not counted as used.
    const wrongForm = findNearMissWord(textWords, word);
    if (wrongForm) {
      missing.push(word);
      ownNearMiss.set(word, wrongForm);
      continue;
    }
    // H4: other forms of the same word family do count (flexible for
    // flexibility, motivated for motivation).
    if (textWords.some((candidate) => candidate !== word && sameWordStem(candidate, word))) {
      used.push(word);
      continue;
    }
    missing.push(word);
  }

  const swaps = [];
  for (const target of missing) {
    // 1) Correction that introduces the target word (learner used a wrong form).
    const corr = (Array.isArray(corrections) ? corrections : []).find((c) => {
      const corrText = collapse(c?.corrected_sentence || '');
      const origText = collapse(c?.original || '');
      return matchesTargetPhrase(corrText, target) && !matchesTargetPhrase(origText, target);
    });
    if (corr) {
      const orig = collapse(corr.original || '').trim();
      // Extract the likely wrong word/phrase from original if it's short.
      const origWords = orig.split(/\s+/).filter(Boolean);
      const wrong = origWords.find((w) => {
        const wl = w.toLowerCase().replace(/[^a-z]/g, '');
        const tl = target.toLowerCase().split(/\s+/)[0].replace(/[^a-z]/g, '');
        return wl && tl && wl !== tl && (tl.startsWith(wl.slice(0, 3)) || wl.startsWith(tl.slice(0, 3)) || levenshteinLite(wl, tl) <= 3);
      }) || (origWords.length <= 4 ? orig : null);
      if (wrong) {
        swaps.push(`${wrong.replace(/^[^a-zA-Z]+|[^a-zA-Z]+$/g, '')} → ${target}`);
        continue;
      }
    }
    // 2) Known confusion word present in text.
    const confusion = findConfusionInText(text, target);
    if (confusion) {
      swaps.push(`${confusion} → ${target}`);
      continue;
    }
    // 3) H4: the learner's own near-miss form, without any AI correction.
    const own = ownNearMiss.get(target);
    if (own) swaps.push(`${own} → ${target}`);
  }

  const usedCount = used.length;
  const total = unique.length;
  let message = `You used ${usedCount} of ${total} target word${total === 1 ? '' : 's'}${usedCount > 0 ? `: ${used.join(', ')}` : ''}.`;
  for (const [word, better] of checkForm.slice(0, 3)) message += ` You used '${word}' — check the form: ${/^(?:The|A|An|My|Our|It|We|He|She|They)\b/.test(better) ? better[0].toLowerCase() + better.slice(1) : better}.`;
  if (swaps.length > 0) {
    message += ` Try: ${swaps.join(', ')}.`;
  } else if (missing.length > 0 && usedCount < total) {
    message += ` Try to use: ${missing.join(', ')}.`;
  }
  return { usedCount, total, used, missing, swaps, checkForm: checkForm.map(([word, better]) => ({ word, better })), message };
}

/** H4: word families and the learner's own near-miss forms. */
const WORD_FAMILY_SUFFIXES = [
  'ation', 'ition', 'ment', 'ness', 'ility', 'ity', 'ance', 'ence',
  'ible', 'able', 'ive', 'ical', 'ous', 'ies', 'ing', 'ed', 'es', 'ly',
  'er', 'or', 'al', 'ate', 'ise', 'ize', 'ion', 'le', 'y', 'e', 's',
];

function wordStemVariants(word) {
  const lower = String(word ?? '').toLowerCase();
  const variants = new Set([lower]);
  for (const suffix of WORD_FAMILY_SUFFIXES) {
    if (lower.length - suffix.length >= 4 && lower.endsWith(suffix)) {
      variants.add(lower.slice(0, -suffix.length));
    }
  }
  return variants;
}

/** True when two forms share a stem (motivate/motivation, flexible/flexibility). */
function sameWordStem(a, b) {
  const left = wordStemVariants(a);
  for (const variant of wordStemVariants(b)) {
    if (left.has(variant)) return true;
  }
  return false;
}

/**
 * The learner's own wrong form for a missing target: either a base verb where
 * a noun is required ("more motivate" for "motivation") or a typo of the
 * target itself ("flexibilty" for "flexibility"). Other same-stem forms are
 * word-family uses, not near-misses.
 */
function findNearMissWord(textWords, target) {
  const tl = String(target ?? '').toLowerCase();
  const nominal = /(ion|tion|sion|ment|ness|ity|ance|ence)$/.test(tl);
  for (const candidate of textWords) {
    if (candidate === tl) continue;
    if (nominal && /(ate|ise|ize|ify)$/.test(candidate) && sameWordStem(candidate, tl)) return candidate;
  }
  if (tl.length >= 5) {
    for (const candidate of textWords) {
      if (candidate === tl || candidate.length < 4) continue;
      if (!sameWordStem(candidate, tl)
        && candidate.slice(0, 4) === tl.slice(0, 4)
        && levenshteinLite(candidate, tl) <= 2) return candidate;
    }
  }
  return null;
}

function levenshteinLite(a, b) {
  if (a === b) return 0;
  if (!a || !b) return Math.max(a.length, b.length);
  if (Math.abs(a.length - b.length) > 4) return 99;
  const m = a.length, n = b.length;
  const dp = Array.from({ length: m + 1 }, (_, i) => i);
  for (let j = 1; j <= n; j++) {
    let prev = dp[0];
    dp[0] = j;
    for (let i = 1; i <= m; i++) {
      const tmp = dp[i];
      dp[i] = a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, dp[i], dp[i - 1]);
      prev = tmp;
    }
  }
  return dp[m];
}

export function selectCorrections(rawList, { learnerText = '', targetGrammar = '', prompt = '', targetCategories = /** @type {any[]} */ ([]), candidateSpans = /** @type {string[]} */ ([]), limit = MAX_MAIN_POINTS } = {}) {
  const list = Array.isArray(rawList) ? rawList : [];
  const profile = targetProfile(targetGrammar, targetCategories);
  /** @type {any[]} */
  const checked = [];
  /** @type {any[]} */
  const rejected = [];
  for (const raw of list.slice(0, MAX_CORRECTION_CANDIDATES)) {
    const result = checkMainPoint(raw, { learnerText, targetGrammar, prompt });
    if (result.ok) {
      const original = collapse(result.item.original).toLowerCase();
      const finderMatch = candidateSpans.some((span) => {
        const candidate = collapse(span).toLowerCase();
        return candidate && (candidate.includes(original) || original.includes(candidate));
      });
      checked.push(finderMatch ? { ...result.item, targetPriority: 0 } : result.item);
    }
    else {
      rejected.push({ reason: result.reason, original: collapse(raw?.original) });
      if (['unexplained_change', 'too_many_words', 'multi_point', 'content_lemma_changed', 'plural_to_singular', 'meaning_changed', 'task_tip_only'].includes(result.reason)) {
        const localRaw = result.reason === 'task_tip_only' ? { ...raw, corrected_sentence: withoutOptionalWordChoices(raw?.original, raw?.corrected_sentence) } : raw;
        const aligned = extractCorrectionEdits(localRaw, learnerText).edits;
        const atomic = atomicGrammarRepairs(localRaw?.original, localRaw?.corrected_sentence, learnerText);
        // Don't apply two overlapping extractions of the same local repair.
        const nonOverlapping = aligned.filter((fix) => !atomic.some((known) => {
          const a = String(learnerText).toLowerCase().indexOf(fix.original.toLowerCase());
          const b = String(learnerText).toLowerCase().indexOf(known.original.toLowerCase());
          return a >= 0 && b >= 0 && a < b + known.original.length && b < a + fix.original.length;
        }));
        for (const fix of [...atomic, ...nonOverlapping]) {
          const part = checkMainPoint({ ...fix, explanation: raw?.explanation || fix.explanation }, { learnerText, targetGrammar, prompt });
          if (part.ok) checked.push({ ...part.item, explanation: fix.explanation });
        }
      }
    }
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
  const corePriority = (item) => {
    // Meaning comes before target grammar; correct spelling is still a note.
    if (isMeaningChange(item) || item.severity === 'major') return 0;
    if (Number.isInteger(item.targetPriority)) return 1;
    if (item.kind === 'structure' || item.error_category === 'subject_verb') return 2;
    return 3;
  };
  const ranked = unique
    .map((item) => ({ item, tier: pointTier(item, profile) }))
    .sort((a, b) =>
      corePriority(a.item) - corePriority(b.item)
      || (a.item.targetPriority ?? 99) - (b.item.targetPriority ?? 99)
      || a.tier - b.tier
      || a.item.position - b.item.position,
    );
  const accepted = ranked.slice(0, Math.max(0, limit)).map(({ item, tier }) => ({ ...item, tier }));
  return { accepted, rejected, truncated: list.length > MAX_CORRECTION_CANDIDATES };
}

function mainPointGroup(item) {
  if (item.kind === 'structure') return 'sentence_boundaries';
  if (['tense', 'subject_verb', 'modal_verb'].includes(item.error_category)) return 'verb_forms';
  if (item.error_category === 'preposition') return 'prepositions';
  if (item.error_category === 'connector' || item.kind === 'punctuation') return 'organisation';
  if (VOCAB_CATEGORIES.has(item.error_category)) return 'vocabulary';
  return 'other';
}

/**
 * Choose teaching points without showing the same kind of fix three times.
 * The full accepted list is still used to build Corrected.
 */
export function selectMainCorrections(corrections, limit = MAX_MAIN_POINTS) {
  const max = Math.max(0, limit);
  if (!max) return [];
  const eligible = (Array.isArray(corrections) ? corrections : []).filter((item) => item.kind !== 'spelling');
  const chosen = [];
  const usedGroups = new Set();
  for (const item of eligible) {
    const group = mainPointGroup(item);
    const targeted = Number.isInteger(item.targetPriority);
    if (!targeted && usedGroups.has(group)) continue;
    chosen.push(item);
    usedGroups.add(group);
    if (chosen.length >= max) return chosen;
  }
  for (const item of eligible) {
    if (chosen.includes(item)) continue;
    chosen.push(item);
    if (chosen.length >= max) break;
  }
  return chosen;
}

/** A main point's words for the learner: "Your words → Better". */
export function mainPointsOf(corrections) {
  return selectMainCorrections(corrections);
}

/* ------------------------------------------------------------------------ */
/* Make it B2                                                                */
/* ------------------------------------------------------------------------ */

export const MAX_B2_UPGRADES = 3;
const PASSIVE_PATTERN = /\b(?:am|is|are|was|were|be|been|being)\s+(?:\w+\s+)?(?:\w+(?:ed|en)|built|held|made|known|seen|given|taken|written|found|called|shown|kept|told|run|done|watched)\b/i;
const RELATIVE_PATTERN = /\b(?:which|who|whose|where|that)\b/i;
const COMPARATIVE_PATTERN = /\b(?:\w+er\s+than|more\s+\w+\s+than|less\s+\w+\s+than|(?:the\s+)?(?:most|least)\s+\w+|\w+est\b)/i;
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
    if (!word || isFunctionWord(word) || MODEL_STRUCTURE_WORDS.has(word)) return true;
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
    const removed = hunk.removed.map(lenientKey).filter((word) => word && !isFunctionWord(word));
    const added = hunk.added.map(lenientKey).filter((word) => word && !isFunctionWord(word));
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
      if (!key || isFunctionWord(key) || PARTICIPLE_WORDS.has(key)) return false;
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
  // The learner's paragraphs stay as they are (Task 44 · 4).
  let text = String(correctedText ?? '').trim();
  for (const upgrade of upgrades) {
    const index = text.indexOf(upgrade.original);
    if (index < 0) continue;
    text = `${text.slice(0, index)}${upgrade.b2}${text.slice(index + upgrade.original.length)}`;
  }
  return text;
}

export { collapse as normaliseSpaces };
