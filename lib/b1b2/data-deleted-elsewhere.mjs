import { DELETION_EPOCH_COOKIE } from './deletion-epoch.mjs';

/**
 * One rule for "your data was deleted on another device", shared by the API
 * routes (server) and the recorders/savers (browser).
 *
 * The server answers 409 with `code: DATA_DELETED_ELSEWHERE` only when the
 * request carried a valid epoch that a *completed* deletion has replaced
 * (reason `epoch_changed`). The browser then clears this page's stored state
 * and shows one notice with a Reload button. The reload reads the new epoch
 * from the server (DeletionEpochSync), so it works without clearing site data.
 */
export const DATA_DELETED_ELSEWHERE = 'data_deleted_elsewhere';
export const DATA_DELETED_ELSEWHERE_MESSAGE = 'Your learning data was deleted on another device. Please reload to start again.';
export const DATA_DELETED_ELSEWHERE_EVENT = 'fluency:data-deleted-elsewhere';

/**
 * Map an epoch error from deletion-generation.mjs to a response. `staleMessage`
 * is the route's own wording for other stale pages (no epoch, unverified).
 */
export function uploadEpochFailure(error, staleMessage = 'Please refresh the page before recording again.') {
  if (error?.code === 'upload_epoch_unavailable') {
    return { status: 503, body: { error: 'Recording is temporarily unavailable. Please try again in a few minutes.' } };
  }
  if (error?.reason === 'epoch_changed') {
    return { status: 409, body: { error: DATA_DELETED_ELSEWHERE_MESSAGE, code: DATA_DELETED_ELSEWHERE } };
  }
  return { status: 409, body: { error: staleMessage } };
}

/** True for the server's answer to a request from before a deletion elsewhere. */
export function isDataDeletedElsewhere(status, body) {
  return status === 409 && Boolean(body) && typeof body === 'object' && body.code === DATA_DELETED_ELSEWHERE;
}

/**
 * Browser-stored learner state. Each is a copy of, or a pointer into, work the
 * deletion erased: writing-draft backups (which would otherwise be re-sent and
 * re-create a deleted draft), step progress and listening play counts.
 * Preferences (feedback detail) and the deletion receipt are kept. Grammar
 * positions are keyed per learner and are cleared only for the learner who
 * deleted (clearGrammarPositions), never another account's on a shared device.
 */
export const LEARNER_STORAGE_PREFIXES = Object.freeze([
  'fluency:writing-draft:',
  'fluency:steps:',
  'fluency:listening-trial-plays:',
  'fluency:placement:',
  'fluency:speaking-plan:',
]);

function keysOf(storage) {
  const keys = [];
  try {
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (typeof key === 'string') keys.push(key);
    }
  } catch { /* storage unavailable */ }
  return keys;
}

/**
 * Remove this device's stored learner state and the JS-readable epoch cookie
 * (both its plain and any Partitioned copy). Returns the keys removed. Never
 * throws: deletion on the server is already complete either way.
 */
export function clearLearnerBrowserState({
  storages = typeof window === 'undefined' ? [] : [safe(() => window.localStorage), safe(() => window.sessionStorage)],
  doc = typeof document === 'undefined' ? null : document,
  secure = typeof location !== 'undefined' && location.protocol === 'https:',
} = {}) {
  const removed = [];
  for (const storage of storages) {
    if (!storage) continue;
    for (const key of keysOf(storage)) {
      if (!LEARNER_STORAGE_PREFIXES.some((prefix) => key.startsWith(prefix))) continue;
      try { storage.removeItem(key); removed.push(key); } catch { /* keep going */ }
    }
  }
  if (doc) {
    try {
      doc.cookie = `${DELETION_EPOCH_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax${secure ? '; Secure' : ''}`;
      if (secure) doc.cookie = `${DELETION_EPOCH_COOKIE}=; Path=/; Max-Age=0; Secure; SameSite=None; Partitioned`;
    } catch { /* cookies disabled */ }
  }
  return removed;
}

function safe(read) {
  try { return read(); } catch { return null; }
}

/**
 * Call when a response says the data was deleted on another device: clear
 * this page's stored state once and ask the page notice to show. Idempotent.
 */
let announced = false;
export function announceDataDeletedElsewhere(target = typeof window === 'undefined' ? null : window) {
  if (!announced) {
    announced = true;
    clearLearnerBrowserState();
  }
  try { target?.dispatchEvent(new CustomEvent(DATA_DELETED_ELSEWHERE_EVENT)); } catch { /* no window */ }
}

/** Returns true (and announces) when this response is "deleted elsewhere". */
export function noticeDataDeletedElsewhere(status, body) {
  if (!isDataDeletedElsewhere(status, body)) return false;
  announceDataDeletedElsewhere();
  return true;
}

/** Test-only: forget that this module already announced. */
export function resetDataDeletedElsewhereForTests() {
  announced = false;
}
