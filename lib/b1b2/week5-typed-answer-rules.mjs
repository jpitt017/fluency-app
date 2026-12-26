// For the server only. It is not in level-guard.mjs, because browser components
// load that file and these examples are also Week 5 answers.

/** How typed answers are checked from Week 5 on; nothing for Weeks 1–4. */
export function week5TypedAnswerRules(weekNumber = null) {
  return Number(weekNumber) >= 5 ? `
Guesses and reported statements:
- Correct guesses: must be, might be, may be, could be, can't be, and modal + be + -ing. "You must log in" is a correct rule, and "It will be the postman" is correct.
- "It must to be" is wrong: It must be. As a guess, "It mustn't be true" is wrong: It can't be true. "Must be a scam" needs a subject: It must be a scam. "It can be the battery" is wrong only as a clear guess about one situation now: It might be the battery.
- After said or told, both tenses are correct: "She said she is tired" and "She said she was tired". Never change the tense, or mark the answer wrong, only because of said or told.
- "She said me" is wrong: She told me. "She told that it was fake" is wrong: She said that it was fake.
` : '';
}
