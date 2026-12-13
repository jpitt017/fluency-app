/**
 * Task 34e / H1 (Week 1 writing live retest, 13 Dec 2026).
 * Real-answer misses across grammar, vocabulary and word form.
 */
export const text = `Last year I move to a new city and everything was different. I used to going to the gym near my house, but in the new city I didn't know anybody. I wait for nobody to help me, so I decided to make exercise alone.

At work I needed very flexibility because the hours were long. My new friends helps me a lot and now I have more motivation. People wonders why I changed my life, but I've join a club and it is more funny than before.`;

export const prompt = 'Write about a change in your life. How was life before? What changed? How do you feel now?';
export const targetGrammar = 'narrative tenses; present perfect vs past simple; used to / would; present perfect continuous';
export const targetKeywords = ['face a challenge', 'get used to', 'since then'];

export const expectedCorrections = [
  { original: 'I move to a new city', corrected: 'I moved to a new city' },
  { original: 'used to going', corrected: 'used to go' },
  { original: 'wait for nobody', corrected: 'wait for anybody' },
  { original: 'make exercise', corrected: 'do exercise' },
  { original: 'very flexibility', corrected: 'very flexible' },
  { original: 'friends helps', corrected: 'friends help' },
  { original: 'more motivate', corrected: 'more motivation' },
  { original: 'People wonders', corrected: 'People wonder' },
  { original: "I've join", corrected: "I've joined" },
  { original: 'more funny', corrected: 'more fun' },
];

export const forbiddenCorrections = [
  { original: 'more funny', corrected_sentence_contains: 'funnier' },
];
