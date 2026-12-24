/**
 * "Try saving again" after a lost connection: the first try may have been
 * saved although its answer never arrived. Each recording carries one random
 * key, stored with its file, so a second try finds that file and answers with
 * it. Nothing is saved twice and no try or AI check is used twice.
 *
 * The name is one word: the Storage library turns names such as `save_key` into
 * `saveKey` when it reads a file's details back.
 */
export const SAVE_KEY_METADATA = 'savekey';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function recordingSaveKey(value) {
  return typeof value === 'string' && UUID.test(value) ? value.toLowerCase() : null;
}

/**
 * The learner's row whose file carries `saveKey`, or null. `rows` are that
 * learner's newest saved rows. Any lookup problem means "not found": the
 * ordinary save then runs, with all its own checks.
 */
export async function findSavedRecording(admin, rows, saveKey) {
  if (!saveKey) return null;
  for (const row of rows ?? []) {
    try {
      const { data, error } = await admin.storage.from('speaking-recordings').info(row.recording_path);
      if (!error && data?.metadata?.[SAVE_KEY_METADATA] === saveKey) return row;
    } catch { /* not found */ }
  }
  return null;
}
