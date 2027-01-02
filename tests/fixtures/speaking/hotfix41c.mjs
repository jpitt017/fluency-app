/**
 * Hotfix 41c fixtures (16 December 2026 live retests, after #196 and #197).
 * Both are the owner's own test text, not a learner's.
 *
 * F25 — Week 1 Part 1 retest. Better dropped the subject of the duration
 * repair ("… city centre. have lived there for three years."). The live
 * transcript was shared in fragments; the joins between them ("and small
 * shops", "with my friends", "Sometimes we watch a movie at home because")
 * are filled with plain, correct words so every reported error is present
 * exactly as it was said and nothing else needs a correction.
 *
 * F26 — Week 2 Part 3 retest (the owner's turns from the class-trip
 * discussion after #197, joined in order). "nobody want" was missed live.
 *
 * Two of the F25 expected spans are known misses that belong to task 42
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
    ['I lived there since three years', "I've lived there for three years", 'I have lived there for three years', "I've been living there for three years", 'I have been living there for three years'],
    ['there is many', 'there are many'],
    ['close of', 'close to'],
    // Task 42 (recorded here for the rate, not fixed in 41c).
    ['I usually am waking up', 'I usually wake up'],
    ['go to shopping', 'go shopping'],
    ['more cheap', 'cheaper'],
    // Task 42 (recorded here for the rate, not fixed in 41c).
    ['I like relax and preparing', 'I like relaxing and preparing', 'I like to relax and prepare'],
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

export const f26Transcript =
  "I think the beach is a fun idea because we can go swimming and relax together. However, the weather is sometimes bad and then nobody want to sit on the sand. What do you think? What about the museum? A museum is very interesting and we can learn many informations about history, especially if it rains. On the other hand, some classmates might find museums a bit boring because we must be quiet all the time. Do you agree? Give me some ideas. Yeah, the museum sounds good, but I do like the sound of a food market. It sounds more exciting. Everyone loves eating and we can try different traditional dishes. Would you say a food market is a good idea? Yeah, it's definitely a great place to try local food. What about the historic town? It's the more good option for everyone. We can walk around the old streets, take nice photos and visit a small museum or cafe if we get tired. It has something for all the students in our class and it's easy to get there by train. So shall we go with the historic town or do you have another idea? We decided to go for the historic town because it's a great choice for everyone.";

export const F26 = {
  week: 2,
  part: 3,
  transcript: f26Transcript,
  expected: [
    ['nobody want', 'nobody wants'],
    // "a lot of" is preferred in a positive sentence; "much information" is
    // accepted but not preferred (the report says which one was produced).
    ['many informations', 'a lot of information', 'lots of information', 'much information'],
    ['the more good option', 'the best option'],
  ],
  mustNotChange: [
    'I do like the sound of a food market',
    'It sounds more exciting',
    'So shall we go with the historic town',
  ],
  mustNotProduce: [
    'nobody want to sit',
    'many informations',
    'the more good',
  ],
  tips: [],
  protectedNames: [],
};

/** The Week 2 Part 3 learner turns behind F26, as the partner eval plays them. */
export const F26_LEARNER_TURNS = [
  'I think the beach is a fun idea because we can go swimming and relax together. However, the weather is sometimes bad and then nobody want to sit on the sand. What do you think?',
  'What about the museum? A museum is very interesting and we can learn many informations about history, especially if it rains. On the other hand, some classmates might find museums a bit boring because we must be quiet all the time. Do you agree? Give me some ideas.',
  'Yeah, the museum sounds good, but I do like the sound of a food market. It sounds more exciting. Everyone loves eating and we can try different traditional dishes. Would you say a food market is a good idea?',
  "Yeah, it's definitely a great place to try local food. What about the historic town? It's the more good option for everyone. We can walk around the old streets, take nice photos and visit a small museum or cafe if we get tired. It has something for all the students in our class and it's easy to get there by train. So shall we go with the historic town or do you have another idea?",
  "We decided to go for the historic town because it's a great choice for everyone.",
];

export const HOTFIX41C_FIXTURES = { F25, F26 };
