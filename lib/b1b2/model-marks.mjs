/**
 * Did the model really mark the work? Without one mark of its own, the
 * validators in feedback-schema.ts fill every mark with 3 and the text with
 * kind but empty sentences, and the learner would read that as real feedback.
 */
const isMark = (value) => (typeof value === 'number' || (typeof value === 'string' && value.trim() !== '')) && Number.isFinite(Number(value));
const valuesOf = (value) => (value && typeof value === 'object' ? Object.values(value) : []);

/** @param {unknown} raw The model's own reply, before any validation. */
export function hasModelMarks(raw) {
  const reply = /** @type {{ areas?: unknown, rubric?: unknown }} */ (raw && typeof raw === 'object' ? raw : {});
  return valuesOf(reply.rubric).some(isMark)
    || valuesOf(reply.areas).some((area) => isMark(area?.score ?? area?.mark));
}

/** Thrown like any other broken answer, so the learner reads an honest message. */
export class NoFeedbackError extends Error {
  constructor() {
    super('Model returned no marks.');
    this.name = 'NoFeedbackError';
  }
}
