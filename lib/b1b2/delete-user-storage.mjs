/**
 * Compatibility helper for the 0080 schema, which cannot enumerate exact object
 * metadata through the newer fenced RPC. Take a complete owner-prefix snapshot
 * before removal and recheck the worker claim after listing. This prevents a
 * delayed worker from discovering new files after another worker finishes.
 * The old schema cannot fence late non-weekly uploads; see the rollout notes.
 *
 * Listing always starts from a known owner prefix (`<user id>/...`), never
 * from a bucket-wide scan. Every Storage call is bounded by a timeout so a
 * hung API cannot block CI. Removals are batched 100 at a time. List-based
 * clears verify with a second listing, retry once, then report remaining
 * count and prefixes.
 */

const LIST_PAGE_SIZE = 1000;
const REMOVE_BATCH_SIZE = 100;
const STORAGE_CALL_TIMEOUT_MS = 8_000;

function assertValidUserId(userId) {
  if (typeof userId !== 'string' || !userId || userId.includes('/') || userId === '.' || userId === '..') {
    throw new Error('Invalid storage owner.');
  }
}

async function withTimeout(promise, label, ms = STORAGE_CALL_TIMEOUT_MS) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function listPage(client, prefix, offset) {
  const { data, error } = await withTimeout(
    client.list(prefix, { limit: LIST_PAGE_SIZE, offset, sortBy: { column: 'name', order: 'asc' } }),
    `storage.list ${prefix} offset ${offset}`,
  );
  if (error) throw error;
  if (!Array.isArray(data) || data.length > LIST_PAGE_SIZE) throw new Error('Storage listing is incomplete.');
  return data;
}

async function collectPaths(client, prefix, depth, paths) {
  if (depth > 20) throw new Error('Storage folder nesting is too deep.');
  const names = new Set();
  let offset = 0;
  for (let page = 0; page < 10_000; page += 1) {
    const data = await listPage(client, prefix, offset);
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

async function removeBatch(client, batch, { missingOk = false } = {}) {
  const removed = await withTimeout(client.remove(batch), `storage.remove ${batch.length} objects`);
  if (removed.error) throw removed.error;
  // A partial/no-op response leaves the durable job for a fresh retry,
  // unless the caller is deleting recorded keys that may already be gone,
  // or a list-based clear that verifies remaining objects by re-listing.
  if (!Array.isArray(removed.data) || (!missingOk && removed.data.length !== batch.length)) {
    throw new Error('Storage deletion incomplete.');
  }
  return missingOk ? batch.length : removed.data.length;
}

async function removePaths(client, paths, { missingOk = false } = {}) {
  let removedCount = 0;
  for (let start = 0; start < paths.length; start += REMOVE_BATCH_SIZE) {
    const batch = paths.slice(start, start + REMOVE_BATCH_SIZE);
    removedCount += await removeBatch(client, batch, { missingOk });
  }
  return removedCount;
}

function remainingPrefixes(paths) {
  return [...new Set(paths.map((path) => path.split('/')[0] || path))].sort();
}

function remainingError(bucket, paths) {
  const prefixes = remainingPrefixes(paths);
  return new Error(
    `Storage deletion incomplete for ${bucket}: ${paths.length} object(s) remain under prefix(es) ${prefixes.join(', ')}`,
  );
}

async function collectForOwners(client, userIds) {
  const paths = [];
  for (const userId of userIds) {
    assertValidUserId(userId);
    await collectPaths(client, userId, 0, paths);
  }
  return paths;
}

/**
 * List every object under each owner prefix (including nested folders, with
 * pagination), delete in batches of 100, verify with a fresh listing, retry
 * once, then fail with remaining count and prefixes.
 */
export async function clearUsersStorage(storage, bucket, userIds) {
  const ids = [...new Set((Array.isArray(userIds) ? userIds : [userIds]).filter(Boolean))];
  if (!ids.length) return 0;
  const client = storage.from(bucket);
  const paths = await collectForOwners(client, ids);
  if (!paths.length) return 0;
  // Verify by listing rather than trusting remove's returned array: a
  // partial API response is not proof the objects are gone.
  await removePaths(client, paths, { missingOk: true });
  let remaining = await collectForOwners(client, ids);
  if (remaining.length) {
    await removePaths(client, remaining, { missingOk: true });
    remaining = await collectForOwners(client, ids);
  }
  if (remaining.length) throw remainingError(bucket, remaining);
  return paths.length;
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
  if (!paths.length) return 0;
  await removePaths(client, paths, { missingOk: true });
  const remaining = [];
  await collectPaths(client, userId, 0, remaining);
  if (remaining.length) {
    await removePaths(client, remaining, { missingOk: true });
    remaining.length = 0;
    await collectPaths(client, userId, 0, remaining);
  }
  if (remaining.length) throw remainingError(bucket, remaining);
  return paths.length;
}

/**
 * Remove exact object keys. Never lists a prefix (no `storage.search`).
 */
export async function removeStoragePaths(storage, bucket, paths, { missingOk = false } = {}) {
  const unique = [...new Set((Array.isArray(paths) ? paths : []).filter((path) => typeof path === 'string' && path))];
  if (!unique.length) return 0;
  return removePaths(storage.from(bucket), unique, { missingOk });
}
