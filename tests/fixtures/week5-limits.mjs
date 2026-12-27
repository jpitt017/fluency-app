// Week 5: where a correction stops. Every sentence is invented.

/** Correct, or not clear: our rules change nothing, with or without the second check. */
export const WEEK5_LEAVE_ALONE = [
  // can: what something is good for
  'This app is great. It can be my teacher.', 'My phone has a good speaker. It can be an alarm.', 'My phone is old, but it can be an alarm.',
  'This word is rude, but it can be a joke.', 'My dog is very clever. It can be my best friend.', 'This robot is new. It can be a teacher.',
  'My old phone is slow. It can be my alarm.', 'This room is quiet. It can be the teacher.', 'The new screen is big. It can be my screen.',
  'My sister has a dog. It can be a friend for her.', 'The garden is small. It can be the best place for the cat.', 'My brother is kind. This can be your teacher.',
  "If my phone won't turn on, it can be the battery.", "Sometimes my phone won't turn on. It can be the battery.", 'There is often a noise at night. It can be the wind.',
  'When someone is at the door, it can be the postman.', "In winter my car won't start. It can be the battery.",
  // Must: notes, lists and requirements
  'I want to buy a phone. Must be a cheap one.', 'My tips for a good password. Must be a strong word.', 'What do you need? Must be a real password.',
  'My phone is broken. Must be a cheap one.', 'I need a new bag. Must be a blue one.', 'I am looking for a flat. Must be near the station.', 'Must be a cheap one.',
  'A strange job advert. Must be a good singer.', 'I want a strange story. Must be a joke.', 'Two things for the party. Must be fake.',
  // mustn't: rules
  "A false name is fine. It mustn't be real.", "Choose a false name. It mustn't be real.", "Use a new name for the story. It mustn't be real.",
  "The gun in the play is plastic. It mustn't be real.", "I don't believe in luck. It mustn't be real.",
  // will, and "me too"
  'It will be the postman because he comes at ten.', 'She said me too.', 'He said me neither.',
];

/** Clear in the text: the second check cannot stop these. [text, corrected] */
export const WEEK5_CERTAIN = [
  ["My phone won't turn on. It can be the battery.", "My phone won't turn on. It might be the battery."],
  ["My phone won't turn on, so it can be the battery.", "My phone won't turn on, so it might be the battery."],
  ["The internet isn't working. It can be the router.", "The internet isn't working. It might be the router."],
  ["My car doesn't work today. It can be the engine.", "My car doesn't work today. It might be the engine."],
  ['Someone is at the door. It can be the postman.', 'Someone is at the door. It might be the postman.'],
  ['There is a strange noise in the kitchen. It can be my cat.', 'There is a strange noise in the kitchen. It might be my cat.'],
  ['Someone is calling me. It can be the bank.', 'Someone is calling me. It might be the bank.'],
  ["I don't believe it. It mustn't be true.", "I don't believe it. It can't be true."],
  ["He says that he is a prince. It mustn't be true.", "He says that he is a prince. It can't be true."],
  ["She told me that she met the king. It mustn't be true.", "She told me that she met the king. It can't be true."],
  ["My brother said the shop was closed. But it mustn't be true.", "My brother said the shop was closed. But it can't be true."],
  ["I don't believe it. It mustn't be real.", "I don't believe it. It can't be real."],
];
/** The same, in writing and typed answers only. */
export const WEEK5_CERTAIN_WRITING = [
  ['I got a strange message. Must be a scam.', 'I got a strange message. It must be a scam.'],
  ["My phone won't turn on. Must be the battery.", "My phone won't turn on. It must be the battery."],
  ['The email looks strange. Must be fake.', 'The email looks strange. It must be fake.'],
];

/** Likely, but not certain: the second check decides. [text, corrected] */
export const WEEK5_SECOND_CHECK = [
  ["It mustn't be true.", "It can't be true."],
  ["My phone won't turn on. It can be a virus.", "My phone won't turn on. It might be a virus."],
  ['Someone is at the door. It can be a friend.', 'Someone is at the door. It might be a friend.'],
  ["My phone won't turn on. It can be the battery or the charger.", null],
];
