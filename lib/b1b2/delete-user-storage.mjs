/**
 * Compatibility helper for the 0080 schema, which cannot enumerate exact object
 * metadata through the newer fenced RPC. Take a complete owner-prefix snapshot
 * before removal and recheck the worker claim after listing. This prevents a
 * delayed worker from discovering new files after another worker finishes.
 * The old schema cannot fence late non-weekly uploads; see the rollout notes.
 *
 * Listing always starts from a known owner prefix (`<user id>/...`), never
 * from a bucket-wide scan, and removals are batched 100 at a time. The batch
 * variant below collects paths for many owners first and then removes them in
 * shared batches, which is what CI fixture cleanup uses: listing one known
 * prefix per owner per bucket, with no repeated bucket searches.
 */

const LIST_PAGE_SIZE = 1000;
const REMOVE_BATCH_SIZE = 100;

function assertValidUserId(userId) {
  if (typeof userId !== 'string' || !userId || userId.includes('/') || userId === '.' || userId === '..') {
    throw new Error('Invalid storage owner.');
  }
}

async function collectPaths(client, prefix, depth, paths) {
  if (depth > 20) throw new Error('Storage folder nesting is too deep.');
  const names = new Set();
  let offset = 0;
  for (let page = 0; page < 10_000; page += 1) {
    const { data, error } = await client.list(prefix, {
      limit: LIST_PAGE_SIZE, offset, sortBy: { column: 'name', order: 'asc' },
    });
    if (error) throw error;
    if (!Array.isArray(data) || data.length > LIST_PAGE_SIZE) throw new Error('Storage listing is incomplete.');
    for (const item of data) {
      if (typeof item.name !== 'string' || !item.name || item.name.includes('/') || item.name === '.' || item.name === '..' || names.has(item.name)) {
        throw new Error('Invalid storage object name.');
      }
      names.add(item.name);
      const path = `${prefix}/${item.name}`;
      if (item.id) paths.push(path);
      else await collectPaths(client, path, depth + 1, paths);
    }
    offset += data.length;
    if (data.length < LIST_PAGE_SIZE) return;
  }
  throw new Error('Storage listing needs another retry.');
}

async function removePaths(client, paths, { missingOk = false } = {}) {
  let removedCount = 0;
  for (let start = 0; start < paths.length; start += REMOVE_BATCH_SIZE) {
    const batch = paths.slice(start, start + REMOVE_BATCH_SIZE);
    const removed = await client.remove(batch);
    if (removed.error) throw removed.error;
    // A partial/no-op response leaves the durable job for a fresh retry,
    // unless the caller is deleting recorded keys that may already be gone.
    if (!Array.isArray(removed.data) || (!missingOk && removed.data.length !== batch.length)) {
      throw new Error('Storage deletion incomplete.');
    }
    removedCount += missingOk ? batch.length : removed.data.length;
  }
  return removedCount;
}

/** List every object under one owner's known prefix. Returns full paths. */
export async function collectUserStoragePaths(storage, bucket, userId) {
  assertValidUserId(userId);
  const paths = [];
  await collectPaths(storage.from(bucket), userId, 0, paths);
  return paths;
}

export async function clearUserStorage(storage, bucket, userId, { beforeDelete = async () => {} } = {}) {
  assertValidUserId(userId);
  const client = storage.from(bucket);
  const paths = [];
  await collectPaths(client, userId, 0, paths);
  // This check follows the last listing. If another worker finished while a
  // Storage response was delayed, discard the snapshot without removing it.
  await beforeDelete();
  return removePaths(client, paths);
}

/**
 * Clear many owners' objects in one bucket: one known-prefix listing per
 * owner, then removals batched across all owners. Used by CI fixture cleanup
 * where hundreds of stale owners must not each pay for per-owner listing
 * pagination and per-owner remove round trips.
 */
export async function clearUsersStorage(storage, bucket, userIds) {
  const client = storage.from(bucket);
  const paths = [];
  for (const userId of userIds) {
    assertValidUserId(userId);
    await collectPaths(client, userId, 0, paths);
  }
  return removePaths(client, paths);
}

/**
 * Remove exact object keys. Never lists a prefix (no `storage.search`).
 * Used on pool acquire, where leftover files are the ones a previous test
 * recorded on speaking/issue rows.
 */
export async function removeStoragePaths(storage, bucket, paths, { missingOk = false } = {}) {
  const unique = [...new Set((Array.isArray(paths) ? paths : []).filter((path) => typeof path === 'string' && path))];
  if (!unique.length) return 0;
  return removePaths(storage.from(bucket), unique, { missingOk });
}
