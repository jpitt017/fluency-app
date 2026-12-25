/**
 * 80 invented answers for the shared answer check: 40 correct answers that are
 * not our model answer, and 40 answers with a real mistake. No learner texts
 * and no course items. The word rules cannot decide any of them, so in the app
 * each one would go to the AI (tests/unit/fair-answers-eval.mjs checks that).
 *
 * Row: [what it practises, sentence or question, model answer, learner's answer].
 */
const REVIEW_RIGHT = [
  ['comparative', 'My new job is more easy than the old one.', 'My new job is easier than the old one.', "My new job isn't as hard as the old one."],
  ['verb pattern', 'She suggested to go by train.', 'She suggested going by train.', 'She suggested that we go by train.'],
  ['verb pattern', "I can't stand to wait in queues.", "I can't stand waiting in queues.", 'I hate waiting in queues.'],
  ['prepositions', 'He is married with a doctor.', 'He is married to a doctor.', "He's a doctor's husband."],
  ['prepositions', 'It depends of the weather.', 'It depends on the weather.', 'That depends on what the weather is like.'],
  ['modal', 'You must to wear a helmet here.', 'You must wear a helmet here.', 'You have to wear a helmet here.'],
  ['quantifier', 'I have few money this month.', 'I have little money this month.', "I don't have much money this month."],
  ['conditional', 'If I would have more time, I would learn the piano.', 'If I had more time, I would learn the piano.', "I'd learn the piano if I had more free time."],
  ['question form', 'How long you have worked here?', 'How long have you worked here?', 'How long have you been working here?'],
  ['so and such', 'It was so boring meeting that I fell asleep.', 'It was such a boring meeting that I fell asleep.', 'The meeting was so boring that I fell asleep.'],
  ['relative clause', 'The man which fixed my car was very kind.', 'The man who fixed my car was very kind.', 'The man that fixed my car was very kind.'],
  ['adverbs', 'He drives very careful.', 'He drives very carefully.', "He's a very careful driver."],
  ['reported speech', 'She asked me where did I live.', 'She asked me where I lived.', 'She wanted to know where I lived.'],
  ['uncountable', 'Can you give me an advice?', 'Can you give me some advice?', 'Could you give me a piece of advice?'],
];
const REVIEW_WRONG = [
  ['comparative', 'My new job is more easy than the old one.', 'My new job is easier than the old one.', 'My new job is easier that the old one.'],
  ['verb pattern', 'She suggested to go by train.', 'She suggested going by train.', 'She suggested us to go by train.'],
  ['verb pattern', "I can't stand to wait in queues.", "I can't stand waiting in queues.", "I can't stand wait in queues."],
  ['prepositions', 'He is married with a doctor.', 'He is married to a doctor.', 'He is married by a doctor since May.'],
  ['prepositions', 'It depends of the weather.', 'It depends on the weather.', 'It depends from the weather.'],
  ['modal', 'You must to wear a helmet here.', 'You must wear a helmet here.', 'You must wearing a helmet here.'],
  ['quantifier', 'I have few money this month.', 'I have little money this month.', "I don't have many money this month."],
  ['conditional', 'If I would have more time, I would learn the piano.', 'If I had more time, I would learn the piano.', 'If I have more time, I would learn the piano.'],
  ['question form', 'How long you have worked here?', 'How long have you worked here?', 'How long do you have worked here?'],
  ['so and such', 'It was so boring meeting that I fell asleep.', 'It was such a boring meeting that I fell asleep.', 'It was such boring meeting that I fell asleep.'],
  ['relative clause', 'The man which fixed my car was very kind.', 'The man who fixed my car was very kind.', 'The man he fixed my car was very kind.'],
  ['adverbs', 'He drives very careful.', 'He drives very carefully.', 'He drives with very careful.'],
  ['reported speech', 'She asked me where did I live.', 'She asked me where I lived.', 'She asked to me where I lived.'],
  ['uncountable', 'Can you give me an advice?', 'Can you give me some advice?', 'Can you give me some advices?'],
];
const FIX_RIGHT = [
  ['the past simple', 'I have started this course in January.', 'I started this course in January.', 'I began this course in January.'],
  ['the past simple', 'Last night we have eaten at a new restaurant.', 'Last night we ate at a new restaurant.', 'We went to a new restaurant for dinner last night.'],
  ['the present perfect with since', 'I know Marta since 2015.', 'I have known Marta since 2015.', 'I met Marta in 2015 and we are still friends.'],
  ['the present perfect with for', 'We live in this flat for six months.', 'We have lived in this flat for six months.', "We've been living in this flat for six months."],
  ['used to', 'When I was a child, I was used to climb trees.', 'When I was a child, I used to climb trees.', 'As a child, I used to climb trees.'],
  ['the past perfect', 'When I got to the station, the train already left.', 'When I got to the station, the train had already left.', 'The train had already gone when I got to the station.'],
  ['the passive', 'This cheese makes in Wales.', 'This cheese is made in Wales.', 'This cheese comes from Wales.'],
  ["mustn't and don't have to", "It's free, so you mustn't pay.", "It's free, so you don't have to pay.", "It's free, so you don't need to pay."],
  ['the present continuous for plans', 'I meet my dentist at four tomorrow.', "I'm meeting my dentist at four tomorrow.", "I'm seeing my dentist at four tomorrow."],
  ['the first conditional', 'If you will need help, call me.', 'If you need help, call me.', 'Call me if you need any help.'],
];
const FIX_WRONG = [
  ['the past simple', 'I have started this course in January.', 'I started this course in January.', 'I have begun this course in January.'],
  ['the past simple', 'Last night we have eaten at a new restaurant.', 'Last night we ate at a new restaurant.', 'Last night we have had dinner at a new restaurant.'],
  ['the present perfect with since', 'I know Marta since 2015.', 'I have known Marta since 2015.', 'I am knowing Marta since 2015.'],
  ['the present perfect with for', 'We live in this flat for six months.', 'We have lived in this flat for six months.', 'We are living in this flat for six months.'],
  ['the present perfect with for', 'We live in this flat for six months.', 'We have lived in this flat for six months.', 'We have lived in this flat since six months.'],
  ['used to', 'When I was a child, I was used to climb trees.', 'When I was a child, I used to climb trees.', 'When I was a child, I used climb trees.'],
  ['the past perfect', 'When I got to the station, the train already left.', 'When I got to the station, the train had already left.', 'When I got to the station, the train has already left.'],
  ['the passive', 'This cheese makes in Wales.', 'This cheese is made in Wales.', 'This cheese is making in Wales.'],
  ["mustn't and don't have to", "It's free, so you mustn't pay.", "It's free, so you don't have to pay.", "It's free, so you don't must pay."],
  ['the present continuous for plans', 'I meet my dentist at four tomorrow.', "I'm meeting my dentist at four tomorrow.", 'I meeting my dentist at four tomorrow.'],
  ['the first conditional', 'If you will need help, call me.', 'If you need help, call me.', "If you'll need any help, call me."],
  ['the first conditional', 'If you will need help, call me.', 'If you need help, call me.', 'If you needs help, call me.'],
];
const REWRITE_RIGHT = [
  ['the passive', 'They clean the offices every night. (passive)', 'The offices are cleaned every night.', 'Every night, all the offices are cleaned.'],
  ['the passive', 'Someone took my umbrella. (passive)', 'My umbrella was taken.', 'My umbrella has been taken.'],
  ['the present perfect with since', 'I started playing chess in 2019. (since)', 'I have played chess since 2019.', "I've been playing chess since 2019."],
  ['the present perfect with for', 'She became a nurse ten years ago. (for)', 'She has been a nurse for ten years.', "She's worked as a nurse for ten years."],
  ["don't have to", "It isn't necessary to bring food. (don't have to)", "You don't have to bring food.", "You don't have to bring any food with you."],
  ['used to', "He smoked, but he doesn't smoke now. (used to)", 'He used to smoke.', 'He used to be a smoker.'],
  ['the comparative with as … as', 'The bus is slower than the train. (as)', 'The bus is not as fast as the train.', "The bus doesn't go as fast as the train."],
  ['the present continuous for plans', 'My plan for Saturday is dinner with Leo. (present continuous)', "I'm having dinner with Leo on Saturday.", "On Saturday I'm going out for dinner with Leo."],
  ['the second conditional', "I don't have a car, so I don't drive to work. (if)", 'If I had a car, I would drive to work.', "I'd go to work by car if I had one."],
  ['reported speech', '"I am tired," she said. (said that)', 'She said that she was tired.', 'She said that she was feeling tired.'],
];
const REWRITE_WRONG = [
  ['the passive', 'They clean the offices every night. (passive)', 'The offices are cleaned every night.', 'The offices is cleaned by them every night.'],
  ['the passive', 'Someone took my umbrella. (passive)', 'My umbrella was taken.', 'My umbrella was taking by someone.'],
  ['the present perfect with since', 'I started playing chess in 2019. (since)', 'I have played chess since 2019.', 'I play chess since 2019.'],
  ['the present perfect with for', 'She became a nurse ten years ago. (for)', 'She has been a nurse for ten years.', 'She is a nurse for ten years.'],
  ['used to', "He smoked, but he doesn't smoke now. (used to)", 'He used to smoke.', 'He used to smoking.'],
  ['the comparative with as … as', 'The bus is slower than the train. (as)', 'The bus is not as fast as the train.', 'The bus is not as faster as the train.'],
  ['the second conditional', "I don't have a car, so I don't drive to work. (if)", 'If I had a car, I would drive to work.', 'If I would have a car, I would drive to work.'],
  ['reported speech', '"I am tired," she said. (said that)', 'She said that she was tired.', 'She said me that she was tired.'],
];
const ORDER_RIGHT = [
  ['word order with adverbs', 'Put the words in order: usually / at home / we / on Sundays / eat', 'We usually eat at home on Sundays.', 'Usually we eat at home on Sundays.'],
  ['word order with adverbs', 'Put the words in order: slowly / the door / opened / she', 'She slowly opened the door.', 'She opened the door slowly.'],
];
const ORDER_WRONG = [
  ['word order with adverbs', 'Put the words in order: usually / at home / we / on Sundays / eat', 'We usually eat at home on Sundays.', 'We eat usually on Sundays at home.'],
  ['word order with adverbs', 'Put the words in order: slowly / the door / opened / she', 'She slowly opened the door.', 'She opened slowly the door.'],
];
const PARTICIPLE_RIGHT = [
  ['the past participle of "write": written', "She's wrote to the council twice.", "She's written to the council twice.", 'She has written two letters to the council.'],
  ['the past participle of "break": broken', "I've broke my glasses again.", "I've broken my glasses again.", 'My glasses are broken again.'],
  ['the past participle of "see": seen', 'Have you saw my keys?', 'Have you seen my keys?', 'Have you seen my keys anywhere?'],
  ['the past participle of "drive": driven', "He's never drove a van.", "He's never driven a van.", 'He has never driven a van before.'],
];
const PARTICIPLE_WRONG = [
  ['the past participle of "write": written', "She's wrote to the council twice.", "She's written to the council twice.", 'She have written to the council twice.'],
  ['the past participle of "break": broken', "I've broke my glasses again.", "I've broken my glasses again.", 'I am broken my glasses again.'],
  ['the past participle of "see": seen', 'Have you saw my keys?', 'Have you seen my keys?', 'Did you seen my keys?'],
  ['the past participle of "drive": driven', "He's never drove a van.", "He's never driven a van.", 'He never has driving a van.'],
];

const rows = (kind, task, right, list) => list.map(([practises, original, reference, answer], index) => ({
  id: `${kind}-${right ? 'right' : 'wrong'}-${index + 1}`, kind, right, original, reference, answer, practises,
  ...(task ? { exercise: { task, practises } } : {}),
}));

export const FAIR_ANSWERS = Object.freeze([
  ...rows('review', null, true, REVIEW_RIGHT), ...rows('review', null, false, REVIEW_WRONG),
  ...rows('fix', 'fix', true, FIX_RIGHT), ...rows('fix', 'fix', false, FIX_WRONG),
  ...rows('rewrite', 'rewrite', true, REWRITE_RIGHT), ...rows('rewrite', 'rewrite', false, REWRITE_WRONG),
  ...rows('order', 'order', true, ORDER_RIGHT), ...rows('order', 'order', false, ORDER_WRONG),
  ...rows('participle', 'fix', true, PARTICIPLE_RIGHT), ...rows('participle', 'fix', false, PARTICIPLE_WRONG),
]);
