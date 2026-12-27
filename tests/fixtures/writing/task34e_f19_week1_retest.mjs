/**
 * Task 34e / F19 (W1 Writing retest, 13 Dec 2026) — "A change you got used to".
 * From the live retest: the owner's own test text, not a learner's. Same grammar misses as speaking (A1):
 * past perfect order, used to + -ing, present perfect form, past simple in
 * narrative, would + to, collocation, and present continuous used for
 * duration-up-to-now.
 */
export const text = `Three years ago, I move to Bristol for work. I never had live abroad before, so the first months were hard. I used to walking to work every day because I didn't know the bus routes.

At first, I found it difficult to meet people, but I joined a book club and I would to meet new friends there. It was a big change, and I had to make a challenge every day.

I've make some good friends now, and I am going to that club since one year. It really helped me feel at home.`;

export const prompt = "A change you got used to. Write about a change in your life. What happened, how did you feel, and how is life now?";

export const targetGrammar = 'narrative tenses; present perfect vs past simple; used to / would';

export const targetKeywords = ['face a challenge', 'get used to', 'since then'];

// Expected learner errors (all must be found in Better in >=2 of 3 runs).
export const expectedCorrections = [
  { original: 'never had live', corrected: 'had never lived' },
  { original: 'used to walking', corrected: 'used to walk' },
  { original: "I've make", corrected: "I've made" },
  { original: 'I move to Bristol', corrected: 'I moved to Bristol' },
  { original: 'would to meet', corrected: 'would meet' },
  { original: 'make a challenge', corrected: 'face a challenge' },
  { original: 'am going to that club since one year', corrected: "I've been going to that club for a year" },
];

// A change that must NOT appear (half-fix / wrong correction).
export const forbiddenCorrections = [
  { original: 'never had live', corrected_sentence_contains: 'never had lived' }, // wrong word order preserved
  { original: 'since one year', corrected_sentence_contains: 'since one year' }, // since+period kept
];
