/**
 * The marks the model really gave. A mark is a number from 0 to 5; anything
 * else ("4/5", a copied instruction, 45, nothing) is no mark. A missing mark is
 * asked for once more and then left out. It is never filled in with a 3.
 */
/**
 * The marking rules behind the marks that are saved now. Feedback from before
 * the five bands has no number. Add 1 when the bands change, so marks from
 * different rules are never compared. Saved marks are never changed.
 */
export const MARKS_VERSION = 2;

const AREAS = (raw) => (raw && typeof raw === 'object' && raw.areas && typeof raw.areas === 'object' ? raw.areas : {});
const text = (value) => typeof value === 'string' && value.trim() !== '';

/** @returns {number | null} */
export function readMark(value) {
  if (typeof value !== 'number' && !text(value)) return null;
  const mark = Math.round(Number(value));
  return mark >= 0 && mark <= 5 ? mark : null;
}

const markOf = (area) => readMark(area?.score ?? area?.mark);

/** @param {unknown} raw The model's own reply, before any validation. */
export function hasModelMarks(raw) {
  const rubric = raw && typeof raw === 'object' ? /** @type {{ rubric?: unknown }} */ (raw).rubric : null;
  return Object.values(rubric && typeof rubric === 'object' ? rubric : {}).some((value) => readMark(value) !== null)
    || Object.values(AREAS(raw)).some((area) => markOf(area) !== null);
}

/**
 * Is there anything here to show a learner? Without a mark, the reply must at
 * least have a correction or a comment. An empty reply is an honest error.
 * @param {unknown} raw
 */
export function hasFeedback(raw) {
  const reply = /** @type {{ corrections?: unknown, feedback?: unknown }} */ (raw && typeof raw === 'object' ? raw : {});
  return hasModelMarks(raw) || (Array.isArray(reply.corrections) && reply.corrections.length > 0) || text(reply.feedback);
}

/**
 * @template {string} K
 * @param {unknown} raw @param {readonly K[]} keys @returns {K[]}
 */
export function missingMarks(raw, keys) {
  return keys.filter((key) => markOf(AREAS(raw)[key]) === null);
}

/**
 * The same reply with the missing marks from a second answer. A mark that the
 * first answer gave is never changed.
 * @param {Record<string, unknown>} raw @param {unknown} second @param {readonly string[]} keys
 * @returns {Record<string, unknown>}
 */
export function withMissingMarks(raw, second, keys) {
  const areas = { ...AREAS(raw) };
  for (const key of missingMarks(raw, keys)) {
    const score = markOf(AREAS(second)[key]);
    if (score !== null) areas[key] = { ...(areas[key] && typeof areas[key] === 'object' ? areas[key] : {}), score };
  }
  return { ...raw, areas };
}

/** Thrown like any other broken answer, so the learner reads an honest message. */
export class NoFeedbackError extends Error {
  constructor() {
    super('Model returned no marks.');
    this.name = 'NoFeedbackError';
  }
}
