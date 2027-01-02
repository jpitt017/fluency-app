/**
 * Task 34f (evidence-driven clause scoping): a Week 1 Part 1 answer where a
 * correct present-simple clause sits beside a wrong since-duration clause and
 * a routine clause sits beside a finished-past-time clause.
 *
 * The three contrasts this fixture exists for:
 *   - "Right now, I live in Barcelona, Spain, and I live here since three
 *     years." — only the clause with "since three years" becomes present
 *     perfect; "Right now, I live in Barcelona, Spain" is correct and must
 *     survive untouched.
 *   - "In the weekends, I usually go to the park …" — a routine clause stays
 *     present simple.
 *   - "Yesterday, I go to a small cafe near my house, and I eat a croissant
 *     with jam." — one past-time marker repairs both coordinated verbs, and
 *     nothing outside that sentence.
 */
export const transcript =
  "Right now, I live in Barcelona, Spain, and I live here since three years. My apartment is very small, and it have a nice balcony with plants. I like live here because the weather is warm, and I can walk to the beach easily. In the weekends, I usually go to the park, or I meet my friends for coffee. Yesterday, I go to a small cafe near my house, and I eat a croissant with jam. I do this because I want to relax after a busy week and talk with people. Sometimes I also stay at home and watch movies because I am very tired from work.";

export const week = 1;
export const part = 1;

export const expected = [
  // Clause-local present perfect: the whole verb phrase, not only since→for.
  ['I live here since three years', "I've lived here for three years", 'I have lived here for three years', "I've been living here for three years", 'I have been living here for three years'],
  ['it have', 'it has'],
  ['I like live here', 'I like living here'],
  ['In the weekends', 'At the weekends', 'On weekends', 'On the weekends'],
  // Past simple for a finished past time, both coordinated verbs.
  ['I go to a small cafe', 'I went to a small cafe'],
  ['I eat a croissant', 'I ate a croissant'],
];

// Correct clauses beside the errors, and correct routine forms, must survive.
export const mustNotChange = [
  'Right now, I live in Barcelona, Spain',
  'I usually go to the park',
  // The whole sentence stays as the learner said it; only the clause fix lands.
  'Right now, I live in Barcelona, Spain, and',
];

export const mustNotProduce = [
  // The correct present-context clause is never rewritten as present perfect.
  "Right now, I've lived in Barcelona",
  'Right now, I have lived in Barcelona',
  // A routine clause is never pushed into the past simple.
  'usually went to the park',
];

export const tips = [];
export const protectedNames = ['Barcelona', 'Spain'];

export const F23 = { transcript, week, part, expected, mustNotChange, mustNotProduce, tips, protectedNames };

/**
 * F24 — Week 1 Part 2 retest (16 December 2026).
 *
 * A correct present-perfect clause sits beside a wrong present-simple
 * duration clause; the fix must touch only the broken clause, so
 * "Since then, I've made good friends" survives untouched. "In the weekends"
 * is repaired to "At the weekend(s)" (British English).
 */
export const f24Transcript =
  "Three years ago, I moved to Barcelona for a new job. Before that, I used to live in a small town near the mountains, and I had never lived alone. At first, I was nervous because I didn't know anyone. Since then, I've made good friends and I live here for three years now. I like living here because the weather is warm and people are friendly. In the weekends, I usually go to the park with my friends or we meet for coffee. I have learnt a lot from this experience and I feel more confident now.";

export const f24Expected = [
  // Only the since-duration clause is present perfect; the good clause before it stays.
  ['I live here for three years now', "I've lived here for three years now", 'I have lived here for three years now', "I've been living here for three years now", 'I have been living here for three years now'],
  ['In the weekends', 'At the weekends', 'At the weekend', 'At weekends'],
];

export const f24MustNotChange = [
  "Since then, I've made good friends",
  'Three years ago, I moved to Barcelona for a new job',
];

export const f24MustNotProduce = [
  // The good clause before the comma is never rewritten into present perfect.
  "Since then, I've lived in Barcelona",
  'Since then, I have lived in Barcelona',
  // Half-fixes that leave the since-duration clause wrong.
  'I live here since three years',
  "I've lived here since three years",
];

export const f24ProtectedNames = ['Barcelona'];

export const F24 = {
  week: 1,
  part: 2,
  transcript: f24Transcript,
  expected: f24Expected,
  mustNotChange: f24MustNotChange,
  mustNotProduce: f24MustNotProduce,
  tips: [],
  protectedNames: f24ProtectedNames,
};

export const CLAUSE_SCOPE_FIXTURES = { F23, F24 };
