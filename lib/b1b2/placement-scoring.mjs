/**
 * Task 49 (7.65): every placement question also offers "I'm not sure". It is
 * sent as -1, never matches an option, and so always counts as wrong:
 * a guess cannot push the level up.
 */
export const PLACEMENT_NOT_SURE = -1;
export const PLACEMENT_NOT_SURE_LABEL = "I'm not sure";

/**
 * The text of the chosen option. A page opened before task 49e, and a test saved
 * on the device by one, holds the option's place in the list instead.
 */
export function placementAnswerText(answer, options) {
  if (answer === PLACEMENT_NOT_SURE) return PLACEMENT_NOT_SURE;
  if (typeof answer === 'number') return options[answer] ?? null;
  return options.includes(answer) ? answer : null;
}

/** Score a complete v2 diagnostic on the server. `key` is [{ options, answer }], with the right option's text. */
export function scorePlacement(answers, key) {
  if (key.length !== 24) throw new Error('Placement questions are unavailable.');
  const given = Array.isArray(answers) && answers.length === 24
    ? answers.map((answer, index) => placementAnswerText(answer, key[index].options))
    : [null];
  if (given.includes(null)) throw new Error('Provide 24 valid answers.');
  const score = given.filter((answer, index) => answer !== PLACEMENT_NOT_SURE && answer === key[index].answer).length;
  return { score, total: 24, placement: score <= 11 ? 'foundation' : score <= 18 ? 'stage1' : 'stage2' };
}
