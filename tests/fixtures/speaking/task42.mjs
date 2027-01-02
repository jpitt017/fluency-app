/**
 * Task 42 fixtures (17 December 2026 live retests of Weeks 3 and 4).
 *
 * Every transcript is the owner's, exactly as given. Expected spans list the
 * learner's words and the accepted corrections; mustNotChange is correct
 * English that no edit may touch. F31 is a perfect answer apart from one
 * slip. F33 (Week 4 Part 2, Barcelona) was supplied on 18 December 2026:
 * 11 expected errors, six phrases that must not change, and three phrases
 * (`ignore`) that count neither as expected errors nor as wrong edits.
 */

export const F27 = {
  week: 3,
  part: 1,
  transcript: "At home, I always am doing the dishes in the kitchen after dinner. Every day, I wash the plates and put it in the cupboard. I do this job because my mother cooked very good food for us, so I want to help she. Yes, we have many rules at my old school in my town. For example, we mustn't use our phones inside the classroom. The teachers made this rule because they wanted that we listen to the lesson and pass the exams.",
  expected: [
    ['always am doing', 'always do'],
    ['put it in', 'put them in'],
    ['help she', 'help her'],
    ['we have many rules', 'we had many rules'],
    ["we mustn't use", "we weren't allowed to use", "we couldn't use"],
    ['wanted that we listen', 'wanted us to listen'],
  ],
  mustNotChange: ['after dinner', 'I do this job because'],
  mustNotProduce: ['I am always doing', 'help she', 'wanted that we'],
  tips: [],
  protectedNames: [],
};

export const F28 = {
  week: 3,
  part: 2,
  transcript: "Welcome to the flat. There are a few things you need to know. First, we have cleaned the bathroom every Saturday. For the rule, you mustn't make loud noise after 10 o'clock in night because our neighbours work early. Something optional is cooking dinner together. You don't have come to the kitchen every evening or you can cook in your room until 8. My advice is you should buy a warm blanket. And if you're needing extra shelves, just ask politely. Finally, what time you usually wake up on weekends?",
  expected: [
    ['we have cleaned', 'we have to clean'],
    ['in night', 'at night'],
    ["don't have come", "don't have to come"],
    ['or you can', 'but you can'],
    ["if you're needing", 'if you need'],
    ['what time you usually wake up', 'what time do you usually wake up'],
    ['on weekends', 'at the weekend', 'at weekends'],
  ],
  mustNotChange: ['Welcome to the flat', 'There are a few things you need to know', 'just ask politely'],
  mustNotProduce: ['in night', "don't have come"],
  tips: [],
  protectedNames: [],
  // Display checks (task 42 · 5, 13, 15).
  trackerTried: ['have to'],
  noSoundTipWords: ['have'],
};

export const F29 = {
  week: 3,
  part: 3,
  transcript: "I think the cleaning rota are the most important thing. If the kitchen is dirty, everybody feel angry. For me, quiet hours is also a good idea because I'm needing to sleep early on weekdays. What about the shared food budget? ... Guest rules are okay, so I think people should tell us before friends come. We already are having a group chat on our phone, so it don't take extra time. Shall we go with cleaning rota or quiet hours as our top two?",
  expected: [
    ['rota are', 'rota is'],
    ['everybody feel', 'everybody feels'],
    ['quiet hours is', 'quiet hours are'],
    ["I'm needing", 'I need'],
    ['we already are having', 'we already have'],
    ["it don't", "it doesn't"],
    ['cleaning rota or quiet hours as our top two', 'the cleaning rota and quiet hours as our top two', 'the cleaning rota and the quiet hours as our top two'],
  ],
  mustNotChange: ['people should tell us before friends come'],
  mustNotProduce: [],
  tips: [],
  protectedNames: [],
};

export const F30 = {
  week: 3,
  part: 4,
  transcript: "I think strict rules is helpful when we need to be safe. For example, in a hospital or on the road, people must to follow the rules. Because if someone drives too fast, there can be an accident. Also, rules helps everybody know what to do in a big group. However, strict rules get in the way when they are stopping people from being creative. At my old school, we cannot talk during lunch, and I think that rule was too much. For the second question, I don't think workplaces should have very strict dress codes today. If you work in a bank or with clients wearing a suit, look professional. But if you're working in an office with just your computer, comfortable clothes makes you feel happier and work better. So for me, a smart casual dress code is the more comfortable and practical choice.",
  expected: [
    ['rules is', 'rules are'],
    ['must to follow', 'must follow'],
    ['rules helps', 'rules help'],
    ['are stopping', 'stop'],
    ['we cannot talk', "we couldn't talk", "we weren't allowed to talk"],
    ['look professional', 'you look professional'],
    ['clothes makes', 'clothes make'],
    ['the more comfortable', 'the most comfortable'],
  ],
  mustNotChange: ["if you're working in an office"],
  mustNotProduce: [],
  tips: [],
  protectedNames: [],
  // "must to follow → must follow" is listed once in Fix these.
  listedOnce: ['must to follow'],
};

export const F31 = {
  week: 4,
  part: 1,
  transcript: "About a ten minute walk from my flat, there's a quiet little square tucked behind the main avenue that I go to almost every week. What makes it special is a row of old orange trees and a tiny corner bakery that sells fresh coffee and pastries. I really love spending time there because it feels like a peaceful pocket away from the traffic and the noise of the city. It's the ideal spot to sit on a bench, read for a half an hour and unwind after a long day. When I go on holiday, I generally prefer coastal towns with a bit of history rather than massive crowded resorts. I'm especially drawn to places where you can wander through narrow old streets in the morning and then head down to a quiet cove or beach in the afternoon. I enjoy that balance because it lets me soak up the local culture and architecture without feeling like I'm constantly rushing from one tourist attraction to the next.",
  expected: [['read for a half an hour', 'read for half an hour']],
  mustNotChange: [
    'that I go to almost every week',
    'About a ten minute walk from my flat',
    'rather than massive crowded resorts',
    "without feeling like I'm constantly rushing from one tourist attraction to the next",
  ],
  mustNotProduce: [],
  tips: [],
  protectedNames: [],
  // Nothing but the expected span may change (3/3 runs).
  zeroExtraEdits: true,
};

export const F32 = {
  week: 4,
  part: 2,
  transcript: "I'm going to tell you about my town, Barcelona, which is a very popular destination. First, one local tradition is La Marseillaise Festival. Every year it is hold in September. ... The Sagrada Familia started in 1882 by Antoni Gaudi. It isn't finished yet. But peoples from all over the world visit it every day. For comparison, Barcelona have many different neighbourhoods. The Graffier area is more quieter than the Gothic Quarter and it's one of the most nicest places to walk. All in all, I'd recommend to visit Parkway because the views are great. It's perfect for people who likes art and nature. If you go, set off early because there is lots, there is always a lot of tourists.",
  expected: [
    ['is hold', 'is held'],
    ['The Sagrada Familia started', 'The Sagrada Familia was started'],
    ['peoples', 'people'],
    ['Barcelona have', 'Barcelona has'],
    ['more quieter', 'quieter'],
    ['most nicest', 'nicest'],
    ['recommend to visit', 'recommend visiting', 'recommend you visit', 'recommend that you visit'],
    ['who likes', 'who like'],
    ['there is always a lot of tourists', 'there are always a lot of tourists', 'there are always lots of tourists', 'there are always many tourists'],
  ],
  mustNotChange: ["I'm going to tell you about my town, Barcelona", "It isn't finished yet"],
  mustNotProduce: [],
  tips: [],
  protectedNames: ['Barcelona', 'Sagrada Familia', 'Antoni Gaudi', 'La Marseillaise', 'Gothic Quarter'],
};

export const F33 = {
  week: 4,
  part: 2,
  transcript: "I'm going to tell you about my town, Barcelona, which is a very popular destination in Spain. First, one local tradition is La Mercè festival. Every year, it is hold in September. People go to the streets for see music, fireworks, and big human towers called castells. It is a amazing custom to watch! Second, a fact about the past. The Sagrada Familia started in 1882 by Antoni Gaudí. It isn't finished yet, but peoples from all over the world visit it every day. For a comparison, Barcelona have many different neighborhoods. The Gràcia area is more quieter than the Gothic Quarter, and it's one of the most nicest places to walk. All in all, I'd recommend to visit Park Güell because the views are great. It's perfect for people who likes art and nature. If you go, set off early because there is always a lot of tourists.",
  expected: [
    ['is hold', 'is held'],
    ['for see', 'to see'],
    ['a amazing', 'an amazing'],
    ['The Sagrada Familia started', 'The Sagrada Familia was started'],
    ['peoples', 'people'],
    ['Barcelona have', 'Barcelona has'],
    ['more quieter', 'quieter'],
    ['most nicest', 'nicest'],
    ['recommend to visit', 'recommend visiting', 'recommend you visit', 'recommend that you visit'],
    ['who likes', 'who like'],
    ['there is always a lot of tourists', 'there are always a lot of tourists', 'there are always lots of tourists', 'there are always many tourists'],
  ],
  mustNotChange: ['one local tradition', 'a very popular destination', 'from all over the world', "I'd recommend", 'set off early', 'All in all'],
  // Neither expected errors nor wrong edits, whatever the model does here.
  ignore: ['go to the streets', 'my town', 'Sagrada Familia'],
  mustNotProduce: [],
  tips: [],
  protectedNames: ['Barcelona', 'Antoni Gaudí', 'La Mercè', 'Gràcia', 'Gothic Quarter', 'Park Güell'],
};

export const TASK42_FIXTURES = { F27, F28, F29, F30, F31, F32, F33 };

/** F29's turns as the Week 3 Part 3 partner eval plays them (two-choice goal). */
export const F29_LEARNER_TURNS = [
  'I think the cleaning rota are the most important thing. If the kitchen is dirty, everybody feel angry.',
  "For me, quiet hours is also a good idea because I'm needing to sleep early on weekdays. What about the shared food budget?",
  'Guest rules are okay, so I think people should tell us before friends come.',
  "We already are having a group chat on our phone, so it don't take extra time.",
  'Shall we go with cleaning rota or quiet hours as our top two?',
  "Yes, let's agree on the cleaning rota and quiet hours.",
];

/**
 * A one-choice goal (Week 5: "Agree on the best phone for them and give two
 * reasons"). The turns are written for the eval, not a learner's: they check
 * that the partner proposes one option, never two.
 */
export const WEEK5_ONE_CHOICE_TURNS = [
  'I think a phone that is easy to use is important, because my grandmother is not very technical.',
  'The cheapest phone that works well is also good, but maybe it is too simple. What do you think?',
  'A phone with a great camera is nice, but she does not take many photos.',
  'Which one would you choose?',
  "Yes, let's go with a phone that is easy to use.",
];
