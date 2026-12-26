/**
 * Safe B1–B2 week writing and Practice (/labs) target helpers.
 * Never imports or serialises `modelAnswer` before the learner's first check;
 * `highlightModelAnswer` operates only on an already-unlocked `modelText`.
 */

import { C1_BLOCKED_WORDS } from '../b1b2/level-guard.mjs';

const PLAIN_WEEK_GRAMMAR = {
  1: [
    'Past stories: I moved last year · I had never lived alone before',
    "Past habits and life now: I used to… · Since then, I've…",
    'Past continuous for background: while I was… · I was living in…',
  ],
  2: [
    "Plans: I'm going to… · I'm meeting… on Monday",
    "Next steps and if-plans: When I finish…, I'll… · If I don't…, I'll…",
  ],
  3: [
    "Rules and what is optional: We have to… · You mustn't… · You don't have to…",
    'Friendly advice: You should…',
    'Friendly requests: Could you…?',
  ],
  4: [
    'Facts about a place: It was built in… · …is held every…',
    'Describing and comparing: a street where… · quieter than… · the best…',
  ],
  5: [
    "Sure guesses with a reason: It must be… because… · It can't be… because…",
    'Possible guesses: It might be… · It could be… · She may be sleeping',
    'What somebody said: She said (that)… · He told me (that)…',
  ],
};

/**
 * Returns plain-English grammar lines with one short example each (never bare C1/grammar terms).
 */
export function plainGrammarTargetsForWeek(weekNumber, rawGrammar = '') {
  const wk = Number(weekNumber);
  if (Number.isInteger(wk) && PLAIN_WEEK_GRAMMAR[wk]) {
    return PLAIN_WEEK_GRAMMAR[wk];
  }
  const source = String(rawGrammar || '').trim();
  if (!source) return [];
  const lower = source.toLowerCase();
  const out = [];
  if (lower.includes('going to') || lower.includes('arrangement') || lower.includes('plan')) {
    out.push("Plans: I'm going to… · I'm meeting… on Friday");
  }
  if (lower.includes('conditional') || lower.includes('when') || lower.includes('as soon as')) {
    out.push("If-plans: If it rains, we'll… · When I arrive, I'll…");
  }
  if (lower.includes('present perfect') || lower.includes('used to') || lower.includes('narrative')) {
    out.push("Past to now: I used to… · Since then, I've…");
  }
  if (lower.includes('have to') || lower.includes('must') || lower.includes('should') || lower.includes('modal')) {
    out.push("Rules and advice: We have to… · You should…");
  }
  if (lower.includes('passive')) {
    out.push('Facts: It was built in… · …is held every year');
  }
  if (lower.includes('comparative') || lower.includes('superlative') || lower.includes('relative')) {
    out.push('Comparing and describing: quieter than… · a place where…');
  }
  return out.slice(0, 2);
}

function cleanTargetPhrase(raw) {
  return String(raw || '')
    .replace(/\s*\([^)]*\)\s*/g, ' ')
    .replace(/\s*\+\s*(?:noun|verb|-ing).*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function hasBlockedC1Word(phrase) {
  const words = String(phrase || '').toLowerCase().match(/[a-z]+/g) || [];
  return words.some((w) => C1_BLOCKED_WORDS.has(w));
}

/**
 * Combines `featuredWords` and `linkers` from the selected week's writing content,
 * returning at most 4 clean B1–B2 target words/phrases.
 */
export function targetWordsForWeek(featuredWords = [], linkers = []) {
  const combined = [...(Array.isArray(featuredWords) ? featuredWords : []), ...(Array.isArray(linkers) ? linkers : [])];
  const seen = new Set();
  const result = [];
  for (const raw of combined) {
    const cleaned = cleanTargetPhrase(raw);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key) || hasBlockedC1Word(cleaned)) continue;
    seen.add(key);
    result.push(cleaned);
    if (result.length === 4) break;
  }
  return result;
}

const AUTHORED_PARAGRAPH_STARTERS = {
  // Weeks 1–4: exactly two starters per paragraph, as in Writing Content
  // (19 Dec 2026). Linkers are listed on their own, never as starters.
  1: [
    ['When I…, I had never… before.', 'I used to…'],
    ['The biggest challenge I faced was…', 'It took me a while to get used to…'],
    ['Eventually,…', 'Since then, I’ve…'],
    ['Now…', 'When I look back on it,…'],
  ],
  2: [
    ['Dear Sam, I’m… and I work in…', 'My goal is to…'],
    ['I’m starting / meeting… on…', 'I’m going to… in order to…'],
    ['When I finish…, I’ll…', 'If I don’t…, I’ll…'],
    ['I’m looking forward to…, but I’m worried about…', 'Should I…?'],
  ],
  3: [
    ['Welcome to the flat!', 'We’re really pleased you’re moving in on…'],
    ['We have to…', 'You mustn’t… because…'],
    ['You don’t have to…, but…', 'You should…'],
    ['We all get on with each other…', 'What time are you arriving?'],
  ],
  4: [
    ['Last summer I spent… in…', 'I’d definitely recommend it.'],
    ['To begin with, we visited…', 'It was built in… / …is held every…'],
    ['Later, we…', 'It’s quieter / busier than…'],
    ['All in all,… is a great destination for…', 'If you go, set off early…'],
  ],
};

/**
 * Converts a display starter template (e.g. "My goal is to…") into clean text to insert.
 */
export function starterInsertText(template) {
  const normalized = String(template || '').trim();
  if (!/…|\.{3}/.test(normalized)) return '';
  // Take first option when slash alternatives are shown ("I’m meeting / starting… on…")
  const singleChoice = normalized.includes(' / ')
    ? normalized.split(' / ')[0].trim()
    : normalized;
  const cleaned = singleChoice
    .replace(/(?:\.{3}|…)([,.!?]?)$/u, (_gap, punctuation) => punctuation === ',' ? ',' : '')
    .replace(/\.{3}/g, '…')
    .trim();
  return cleaned ? `${cleaned} ` : '';
}

/**
 * Accepts both the authored `{ phrase, paragraph, example }` objects and the
 * legacy plain-string form. Legacy strings have no paragraph or example, so
 * they keep the old fallback placement and render without an example.
 * Duplicate phrases are collapsed so a phrase is shown once only.
 */
export function normalizeUsefulLanguage(usefulLanguage = []) {
  const entries = Array.isArray(usefulLanguage) ? usefulLanguage : [];
  const seen = new Set();
  const result = [];

  for (const raw of entries) {
    let phrase = '';
    let paragraph = null;
    let example = '';

    if (typeof raw === 'string') {
      phrase = raw.trim();
    } else if (raw && typeof raw === 'object') {
      phrase = typeof raw.phrase === 'string' ? raw.phrase.trim() : '';
      const candidate = Number(raw.paragraph);
      paragraph = Number.isInteger(candidate) && candidate >= 1 && candidate <= 4 ? candidate : null;
      example = typeof raw.example === 'string' ? raw.example.trim() : '';
    }

    if (!phrase) continue;
    const key = phrase.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({ phrase, paragraph, example });
  }

  return result;
}

function sentenceList(text) {
  // Break after sentence-ending punctuation only when the next sentence starts
  // like one. This keeps abbreviations such as "10 p.m. because" together.
  const withBreaks = String(text || '').replace(
    /([.!?]+["'”’)]*)\s+(?=[A-Z0-9“"‘'])/g,
    '$1\n',
  );
  return withBreaks
    .split(/\n+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

function sentenceKey(sentence) {
  return String(sentence || '')
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[^a-z0-9']+/g, ' ')
    .trim();
}

/** Block near-verbatim use of examples, not legitimate reuse of a frame. */
export function draftMostlyCopiesExamples(draft, usefulLanguage = []) {
  const source = sentenceKey(draft).split(' ').filter(Boolean);
  const copied = new Set();
  for (const { example } of normalizeUsefulLanguage(usefulLanguage)) {
    for (const sentence of sentenceList(example)) {
      const words = sentenceKey(sentence).split(' ').filter(Boolean);
      if (words.length < 4) continue;
      for (let start = 0; start <= source.length - words.length; start += 1) {
        if (words.every((word, offset) => word === source[start + offset])) {
          words.forEach((_, offset) => copied.add(start + offset));
        }
      }
    }
  }
  return copied.size > source.length / 2;
}

/**
 * Returns the example sentences that also appear verbatim in the model answer.
 * Content validation uses this to keep the grey example from giving away a
 * sentence the learner will see after the first check.
 */
export function repeatedModelSentences(example, modelAnswer) {
  const modelSentences = new Set(
    sentenceList(modelAnswer)
      .map(sentenceKey)
      .filter(Boolean),
  );
  return sentenceList(example).filter((sentence) => {
    const key = sentenceKey(sentence);
    return key && modelSentences.has(key);
  });
}

/** Paragraph prompts always start with a capital letter (Writing Content, 19 Dec). */
export function capitaliseFirst(text) {
  const value = String(text || '');
  return value ? value.charAt(0).toLocaleUpperCase('en-GB') + value.slice(1) : value;
}

/** Normalise the P1–P4 paragraph plan while retaining legacy string support. */
function normalizePlanFrame(planFrame = []) {
  const rawFrames = Array.isArray(planFrame) ? planFrame.slice(0, 4) : [];
  return rawFrames.flatMap((raw, index) => {
    const label = `P${index + 1}`;
    if (typeof raw === 'string' && raw.trim()) {
      return [{ paragraph: label, whatToSay: raw.trim(), language: [] }];
    }
    if (!raw || typeof raw !== 'object') return [];
    const paragraph = typeof raw.paragraph === 'string' ? raw.paragraph.trim().toUpperCase() : '';
    const whatToSay = typeof raw.whatToSay === 'string' ? raw.whatToSay.trim() : '';
    const language = Array.isArray(raw.language)
      ? raw.language.filter((item) => typeof item === 'string' && item.trim()).map((item) => item.trim())
      : [];
    if (!whatToSay) return [];
    return [{ paragraph: /^P[1-4]$/.test(paragraph) ? paragraph : label, whatToSay, language }];
  });
}

/**
 * Three non-blocking Draft 2 checks derived from this task's own content,
 * paragraph plan and target language.
 */
export function writingSelfCheckCriteria({
  requiredPoints = [],
  planFrame = [],
  linkers = [],
  targetGrammar = [],
  targetWords = [],
} = {}) {
  const points = Array.isArray(requiredPoints) ? requiredPoints.filter((item) => typeof item === 'string' && item.trim()) : [];
  const plan = normalizePlanFrame(planFrame);
  const namedLinkers = Array.isArray(linkers) ? linkers.filter((item) => typeof item === 'string' && item.trim()).slice(0, 2) : [];
  const grammar = Array.isArray(targetGrammar) ? targetGrammar.filter((item) => typeof item === 'string' && item.trim()).slice(0, 1) : [];
  const words = Array.isArray(targetWords) ? targetWords.filter((item) => typeof item === 'string' && item.trim()).slice(0, 2) : [];

  const contentLabel = points.length
    ? `I covered: ${points.join(' · ')}.`
    : 'I answered the exact task in the prompt.';
  const paragraphLabel = plan.length === 4
    ? `I wrote four clear paragraphs.`
    : 'I grouped my main ideas into clear paragraphs.';
  const namedLanguage = [...namedLinkers, ...words, ...grammar]
    .map((item) => item.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .slice(0, 3);
  const languageLabel = namedLanguage.length
    ? `I checked the task language: ${namedLanguage.join(' · ')}.`
    : 'I checked my linking words, grammar and precise vocabulary.';

  return [
    {
      id: 'content',
      label: contentLabel,
      reminder: 'Reminder: read the task again and add any missing required point.',
    },
    {
      id: 'paragraphs',
      label: paragraphLabel,
      reminder: plan.length === 4
        ? 'Reminder: check that each idea is in its own paragraph.'
        : 'Reminder: separate your main ideas into clear paragraphs.',
    },
    {
      id: 'language',
      label: languageLabel,
      reminder: 'Reminder: check the task’s linking words, grammar and precise vocabulary.',
    },
  ];
}

/**
 * Pairs each of the 4 `planFrame` paragraph prompts with its authored
 * `usefulLanguage` entries. Entries carrying a `paragraph` are shown once under
 * that paragraph; legacy strings keep the previous authored/bucket fallback.
 * `starters` remains the phrase-only list for existing callers, while `entries`
 * carries the optional grey example for the writing UI.
 */
export function buildParagraphPlanPrompts(planFrame = [], usefulLanguage = [], weekNumber = null) {
  const frames = normalizePlanFrame(planFrame);
  if (!frames.length) return [];
  const entries = normalizeUsefulLanguage(usefulLanguage);
  const phrases = entries.map((entry) => entry.phrase);
  const wk = Number(weekNumber);
  const authored = Number.isInteger(wk) ? AUTHORED_PARAGRAPH_STARTERS[wk] : null;
  const hasParagraphEntries = entries.some((entry) => entry.paragraph !== null);
  const legacyEntries = entries.filter((entry) => entry.paragraph === null);
  const used = new Set();

  return frames.map((frame, idx) => {
    let selected = [];
    if (hasParagraphEntries) {
      selected = entries.filter((entry) => entry.paragraph === idx + 1);
      // A mixed payload may still contain legacy strings. Only fall back to
      // them for paragraphs that have no authored entry of their own.
      if (!selected.length && legacyEntries.length) {
        if (authored?.[idx]) {
          selected = authored[idx].map((phrase) => ({ phrase, paragraph: idx + 1, example: '' }));
        } else {
          const perBucket = Math.max(2, Math.ceil(legacyEntries.length / frames.length));
          const start = Math.min(idx * 2, Math.max(0, legacyEntries.length - 2));
          selected = legacyEntries.slice(start, start + Math.min(3, perBucket));
        }
      }
    } else if (authored?.[idx]) {
      selected = authored[idx].map((phrase) => ({ phrase, paragraph: idx + 1, example: '' }));
    } else if (phrases.length > 0) {
      const perBucket = Math.max(2, Math.ceil(phrases.length / frames.length));
      const start = Math.min(idx * 2, Math.max(0, phrases.length - 2));
      selected = entries.slice(start, start + Math.min(3, perBucket));
    }

    const unique = [];
    for (const entry of selected) {
      const key = entry.phrase.toLowerCase();
      if (used.has(key)) continue;
      used.add(key);
      unique.push(entry);
    }

    const prompt = frame.whatToSay.replace(/^\d+[.)]\s*/, '');
    const colon = prompt.indexOf(':');
    const topic = colon > 0 && colon < 36 ? prompt.slice(0, colon) : '';
    const description = capitaliseFirst(topic ? prompt.slice(colon + 1).trim() : prompt);
    return {
      paragraph: idx + 1,
      label: `Paragraph ${idx + 1}${topic ? ` · ${capitaliseFirst(topic)}` : ''}`,
      description,
      prompt: frame.whatToSay,
      language: frame.language,
      starters: unique.map((entry) => entry.phrase),
      entries: unique,
    };
  });
}

const WEEK_TASK_GRAMMAR_MATCHERS = {
  1: /\b(?:used to|would|had\s+(?:never\s+|already\s+)?[a-z]+|have\s+[a-z]+|has\s+[a-z]+|i've|we've|was\s+[a-z]+ing|were\s+[a-z]+ing|since\s+then|eventually|got\s+used\s+to|now\b)/i,
  2: /\b(?:will|'ll|going\s+to|am\s+[a-z]+ing|is\s+[a-z]+ing|are\s+[a-z]+ing|'m\s+[a-z]+ing|'re\s+[a-z]+ing|when\b|as\s+soon\s+as|if\b|intend\s+to|look(?:ing)?\s+forward\s+to|in\s+order\s+to|should\s+i)/i,
  3: /\b(?:have\s+to|has\s+to|don't\s+have\s+to|doesn't\s+have\s+to|must|mustn't|should|shouldn't|can\b|can't|could|on\s+the\s+other\s+hand|in\s+fact|apart\s+from\s+that|get\s+on\s+with)/i,
  4: /\b(?:was\s+[a-z]+|were\s+[a-z]+|is\s+[a-z]+|are\s+[a-z]+|which\b|where\b|[a-z]+er\s+than|more\s+[a-z]+\s+than|the\s+(?:best|most|oldest|biggest|quietest)|to\s+begin\s+with|all\s+in\s+all|set\s+off)/i,
  5: /\b(?:(?:must|might|may|could|can't)\s+(?:be|need|know|have|want|think)|said\s+(?:that|i|you|he|she|it|we|they|the|my|his|her)|told\s+(?:me|us|him|her|them|you)|at\s+first|apparently)\b/i,
};

/**
 * Filters a learner's saved grammar-practice sentences so only sentences that
 * genuinely match the selected week's writing task are offered (folded away).
 */
export function filterTaskMatchingGrammarIdeas(grammarIdeas = [], weekNumber = null, targetWords = []) {
  if (!Array.isArray(grammarIdeas) || !grammarIdeas.length) return [];
  const wk = Number(weekNumber);
  const matcher = Number.isInteger(wk) ? WEEK_TASK_GRAMMAR_MATCHERS[wk] : null;
  const wordMatchers = (Array.isArray(targetWords) ? targetWords : [])
    .map((w) => cleanTargetPhrase(w).toLowerCase())
    .filter((w) => w.length >= 3);

  return grammarIdeas.filter((sentence) => {
    const text = String(sentence || '').trim();
    if (!text) return false;
    if (matcher && matcher.test(text)) return true;
    const lower = text.toLowerCase();
    if (wordMatchers.some((w) => lower.includes(w))) return true;
    return !matcher;
  });
}

const MODEL_PATTERNS = [
  // Linkers & useful-language phrases across Weeks 1-4
  { weeks: [1], regex: /When I [a-z]+(?:\s+[a-z]+){0,2},\s*I [a-z]+(?:\s+[a-z]+){0,3}/i, label: 'Change sentence', reason: 'Says when the change happened and what changed.' },
  { weeks: [1], regex: /I had never [a-z]+(?:\s+[a-z]+){0,3} before/i, label: 'Past perfect', reason: 'Shows something was completely new before the change.' },
  { weeks: [1], regex: /I used to [a-z]+(?:\s+[a-z]+){0,2}/i, label: 'Past habit (used to)', reason: 'Describes how life was before the change.' },
  { weeks: [1], regex: /would often [a-z]+(?:\s+[a-z]+){0,2}/i, label: 'Past routine (would)', reason: 'Adds a repeated action from the past.' },
  { weeks: [1], regex: /The biggest challenge I faced was [a-z]+(?:\s+[a-z]+){0,2}/i, label: 'Useful phrase', reason: 'Introduces the main difficulty clearly.' },
  { weeks: [1], regex: /Eventually,\s*I got used to [a-z]+(?:\s+[a-z]+){0,3}/i, label: 'Linker + featured phrase', reason: 'Moves the story forward and shows the new routine felt normal.' },
  { weeks: [1], regex: /Since then,\s*I[’']ve [a-z]+(?:\s+[a-z]+){0,3}/i, label: 'Linker + present perfect', reason: 'Connects the past change to results today.' },
  { weeks: [1], regex: /I[’']ve been [a-z]+ing(?:\s+[a-z]+){0,3}/i, label: 'Present perfect continuous', reason: 'Shows a regular habit that continues now.' },
  { weeks: [1], regex: /\bNow\s+[^,.!?]+/i, label: 'Now sentence', reason: 'Closes the story by saying how life is today.' },

  { weeks: [2], regex: /Dear\s+[A-Za-z]+,/i, label: 'Letter greeting', reason: 'Opens the advice-column letter for its reader.' },
  { weeks: [2], regex: /I[’']m\s+\d+\s+and I work in [^,.!?]+/i, label: 'Short introduction', reason: 'Introduces who you are before explaining the goal.' },
  { weeks: [2], regex: /my goal is to [a-z]+(?:\s+[a-z]+){0,3}/i, label: 'Useful phrase', reason: 'States your main goal clearly at the start.' },
  { weeks: [2], regex: /(?:My [a-z]+ course|It) starts on \d+ [A-Z][a-z]+/, label: 'Fixed date', reason: 'Gives the arranged course a clear start date.' },
  { weeks: [2], regex: /I[’']m meeting [a-z]+(?:\s+[a-z]+){0,4}/i, label: 'Fixed arrangement', reason: 'Uses present continuous with a fixed day for a confirmed plan.' },
  { weeks: [2], regex: /I[’']m going to [a-z]+(?:\s+[a-z]+){0,2} in order to [a-z]+(?:\s+[a-z]+){0,2}/i, label: 'Plan + purpose linker', reason: 'Explains your plan and its purpose with in order to.' },
  { weeks: [2], regex: /When I finish[^,.!?]+,\s*I[’']ll [a-z]+/i, label: 'Future time clause', reason: 'Uses present simple after when, then will for the next step.' },
  { weeks: [2], regex: /If I don[’']t [a-z]+[^,.!?]*,\s*I[’']ll [a-z]+/i, label: 'Back-up plan (first conditional)', reason: 'Explains a clear back-up plan with if + present simple, will.' },
  { weeks: [2], regex: /I intend to [a-z]+(?:\s+[a-z]+){0,3}/i, label: 'Featured phrase', reason: 'Shows a firm future intention naturally.' },
  { weeks: [2], regex: /I[’']m (?:really )?looking forward to [a-z]+(?:\s+[a-z]+){0,2}/i, label: 'Featured phrase', reason: 'Shows what you feel pleased about.' },
  { weeks: [2], regex: /I[’']m worried about [^,.!?]+/i, label: 'Worry phrase', reason: 'Explains the worry that makes advice useful.' },
  { weeks: [2], regex: /Should I [a-z]+[^?]+\?/i, label: 'Advice question', reason: 'Ends with one clear question asking Sam for advice.' },
  { weeks: [2], regex: /Thanks,/i, label: 'Letter close', reason: 'Closes the letter in a friendly way.' },

  { weeks: [3], regex: /Welcome to the flat/i, label: 'Friendly welcome', reason: 'Makes the new flatmate feel welcome from the start.' },
  { weeks: [3], regex: /we[’']re really pleased you[’']re moving in on [^,.!?]+/i, label: 'Arrival detail', reason: 'Says clearly when the new flatmate is arriving.' },
  { weeks: [3], regex: /We have to take the bins out|We have to [a-z]+(?:\s+[a-z]+){0,3}/i, label: 'Requirement (have to)', reason: 'Explains a shared flat job that everyone needs to do.' },
  { weeks: [3], regex: /You mustn[’']t leave food in the living room|You mustn[’']t [a-z]+(?:\s+[a-z]+){0,4}/i, label: "Rule (mustn't)", reason: 'States clearly what is not allowed in the flat.' },
  { weeks: [3], regex: /On the other hand,\s*you don[’']t have to come to the Friday dinners|On the other hand,\s*you don[’']t have to [a-z]+(?:\s+[a-z]+){0,4}/i, label: 'Contrast linker + optional', reason: "Contrasts a strict rule with something optional using don't have to." },
  { weeks: [3], regex: /Apart from that,\s*make yourself at home|Apart from that,/i, label: 'Required linker', reason: 'Moves smoothly from the rules to a warm welcome.' },
  { weeks: [3], regex: /get on with each other/i, label: 'Featured phrase', reason: 'Describes friendly relationships in the flat.' },
  { weeks: [3], regex: /you should get a bus pass|You should [a-z]+(?:\s+[a-z]+){0,3}/i, label: 'Advice (should)', reason: 'Gives helpful, friendly advice for the first week.' },
  { weeks: [3], regex: /What time are you arriving[^?]*\?/i, label: 'Friendly question', reason: 'Ends by asking for one useful arrival detail.' },
  { weeks: [3], regex: /See you soon!/i, label: 'Friendly close', reason: 'Closes the welcome message warmly.' },
  { weeks: [3], regex: /In fact,/i, label: 'Linker', reason: 'Adds a helpful extra detail smoothly.' },

  { weeks: [4], regex: /Last summer I spent [^,.!?]+/i, label: 'Trip opening', reason: 'Introduces where and when the trip happened.' },
  { weeks: [4], regex: /I[’']d definitely recommend it/i, label: 'First opinion', reason: 'Gives the recommendation clearly at the start.' },
  { weeks: [4], regex: /To begin with,\s*we visited [A-Za-z ]+/i, label: 'Opening linker', reason: 'Organises the first part of your visit clearly.' },
  { weeks: [4], regex: /was built in the [a-z ]+/i, label: 'Past passive', reason: 'Gives a historical fact about the building.' },
  { weeks: [4], regex: /a gun is fired/i, label: 'Present passive', reason: 'Describes a regular local tradition.' },
  { weeks: [4], regex: /a tradition which started in [^,.!?]+/i, label: 'Relative clause (which)', reason: 'Adds when the tradition started in the same sentence.' },
  { weeks: [4], regex: /Later,\s*we [^,.!?]+/i, label: 'Sequence linker', reason: 'Moves the article on to the next place or activity.' },
  { weeks: [4], regex: /a busy street where you (?:can )?find/i, label: 'Relative clause (where)', reason: 'Describes what visitors find in that place.' },
  { weeks: [4], regex: /harder than I expected/i, label: 'Comparative', reason: 'Compares the climb with what you expected.' },
  { weeks: [4], regex: /the best of the (?:whole )?trip/i, label: 'Superlative', reason: 'Highlights your favourite moment clearly.' },
  { weeks: [4], regex: /All in all,/i, label: 'Closing linker', reason: 'Signals your final recommendation clearly.' },
  { weeks: [4], regex: /a great destination for [^,.!?]+/i, label: 'Audience recommendation', reason: 'Says clearly who would enjoy the destination most.' },
  { weeks: [4], regex: /perfect for people who [a-z]+(?:\s+[a-z]+){0,2}/i, label: 'Relative clause (who)', reason: 'Says exactly who would enjoy the place.' },
  { weeks: [4], regex: /set off early/i, label: 'Featured phrasal verb', reason: 'Gives visitors a practical travel tip.' },

  // Free Labs has no authored week list, so recognise useful B1–B2 structures
  // in its generated comparison model as well.
  { weeks: [], regex: /\b(?:To begin with|All in all|However|Therefore|For example|As a result|In addition|Afterwards|Finally),/i, label: 'Linking phrase', reason: 'Connects this idea clearly to the one before it.' },
  { weeks: [], regex: /\b(?:which|who|where)\s+[^,.!?]+/i, label: 'Relative clause', reason: 'Adds useful information without starting a separate sentence.' },
  { weeks: [], regex: /\b(?:am|is|are|was|were)\s+(?:\w+\s+)?(?:\w+(?:ed|en)|built|held|made|known|seen|given|taken|written|found|called|shown)\b/i, label: 'Passive form', reason: 'Focuses on the action or result when the person is not important.' },
  { weeks: [], regex: /\b(?:\w+er\s+than|more\s+\w+\s+than|one of the most\s+\w+)/i, label: 'Comparison', reason: 'Makes the comparison clear and precise.' },
  { weeks: [], regex: /\bIf\s+[^,.!?]+,\s*[^,.!?]+/i, label: 'If-plan', reason: 'Shows clearly what will happen in this situation.' },
];

/**
 * Finds non-overlapping key phrases (`usefulLanguage`, `linkers`, and the week's grammar)
 * inside an already-unlocked `modelAnswer`, each with a one-line B1 reason on tap.
 */
export function highlightModelAnswer(modelAnswer, weekNumber = null, linkers = []) {
  const text = String(modelAnswer || '');
  if (!text.trim()) return [];
  const wk = Number(weekNumber);
  const hasWeek = weekNumber !== null && weekNumber !== undefined && Number.isInteger(wk);
  const candidates = hasWeek
    ? MODEL_PATTERNS.filter((p) => p.weeks.includes(wk))
    : MODEL_PATTERNS.filter((p) => p.weeks.length === 0);

  const occupied = [];
  const found = [];

  const tryAdd = (start, length, label, reason) => {
    const end = start + length;
    if (occupied.some(([s, e]) => start < e && end > s)) return;
    occupied.push([start, end]);
    found.push({
      substring: text.slice(start, end),
      label,
      explanation: reason,
      pos: start,
    });
  };

  for (const pattern of candidates) {
    const flags = pattern.regex.flags.includes('g') ? pattern.regex.flags : `${pattern.regex.flags}g`;
    for (const match of text.matchAll(new RegExp(pattern.regex.source, flags))) {
      if (match[0] && typeof match.index === 'number') {
        tryAdd(match.index, match[0].length, pattern.label, pattern.reason);
      }
    }
  }

  for (const rawLinker of Array.isArray(linkers) ? linkers : []) {
    const clean = cleanTargetPhrase(rawLinker);
    if (!clean) continue;
    const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    for (const match of text.matchAll(new RegExp(`\\b${escaped}\\b`, 'gi'))) {
      if (match[0] && typeof match.index === 'number') {
        tryAdd(match.index, match[0].length, 'Linking phrase', 'Connects your ideas smoothly between sentences.');
      }
    }
  }

  return found
    .sort((a, b) => a.pos - b.pos)
    .map(({ substring, label, explanation }) => ({ substring, label, explanation }));
}

/** Under this many words the server caps Content at 3 (a scoring rule, not the
 * writing target: the target is always the task's own `wordRange`). */
export const CONTENT_CAP_WORDS = 100;
export const CONTENT_CAP_SCORE = 3;
