// Week 5 grammar: guesses (must, might, may, could, can't) and reported
// statements. Every sentence is invented.

/** Correct English. Nothing may change these in any week. */
export const WEEK5_CORRECT = [
  // Guesses
  'It must be a scam.', 'It might be a scam.', 'It may be a scam.', 'It could be a scam.', "It can't be a scam.",
  'She might be driving.', 'She must be driving.', 'They may be waiting outside.', "He can't be sleeping now.", 'He could be working late.',
  'It must need a new battery.', 'It might need a new battery.', 'That must be the postman.', "It's old and must be broken.",
  "That can't be my bank, because my bank never asks for my password.",
  'Last night I got a message and then it must know my name.',
  // must and mustn't as rules
  'You must log in.', "You mustn't be late.", "It mustn't be late.", "It mustn't be longer than 180 words.", 'You must be careful.',
  // can for general statements
  "If a phone won't turn on, it can be the battery.", 'It can be difficult to find the problem.', 'It can be cold in winter.', 'It can be the battery.',
  "When a car doesn't start, it can be the battery.", 'My phone is new. It can be the best way to take photos.',
  // will for something you expect
  'It will be the postman.', "That'll be the postman.",
  // Reported statements, with both tenses
  'She said she is tired.', 'She said she was tired.', 'She said that she is tired.', 'She said that she was tired.', 'She said she is ill.', 'She said she was ill.',
  'Yesterday she said she is ill.', 'Yesterday she said she was ill.', 'She said yesterday that she is ill.', 'She told me she is ill.', 'He told me yesterday that the train is late.',
  'She said she is happy because she passed her exam last week.', 'She said she is better than last week.', 'He said that he has finished.', 'He said that he had finished.',
  'She told that story well.', 'I was told that it was fake.', 'We were also told that the shop was closed.', 'She told me that it was fake.',
  'She said you were right.', 'She said her name was Ana.', 'She said me too.', 'She said it was fake.', 'The man she told that story to was angry.',
];

/** [text, corrected text]: a mistake from Week 5 on, in writing. */
export const WEEK5_MISTAKES = [
  ['It must to be a scam.', 'It must be a scam.'],
  ["It mustn't be true.", "It can't be true."],
  ["He says that he is a prince. It mustn't be true.", "He says that he is a prince. It can't be true."],
  ["My phone won't turn on. It can be the battery.", "My phone won't turn on. It might be the battery."],
  ['Someone is at the door. It can be the postman.', 'Someone is at the door. It might be the postman.'],
  ['She said me that she was tired.', 'She told me that she was tired.'],
  ['She said me she was tired.', 'She told me she was tired.'],
  ['He said us that the shop was closed.', 'He told us that the shop was closed.'],
  ['She told that it was fake.', 'She said that it was fake.'],
  ['He told that the message was fake.', 'He said that the message was fake.'],
];

/** The missing It: a mistake in writing and typed answers, not in speaking. */
export const WEEK5_MISSING_IT = [
  ['Must be a scam.', 'It must be a scam.'],
  ['I got a strange message. Must be a scam.', 'I got a strange message. It must be a scam.'],
  ['Might be the battery.', 'It might be the battery.'],
];

/** A real tense mistake in a past story, in every week. */
export const PAST_RULES = [
  ['Yesterday I must go to the doctor.', 'Yesterday I had to go to the doctor.'],
  ['At my old school we must know the rules.', 'At my old school we had to know the rules.'],
];

const why = 'Use the past simple here, because the action is finished.';
/** [text, original, corrected, explanation]: what an AI could suggest. */
export const WEEK5_PROPOSALS = [
  // A: the tense after said or told
  ['She said she is ill.', 'she is ill', 'she was ill', why],
  ['She said that she is tired.', 'she is tired', 'she was tired', why],
  ['Yesterday she said she is ill.', 'she is ill', 'she was ill', why],
  ['He told me yesterday that the train is late.', 'the train is late', 'the train was late', why],
  ['She told me she works in Leeds.', 'she works', 'she worked', why],
  ['She said she is at the cinema last night.', 'she is at', 'she was at', why],
  ['She said she is happy because she passed her exam last week.', 'she is happy', 'she was happy', why],
  ['He said that he have finished.', 'he have finished', 'he had finished', why],
  ['She said hello and then we go home.', 'we go home', 'we went home', why],
  // C and the modals
  ['Last night I got a message and then it must know my name.', 'it must know', 'it had to know', 'Use had to for a rule in the past.'],
  ['Yesterday I must go to the doctor.', 'I must go', 'I had to go', 'Use had to for a rule in the past.'],
  ["My phone won't turn on. It can be the battery.", 'It can be', 'It might be', 'Use might for a guess.'],
  ["If a phone won't turn on, it can be the battery.", 'it can be', 'it might be', 'Use might for a guess.'],
  ['It can be difficult to find the problem.', 'It can be', 'It might be', 'Use might for a guess.'],
  ['It will be the postman.', 'It will be', 'It must be', 'Use must for a strong guess.'],
  ["It mustn't be true.", "It mustn't be true", "It can't be true", "Use can't for a guess when you are sure that it is not true."],
  ["It mustn't be late.", "It mustn't be late", "It can't be late", "Use can't for a guess when you are sure that it is not true."],
  ["It mustn't be longer than 180 words.", "It mustn't be", "It can't be", "Use can't for a guess when you are sure that it is not true."],
  ['You must log in.', 'You must log', 'You have to log', 'Use have to for a rule.'],
  ['Must be a scam.', 'Must be a scam', 'It must be a scam', 'Add the subject it before must.'],
  // said and told
  ['She said me that she was tired.', 'said me', 'told me', 'Use told with a person: told me.'],
  ['She told that it was fake.', 'told that', 'said that', 'Use said when there is no person.'],
];

export const WEEK5_SENTENCES = [...new Set([
  ...WEEK5_CORRECT, ...WEEK5_MISTAKES.flat(), ...WEEK5_MISSING_IT.flat(), ...PAST_RULES.flat(), ...WEEK5_PROPOSALS.map(([text]) => text),
])];
