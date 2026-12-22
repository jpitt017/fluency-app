/**
 * Task 49 (7.65): every placement question also offers "I'm not sure". It is
 * sent as -1, never matches an answer index, and so always counts as wrong:
 * a guess cannot push the level up.
 */
export const PLACEMENT_NOT_SURE = -1;
export const PLACEMENT_NOT_SURE_LABEL = "I'm not sure";

const validAnswer = (answer) => answer === PLACEMENT_NOT_SURE || (Number.isInteger(answer) && answer >= 0 && answer <= 3);

/** Score a complete v2 diagnostic on the server. */
export function scorePlacement(answers, key) {
  if (key.length !== 24) throw new Error('Placement questions are unavailable.');
  if (!Array.isArray(answers) || answers.length !== 24 || !answers.every(validAnswer)) {
    throw new Error('Provide 24 valid answers.');
  }
  const score = key.reduce((total, correct, index) => total + (answers[index] !== PLACEMENT_NOT_SURE && correct === answers[index] ? 1 : 0), 0);
  return { score, total: 24, placement: score <= 11 ? 'foundation' : score <= 18 ? 'stage1' : 'stage2' };
}
