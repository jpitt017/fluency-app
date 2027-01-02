/**
 * Task 34d D2: generalisation fixtures from weeks 8, 16 and 32 — the B1–B2
 * answers the profile method has not seen before (F1–F13 cover weeks 1–4).
 *
 * Each answer is 80–120 words with 3–4 errors in that week's own target
 * structures, 2 general errors, and at least one correct use of the week's
 * structure that must survive untouched. The week text comes from the same
 * learner-level B1–B2 voice as the earlier fixtures; every `wrong` span is
 * what the eval must find corrected in Better.
 */

export const F14 = {
  week: 8,
  part: 2,
  transcript:
    "If I would have known about the course, I would tell everyone. I would like to visit Japan, and I wish I can speak Japanese. I would eat sushi every day if I would have more time, and I wish I would have more time now. I am agree with my friend that travelling is the best way to learn. She don't like flying, so she takes the train. I wish I had started earlier, because I would travel around Europe every summer.",
  expected: [
    ['If I would have known', 'If I had known'],
    ['I wish I can speak Japanese', 'I wish I could speak Japanese'],
    ['if I would have more time', 'if I had more time'],
    ['I wish I would have more time', 'I wish I had more time'],
    ['I am agree', 'I agree'],
    ["She don't like", "She doesn't like"],
  ],
  // Week 8's own structures, used correctly: they must never be "fixed".
  mustNotChange: ['I wish I had started earlier', 'I would travel around Europe'],
  tips: [],
  protectedNames: [],
};

export const F15 = {
  week: 16,
  part: 2,
  transcript:
    "I live in this neighbourhood since then, and it is quiet and near my school, so I walk there every day. The old bridge was build in 1890, so it was more easy than the new one to cross. We would eating ice cream after school, but now we buy it at the shop. There is many tourists in summer, and I don't know nothing about them. My sister had played football before she broke her arm, and the bridge was repaired last year.",
  expected: [
    ['I live in this neighbourhood since then', "I've lived in this neighbourhood since then", 'I have lived in this neighbourhood since then', "I've been living in this neighbourhood since then", 'I have been living in this neighbourhood since then'],
    ['was build in 1890', 'was built in 1890'],
    ['was more easy than', 'was easier than'],
    ['We would eating', 'We would eat'],
    ['There is many tourists', 'There are many tourists'],
    ["I don't know nothing", "I don't know anything", 'I know nothing'],
  ],
  mustNotChange: ['My sister had played football', 'the bridge was repaired last year'],
  tips: [],
  protectedNames: [],
};

export const F16 = {
  week: 32,
  part: 2,
  transcript:
    "If I would have known the talk was interesting, I would go every week. It was a free event near the station. The roof was damage in the storm, and it is more big than the old one. I never tried sailing before my friend taught me, but now I love it. There was much people at the market, and the guide explained me the results. The talk was the most interesting I have ever attended, so I would recommend it to anyone.",
  expected: [
    ['If I would have known', 'If I had known'],
    ['was damage in the storm', 'was damaged in the storm'],
    ['more big than', 'bigger than'],
    ['I never tried sailing before', 'I had never tried sailing before', "I'd never tried sailing before"],
    ['There was much people', 'There were many people', 'There were a lot of people', 'There were lots of people'],
    ['explained me the results', 'explained the results to me'],
  ],
  mustNotChange: ['the most interesting I have ever attended', 'I would recommend it'],
  tips: [],
  protectedNames: [],
};

/** The D2 set, in eval order. */
export const GENERALISATION_FIXTURES = { F14, F15, F16 };
