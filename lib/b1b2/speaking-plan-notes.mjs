import { pageDeletionGeneration, storedCopyIsCurrent } from './deletion-epoch.mjs';

/**
 * The learner's key words for their talk, kept on this device from the moment
 * they are typed until the recording is saved: from then on they are on the
 * account. The prefix is in LEARNER_STORAGE_PREFIXES, so "Delete my learning
 * data" removes them too.
 */
export const PLAN_NOTES_PREFIX = 'fluency:speaking-plan:';

const keyFor = (week) => `${PLAN_NOTES_PREFIX}${week}`;
const browserStorage = () => window.localStorage;

/** The stored notes for these plan points, or null. Never another learner's, never from before a deletion. */
export function readPlanNotes(week, labels, getStorage = browserStorage) {
  try {
    const copy = JSON.parse(getStorage().getItem(keyFor(week)) ?? 'null');
    if (!copy || typeof copy.notes !== 'object' || !copy.notes) return null;
    const signedOutPage = !pageDeletionGeneration();
    if (!storedCopyIsCurrent(copy) || (signedOutPage && copy.generation)) return null;
    const notes = Object.fromEntries(labels
      .filter((label) => typeof copy.notes[label] === 'string')
      .map((label) => [label, copy.notes[label]]));
    return Object.keys(notes).length ? notes : null;
  } catch {
    return null;
  }
}

export function writePlanNotes(week, notes, getStorage = browserStorage) {
  try {
    const generation = pageDeletionGeneration();
    getStorage().setItem(keyFor(week), JSON.stringify({
      notes, updatedAt: new Date().toISOString(), ...(generation ? { generation } : {}),
    }));
  } catch { /* storage is unavailable: the notes stay on the page */ }
}

/**
 * The notes to show when the page becomes ready. Words typed into a box before
 * the page's scripts were running are the newest, so they win over the copy on
 * this device, and that copy wins over what the server sent.
 */
export function openingPlanNotes({ shown, stored, typedEarly }) {
  return { ...shown, ...(stored ?? {}), ...typedEarly };
}

export function clearPlanNotes(week, getStorage = browserStorage) {
  try { getStorage().removeItem(keyFor(week)); } catch { /* same */ }
}
