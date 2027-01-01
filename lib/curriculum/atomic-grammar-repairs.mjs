/** Small, context-preserving grammar repairs that may be extracted from a
 * model's broader proposal. Never use fixture expectations as input. */
import { ingForm, participleFor, regularPastForm, verbForPast } from './past-participles.mjs';
import { droppedSubject } from '../b1b2/subject-guard.mjs';
import { withoutNounTimes } from './noun-time.mjs';
import { NOT_ED_FORM } from './must-guess.mjs';

const key = value => String(value).toLowerCase().replace(/[’]/g, "'").replace(/[^\p{L}\p{N}'\s]/gu, '').replace(/\s+/g, ' ').trim();

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** The occurrence of a pattern in `after` closest to the original match, so a
 * sentence with two similar fixes is repaired at the right place. */
function nearest(after, pattern, fromIndex) {
  let best = null;
  for (const match of after.matchAll(pattern)) {
    if (best === null || Math.abs((match.index ?? 0) - fromIndex) < Math.abs((best.index ?? 0) - fromIndex)) best = match;
  }
  return best;
}

/** A modal takes a base verb, so these after a modal are errors ("can bought").
 * Shared with the always-on finder in week-grammar-candidates.mjs. */
export const MODAL_IRREGULAR_PAST = 'went|bought|ate|saw|did|had|made|took|gave|got|said|told|found|thought|knew|felt|left|brought|taught|caught|began|broke|chose|came|drove|flew|grew|heard|held|kept|lost|met|paid|ran|sang|sat|spoke|stole|wore|wrote|read|led|sold|sent|spent|built|swam|woke|shot|shut|set|cut|put|hit|cost|spread|forgot|drank|swore|tore|wound';

/** Common base verbs that need the past simple after a finished past time. */
export const PAST_CONTEXT_VERBS = 'go|spend|visit|take|make|buy|see|meet|eat|leave|arrive|stay|walk|drive|travel|want|like|love|hope|think|decide|find|pay|cost|enjoy|miss|get|give|show|say|tell|ask|help|clean|cook|try|start|finish|plan|book|run|write|send|bring|keep|feel|hear|know|choose|teach|drink|sleep|stand|sit|lose|build|hold|call|begin|break|change|move|live|work|play|watch|wash|open|close|invite|happen|include|offer|prefer|prepare|promise|realise|remain|repair|require|return|reach';

/** A finished past time expression — the context a present-verb repair needs. */
export const PAST_TIME_MARKER = /\b(?:last (?:spring|summer|autumn|fall|winter|year|month|week|weekend|night)|(?:two|three|four|five|six|seven|ten|\d+) (?:days|weeks|months|years) ago|yesterday)\b/i;

/** Split text into clauses. A clause ends at sentence punctuation, a comma,
 * a semicolon, or a coordinating conjunction that introduces a new subject
 * ("…, and I live here since three years"). Clause-scoped repairs may only
 * change the clause that carries their trigger, never a neighbouring one. */
export function clauseSpans(text) {
  const source = String(text ?? '');
  const spans = [];
  let start = 0;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    const atBoundary = /[.!?;]/.test(char)
      || (char === ',' && !/\d/.test(source[index - 1] ?? '') && !/\d/.test(source[index + 1] ?? ''))
      || (char === ':' && /\s/.test(source[index - 1] ?? ''));
    if (atBoundary) {
      spans.push([start, index + 1]);
      start = index + 1;
    }
  }
  if (start < source.length) spans.push([start, source.length]);
  return spans;
}

/** The single clause range that contains [from, to), or null when the range
 * crosses a clause boundary. */
export function clauseRangeFor(text, from, to) {
  const source = String(text ?? '');
  for (const [start, end] of clauseSpans(source)) {
    if (from >= start && to <= end) return { start, end };
  }
  return null;
}

/** A "now" or routine marker that vetoes a present-perfect rewrite of a
 * present-simple verb. "Right now, I live in Barcelona" is correct English;
 * only the clause with the duration (for/since + period) takes the present
 * perfect. */
export const NOW_OR_ROUTINE_MARKER = /\b(?:right\s+now|now|at\s+the\s+moment|currently|these\s+days|every\s+day|each\s+day|usually|always|normally|generally)\b/i;

/** A fronted time phrase ("Yesterday, …", "Every day, …") modifies the clause
 * that follows it in the same sentence. */
const FRONTED_TIME_PHRASE = /^\s*(?:(?:right\s+now|now|at\s+the\s+moment|currently|these\s+days|yesterday)|(?:last|this)\s+(?:spring|summer|autumn|fall|winter|year|month|week|weekend|night)|(?:two|three|four|five|six|seven|ten|\d+)\s+(?:days|weeks|months|years)\s+ago|every\s+day|each\s+day|every\s+(?:morning|evening|weekend)|usually|always|normally|generally)\s*[,:]?\s*$/i;

const endsSentence = (value) => /[.!?]["'”’)]?\s*$/.test(String(value ?? ''));

/** The clauses of `text` that sit inside a finished-past-time frame. A marker
 * governs the clause that carries it, the clause right after a fronted time
 * phrase ("Yesterday, …"), and a coordinated clause ("…, and I eat …") unless
 * that clause has its own routine/now marker. So "Every day I eat breakfast,
 * but yesterday I eat nothing." never rewrites the routine clause, and a
 * marker in one clause never licenses a rewrite in another. */
export function pastTimeClauses(text) {
  // Task 50: "your help last week" says which help; it dates no verb.
  const source = withoutNounTimes(text);
  const clauses = clauseSpans(source).map(([start, end]) => ({ start, end, text: source.slice(start, end) }));
  const ownMarker = clauses.map((clause) => PAST_TIME_MARKER.test(clause.text));
  const flags = [...ownMarker];
  for (let index = 1; index < clauses.length; index += 1) {
    const clause = clauses[index];
    const previous = clauses[index - 1];
    if (endsSentence(previous.text) || flags[index]) continue;
    if (NOW_OR_ROUTINE_MARKER.test(clause.text)) continue;
    const frontedPast = FRONTED_TIME_PHRASE.test(previous.text) && ownMarker[index - 1];
    const coordinated = /^\s*(?:and|or|but|so)\b/i.test(clause.text) && flags[index - 1];
    if (frontedPast || coordinated) flags[index] = true;
  }
  return { clauses, flags };
}

/** True when [from, to) sits inside one clause whose past-time frame is
 * licensed. */
function pastTimeLicensed(source, from, to) {
  const { clauses, flags } = pastTimeClauses(source);
  const index = clauses.findIndex((clause) => from >= clause.start && to <= clause.end);
  return index >= 0 && flags[index];
}

/** Locate a match of `before` inside the wider context text. Returns null when
 * the span is absent or ambiguous; the caller then fails closed. */
function matchLocation(wide, before, match) {
  const needle = String(before ?? '');
  if (!needle.trim()) return null;
  const lowerWide = wide.toLowerCase();
  const lowerNeedle = needle.toLowerCase();
  const at = lowerWide.indexOf(lowerNeedle);
  if (at < 0 || lowerWide.indexOf(lowerNeedle, at + 1) >= 0) return null;
  const from = at + (match.index ?? 0);
  return { from, to: from + match[0].length };
}

const IRREGULAR_PAST_FORMS = new Set(MODAL_IRREGULAR_PAST.split('|'));

function isPastForm(verb) {
  const value = String(verb ?? '').toLowerCase();
  if (IRREGULAR_PAST_FORMS.has(value)) return true;
  const known = participleFor(value);
  if (known && (known.past === value || known.past?.split(' / ').includes(value))) return true;
  return /ed$/.test(value);
}

/** True when `past` is the past simple of `base` — never another verb's past.
 * The model may merge "…and I eat…" into "…and ate…", so a neighbouring
 * "I went" must not be borrowed to repair "I eat". */
function isPastOf(base, past) {
  const from = String(base ?? '').toLowerCase();
  const to = String(past ?? '').toLowerCase();
  if (!from || !to) return false;
  if (to === regularPastForm(from)) return true;
  const known = participleFor(from);
  if (known && (known.base === from || known.past === from)) {
    const forms = String(known.past ?? '').split(' / ').map((form) => form.trim());
    return forms.includes(to);
  }
  return verbForPast(to)?.base === from;
}

function possibleBaseFormsForIng(value) {
  const word = String(value ?? '').toLowerCase();
  if (!word.endsWith('ing')) return [];
  const stem = word.slice(0, -3);
  const candidates = new Set([stem, `${stem}e`]);
  if (/(.)\1$/.test(stem)) candidates.add(stem.slice(0, -1));
  if (word.endsWith('ying')) candidates.add(`${word.slice(0, -4)}ie`);
  return [...candidates].filter(base => base.length > 1 && ingForm(base) === word);
}

function coordinatedBareGerundFix(match, corrected, contextText, before) {
  const subject = match[1].toLowerCase();
  const source = String(contextText ?? before);
  const original = String(before ?? '');
  const at = source.toLowerCase().indexOf(original.toLowerCase());
  if (at < 0 || source.toLowerCase().indexOf(original.toLowerCase(), at + 1) >= 0) return '';
  const targetAt = at + (match.index ?? 0);
  const prefix = source.slice(0, targetAt + match[1].length);
  const auxiliaries = 'am|is|are|was|were|be|been|being|do|does|did|have|has|had|will|would|can|could|should|must|may|might';
  const priorPattern = new RegExp('\\b' + subject + '\\s+(?!(?:' + auxiliaries + ')\\b)([a-z]+)\\b[^,.!?]{0,60}\\b(?:and|or)\\s+' + subject + '\\s*$', 'i');
  const prior = priorPattern.exec(prefix);
  if (!prior || /(?:ing|ed)$/i.test(prior[1]) || isPastForm(prior[1])) return '';
  const baseForms = possibleBaseFormsForIng(match[2]);
  if (!baseForms.length) return '';
  const alternatives = baseForms.map(escapeRegExp).join('|');
  const proposed = new RegExp('\\b' + escapeRegExp(match[1]) + '\\s+(' + alternatives + ')\\b', 'gi');
  return nearest(corrected, proposed, match.index ?? 0)?.[0] ?? '';
}

export function atomicGrammarRepairs(original, corrected, contextText) {
  const before = String(original ?? ''), after = String(corrected ?? '');
  const rules = [
    { pattern: /\b(I|you|we|they)\s+([a-z]+ing)\b/gi, make: m => coordinatedBareGerundFix(m, after, contextText, before), explanation: 'Use the present-simple base verb to match the first verb in this coordinated alternative.', category: 'tense' },
    { pattern: /\b(goal\s+is)\s+(?!to\b)([a-z]+)\b/gi, make: m => `${m[1]} to ${m[2]}`, explanation: 'Use to before the base verb after goal is.', category: 'word_order' },
    { pattern: /\b(when|as soon as)\s+(I|we|you|they|he|she|it)\s+will\s+([a-z]+)\b/gi, make: m => `${m[1]} ${m[2]} ${m[3]}`, explanation: 'Use the present simple after when for a future time.', category: 'tense' },
    { pattern: /\b(can|could|will|would|should|must)\s+to\s+([a-z]+)\b/gi, make: m => `${m[1]} ${m[2]}`, explanation: 'Use the base verb after a modal, without to (can buy, not can to buy).', category: 'modal_verb' },
    { pattern: new RegExp(`\\b(can|could|will|would|should|must)\\s+([a-z]+ing|${NOT_ED_FORM}[a-z]+ed)\\b`, 'gi'), make: m => {
      const found = nearest(after, new RegExp(`\\b${m[1]}\\s+([a-z]+)\\b`, 'gi'), m.index ?? 0);
      return found ? `${m[1]} ${found[1]}` : '';
    }, explanation: 'Use the base verb after a modal (can buy, not can buying).', category: 'modal_verb' },
    // B1/D1: the modal finder also flags irregular pasts, so the repair must
    // authorise the same shape ("you can bought" → "you can buy").
    { pattern: new RegExp(`\\b(can|could|may|might|must|shall|should|will|would)\\s+(${MODAL_IRREGULAR_PAST})\\b`, 'gi'), make: m => {
      const found = nearest(after, new RegExp(`\\b${m[1]}\\s+([a-z]+)\\b`, 'gi'), m.index ?? 0);
      return found ? found[0] : '';
    }, explanation: 'After a modal use the base verb, not a past form (can buy, not bought).', category: 'modal_verb' },
    { pattern: /\b(will)\s+cook\s+cooking\b/gi, make: m => `${m[1]} cook`, explanation: 'Use cook after will, not cook cooking.', category: 'tense' },
    { pattern: /\bpeople\s+who\s+likes\b/gi, make: () => 'people who like', explanation: 'Use like with the plural subject people.', category: 'subject_verb' },
    { pattern: /\bthis\s+make\b/gi, make: m => `${m[0].slice(0, 4)} makes`, explanation: 'Use makes with the singular subject this.', category: 'subject_verb' },
    { pattern: /\bwas\s+become\b/gi, make: () => 'became', explanation: 'Use became for the past simple, without was.', category: 'tense' },
    { pattern: /\bbuyed\b/gi, make: () => 'bought', explanation: 'The past form of buy is bought.', category: 'tense' },
    { pattern: /\bmore\s+better\b/gi, make: () => 'better', explanation: 'Use better without more.', category: 'other' },
    { pattern: /\bmore\s+hard\b/gi, make: () => 'harder', explanation: 'Use harder as the comparative form of hard.', category: 'other' },
    { pattern: /\bmore\s+(quiet|cheap|nice|pretty|easy|happy|big|hot)\s+than\b/gi, make: m => {
      const forms = { quiet: 'quieter', cheap: 'cheaper', nice: 'nicer', pretty: 'prettier', easy: 'easier', happy: 'happier', big: 'bigger', hot: 'hotter' };
      return `${forms[m[1].toLowerCase()]} than`;
    }, explanation: 'Use the -er comparative form with this short adjective.', category: 'other' },
    { pattern: /\b(?:the\s+most|most)\s+(quiet|cheap|nice|pretty|easy|happy|big|hot)\b/gi, make: m => {
      const forms = { quiet: 'quietest', cheap: 'cheapest', nice: 'nicest', pretty: 'prettiest', easy: 'easiest', happy: 'happiest', big: 'biggest', hot: 'hottest' };
      return `${/^the\b/i.test(m[0]) ? 'the ' : ''}${forms[m[1].toLowerCase()]}`;
    }, explanation: 'Use the -est superlative form with this short adjective.', category: 'other' },
    { pattern: /\bthe\s+better\s+([a-z]+)\b/gi, make: m => `the best ${m[1]}`, explanation: 'Best is the superlative form of good.', category: 'other' },
    { pattern: /\bwould\s*(?:,|-)?\s*([a-z]+)ing\b/gi, make: () => {
      const found = /\bwould\s+([a-z]+)\b/i.exec(after);
      return found ? `would ${found[1]}` : '';
    }, explanation: 'Use would plus the base verb for a past habit.', category: 'tense' },
    // The duration trigger and its repair stay inside one clause: a comma ends
    // the search, so "Right now, I live in Barcelona, Spain, and I live here
    // since three years." only ever rewrites the clause with "since three
    // years", never the correct "I live in Barcelona" beside it.
    // Hotfix 41c: third-person subjects ("She works here since 2020") and a
    // past simple with since ("I lived there since three years") need the
    // present perfect too; a past simple with for ("I lived there for three
    // years") is correct English and is left alone.
    { pattern: /\b(I|you|we|they|he|she)\s+(live|lives|lived|work|works|worked|know|knows|knew|study|studies|studied|stay|stays|stayed|wait|waits|waited)\b[^,.!?]{0,45}\b(for|since)\s+[^,.!?]{1,30}/gi, make: m => {
      const subject = m[1].toLowerCase();
      if (/(?:ed|knew)$/i.test(m[2]) && m[3].toLowerCase() !== 'since') return '';
      const form = subject === 'i' ? "(?:i've|i have)" : /^(?:he|she)$/.test(subject) ? `${subject}(?:'s| has)` : `${subject}(?:'ve| have)`;
      const usesSinceWithDuration = m[3].toLowerCase() === 'since'
        && /\bsince\s+(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|a|an)\s+(?:days?|weeks?|months?|years?)\b/i.test(m[0]);
      const targetPreposition = usesSinceWithDuration ? 'for' : m[3];
      // The repaired clause is found inside one clause too: a bare "and" joins
      // two clauses ("Since then, I've made good friends and I've lived here
      // for three years now"), so the search may not run across it and put the
      // good clause's present perfect on the duration clause.
      const withinClause = '(?:(?![,.!?]|\\s(?:and|or|but|so)\\b).)';
      const foundPattern = '\\b' + form + '\\s+[a-z]+\\b' + withinClause + '{0,45}\\b' + targetPreposition + '\\s+' + withinClause + '{1,30}';
      const found = nearest(after, new RegExp(foundPattern, 'gi'), m.index ?? 0);
      // The learner's span stops at its comma; when the model's rewrite drops
      // that comma the pattern overruns into the next phrase ("two years in an
      // apartment near"). A replacement much longer than the source span is
      // that overrun, not a repair — the narrow proposal carries the fix.
      if (!found || found[0].length > m[0].length + 8) return '';
      return found[0];
    }, explanation: 'Use the present perfect with for or since for a state continuing until now.', category: 'tense' },
    { pattern: /\b(I|you|he|she|it|we|they)\s+never\s+[a-z]+ed\b[^,.!?]{0,45}\bbefore\b/gi, make: m => {
      const found = nearest(after, new RegExp(`\\b${m[1]}\\s+had\\s+never\\s+[a-z]+ed\\b[^,.!?]{0,45}\\bbefore\\b`, 'gi'), m.index ?? 0);
      return found?.[0] ?? '';
    }, explanation: m => `Use had plus the past participle (had ${/\bnever\s+([a-z]+ed)\b/i.exec(m[0])[1].toLowerCase()}) for an earlier past experience.`, category: 'tense' },
    { pattern: /\b(am|is|are|was|were)\s+(build|hold)\b/gi, make: m => {
      const participle = m[2].toLowerCase() === 'build' ? 'built' : 'held';
      return new RegExp(`\\b${m[1]}\\s+${participle}\\b`, 'i').exec(after)?.[0] ?? '';
    }, explanation: 'Use be plus the past participle (was built) in the passive.', category: 'tense' },
    { pattern: /\b(was|were)\s+(cook|clean|drive|help|paint|teach|translate|work)\b/gi, make: m => {
      const progressive = ingForm(m[2].toLowerCase());
      return new RegExp(`\\b${m[1]}\\s+${progressive}\\b`, 'i').exec(after)?.[0] ?? '';
    }, explanation: 'Use was or were plus the -ing form for an action in progress.', category: 'tense' },
    { pattern: /\b(?:intend\s+to|will)\s+[a-z]+ing\b/gi, make: m => {
      const prefix = m[0].match(/^(?:intend\s+to|will)/i)?.[0];
      const found = prefix && new RegExp(`\\b${prefix.replace(/\s+/g, '\\s+')}\\s+([a-z]+)\\b`, 'i').exec(after);
      return found && ingForm(found[1].toLowerCase()) === m[0].split(/\s+/).at(-1).toLowerCase() ? `${prefix} ${found[1]}` : '';
    }, explanation: 'Use the base verb after intend to or will.', category: 'tense' },
    // — B1/D1: repairs for the shapes the profile finders flag —
    // A routine time marker into a bare -ing verb is a present-simple habit.
    { pattern: /\b((?:on (?:mon|tues|wednes|thurs|fri|satur|sun)days?|every day|every (?:morning|evening|weekend)|usually|always))\s+(i|you|we|they|he|she|it)\s+(?!is\b|are\b|was\b|were\b|be\b|have\b|has\b|do\b|does\b|did\b|will\b|would\b|can\b|could\b|should\b|must\b|may\b|might\b|am\b)[a-z]+ing\b/gi, make: m => {
      const found = nearest(after, new RegExp(`\\b${escapeRegExp(m[1])}\\s+${m[2]}\\s+([a-z]+)\\b`, 'gi'), m.index ?? 0);
      return found ? found[0] : '';
    }, explanation: 'Use the present simple for regular activities, not the -ing form.', category: 'tense' },
    // Third conditional and wish: "if/wish + would have" needs had.
    { pattern: /\b(if|wish|if only)\s+(i|you|we|they|he|she|it)\s+would\s+have\b/gi, make: m => {
      const found = nearest(after, new RegExp(`\\b${escapeRegExp(m[1])}\\s+${m[2]}\\s+([a-z]+)\\b`, 'gi'), m.index ?? 0);
      return found && /^had$/i.test(found[1]) ? found[0] : '';
    }, explanation: 'Use had after if or wish for the third conditional, not would have.', category: 'tense' },
    // A present wish takes could/would/were after wish or if only. "would have"
    // belongs to the third-conditional rule above, which spans the whole phrase.
    { pattern: /\b(wish|if only)\s+(i|you|we|they|he|she|it)\s+(can|will|would|is|are|am|has|have)\b(?!\s+have)/gi, make: m => {
      const found = nearest(after, new RegExp(`\\b${escapeRegExp(m[1])}\\s+${m[2]}\\s+([a-z]+)\\b`, 'gi'), m.index ?? 0);
      return found && /^(could|would|were|had|was)$/i.test(found[1]) ? found[0] : '';
    }, explanation: 'After wish or if only use could or the past simple, not can.', category: 'tense' },
    // Be + a bare base verb that is really a participle: the passive is broken.
    { pattern: /\b(am|is|are|was|were)\s+(damage|destroy|flood|burn|ruin)\b/gi, make: m => {
      const found = nearest(after, new RegExp(`\\b${m[1]}\\s+([a-z]+)\\b`, 'gi'), m.index ?? 0);
      return found && /(?:ed|burnt)$/i.test(found[1]) ? found[0] : '';
    }, explanation: 'Use be plus the past participle in the passive (was damaged).', category: 'tense' },
    // "I am agree" — the Spanish "estoy de acuerdo" shape.
    { pattern: /\bi\s+am\s+agree\b/gi, make: m => {
      const found = nearest(after, /\bi\s+([a-z]+)\b/gi, m.index ?? 0);
      return found && /^agree$/i.test(found[1]) ? found[0] : '';
    }, explanation: 'Use I agree; am is not used with agree.', category: 'other' },
    // Negative concord: "I don't know nothing" needs anything/anybody/anywhere.
    { pattern: /\b(do(?:es)?n['’]t|didn['’]t)\s+(know|see|want|have|need|like|say|tell|find|do|get)\s+nothing\b/gi, make: m => {
      const found = nearest(after, new RegExp(`\\b${escapeRegExp(m[1])}\\s+${m[2]}\\s+([a-z]+)\\b`, 'gi'), m.index ?? 0);
      return found && /^(anything|anybody|anywhere)$/i.test(found[1]) ? found[0] : '';
    }, explanation: 'Use anything, anybody or anywhere in negative sentences.', category: 'other' },
    // A finished past time with a present-tense verb needs the past simple.
    // The time expression may live in the same clause but outside a short
    // proposal span, so the clause that carries the verb decides — not the
    // whole text. A coordinated clause ("…, and I eat …") shares that frame
    // unless it has its own routine or now marker.
    {
      pattern: new RegExp(`\\b(i|you|we|they|he|she|it)\\s+(${PAST_CONTEXT_VERBS})\\b`, 'gi'),
      allow: ({ from, to }, source) => pastTimeLicensed(source, from, to),
      make: m => {
        const pattern = new RegExp(`\\b${m[1]}\\s+([a-z]+)\\b`, 'gi');
        const found = nearest(after, pattern, m.index ?? 0);
        if (!found || !isPastForm(found[1])) return '';
        // The found past must be this verb's past. When the model drops the
        // second clause's subject ("…went… and ate…"), the remaining "went"
        // must not be borrowed to repair "I eat".
        if (!isPastOf(m[2], found[1])) return '';
        return found[0];
      },
      explanation: 'Use the past simple for a finished past action.', category: 'tense',
    },
    // A second verb can share the subject: "yesterday I go … and eat …".
    {
      pattern: new RegExp(`\\b(and|or)\\s+(${PAST_CONTEXT_VERBS})\\b`, 'gi'),
      allow: ({ from, to }, source) => pastTimeLicensed(source, from, to),
      make: m => {
        const pattern = /\b(and|or)\s+([a-z]+)\b/gi;
        const found = nearest(after, pattern, m.index ?? 0);
        if (!found || !isPastForm(found[2])) return '';
        if (!isPastOf(m[2], found[2])) return '';
        return `${found[1]} ${found[2]}`;
      },
      explanation: 'Use the past simple for a finished past action.', category: 'tense',
    },
    // The model may quote only the bare verb ("eat → ate"); the clause still
    // supplies the finished-past-time evidence.
    {
      pattern: new RegExp(`^\\s*(${PAST_CONTEXT_VERBS})\\s*$`, 'gi'),
      allow: ({ from, to }, source) => pastTimeLicensed(source, from, to),
      make: () => {
        const found = /^\s*([a-z]+)\s*$/i.exec(after);
        if (!found || !isPastForm(found[1])) return '';
        return found[1];
      },
      explanation: 'Use the past simple for a finished past action.', category: 'tense',
    },
  ];
  const items = [];
  const wide = String(contextText ?? before);
  for (const rule of rules) {
    if (rule.context && !rule.context.test(wide)) continue;
    for (const match of before.matchAll(rule.pattern)) {
      if (rule.allow) {
        const location = matchLocation(wide, before, match);
        if (!location || !rule.allow(location, wide)) continue;
      }
      const replacement = rule.make(match);
      if (!replacement || key(match[0]) === key(replacement)) continue;
      const phrase = key(replacement);
      // The model must actually propose the exact local repair; do not infer a
      // change from a coincidental existing copy elsewhere in its sentence.
      const otherText = before.slice(0, match.index) + before.slice(match.index + match[0].length);
      if (!phrase || !(` ${key(after)} `).includes(` ${phrase} `) || (` ${key(otherText)} `).includes(` ${phrase} `)) continue;
      // Hotfix 41c: a deterministic repair keeps its clause's subject too.
      if (droppedSubject(match[0], replacement)) continue;
      items.push({ original: match[0], corrected_sentence: replacement, explanation: typeof rule.explanation === 'function' ? rule.explanation(match) : rule.explanation, error_category: rule.category, severity: 'moderate' });
    }
  }
  return items;
}

/** An authored rule only authorises the exact atomic replacement. */
export function atomicGrammarRule(original, corrected, contextText) {
  return atomicGrammarRepairs(original, corrected, contextText).find(item => key(item.original) === key(original) && key(item.corrected_sentence) === key(corrected)) ?? null;
}
