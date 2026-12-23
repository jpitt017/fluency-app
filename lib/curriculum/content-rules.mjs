/**
 * Task 49 Phase 2: content-check rules that stop the same word being taught
 * twice in a week, keep writing ranges on the syllabus, and keep the course
 * inside B1–B2. Pure functions over authored JSON, shared by
 * scripts/check-week-content.mjs and tests/unit/content-rules.test.mjs.
 *
 * Each rule returns a list of { rule, itemId, detail }. The caller decides
 * what a problem means for the week: a ready week fails, a pilot or draft
 * week reports it, and 2.4 only ever warns.
 */

/** 2.3: the syllabus writing range for each block of weeks. */
export const WRITING_RANGES = Object.freeze([
  { from: 1, to: 4, range: [120, 150] },
  { from: 5, to: 8, range: [150, 180] },
  { from: 9, to: 12, range: [180, 200] },
  { from: 13, to: 16, range: [200, 220] },
  { from: 17, to: 24, range: [220, 240] },
  { from: 25, to: 32, range: [240, 260] },
]);

export function syllabusWritingRange(week) {
  return WRITING_RANGES.find(({ from, to }) => week >= from && week <= to)?.range ?? null;
}

const IRREGULAR = new Map(Object.entries({
  am: 'be', is: 'be', are: 'be', was: 'be', were: 'be', been: 'be', being: 'be',
  came: 'come', got: 'get', gotten: 'get', made: 'make', took: 'take', taken: 'take',
  went: 'go', gone: 'go', left: 'leave', felt: 'feel', had: 'have', has: 'have',
  met: 'meet', kept: 'keep', saw: 'see', seen: 'see', thought: 'think', brought: 'bring',
}));
const ARTICLES = new Set(['a', 'an', 'the']);

/** A crude English stem: enough for "looking forward to" = "look forward to"
 *  and "realised" = "realise". Both sides go through the same function, so
 *  only equality of stems matters. */
function stem(word) {
  let out = IRREGULAR.get(word) ?? word;
  if (out.length > 4 && /ies$/.test(out)) out = `${out.slice(0, -3)}y`;
  else if (out.length > 4 && /ied$/.test(out)) out = `${out.slice(0, -3)}y`;
  else if (out.length > 5 && /ing$/.test(out)) out = out.slice(0, -3);
  else if (out.length > 4 && /ed$/.test(out)) out = out.slice(0, -2);
  else if (out.length > 3 && /[^s]s$/.test(out)) out = out.slice(0, -1);
  out = out.replace(/e$/, '');
  out = out.replace(/([bdgklmnprt])\1$/, '$1');
  return out;
}

/** Case-insensitive lemma key for a word or phrase; "" for nothing. */
export function lemmaKey(value) {
  const words = String(value ?? '')
    .toLocaleLowerCase('en-GB')
    .replace(/[’‘]/g, "'")
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-z' ]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  while (words.length > 1 && ARTICLES.has(words[0])) words.shift();
  return words.map(stem).join(' ');
}

const cardTerm = (entry) => (typeof entry === 'string' ? entry : entry?.card ?? entry?.target ?? entry?.text ?? '');

/** Every card word a week teaches: its vocabulary cards plus the card words
 *  the reading and listening texts link to. */
export function weekCardWords({ detail, reading, listening }) {
  const words = [];
  for (const group of ['core', 'collocations', 'optional']) {
    for (const entry of detail?.vocabulary?.[group] ?? []) words.push(entry.target);
  }
  for (const support of [reading, listening]) for (const entry of support?.cardWords ?? []) words.push(cardTerm(entry));
  return words.filter((word) => typeof word === 'string' && word.trim());
}

function index(words) {
  const map = new Map();
  for (const word of words) {
    const key = lemmaKey(word);
    if (key && !map.has(key)) map.set(key, word);
  }
  return map;
}

const wordsToKnow = (support) => (support?.wordsToKnow ?? []).map((entry) => entry.term ?? entry.word);

/**
 * 2.1: a listening gloss or a gloss-check target must not repeat a Word to
 * know (reading or listening) or a card word for the week. One gloss-check
 * question per skill tests a card word on purpose: it carries cardWord: true,
 * and there must be exactly one.
 */
export function glossOverlapIssues({ week, detail, reading, listening }) {
  const issues = [];
  const known = index([...wordsToKnow(reading), ...wordsToKnow(listening)]);
  const cards = index(weekCardWords({ detail, reading, listening }));
  const clash = (value) => {
    const key = lemmaKey(value);
    if (!key) return null;
    if (known.has(key)) return `Word to know "${known.get(key)}"`;
    if (cards.has(key)) return `card word "${cards.get(key)}"`;
    return null;
  };
  (listening?.glosses ?? []).forEach((gloss, position) => {
    const hit = clash(gloss.tap);
    if (hit) issues.push({ rule: '2.1', itemId: `W${week}-listening-gloss-${position + 1}`, detail: `listening gloss "${gloss.tap}" repeats the ${hit}` });
  });
  for (const [skill, support] of [['reading', reading], ['listening', listening]]) {
    if (!support) continue;
    const checks = support.glossCheck ?? [];
    const cardChecks = checks.filter((item) => item?.cardWord === true);
    if (checks.length && cardChecks.length !== 1) {
      issues.push({ rule: '2.1', itemId: `W${week}-${skill}-gloss-check`, detail: `${skill} gloss check needs exactly one cardWord question, found ${cardChecks.length}` });
    }
    checks.forEach((item, position) => {
      const itemId = `W${week}-${skill}-gloss-check-${position + 1}`;
      if (typeof item?.target !== 'string' || !item.target.trim()) {
        issues.push({ rule: '2.1', itemId, detail: `${skill} gloss-check question needs the word it tests in target` });
        return;
      }
      if (item.cardWord === true) {
        if (!cards.has(lemmaKey(item.target))) issues.push({ rule: '2.1', itemId, detail: `cardWord question tests "${item.target}", which is not a card word this week` });
        return;
      }
      const hit = clash(item.target);
      if (hit) issues.push({ rule: '2.1', itemId, detail: `${skill} gloss-check target "${item.target}" repeats the ${hit}` });
    });
  }
  return issues;
}

/** 2.2: a Word to know must not be a card word for the week. */
export function wordsToKnowCardIssues({ week, detail, reading, listening }) {
  const cards = index(weekCardWords({ detail, reading, listening }));
  const issues = [];
  for (const [skill, support] of [['reading', reading], ['listening', listening]]) {
    wordsToKnow(support).forEach((term, position) => {
      const key = lemmaKey(term);
      if (key && cards.has(key)) {
        issues.push({ rule: '2.2', itemId: `W${week}-${skill}-word-to-know-${position + 1}`, detail: `${skill} Word to know "${term}" is the card word "${cards.get(key)}"` });
      }
    });
  }
  return issues;
}

const RANGE_IN_TEXT = /(\d{2,3})\s*(?:-|–|to)\s*(\d{2,3})\s*words/gi;

/** "120-150 words" style ranges in free text. */
export function rangesInText(text) {
  return [...String(text ?? '').matchAll(RANGE_IN_TEXT)].map((match) => [Number(match[1]), Number(match[2])]);
}

/**
 * 2.3: every writing range a week shows (the plan card's field and any range
 * written in its prompt or steps) must equal the syllabus range.
 * `sources` is a list of { itemId, range?, text? }.
 */
export function writingRangeIssues({ week, sources }) {
  const expected = syllabusWritingRange(week);
  if (!expected) return [];
  const issues = [];
  const same = (range) => Array.isArray(range) && range.length === 2 && range[0] === expected[0] && range[1] === expected[1];
  for (const source of sources) {
    if (source.range !== undefined && !same(source.range)) {
      issues.push({ rule: '2.3', itemId: source.itemId, detail: `writing range ${JSON.stringify(source.range)} differs from the syllabus ${expected[0]}–${expected[1]} words` });
    }
    for (const range of rangesInText(source.text)) {
      // A prompt that repeats the field's own wrong range is one problem, not two.
      const repeatsField = Array.isArray(source.range) && range[0] === source.range[0] && range[1] === source.range[1];
      if (!same(range) && !repeatsField) issues.push({ rule: '2.3', itemId: source.itemId, detail: `text says ${range[0]}–${range[1]} words; the syllabus says ${expected[0]}–${expected[1]}` });
    }
  }
  return issues;
}

/** Most new cards a week: 8–10 words and 5–7 collocations, and room for bank cards from Week 17. */
export const MAX_NEW_CARDS = 17;
export const MAX_NEW_CARDS_WITH_BANK = 19;
export const BANK_CARDS = Object.freeze({ from: 17, to: 32, min: 2, max: 3 });

/**
 * 5.9: Weeks 17–32 may add 2 or 3 cards from the word bank (`source: 'bank'`),
 * up to 19 new cards a week. Earlier weeks have none.
 */
export function newCardIssues({ week, detail }) {
  const cards = ['core', 'collocations', 'optional'].flatMap((group) => detail?.vocabulary?.[group] ?? []);
  const issues = [];
  const add = (text) => issues.push({ rule: '5.9', itemId: `W${week}-new-cards`, detail: text });
  for (const card of cards) {
    if (card.source !== undefined && card.source !== 'bank') add(`card "${card.target}" has the unknown source "${card.source}"`);
  }
  const bank = cards.filter((card) => card.source === 'bank').length;
  const allowed = week >= BANK_CARDS.from && week <= BANK_CARDS.to;
  if (bank && !allowed) add(`${bank} bank cards; only Weeks ${BANK_CARDS.from}–${BANK_CARDS.to} may have them`);
  if (bank && allowed && (bank < BANK_CARDS.min || bank > BANK_CARDS.max)) add(`${bank} bank cards; a week has none, ${BANK_CARDS.min} or ${BANK_CARDS.max}`);
  const limit = allowed ? MAX_NEW_CARDS_WITH_BANK : MAX_NEW_CARDS;
  const total = Math.max(cards.length, Number(detail?.vocabulary?.newCards) || 0);
  if (total > limit) add(`${total} new cards; the limit is ${limit}`);
  return issues;
}

const baseLevel = (value) => String(value ?? '').trim().toUpperCase().replace(/\*$/, '');

/**
 * 2.4 (warnings only): no new card below B1, and the B1/B2 balance for the
 * week's block — weeks 1–8 at least 70% B1 and at most 3 B2; 9–16 about
 * half and half; 17–32 mostly B2.
 */
export function cefrBalanceWarnings({ week, cards }) {
  const warnings = [];
  const levels = cards.map((card) => ({ target: card.target, level: baseLevel(card.cefr) })).filter(({ level }) => level);
  for (const { target, level } of levels) {
    if (/^A[12]$/.test(level)) warnings.push({ rule: '2.4', itemId: `W${week}-card-${target}`, detail: `card "${target}" is tagged ${level}` });
  }
  if (!levels.length) return warnings;
  const b1 = levels.filter(({ level }) => level === 'B1').length;
  const b2 = levels.filter(({ level }) => level === 'B2').length;
  const share = b1 / levels.length;
  const pct = Math.round(share * 100);
  if (week <= 8) {
    if (share < 0.7) warnings.push({ rule: '2.4', itemId: `W${week}-cefr-balance`, detail: `${pct}% of cards are B1; weeks 1–8 need at least 70%` });
    if (b2 > 3) warnings.push({ rule: '2.4', itemId: `W${week}-cefr-balance`, detail: `${b2} B2 cards; weeks 1–8 allow at most 3` });
  } else if (week <= 16) {
    if (share < 0.35 || share > 0.65) warnings.push({ rule: '2.4', itemId: `W${week}-cefr-balance`, detail: `${pct}% of cards are B1; weeks 9–16 should be about half B1, half B2` });
  } else if (b2 / levels.length < 0.6) {
    warnings.push({ rule: '2.4', itemId: `W${week}-cefr-balance`, detail: `${Math.round((b2 / levels.length) * 100)}% of cards are B2; weeks 17–32 should be mostly B2` });
  }
  return warnings;
}

const OUT_OF_RANGE_LEVEL = /^(?:C1|C2|B2\+|STRETCH)$/;
const LEVEL_KEYS = new Set(['cefr', 'level']);

/**
 * 2.5: nothing may be tagged as "stretch" or C1 (or above B2). Looks for a
 * `stretch: true` flag and for cefr/level values C1, C2, B2+ or "stretch".
 * B2 words in fields such as stretchWords are inside the range and pass.
 */
export function stretchIssues({ week, content, itemPrefix }) {
  const issues = [];
  const walk = (value, path) => {
    if (Array.isArray(value)) {
      value.forEach((entry, position) => walk(entry, `${path}[${position}]`));
      return;
    }
    if (!value || typeof value !== 'object') return;
    for (const [key, entry] of Object.entries(value)) {
      const here = path ? `${path}.${key}` : key;
      if (key === 'stretch' && entry === true) {
        issues.push({ rule: '2.5', itemId: `${itemPrefix}${here}`, detail: `W${week} content is tagged as stretch at ${here}; the course is B1–B2 only` });
      } else if (LEVEL_KEYS.has(key) && typeof entry === 'string' && OUT_OF_RANGE_LEVEL.test(baseLevel(entry))) {
        issues.push({ rule: '2.5', itemId: `${itemPrefix}${here}`, detail: `W${week} content is tagged ${entry} at ${here}; the course is B1–B2 only` });
      } else {
        walk(entry, here);
      }
    }
  };
  walk(content, '');
  return issues;
}
