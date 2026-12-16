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
  ['I live here since three years', "I've lived here for three years", 'I have lived here for three years'],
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

export const CLAUSE_SCOPE_FIXTURES = { F23 };
