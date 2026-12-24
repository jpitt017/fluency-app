/**
 * AI usage weights and the daily allowance (task 34c · E2).
 *
 * One unit is now one AI request. Before this change an audio check cost six
 * units and a Part 3 turn three, so a tester on the free tier (30 units) was
 * stopped after nine requests — in the middle of a week they had barely
 * started. The database caps stay as they are (a migration would be needed to
 * change them); what changes is the honest price of a request, and Part 3,
 * which is charged once per conversation instead of once per turn.
 *
 * Measured against the limits in migration 0035:
 *
 *   free 30 · pilot 120 · pro 180 · staff 1000 units per day (Europe/Madrid).
 *
 * One full week in one sitting, Parts 1–4 with three tries each, ~12 Part 3
 * turns, two writing drafts and the labs:
 *
 *   Part 1   3 questions × 3 tries                     = 9
 *   Part 2   3 tries                                   = 3
 *   Part 3   12 turns (charged once) + report turn      = 5
 *   Part 4   3 tries                                   = 3
 *   Writing  2 drafts                                  = 2
 *   Labs     2 use-it sentences × 2 tries + 1 check     = 5
 *   ------------------------------------------------------
 *   total                                              = 27  (free tier: 30)
 *
 * Parts 2–4, writing and the labs without the optional Part 1 warm-up come to
 * 18 units, which leaves 40% of the free tier in hand. The 27-unit worst case
 * uses 90% of the free tier, so a learner should sit a whole week in one
 * session on any tier; the allowlisted tester/owner ids below are exempt.
 */

/** One AI request, one unit. */
export const UNITS = {
  '/api/speaking/evaluate': 1,
  '/api/speaking/chat': 1,
  '/api/speaking/transcribe': 1,
  '/api/week/speaking/check': 1,
  '/api/writing/correct': 1,
  '/api/review/check-rewrite': 1,
  '/api/mediation/feedback': 1,
  // A saved word: the AI meaning, once per word, at most five words a week.
  '/api/week/saved-words': 1,
};

/** Part 3 is charged per conversation, on its first turn. */
export const PART3_CONVERSATION_UNITS = 4;

/** The daily unit limits, mirrored from `get_ai_usage_status()` (migration 0035). */
export const DAILY_LIMITS = { free: 30, pilot: 120, pro: 180, staff: 1000 };

/**
 * One full week in one sitting, at the pace the course asks for: every part
 * tried once, one retry where the flow offers it, two writing drafts, and the
 * Labs. This is the path the free allowance has to cover with margin.
 */
export const WEEK_PRACTICE_BUDGET = [
  { item: 'Part 1 · 3 questions, one retry each', units: 6 },
  { item: 'Part 2 · try and retry', units: 2 },
  { item: 'Part 3 · one conversation (12 turns) + report', units: PART3_CONVERSATION_UNITS + 1 },
  { item: 'Part 4 · try and retry', units: 2 },
  { item: 'Writing · 2 drafts', units: 2 },
  { item: 'Labs · 2 use-it sentences + 1 speaking check', units: 3 },
];

/** Every retry on every part: the most a learner can spend on one week. */
export const WEEK_WORST_CASE_BUDGET = [
  { item: 'Part 1 · 3 questions × 3 tries', units: 9 },
  { item: 'Part 2 · 3 tries', units: 3 },
  { item: 'Part 3 · one conversation + report', units: PART3_CONVERSATION_UNITS + 1 },
  { item: 'Part 4 · 3 tries', units: 3 },
  { item: 'Writing · 2 drafts', units: 2 },
  { item: 'Labs · 2 use-it sentences × 2 tries + 1 check', units: 5 },
];

const total = (rows) => rows.reduce((sum, row) => sum + row.units, 0);

export function weekPracticeUnits() {
  return total(WEEK_PRACTICE_BUDGET);
}

export function weekWorstCaseUnits() {
  return total(WEEK_WORST_CASE_BUDGET);
}

/** The share of the free tier a full week leaves unused (0.3 = 30% left). */
export function weekPracticeMargin() {
  return (DAILY_LIMITS.free - weekPracticeUnits()) / DAILY_LIMITS.free;
}

/** The units for one request, never below the atomic minimum of the RPC. */
export function unitsFor(endpoint) {
  const units = UNITS[endpoint];
  return Number.isInteger(units) && units > 0 ? units : 1;
}

/**
 * Tester/owner exemption with no migration: a comma-separated allowlist of
 * user ids in `AI_LIMIT_EXEMPT_USER_IDS`. Owner testers never hit the daily
 * cap; ordinary learners keep it.
 */
export function exemptUserIds(env = {}) {
  const raw = env.AI_LIMIT_EXEMPT_USER_IDS ?? '';
  return new Set(
    String(raw)
      .split(/[,\s]+/)
      .map((value) => value.trim().toLowerCase())
      .filter((value) => /^[0-9a-f-]{16,}$/.test(value)),
  );
}

export function isExemptUser(userId, env = {}) {
  return Boolean(userId) && exemptUserIds(env).has(String(userId).toLowerCase());
}
