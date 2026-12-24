/**
 * Task 51: one rule for "older than 12 months", used by every page, playback
 * link, turn count and the daily clean-up. It is the database's rule
 * (0110: `created_at < now() - interval '12 months'`), in UTC as on the server.
 */
export const RECORDING_RETENTION_MONTHS = 12;
export const RECORDING_DELETED_MESSAGE = 'Recording deleted after 12 months';
const BUCKET = 'speaking-recordings';
const PROBE_BATCH = 200;

/** `now() - interval '12 months'`, as Postgres counts it (29 February → 28 February). */
export function retentionCutoff(now = new Date()) {
  const cutoff = new Date(now);
  const month = cutoff.getUTCMonth();
  cutoff.setUTCMonth(month - RECORDING_RETENTION_MONTHS);
  if (cutoff.getUTCMonth() !== month) cutoff.setUTCDate(0);
  return cutoff;
}

/**
 * A missing or unreadable date is never old, so it always means "keep".
 * @param {unknown} createdAt
 */
export function isOlderThanRetention(createdAt, now = new Date()) {
  if (typeof createdAt !== 'string' || !createdAt) return false;
  const time = Date.parse(createdAt);
  return Number.isFinite(time) && time < retentionCutoff(now).getTime();
}

/**
 * The owner's setting for weekly-lesson recordings. Anything but an exact
 * `off` or `delete` means `count`: look, but delete nothing.
 * @returns {'off' | 'count' | 'delete'}
 */
export function recordingRetentionMode(value = process.env.RECORDING_RETENTION_MODE) {
  return value === 'off' || value === 'delete' ? value : 'count';
}



/**
 * Which of these recordings are deleted because they are over 12 months old?
 *
 * - The recording must be over 12 months old. A newer recording is never in the
 *   answer: if its file is missing, that is an error, not an expiry.
 * - Its file must be gone from Storage. Weekly recordings also count as deleted
 *   in `delete` mode while they wait for the daily run.
 * - `checkFileDate`: an older weekly attempt has one date for two recordings,
 *   so the file's own dates decide too.
 *
 * Storage is asked only about recordings that are old enough. If it does not
 * answer, nothing is called deleted.
 *
 * @param {any} client
 * @param {{ key: string, path: string, createdAt: unknown, weekly?: boolean, checkFileDate?: boolean }[]} recordings
 * @param {{ mode?: 'off' | 'count' | 'delete', now?: Date }} [options]
 * @returns {Promise<Set<string>>} the keys of the deleted recordings
 */
export async function deletedRecordings(client, recordings, { mode = recordingRetentionMode(), now = new Date() } = {}) {
  const deleted = new Set();
  const old = recordings.filter((item) => item.path && isOlderThanRetention(item.createdAt, now));
  const ask = [];
  for (const item of old) {
    if (item.weekly && mode === 'delete' && !item.checkFileDate) deleted.add(item.key);
    else ask.push(item);
  }
  if (!ask.length || !client?.storage) return deleted;
  const bucket = client.storage.from(BUCKET);
  const there = [];
  for (let start = 0; start < ask.length; start += PROBE_BATCH) {
    const batch = ask.slice(start, start + PROBE_BATCH);
    try {
      const { data, error } = await bucket.createSignedUrls(batch.map((item) => item.path), 60);
      if (error || !Array.isArray(data)) continue;
      const gone = new Set(data
        .filter((file) => !file.signedUrl && /not exist|not found/i.test(String(file.error ?? '')))
        .map((file) => file.path));
      for (const item of batch) {
        if (gone.has(item.path)) deleted.add(item.key);
        else there.push(item);
      }
    } catch (error) {
      console.error('[recording-retention] Could not look for recordings:', error instanceof Error ? error.name : 'unknown error');
    }
  }
  if (mode === 'delete') {
    await Promise.all(there.filter((item) => item.weekly && item.checkFileDate).map(async (item) => {
      try {
        const { data, error } = await bucket.info(item.path);
        const changed = data?.updatedAt ?? data?.lastModified;
        if (!error && isOlderThanRetention(data?.createdAt, now) && (!changed || isOlderThanRetention(changed, now))) deleted.add(item.key);
      } catch {
        // Unknown date: keep.
      }
    }));
  }
  return deleted;
}

/** The same rule for one recording, for playback links and checks. */
export async function isRecordingDeleted(client, recording, options) {
  return (await deletedRecordings(client, [{ key: 'one', ...recording }], options)).has('one');
}
