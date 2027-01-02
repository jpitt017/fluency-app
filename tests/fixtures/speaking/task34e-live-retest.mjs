/**
 * Task 34e (13 Dec 2026 live retest): the owner's own test text, not a
 * learner's. It exposed week-grammar recall gaps. The eval must catch these in Better (>=2 of 3
 * runs). Each wrong span is the exact test text; each accepted form is a
 * natural British B1/B2 correction.
 *
 * F17 — Week 1 Part 1 (present perfect for/since, routines)
 * F18 — Week 1 Part 2 (used to/would, past perfect, get used to, past simple)
 */

export const F17 = {
  week: 1,
  part: 1,
  transcript:
    "I live in Barcelona since two years. I'm living in a flat near the beach. I like it because the weather is very warm and sunny, so I can walk outside every day. At weekends, I usually go to the park with my friends. We play football or we eating tapas in a small bar. I like weekends because I can to relax and I know have work. This is good for me because my job is sometimes tiring and I need to rest.",
  expected: [
    // Week grammar (WHOLE verb phrase, not only since→for).
    [
      'I live in Barcelona since two years',
      "I've lived in Barcelona for two years", 'I have lived in Barcelona for two years',
      "I've been living in Barcelona for two years", 'I have been living in Barcelona for two years',
    ],
    ['we eating', 'we eat'],
    ['can to relax', 'can relax'],
  ],
  // Task 48b: "I know have work" is unclear (now have? don't have?), so it stays.
  mustNotChange: ['I know have work'],
  tips: [],
  protectedNames: ['Barcelona'],
};

export const F18 = {
  week: 1,
  part: 2,
  transcript:
    "Before, I used to living in a small town, and I know have many friends there. I went to stay at home most evenings, and life was very quiet. Then, last year, I moved to a big city for a new job. I never had lived alone before, so everything felt new and fast. The biggest challenge I faced was the noise and the crowds. It take me a long time to getting used to the busy streets. Talking to my neighbours helped me a lot. Gradually, I make some new friends at work. Since then, I am living here for one year and I feel much more confident now.",
  expected: [
    ['used to living', 'used to live'],
    ['never had lived', 'had never lived', "I'd never lived", 'I had never lived'],
    ['It take me a long time to getting used to', 'It took me a long time to get used to'],
    ['I make some new friends', 'I made some new friends'],
    [
      'I am living here for one year',
      "I've been living here for a year", 'I have been living here for a year',
      "I've been living here for one year", 'I have been living here for one year',
      "I've lived here for a year", 'I have lived here for a year',
      "I've lived here for one year", 'I have lived here for one year',
    ],
  ],
  // Task 48b: "I know have" stays. "I went to stay" may stay or become "I used
  // to stay" (the text proves the habit), but never "I stayed".
  mustNotChange: ['I moved to a big city for a new job', 'I know have many friends'],
  mustNotProduce: ['I stayed at home', 'I now have', 'now I have'],
  tips: [],
  protectedNames: [],
};

export const LIVE_RETEST_FIXTURES = { F17, F18 };
