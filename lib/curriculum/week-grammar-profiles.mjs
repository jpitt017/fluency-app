/**
 * Week-grammar profiles (task 34d part 2 · B1).
 *
 * The syllabus names each week's target structures ("Grammar to try"), and
 * weeks 1–4 add the route frames and key phrases. A correction pass that only
 * sees the label still has to guess what the structure looks like in a
 * learner's sentence. This module stores, for every structure the syllabus
 * names across weeks 1–32:
 *
 *   - a short description;
 *   - 2–3 correct examples;
 *   - 2–3 typical Spanish-speaker errors with their corrections;
 *   - optional correct sentences that look like a mistake (`neverCorrect`);
 *   - optional high-precision finder patterns that flag candidate spans for
 *     the model to inspect (they never edit text themselves).
 *
 * Content is keyed by the exact structure string that weekGrammarStructures()
 * returns, so a week's profile is assembled from its own syllabus labels —
 * each week runs its structures plus the always-on finders in
 * week-grammar-candidates.mjs. Pure data, no I/O and no imports: the unit
 * tests, the prompt builder and the finders all read the same source.
 */

/** @typedef {{ error: string, correction: string }} TypicalError */
/** @typedef {{ description: string, correctExamples: string[], commonErrors: TypicalError[], neverCorrect?: string[], finderPatterns?: { kind: string, pattern: string, flags?: string }[] }} StructureProfile */

/** @type {Record<string, StructureProfile>} */
export const STRUCTURE_PROFILES = {
  'narrative tenses (past simple, past continuous, past perfect)': {
    description: 'Tell a finished past story with the past simple, use the past continuous for what was already happening, and the past perfect for the earliest event.',
    correctExamples: [
      'I moved to Spain in 2019.',
      'While I was cooking, the phone rang.',
      'I had never lived alone before I moved out.',
    ],
    commonErrors: [
      { error: 'I go there last spring and we spend five days in the old town.', correction: 'I went there last spring and we spent five days in the old town.' },
      { error: 'I never lived alone before.', correction: 'I had never lived alone before.' },
      { error: 'My mum was cook for us.', correction: 'My mum was cooking for us.' },
    ],
    finderPatterns: [
      // A routine time marker straight into a bare -ing verb: the habit needs
      // the present simple ("On Sundays we eat", not "we eating").
      { kind: 'present simple habit', pattern: '\\b(?:on (?:mon|tues|wednes|thurs|fri|satur|sun)days?|every day|every (?:morning|evening|weekend)|usually|always)\\s+(?:i|you|we|they|he|she|it)\\s+(?!is\\b|are\\b|was\\b|were\\b|be\\b|have\\b|has\\b|do\\b|does\\b|did\\b|will\\b|would\\b|can\\b|could\\b|should\\b|must\\b|may\\b|might\\b|am\\b)[a-z]+ing\\b', flags: 'gi' },
    ],
  },
  'the present perfect with for, since, already and yet ("I\'ve lived here for two years")': {
    description: 'Use have/has + past participle for a period that started in the past and continues now, with for or since; use the past simple for finished time.',
    correctExamples: [
      "I've lived here for two years.",
      'She has worked here since 2021.',
      'I have already finished my homework.',
    ],
    commonErrors: [
      { error: 'I live here for two years.', correction: "I've lived here for two years." },
      { error: 'I am living in Bristol since 2020.', correction: 'I have lived in Bristol since 2020.' },
      { error: 'I have seen him yesterday.', correction: 'I saw him yesterday.' },
    ],
  },
  'past habits with used to / would + base verb (not "would eating")': {
    description: 'Talk about finished past habits with used to or would + base verb; never would + -ing or used to + -ing.',
    correctExamples: [
      'I used to live with my parents.',
      'We would eat dinner together after school.',
      'It took me a few months to get used to living alone.',
    ],
    commonErrors: [
      { error: 'We would, eating, dinner together.', correction: 'We would eat dinner together.' },
      { error: 'I use to live with my parents.', correction: 'I used to live with my parents.' },
      { error: 'I got used to live alone.', correction: 'I got used to living alone.' },
    ],
  },
  'the present perfect continuous (have/has been + -ing + for/since)': {
    description: 'Use have/has been + -ing for an activity that started in the past and is still going on, with for or since.',
    correctExamples: [
      "I've been studying English for two years.",
      'She has been working here since May.',
      'They have been waiting for an hour.',
    ],
    commonErrors: [
      { error: 'I am studying English for two years.', correction: "I've been studying English for two years." },
      { error: 'I have been study here since 2022.', correction: 'I have been studying here since 2022.' },
    ],
    finderPatterns: [
      { kind: 'present perfect continuous', pattern: '\\b(?:i|you|we|they|he|she|it)\\s+(?:am|is|are)\\s+[a-z]+ing\\b[^,.!?]{0,40}\\b(?:for|since)\\s+[^,.!?]{1,30}', flags: 'gi' },
    ],
  },
  'future forms (will / going to / present continuous; present simple after when and if)': {
    description: 'Use will for decisions and predictions, going to for plans, the present continuous for arrangements, and the present simple after when and if.',
    correctExamples: [
      "I'm meeting Sara on Monday.",
      "When I finish the course, I'll apply for a job.",
      "It's going to rain later.",
    ],
    commonErrors: [
      { error: 'When you will plan your trip, tell me.', correction: 'When you plan your trip, tell me.' },
      { error: 'I will applying for junior jobs.', correction: 'I will apply for junior jobs.' },
      { error: 'As soon as I will finish, I will call you.', correction: 'As soon as I finish, I will call you.' },
    ],
  },
  'first and second conditionals (if + present, will; if + past, would)': {
    description: 'In the first conditional use if + present simple and will in the main clause; in the second conditional use if + past simple and would.',
    correctExamples: [
      'If it rains, we will stay at home.',
      'If I had more time, I would travel more.',
      "If I don't get a place this spring, I'll try again in the autumn.",
    ],
    commonErrors: [
      { error: 'If I will have time, I will help you.', correction: 'If I have time, I will help you.' },
      { error: 'If I would have more time, I would travel more.', correction: 'If I had more time, I would travel more.' },
      { error: 'If I had more time, I will travel more.', correction: 'If I had more time, I would travel more.' },
    ],
    finderPatterns: [
      { kind: 'conditional', pattern: '\\bif\\s+(?:i|you|we|they|he|she|it)\\s+would\\b', flags: 'gi' },
      { kind: 'conditional', pattern: '\\bif\\s+(?:i|you|we|they|he|she|it)\\s+will\\b', flags: 'gi' },
    ],
  },
  'modal verbs (must, have to, don\'t have to, should, can/could + base verb)': {
    description: 'Use modals with the base verb: must for obligation, don\'t have to for no obligation, should for advice, can for ability.',
    correctExamples: [
      "You mustn't leave wet laundry sitting in the washing machine.",
      "You don't have to come early.",
      'You should see the old town.',
    ],
    commonErrors: [
      { error: 'You should to visit the museum.', correction: 'You should visit the museum.' },
      { error: 'You must to finish today.', correction: 'You must finish today.' },
      { error: 'I can to book the tickets.', correction: 'I can book the tickets.' },
    ],
  },
  'question forms (auxiliary before subject)': {
    description: 'Put the auxiliary before the subject in questions: Do you…?, Have you…?, What time does…?',
    correctExamples: [
      'Do you work on Saturdays?',
      'Have you been to Bath?',
      'What time does the bus leave?',
    ],
    commonErrors: [
      { error: 'You do work on Saturdays?', correction: 'Do you work on Saturdays?' },
      { error: 'What time the bus leaves?', correction: 'What time does the bus leave?' },
      { error: 'Did you went to the concert?', correction: 'Did you go to the concert?' },
    ],
  },
  'basic linkers': {
    description: 'Join ideas with and, but, so, because and although: but for contrast, so for result.',
    correctExamples: [
      'It is small, but it has a nice balcony.',
      'We were tired, so we went home early.',
      'I like the town because it is quiet.',
    ],
    commonErrors: [
      { error: 'It is small so it has a nice balcony.', correction: 'It is small, but it has a nice balcony.' },
      { error: 'Although it was raining, but we went out.', correction: 'Although it was raining, we went out.' },
    ],
  },
  'the passive (be + past participle: "It was built in 1500", "It is held in August")': {
    description: 'Use be + past participle when the subject receives the action: was built, is held, has been made.',
    correctExamples: [
      'It was built in 1500.',
      'A big festival is held in August.',
      'The castle was damaged in the storm.',
    ],
    commonErrors: [
      { error: 'It was build in 1500.', correction: 'It was built in 1500.' },
      { error: 'Every year a festival is hold in April.', correction: 'Every year a festival is held in April.' },
      { error: 'The results must send by Friday.', correction: 'The results must be sent by Friday.' },
    ],
  },
  'relative clauses (who, which, that, where, whose + verb agreement: "people who like art")': {
    description: 'Use who for people, which/things for things and where for places, and match the verb to the relative clause subject.',
    correctExamples: [
      'people who like art',
      'a street where you can drink coffee',
      'The museum, which was amazing, is free on Sundays.',
    ],
    commonErrors: [
      { error: 'people who likes history', correction: 'people who like history' },
      { error: 'We visited a museum who was amazing.', correction: 'We visited a museum which was amazing.' },
      { error: 'The girl which lives next door is friendly.', correction: 'The girl who lives next door is friendly.' },
    ],
  },
  'comparatives (adjective + -er, or more + adjective, + than: "quieter than Madrid")': {
    description: 'Compare two things with adjective + -er or more + adjective, then than.',
    correctExamples: [
      'It is quieter than Madrid.',
      'This route is cheaper than the train.',
      'My old flat was smaller than this one.',
    ],
    commonErrors: [
      { error: 'It is more quiet than Madrid.', correction: 'It is quieter than Madrid.' },
      { error: 'This route is more cheap than the train.', correction: 'This route is cheaper than the train.' },
      { error: 'My old flat was more smaller than this one.', correction: 'My old flat was smaller than this one.' },
    ],
  },
  'superlatives (the + adjective + -est, or the most + adjective: "the cheapest city")': {
    description: 'Compare three or more with the + adjective + -est or the most + adjective.',
    correctExamples: [
      "It's the cheapest place to eat in the area.",
      'She is the most careful student in the class.',
      'It is the prettiest square in the town.',
    ],
    commonErrors: [
      { error: "It's the most cheap place to eat.", correction: "It's the cheapest place to eat." },
      { error: 'It is the most pretty area.', correction: 'It is the prettiest area.' },
      { error: 'He is the best player of the world.', correction: 'He is the best player in the world.' },
    ],
  },
  'comparatives and superlatives': {
    description: 'Use comparatives for two things and superlatives for three or more; short adjectives take -er/-est.',
    correctExamples: [
      'It is quieter than Madrid and the cheapest city in the region.',
      'This street is narrower than the main road.',
    ],
    commonErrors: [
      { error: 'It is more quiet than Madrid.', correction: 'It is quieter than Madrid.' },
      { error: 'It is the most cheap place.', correction: 'It is the cheapest place.' },
    ],
  },
  // Week 5. A label with its own profile is its own structure, so this week
  // does not get the Week 3 rules for must, have to and should.
  'Modals of deduction': {
    description: "Make a guess with modal + base verb, or modal + be + -ing: must = I am almost sure that it is true, might, may or could = it is possible, can't = I am almost sure that it is not true. For a guess about one situation, use might, may or could, not can. In writing, start with a subject: It must be a scam.",
    correctExamples: [
      'It must be a scam, because the link looks strange.',
      'She might be driving, so she may not answer.',
      "It can't be my bank.",
    ],
    commonErrors: [
      { error: 'It must to be a scam.', correction: 'It must be a scam.' },
      { error: "I don't believe it. It mustn't be true.", correction: "I don't believe it. It can't be true." },
      { error: "My phone won't turn on. It can be the battery.", correction: "My phone won't turn on. It might be the battery." },
    ],
    neverCorrect: [
      'You must log in.',
      "It mustn't be late.",
      'It will be the postman.',
      "If a phone won't turn on, it can be the battery.",
      'It must need a new battery.',
    ],
    finderPatterns: [
      { kind: "guess: can't be, not mustn't be", pattern: "\\b(?:it|this|that|he|she|they)\\s+(?:mustn['’]t|must\\s+not)\\s+be\\s+(?:true|real|possible|at\\s+home|the|my|your|his|her|our|their)\\b", flags: 'gi' },
      { kind: 'guess: might be, not can be', pattern: '\\b(?:it|this|that)\\s+can\\s+be\\s+(?:the|my|your|his|her|our|their)\\s+[a-z]+', flags: 'gi' },
    ],
  },
  'Reported statements': {
    description: 'Report what someone said with said (that) + statement word order, or told + person (+ that). After said and told, both tenses are correct when the fact is still true: never change the tense only because of said or told.',
    correctExamples: [
      'She said that she was tired.',
      'She said she is tired.',
      'He told me that the train was late.',
    ],
    commonErrors: [
      { error: 'She said me that she was tired.', correction: 'She told me that she was tired.' },
      { error: 'She told that it was fake.', correction: 'She said that it was fake.' },
    ],
    neverCorrect: [
      'Yesterday she said she is ill.',
      'I was told that it was fake.',
      'She told that story well.',
    ],
    finderPatterns: [
      { kind: 'reported statement: told + person', pattern: '\\bsaid\\s+(?:me|him|us|them)\\b', flags: 'gi' },
      { kind: 'reported statement: said that', pattern: '(?<!\\b(?:am|is|are|was|were|be|been|being|get|got)\\s)\\btold\\s+that\\s+(?:i|you|he|she|it|we|they|there|the|my|his|her|our|their)\\b', flags: 'gi' },
    ],
  },
  'verb patterns after like, want, enjoy, look forward to, used to': {
    description: 'Use the right pattern: like/enjoy + -ing, want + to + verb, look forward to + -ing, used to + base verb.',
    correctExamples: [
      'I like playing football.',
      'I want to change my job.',
      "I'm looking forward to starting the course.",
    ],
    commonErrors: [
      { error: 'I like play football.', correction: 'I like playing football.' },
      { error: 'I want change my job.', correction: 'I want to change my job.' },
      { error: "I'm looking forward to start the course.", correction: "I'm looking forward to starting the course." },
    ],
    finderPatterns: [
      { kind: 'verb pattern', pattern: '\\b(?:like|love|hate|enjoy)\\s+(?:to\\s+)?(?:play|go|read|write|listen|watch|swim|run|dance|cook|clean|study|learn|travel|meet|talk|speak|visit|help|try|start|finish)\\b', flags: 'gi' },
    ],
  },
  'Reported requests and commands': {
    description: 'Report orders with told + person + (not) to + infinitive and requests with asked + person + to + infinitive.',
    correctExamples: [
      'She asked me to wait outside.',
      'He told me not to touch the breakables.',
    ],
    commonErrors: [
      { error: "He told me don't touch the breakables.", correction: 'He told me not to touch the breakables.' },
      { error: 'She asked me that I wait outside.', correction: 'She asked me to wait outside.' },
    ],
  },
  'Reporting verbs (admit, deny, suggest, insist)': {
    description: 'After admit, deny, suggest and insist use the -ing form or a that-clause, not to + infinitive; insist on + -ing.',
    correctExamples: [
      'He admitted taking the money.',
      'She suggested meeting earlier.',
      'They insisted that the price was wrong.',
    ],
    commonErrors: [
      { error: 'She suggested to meet earlier.', correction: 'She suggested meeting earlier.' },
      { error: 'He denied to take the money.', correction: 'He denied taking the money.' },
      { error: 'They insisted to pay by card.', correction: 'They insisted on paying by card.' },
    ],
    finderPatterns: [
      { kind: 'reporting verb', pattern: '\\b(?:admit(?:ted)?|deny|denied|suggest(?:ed)?|insist(?:ed)?)\\s+to\\s+[a-z]+\\b', flags: 'gi' },
    ],
  },
  'wish / if only': {
    description: 'After wish and if only use the past simple for a present wish and the past perfect for a past wish; never would or can.',
    correctExamples: [
      'I wish I had more time.',
      'If only I could speak Japanese!',
      'I wish I had started earlier.',
    ],
    commonErrors: [
      { error: 'I wish I can speak Japanese.', correction: 'I wish I could speak Japanese.' },
      { error: 'I wish I would have more time.', correction: 'I wish I had more time.' },
      { error: 'If only I will know the answer!', correction: 'If only I knew the answer!' },
    ],
    finderPatterns: [
      { kind: 'wish', pattern: '\\b(?:wish|if only)\\s+(?:i|you|we|they|he|she|it)\\s+(?:can|will|would|is|are|am|has|have)\\b', flags: 'gi' },
    ],
  },
  'articles (a / an / the, and no article for general plurals)': {
    description: 'Use a before a consonant sound, an before a vowel sound, the for something specific, and no article for general plurals and uncountable nouns.',
    correctExamples: [
      'I live in a flat near the centre.',
      'I usually have breakfast at seven.',
      'I like music and football.',
    ],
    commonErrors: [
      { error: 'There is many shops near my building.', correction: 'There are many shops near my building.' },
      { error: 'I live in apartment near the centre.', correction: 'I live in an apartment near the centre.' },
      { error: 'I like the music and the football.', correction: 'I like music and football.' },
    ],
  },
  'countable and uncountable nouns (much/many, a few/a little)': {
    description: 'Use many with countable plurals, much with uncountables, a few with countables and a little with uncountables.',
    correctExamples: [
      "There isn't much time.",
      "We don't have many chances.",
      'I have a few friends here.',
    ],
    commonErrors: [
      { error: "I don't have many time.", correction: "I don't have much time." },
      { error: 'He gave me some advices.', correction: 'He gave me some advice.' },
    ],
  },
  'Participle clauses': {
    description: 'Shorten clauses with an -ing, -ed or -3 form when the subject is the same: Walking home, I saw a friend.',
    correctExamples: [
      'Walking home, I saw an old friend.',
      'The book written by my teacher is excellent.',
    ],
    commonErrors: [
      { error: 'Walk home, I saw an old friend.', correction: 'Walking home, I saw an old friend.' },
      { error: 'The book wrote by my teacher is excellent.', correction: 'The book written by my teacher is excellent.' },
    ],
  },
  'Hedging language': {
    description: 'Soften a claim with seems to, tends to, often and rather than with always or certainly.',
    correctExamples: [
      'Prices tend to rise in summer.',
      'It seems that the service has improved.',
    ],
    commonErrors: [
      { error: 'The system is broken.', correction: 'The system seems to be broken.' },
      { error: 'This always happens in August.', correction: 'This often happens in August.' },
    ],
  },
  'Speculation language': {
    description: 'Speculate about the past with must have, might have, could have + past participle.',
    correctExamples: [
      'She must have missed the train.',
      'They might not have seen the message.',
    ],
    commonErrors: [
      { error: 'She must missed the train.', correction: 'She must have missed the train.' },
      { error: 'They might not saw the message.', correction: 'They might not have seen the message.' },
    ],
  },
  'Linking devices and concession': {
    description: 'Link contrasting ideas with although, even though, however and nevertheless — never although … but.',
    correctExamples: [
      'Although it was raining, we went out.',
      'The plan is cheap; however, the service is slow.',
    ],
    commonErrors: [
      { error: 'Although it was raining, but we went out.', correction: 'Although it was raining, we went out.' },
      { error: 'Even though the price is high, but we booked it.', correction: 'Even though the price is high, we booked it.' },
    ],
    finderPatterns: [
      { kind: 'concession', pattern: '\\b(?:although|even though)\\b[^.!?]{0,60},?\\s+but\\b', flags: 'gi' },
    ],
  },
  'Formal register': {
    description: 'In formal writing use obtain, purchase and examine rather than get, buy and check out; avoid phrasal verbs.',
    correctExamples: [
      'We obtained the data in March.',
      'Applicants must purchase a ticket in advance.',
    ],
    commonErrors: [
      { error: 'You must get a ticket in advance.', correction: 'You must obtain a ticket in advance.' },
      { error: 'We need to check out the results before we send them.', correction: 'We need to examine the results before we send them.' },
    ],
  },
  'Mixed review chosen from your own mistakes': {
    description: 'A review week: recycle the course\'s core structures and fix the errors you make most often — the present perfect with for/since, the passive, comparatives and superlatives, used to/would habits, the past perfect and conditionals.',
    correctExamples: [
      "I've lived here for two years.",
      'It was built in 1929.',
      'It is easier than the old route.',
    ],
    commonErrors: [
      { error: 'I live in this neighbourhood for three years.', correction: "I've lived in this neighbourhood for three years." },
      { error: 'The market was build in 1890.', correction: 'The market was built in 1890.' },
      { error: 'The journey was more easy than I expected.', correction: 'The journey was easier than I expected.' },
    ],
    // The recycled set: each pattern below belongs to one of the core
    // structures a review week checks again.
    finderPatterns: [
      { kind: 'present perfect', pattern: '\\b(?:i|you|we|they)\\s+(?:live|work|know|study|stay|wait)\\b[^,.!?]{0,45}\\b(?:for|since)\\s+[^,.!?]{1,30}', flags: 'gi' },
      { kind: 'present perfect', pattern: '\\b(?:he|she|it)\\s+(?:lives|works|knows|studies|stays|waits)\\b[^,.!?]{0,45}\\b(?:for|since)\\s+[^,.!?]{1,30}', flags: 'gi' },
      { kind: 'comparative', pattern: '\\bmore\\s+(?:big|cheap|clean|cold|easy|fast|hard|happy|high|hot|large|light|long|low|loud|nice|old|pretty|quiet|rich|safe|short|slow|small|soft|strong|warm|weak|young)\\s+than\\b', flags: 'gi' },
      { kind: 'superlative', pattern: '\\b(?:one of\\s+)?the\\s+most\\s+(?:big|cheap|clean|cold|easy|fast|hard|happy|high|hot|large|light|long|low|loud|nice|old|pretty|quiet|rich|safe|short|slow|small|soft|strong|warm|weak|young)\\b', flags: 'gi' },
      { kind: 'past perfect', pattern: '\\b(?:i|you|he|she|it|we|they)\\s+never\\s+[a-z]+ed\\b[^,.!?]{0,45}\\bbefore\\b', flags: 'gi' },
      { kind: 'conditional', pattern: '\\bif\\s+(?:i|you|we|they|he|she|it)\\s+would\\b', flags: 'gi' },
      { kind: 'passive participle', pattern: '\\b(?:is|are|was|were)\\s+(?:damage|destroy|flood|burn|ruin)\\b', flags: 'gi' },
    ],
  },
  'Verbs with a change of meaning (remember, stop, try)': {
    description: 'Remember, stop and try change meaning with the pattern: stop/try + -ing means the activity itself, stop/try + to + verb means the purpose.',
    correctExamples: [
      'I stopped smoking last year.',
      'I stopped to look at the map.',
      'Try doing it differently.',
    ],
    commonErrors: [
      { error: 'I stopped to smoke last year, and I feel better now.', correction: 'I stopped smoking last year, and I feel better now.' },
      { error: 'I tried explain the rule to him.', correction: 'I tried to explain the rule to him.' },
    ],
  },
  'reported speech (statement word order; both tenses are correct when the fact is still true)': {
    description: 'Report with said (that), or told + person (+ that), and statement word order. The tense often moves back ("I am tired" → She said she was tired), but both tenses are correct when the fact is still true: She said she is tired. Never change the tense only because of said or told.',
    correctExamples: [
      'He said that he had finished.',
      'She told me she was busy.',
      'She said she lives in Leeds.',
    ],
    commonErrors: [
      { error: 'He told that he had finished.', correction: 'He said that he had finished.' },
      { error: 'She said me she was tired.', correction: 'She told me she was tired.' },
    ],
    finderPatterns: [
      { kind: 'reported speech', pattern: '\\bsaid\\s+(?:me|him|her|us|them)\\b', flags: 'gi' },
    ],
  },
  'Alternatives to if (unless, provided, as long as)': {
    description: 'Use unless = if not, provided (that) and as long as for conditions.',
    correctExamples: [
      "We'll go unless it rains.",
      'You can stay as long as you like.',
      'Provided that the weather is fine, we will leave at eight.',
    ],
    commonErrors: [
      { error: "We'll go if not it rains.", correction: "We'll go unless it rains." },
      { error: 'You can stay as long you like.', correction: 'You can stay as long as you like.' },
    ],
    finderPatterns: [
      { kind: 'condition', pattern: '\\bas long\\s+(?!as\\b)\\w+', flags: 'gi' },
    ],
  },
  'Word formation: prefixes and suffixes': {
    description: 'Build words with prefixes (un-, dis-, re-) and suffixes (-ment, -ness, -able, -tion, -ity).',
    correctExamples: [
      'The government made a decision about the roads.',
      'She showed great bravery in the storm.',
    ],
    commonErrors: [
      { error: 'The government made a decide about the roads.', correction: 'The government made a decision about the roads.' },
      { error: 'She showed great brave in the storm.', correction: 'She showed great bravery in the storm.' },
    ],
  },
  'Causatives': {
    description: 'Use make/let/have + object + base verb: the rules make us wait; they let us leave early.',
    correctExamples: [
      'The rules make us wait.',
      'They let us leave early.',
    ],
    commonErrors: [
      { error: 'The rules makes us wait.', correction: 'The rules make us wait.' },
      { error: 'They let us to leave early.', correction: 'They let us leave early.' },
    ],
    finderPatterns: [
      { kind: 'causative', pattern: '\\b(?:make|lets?|have|help)\\s+(?:me|us|you|him|her|them|people|students|children)\\s+to\\b', flags: 'gi' },
    ],
  },
  'Purpose, result and contrast': {
    description: 'Use to/so that for purpose, so/such … that for result, and but/however for contrast.',
    correctExamples: [
      'I got up early so that I could catch the train.',
      'It was such a long film that we left late.',
    ],
    commonErrors: [
      { error: 'I got up early for I could catch the train.', correction: 'I got up early so that I could catch the train.' },
      { error: 'It was so a long film that we left late.', correction: 'It was such a long film that we left late.' },
    ],
  },
  'Linking and concession': {
    description: 'Join ideas with and, but, so and because, and concede with although or even though — not although … but.',
    correctExamples: [
      'The flat is small, but it has a nice balcony.',
      'Although the price is high, the quality is good.',
    ],
    commonErrors: [
      { error: 'Although the price is high, but the quality is good.', correction: 'Although the price is high, the quality is good.' },
      { error: 'The flat is small so it has a nice balcony.', correction: 'The flat is small, but it has a nice balcony.' },
    ],
    finderPatterns: [
      { kind: 'concession', pattern: '\\b(?:although|even though)\\b[^.!?]{0,60},?\\s+but\\b', flags: 'gi' },
    ],
  },
  'the past perfect for an earlier past ("I had never lived alone before")': {
    description: 'Use had + past participle for the earlier of two past events, and after never … before for a first experience.',
    correctExamples: [
      'I had never lived alone before I moved out.',
      'She had finished before I arrived.',
    ],
    commonErrors: [
      { error: 'I never lived alone before I moved out.', correction: 'I had never lived alone before I moved out.' },
      { error: 'She had finish before I arrived.', correction: 'She had finished before I arrived.' },
    ],
  },
  'narrative style': {
    description: 'Tell a story in a clear past sequence with first, then, after that and finally, all in the past simple.',
    correctExamples: [
      'First we visited the castle; then we had lunch by the river.',
      'After that we walked to the harbour and finally went home.',
    ],
    commonErrors: [
      { error: 'First we visit the castle, after that we had lunch.', correction: 'First we visited the castle; after that we had lunch.' },
      { error: 'In the end we was very tired.', correction: 'In the end we were very tired.' },
    ],
  },
  'phrasal verbs and their word order': {
    description: 'Keep the particle with the verb, and put a pronoun between verb and particle: look after the children, put it down.',
    correctExamples: [
      'She looks after her grandchildren.',
      'Could you turn the volume down?',
    ],
    commonErrors: [
      { error: 'She looks her grandchildren.', correction: 'She looks after her grandchildren.' },
      { error: 'I will look the matter tomorrow.', correction: 'I will look into the matter tomorrow.' },
    ],
    finderPatterns: [
      { kind: 'phrasal verb order', pattern: '\\b(?:down|up|out|in|off|over|back|away)\\s+(?:it|them|him|her|us|me)\\b', flags: 'gi' },
    ],
  },
  'Hedging': {
    description: 'Soften general claims with tends to, often, in general and it seems.',
    correctExamples: [
      'Prices tend to rise in August.',
      'In general, the service is quick.',
    ],
    commonErrors: [
      { error: 'Prices always rise in August.', correction: 'Prices often rise in August.' },
      { error: 'The system is broken for sure.', correction: 'The system seems to be broken.' },
    ],
  },
  'Building an argument': {
    description: 'Structure an argument: state your view, give reasons with firstly and moreover, add a counter-view, then conclude.',
    correctExamples: [
      'In my view, cycle lanes are worth the cost because they are safer.',
      'Firstly, the cost is low; moreover, the roads become quieter.',
    ],
    commonErrors: [
      { error: 'I think cycle lanes is worth the cost.', correction: 'I think cycle lanes are worth the cost.' },
      { error: 'Firstly, the cost is low, and secondly the roads are safer are good reasons.', correction: 'Firstly, the cost is low, and secondly the roads are safer; these are good reasons.' },
    ],
  },
  // Task 49 · 7.5: the 20 Dec 2026 syllabus (Weeks 8–31, B1–B2 only).
  "Third conditional": {
    description: "Use if + past perfect, would/could/might have + past participle for an unreal past and its past result.",
    correctExamples: [
      "If I had left earlier, I would have caught the train.",
      "We wouldn't have got lost if we had checked the map.",
    ],
    commonErrors: [
      { error: "If I would have left earlier, I would have caught the train.", correction: "If I had left earlier, I would have caught the train." },
      { error: "If I had known, I would told you.", correction: "If I had known, I would have told you." },
    ],
    finderPatterns: [
      { kind: 'conditional', pattern: '\\bif\\s+(?:i|you|we|they|he|she|it)\\s+would\\b', flags: 'gi' },
    ],
  },
  "Future in the past: was going to, would (plans that changed)": {
    description: "Use was/were going to + base verb for a plan that changed, and would for the future seen from the past.",
    correctExamples: [
      "I was going to come on Monday, but I had to work.",
      "She said she would call me later.",
    ],
    commonErrors: [
      { error: "I was go to come on Monday, but I had to work.", correction: "I was going to come on Monday, but I had to work." },
      { error: "I was going to came on Monday.", correction: "I was going to come on Monday." },
    ],
  },
  "be supposed to (expectation and hearsay)": {
    description: "Use am/is/are/was/were supposed to + base verb for what is expected, or for what people say.",
    correctExamples: [
      "I'm supposed to take one tablet a day.",
      "This clinic is supposed to be very good.",
    ],
    commonErrors: [
      { error: "I supposed to take one tablet a day.", correction: "I'm supposed to take one tablet a day." },
      { error: "I'm suppose to take one tablet a day.", correction: "I'm supposed to take one tablet a day." },
    ],
  },
  "-ing clauses (Walking home, I… and after / before + -ing)": {
    description: "Use an -ing clause when both parts have the same subject, and -ing after before, after and while.",
    correctExamples: [
      "Walking home, I saw an old friend.",
      "After finishing the painting, she sold it.",
    ],
    commonErrors: [
      { error: "Walk home, I saw an old friend.", correction: "Walking home, I saw an old friend." },
      { error: "After to finish the painting, she sold it.", correction: "After finishing the painting, she sold it." },
    ],
  },
  "Giving opinions and advice with -ing: it's worth -ing, there's no point in -ing, suggest / recommend + -ing": {
    description: "Use the -ing form after it's worth, there's no point in, suggest and recommend.",
    correctExamples: [
      "It's worth asking for advice.",
      "There's no point in waiting.",
      "I'd suggest talking to her first.",
    ],
    commonErrors: [
      { error: "It's worth to ask for advice.", correction: "It's worth asking for advice." },
      { error: "I suggest to talk to her first.", correction: "I suggest talking to her first." },
      { error: "There's no point to wait.", correction: "There's no point in waiting." },
    ],
  },
  "so / such": {
    description: "Use so + adjective or adverb, and such (a/an) + (adjective) + noun, often with a that-clause for the result.",
    correctExamples: [
      "It was so unfair that people complained.",
      "It was such a difficult choice.",
    ],
    commonErrors: [
      { error: "It was a so difficult choice.", correction: "It was such a difficult choice." },
      { error: "It was such unfair that people complained.", correction: "It was so unfair that people complained." },
    ],
  },
  "too / enough": {
    description: "Use too + adjective, adjective + enough and enough + noun, followed by to + base verb.",
    correctExamples: [
      "It's too late to change the rule.",
      "She isn't old enough to vote.",
      "We don't have enough time to decide.",
    ],
    commonErrors: [
      { error: "She isn't enough old to vote.", correction: "She isn't old enough to vote." },
      { error: "It's too much late to change the rule.", correction: "It's too late to change the rule." },
    ],
  },
  "it + seem / be + adjective + that-clause": {
    description: "Use it + seems/is + adjective + that to give a careful, impersonal view; never leave out it.",
    correctExamples: [
      "It seems likely that prices will rise.",
      "It is clear that the plan has problems.",
    ],
    commonErrors: [
      { error: "Seems likely that prices will rise.", correction: "It seems likely that prices will rise." },
      { error: "Is clear that the plan has problems.", correction: "It is clear that the plan has problems." },
    ],
  },
  "Causative have something done": {
    description: "Use have + object + past participle when someone else does a job for you.",
    correctExamples: [
      "I had my hair cut last week.",
      "We're having the boiler repaired tomorrow.",
    ],
    commonErrors: [
      { error: "I had cut my hair at the hairdresser's.", correction: "I had my hair cut at the hairdresser's." },
      { error: "I had my phone repair last week.", correction: "I had my phone repaired last week." },
    ],
  },
  "Focus at B2: The point / thing / problem is (that)…, The reason (why)… is…, adverbs in front position": {
    description: "Put the focus first with The point/thing/problem is (that)… or The reason (why)… is…, or start with an adverb such as Fortunately or Personally.",
    correctExamples: [
      "The problem is that nobody asked us.",
      "The reason I moved is the weather.",
      "Personally, I prefer the first option.",
    ],
    commonErrors: [
      { error: "The problem is nobody asked to us.", correction: "The problem is that nobody asked us." },
      { error: "The reason because I moved is the weather.", correction: "The reason I moved is the weather." },
    ],
  },
  "-ing / -ed adjectives": {
    description: "Use -ing for what causes a feeling and -ed for how a person feels.",
    correctExamples: [
      "The lesson was interesting.",
      "I'm interested in languages.",
    ],
    commonErrors: [
      { error: "I'm very boring in this class.", correction: "I'm very bored in this class." },
      { error: "I'm interesting in languages.", correction: "I'm interested in languages." },
    ],
  },
  "quite, rather": {
    description: "Use quite and rather before an adjective to mean \"more than a little\": quite a long journey, rather cold.",
    correctExamples: [
      "It's quite a long text.",
      "The room was rather cold.",
    ],
    commonErrors: [
      { error: "It's a quite long text.", correction: "It's quite a long text." },
      { error: "It was a rather of cold.", correction: "It was rather cold." },
    ],
  },
  "Linking contrast and time: although / even though / whereas, despite the fact that, once, while": {
    description: "Link contrast with although, even though, whereas and despite the fact that, and time with once and while; never although … but.",
    correctExamples: [
      "Although it was late, we kept walking.",
      "I like the coast, whereas my brother prefers the mountains.",
      "Once we had checked in, we went for a walk.",
    ],
    commonErrors: [
      { error: "Although it was late, but we kept walking.", correction: "Although it was late, we kept walking." },
      { error: "Despite the fact it rained, but we went out.", correction: "Despite the fact that it rained, we went out." },
      { error: "Despite it was late, we kept walking.", correction: "Although it was late, we kept walking." },
    ],
  },
  "Preferences at B2: rather than + -ing": {
    description: "Use rather than + -ing to say what you do not choose.",
    correctExamples: [
      "I'd choose an evening class rather than studying alone.",
      "Rather than waiting, she asked for help.",
    ],
    commonErrors: [
      { error: "Rather than to wait, she asked for help.", correction: "Rather than waiting, she asked for help." },
      { error: "Rather to waiting, she asked for help.", correction: "Rather than waiting, she asked for help." },
    ],
  },
  "verb + someone + -ing (I don't mind you asking)": {
    description: "After verbs such as mind, remember and imagine, use person + -ing.",
    correctExamples: [
      "I don't mind you asking.",
      "I remember my teacher explaining it.",
    ],
    commonErrors: [
      { error: "I don't mind that you ask me it.", correction: "I don't mind you asking me." },
      { error: "I remember my teacher to explain it.", correction: "I remember my teacher explaining it." },
    ],
  },
  "Probability: be bound to, be (un)likely to, be sure to, it's likely that…": {
    description: "Use be + bound/likely/unlikely/sure + to + base verb, or it's likely that + clause.",
    correctExamples: [
      "We're bound to see her there.",
      "Prices are likely to rise.",
      "It's likely that the centre will change.",
    ],
    commonErrors: [
      { error: "Prices are likely rise in August.", correction: "Prices are likely to rise in August." },
      { error: "We are bound see her there.", correction: "We are bound to see her there." },
      { error: "Is likely that prices will rise.", correction: "It's likely that prices will rise." },
    ],
  },
};

// Recycled labels that name a point already described above.
STRUCTURE_PROFILES['wish / if only (+ past simple and past perfect)'] = STRUCTURE_PROFILES['wish / if only'];
STRUCTURE_PROFILES['be supposed to'] = STRUCTURE_PROFILES['be supposed to (expectation and hearsay)'];

/**
 * The profiles for a week's own structures, in structure order. A structure
 * with no authored profile would be a silent gap, so the lookup fails loudly
 * in development rather than dropping the structure from the prompt.
 *
 * @param {string[]} structures
 * @returns {(StructureProfile & { structure: string })[]}
 */
export function structureProfiles(structures) {
  const list = Array.isArray(structures) ? structures : [];
  return list.map((structure) => {
    const profile = STRUCTURE_PROFILES[structure];
    if (!profile) {
      throw new Error(`week-grammar-profiles: no profile for structure "${structure}"`);
    }
    return { structure, ...profile };
  });
}

/**
 * One rendered line per structure for a correction prompt: description,
 * correct examples, and the typical learner errors with their corrections.
 *
 * @param {string[]} structures
 * @returns {string[]}
 */
export function profilePromptLines(structures) {
  return structureProfiles(structures).map((profile) => {
    const correct = profile.correctExamples.map((example) => `"${example}"`).join(' · ');
    const never = profile.neverCorrect?.length
      ? ` Correct, never change: ${profile.neverCorrect.map((example) => `"${example}"`).join(' · ')}` : '';
    const errors = profile.commonErrors
      .map((item) => `"${item.error}" → "${item.correction}"`)
      .join(' · ');
    return `- ${profile.structure}: ${profile.description} Correct: ${correct} Typical learner errors: ${errors}${never}`;
  });
}
