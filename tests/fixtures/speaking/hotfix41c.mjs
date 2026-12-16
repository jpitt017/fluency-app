/**
 * Hotfix 41c fixtures (16 December 2026 live retests, after #196 and #197).
 *
 * F25 — Week 1 Part 1 retest. Better dropped the subject of the duration
 * repair ("… city centre. have lived there for three years."). The live
 * transcript was shared in fragments; the joins between them ("and small
 * shops", "with my friends", "Sometimes we watch a movie at home because")
 * are filled with plain, correct words so every reported error is present
 * exactly as the learner said it and nothing else needs a correction.
 *
 * Two of the expected spans are known misses that belong to task 42
 * ("I usually am waking up", "I like relax and preparing"); they are listed
 * so the eval shows their rate, not because this hotfix repairs them.
 */

export const f25Transcript =
  "Right now, I live in a small flat near the city centre. I lived there since three years. My neighbourhood is very quiet and there is many nice cafes and small shops. I really like living there because it is close of my work. At weekends I usually am waking up late and then I often go to shopping with my friends. Sometimes we watch a movie at home because it is more cheap than going to the cinema. On Sundays I like relax and preparing my clothes for the week.";

export const F25 = {
  week: 1,
  part: 1,
  transcript: f25Transcript,
  expected: [
    ['I lived there since three years', "I've lived there for three years", 'I have lived there for three years'],
    ['there is many', 'there are many'],
    ['close of', 'close to'],
    // Task 42 (recorded here for the rate, not fixed in 41c).
    ['I usually am waking up', 'I usually wake up'],
    ['go to shopping', 'go shopping'],
    ['more cheap', 'cheaper'],
    // Task 42 (recorded here for the rate, not fixed in 41c).
    ['I like relax and preparing', 'I like relaxing and preparing'],
  ],
  mustNotChange: [
    'Right now, I live in a small flat near the city centre',
    'My neighbourhood is very quiet',
    'I really like living there',
  ],
  mustNotProduce: [
    // The subject is never dropped from the duration repair.
    'city centre. have lived',
    'city centre. Have lived',
    'centre. have',
    // The correct first sentence is never pushed into the present perfect.
    "Right now, I've lived",
    'Right now, I have lived',
    // A since→for swap alone changes the meaning to a finished past.
    'I lived there for three years',
  ],
  tips: [{ wrong: 'movie', accepted: ['film'] }],
  protectedNames: [],
};

/** The spans of F25 that are task 42's, shown separately in the report. */
export const F25_TASK42_SPANS = ['I usually am waking up', 'I like relax and preparing'];

export const HOTFIX41C_FIXTURES = { F25 };
