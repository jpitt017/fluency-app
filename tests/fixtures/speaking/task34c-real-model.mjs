/**
 * Task 34c real-model fixtures: F9–F13 (12 December live retest) and the two
 * Week 1 Part 3 conversations from the same session.
 *
 * Every fixture is the owner's own test text, not a learner's, and not a model
 * output. `expected` lists the
 * errors the eval has to find in Better (wrong span absent, an accepted form
 * present) and `mustNotChange` lists text that is already right and must
 * survive untouched — F9's "at 20 years old" was rewritten into ungrammatical
 * English by the live model, so it is the regression case for task 34c · A3.
 */

export const F9 = {
  week: 1,
  part: 4,
  transcript:
    "I think young people usually has more chances today. When people move abroad, the child's education is important. I believe parents should prepare the documents for they. Also, if they does not speak the language, it is difficult. In my family, my best friend always change his plans and he likes to knowing everything first. My sister moved to another country at 20 years old.",
  expected: [
    ['young people usually has', 'young people usually have'],
    ["the child's education", "children's education", 'the education of children'],
    ['for they', 'for them'],
    ['if they does not speak', 'if they do not speak', "if they don't speak"],
    ['my best friend always change', 'my best friend always changes'],
    ['likes to knowing', 'likes knowing', 'likes to know'],
  ],
  // The live run produced "moved to another country was 20 years old" as fix 1.
  mustNotChange: ['at 20 years old'],
  tips: [{ wrong: 'at 20 years old', accepted: ['at the age of 20', 'when she was 20'] }],
  protectedNames: [],
};

export const F10 = {
  week: 1,
  part: 2,
  transcript:
    "When I moved to Spain, I never lived alone before. Before I moved, I live with my parents and every day we would, eating, dinner together. My mum was cook for us and we would go to the park after that. It took me a few months to get used to live alone. The biggest challenge I faced was the language, but my neighbours helped me a lot. Gradually, I get used to the new routine and now I have my own flat. I meet my best friend in a language class and since then I've been studying with her.",
  expected: [
    ['I live with my parents', 'I lived with my parents'],
    ['we would, eating, dinner', 'we would eat dinner'],
    ['I never lived alone before', 'I had never lived alone before', "I'd never lived alone before"],
    ['was cook', 'was cooking'],
    ['get used to live', 'get used to living'],
    ['I get used to the new routine', 'I got used to the new routine'],
    ['I meet my best friend', 'I met my best friend'],
  ],
  mustNotChange: ['we would go to the park'],
  tips: [],
  protectedNames: [],
};

export const F11 = {
  week: 1,
  part: 1,
  transcript:
    "I live here for two years, in a apartment near the city centre. It is small so it has a nice balcony. There is many shops and restaurants near my building. In my free time I like play football with my friends. On Sundays we eating lunch together.",
  expected: [
    ['I live here for two years', "I've lived here for two years", 'I have lived here for two years', "I've been living here for two years", 'I have been living here for two years'],
    ['small so it has', 'small but it has'],
    ['There is many', 'There are many'],
    ['I like play', 'I like playing', 'I like to play'],
    ['we eating', 'we eat'],
  ],
  mustNotChange: [],
  tips: [{ wrong: 'a apartment', accepted: ['flat'] }],
  protectedNames: [],
};

export const F12 = {
  week: 4,
  part: 2,
  transcript:
    "I'm going to tell you about my town, Sitges. It's more quiet than Barcelona and the beaches is very clean. It was built in 1500 and it is a beautiful old town. Every year a big summer festival is held in August. There is many restaurants near the sea. The buildings is old but they are beautiful. It's the most cheap place to eat in the area. I recommend visit the old church. It is perfect for people who likes history and art.",
  expected: [
    ['more quiet', 'quieter'],
    ['the beaches is', 'the beaches are'],
    ['There is many', 'There are many'],
    ['The buildings is', 'The buildings are'],
    ['the most cheap', 'the cheapest'],
    ['recommend visit', 'recommend visiting', 'recommend you visit', 'recommend that you visit'],
    ['people who likes', 'people who like'],
  ],
  // The week's own structures, used correctly: they must never be "fixed".
  mustNotChange: ['It was built in 1500', 'is held in August'],
  tips: [],
  protectedNames: ['Sitges'],
};

export const F13 = {
  week: 4,
  kind: 'writing',
  prompt:
    'Write an article for the school magazine recommending a place in your country that visitors should see. Describe the place, explain one tradition there, and recommend when to visit.',
  transcript:
    "To begin with, my favourite place is Seville. I go there last spring with my sister and we spend five days in the old town. The cathedral was build in 1401 and it is one of the biggest in the world. Every year a big festival is hold in April. In the market you can bought fresh fruit and local cheese. We visit a small museum who was amazing. You can hearing flamenco music in the streets. It is more quiet than Madrid and the people are friendly. The most pretty area is Santa Cruz, and I think it is the better city in Spain for a short break. To finish, I recommend visiting in spring because there is a old tradition of dancing in the squares.\n\nAll in all, it is a wonderful place for people who likes history and food.",
  expected: [
    ['I go there last spring', 'I went there last spring'],
    ['we spend five days', 'we spent five days'],
    ['is hold', 'is held'],
    ['was build', 'was built'],
    ['can bought', 'can buy'],
    ['We visit', 'We visited'],
    ['museum who', 'museum which', 'museum that'],
    ['can hearing', 'can hear'],
    ['more quiet', 'quieter'],
    ['The most pretty', 'The prettiest'],
    ['the better city', 'the best city'],
    ['a old tradition', 'an old tradition'],
    ['people who likes', 'people who like'],
  ],
  mustNotChange: ['To begin with,', 'All in all,'],
  tips: [],
  protectedNames: ['Seville', 'Santa Cruz'],
};

/**
 * The eval matcher works on {wrong, accepted}; the fixtures are written as
 * [wrong, ...accepted] for readability.
 */
export function expectedPairs(fixture) {
  return (fixture?.expected ?? []).map(([wrong, ...accepted]) => ({ wrong, accepted }));
}

export const SPEAKING_FIXTURES = { F9, F10, F11, F12 };
export const WRITING_FIXTURES = { F13 };

/**
 * The two Week 1 Part 3 conversations from the 12 December session, as learner
 * turns. The eval plays them against the real partner and reports, per script:
 * whether every learner question was answered, the first partner turn that
 * proposed a decision, whether "That's a good point, but" was used for real
 * disagreement only, and whether any real-world fact was invented.
 */
export const PART3_WEEK1_CONVERSATIONS = [
  {
    id: 'Part3-week1-A',
    options: [
      'Do it online from home',
      'Do it in person with a group',
      'Do it alone with a good guide',
      'Do it with a teacher or coach',
      'Combine two of these ways',
    ],
    decisionTask: 'Choose the best way to practise personal experiences and change this month and explain your choice.',
    turns: [
      'I think practising online from home is easy. What do you think?',
      'Which option would you choose?',
      'I did a course online last year because I was busy with my family.',
      'Do you think a group is better?',
      'I have never practised with a teacher before.',
      'What did you do when you were at school?',
      'Shall we combine online and a group?',
      'Yes, I agree. Let’s finish here.',
    ],
  },
  {
    id: 'Part3-week1-B',
    options: [
      'Do it online from home',
      'Do it in person with a group',
      'Do it alone with a good guide',
      'Do it with a teacher or coach',
      'Combine two of these ways',
    ],
    decisionTask: 'Choose the best way to practise personal experiences and change this month and explain your choice.',
    turns: [
      'Hello. I would start online because it is cheap. Do you agree?',
      'Why do you prefer a group?',
      'I used to study alone, but I never finished the course.',
      'Can you tell me about the teacher option?',
      'That sounds expensive. What is the price?',
      'Maybe we should choose the group.',
      'Ok, let’s stop now.',
    ],
  },
];
