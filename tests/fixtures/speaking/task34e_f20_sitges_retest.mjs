/**
 * Task 34e / F20 (W4 Part 2 live retest, 13 Dec 2026) — Sitges.
 * The owner's own test text, not a learner's.
 * Misses: "who + verb" and "recommend + -ing" were caught on
 * Valencia (F12) but missed on this one. Also tests week-grammar
 * (is hold, more quieter) and overlapping-fix dedupe.
 */
export const transcript =
  "I would like to tell you about Sitges, a small town near Barcelona. It's more quieter than the city and the beaches are beautiful. The town was built many years ago and a summer festival is hold every August. There are many restaurants near the sea. I recommend to visit the old church and the narrow streets. Sitges is perfect for people who loves history and for families who enjoys the beach. If you go, you should setting off early in the morning to avoid the crowds.";

export const week = 4;
export const part = 2;

export const expected = [
  ['more quieter', 'quieter'],
  ['is hold', 'is held'],
  ['recommend to visit', 'recommend visiting', 'recommend you visit', 'recommend that you visit'],
  ['who loves', 'who love'],
  ['who enjoys', 'who enjoy'],
  ['should setting off', 'should set off'],
];

export const mustNotChange = ['was built many years ago'];
export const tips = [];
export const protectedNames = ['Sitges', 'Barcelona'];
