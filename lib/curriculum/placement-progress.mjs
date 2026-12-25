/**
 * Task 49 (7.65): the placement test is about 30 minutes, so its answers are
 * kept on this device until it is finished. Only the learner's own choices are
 * stored; the answer key never reaches the browser.
 */
export const PLACEMENT_PROGRESS_PREFIX = 'fluency:placement:';

export function placementProgressKey(learnerId) {
  return `${PLACEMENT_PROGRESS_PREFIX}${learnerId || 'guest'}`;
}

/** Changes when the questions change, so old answers never fit new questions. */
export function placementQuestionSet(questions) {
  return questions.map((question) => question.id).join(',');
}

export function serialisePlacementProgress(questionSet, answers, writing = '') {
  return JSON.stringify({ questionSet, answers, writing });
}

/** An option's text, -1 for "I'm not sure", or its old place in the list (0–3). */
const usableAnswer = (answer) => (typeof answer === 'string' && answer !== '')
  || (Number.isInteger(answer) && answer >= -1 && answer <= 3);

/** The saved answers, or null when there is nothing usable to continue. */
export function readPlacementProgress(raw, questionSet, total) {
  if (!raw) return null;
  try {
    const saved = JSON.parse(raw);
    if (saved?.questionSet !== questionSet || !Array.isArray(saved.answers)) return null;
    if (!saved.answers.length || saved.answers.length > total) return null;
    if (!saved.answers.every(usableAnswer)) return null;
    return { answers: saved.answers, writing: typeof saved.writing === 'string' ? saved.writing : '' };
  } catch {
    return null;
  }
}

/**
 * The result in B1 English. The test has three outcomes, named as the syllabus
 * names them: below B1, secure B1 (Stage 1) and B1+ (Stage 2).
 */
export const PLACEMENT_LEVELS = {
  foundation: {
    level: 'Below B1',
    canDo: 'I can use simple English to talk about everyday things, such as my family, my home and my work.',
  },
  stage1: {
    level: 'B1',
    canDo: 'I can talk about my experiences and plans, and give short reasons for my opinions.',
  },
  stage2: {
    level: 'B1+',
    canDo: 'I can understand the main ideas of longer texts, and explain my opinions clearly.',
  },
};

/** The names the finished test saves in `placement_result.band`. */
const SAVED_BANDS = { Foundation: 'foundation', 'Stage 1': 'stage1', 'Stage 2': 'stage2' };

/** The level the saved level test showed, in the same words; null before the test. */
export function savedLevelTestResult(placementResult) {
  const placement = Object.hasOwn(SAVED_BANDS, placementResult?.band ?? '') ? SAVED_BANDS[placementResult.band] : null;
  return placement ? PLACEMENT_LEVELS[placement].level : null;
}
