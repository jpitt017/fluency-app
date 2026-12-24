/**
 * Task 51: delete speaking recordings that are over 12 months old. Only audio
 * files: no row is ever changed here. The two list functions (0110) return
 * files that still exist, oldest first, so a file that could not be deleted is
 * found again the next day.
 *
 * Nothing here logs or returns a path, an ID or a name: only numbers.
 */
import { isOlderThanRetention } from './recording-retention.mjs';
import { parseWeekSpeakingRecordingPath, parseWeekSpeakingTakePath } from './week-speaking-recordings.mjs';

const BUCKET = 'speaking-recordings';
const DELETE_BATCH = 100;
const COUNT_PAGE = 500;
export const WEEKLY_DELETE_LIMIT = 200;
export const PRACTICE_DELETE_LIMIT = 500;

/** 0110 is not live yet. */
export const isMissingFunction = (error) => ['42883', 'PGRST202'].includes(error?.code ?? '');

const isWeeklyPath = (path) => Boolean(parseWeekSpeakingTakePath(path) ?? parseWeekSpeakingRecordingPath(path));
const isPracticePath = (path) => /^[0-9a-f-]{36}\/[^/]/i.test(path) && path.split('/')[1].toLowerCase() !== 'week-speaking';

/** Delete one batch. Only a file that Storage names in its answer is deleted. */
async function removeFiles(admin, paths) {
  try {
    const { data, error } = await admin.storage.from(BUCKET).remove(paths);
    if (error || !Array.isArray(data)) return 0;
    const confirmed = new Set(data.map((file) => file?.name));
    return paths.filter((path) => confirmed.has(path)).length;
  } catch {
    return 0;
  }
}

/** Files named by the clean-up before 0110: it lists each one only once, so try them all. */
export async function removeListedFiles(admin, paths) {
  let deleted = 0;
  for (let start = 0; start < paths.length; start += DELETE_BATCH) {
    deleted += await removeFiles(admin, paths.slice(start, start + DELETE_BATCH));
  }
  return { found: paths.length, deleted, failed: paths.length - deleted, waiting: 0, finished: true };
}

/**
 * Work through one list of expired files, page by page.
 *
 * Each page starts after the last line of the page before it, so files that
 * keep failing never stop later ones. `file_created_at` goes back to the
 * database exactly as it came: a JavaScript Date would lose the microseconds.
 * After `limit` deletions the rest is only counted.
 *
 * @param {any} admin
 * @param {{ list: 'list_expired_practice_files' | 'list_expired_week_speaking_files', remove: boolean, limit: number, deadline: number, now?: Date }} options
 */
export async function clearExpiredFiles(admin, { list, remove, limit, deadline, now = new Date() }) {
  const allowed = list === 'list_expired_week_speaking_files' ? isWeeklyPath : isPracticePath;
  const result = { found: 0, deleted: 0, failed: 0, waiting: 0, finished: false };
  const seen = new Set();
  let after = { createdAt: null, name: '' };
  while (Date.now() < deadline) {
    const deleting = remove && result.deleted < limit;
    const size = deleting ? Math.min(DELETE_BATCH, limit - result.deleted) : COUNT_PAGE;
    const { data, error } = await admin.rpc(list, {
      p_after_created_at: after.createdAt, p_after_name: after.name, p_limit: size,
    });
    if (error) {
      if (isMissingFunction(error)) return { ...result, missing: true };
      throw new Error(`${list} failed (${error.code ?? 'no code'})`);
    }
    const page = Array.isArray(data) ? data : [];
    const fresh = page.filter((file) => typeof file?.object_name === 'string' && !seen.has(file.object_name));
    if (!fresh.length) {
      result.finished = page.length === 0;
      break;
    }
    fresh.forEach((file) => seen.add(file.object_name));
    result.found += fresh.length;
    if (deleting) {
      // The database already checks both; a file is worth a second look.
      const paths = fresh
        .filter((file) => allowed(file.object_name) && isOlderThanRetention(file.file_created_at, now))
        .map((file) => file.object_name);
      const deleted = paths.length ? await removeFiles(admin, paths) : 0;
      result.deleted += deleted;
      result.failed += fresh.length - deleted;
    }
    const last = page[page.length - 1];
    after = { createdAt: last.file_created_at, name: last.object_name };
    if (page.length < size) {
      result.finished = true;
      break;
    }
  }
  result.waiting = result.found - result.deleted;
  return result;
}
