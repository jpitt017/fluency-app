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
 *
 * The primary listing is the flat list-v2 known-prefix call: one direct
 * `storage.objects` LIKE query per owner per page, which never executes the
 * Storage `search` function (the `storage.search` statements the E2E query
 * stats counted ~4,900 of). Gateways without the list-v2 endpoint fall back
 * to the recursive one-level listing below, which still only ever lists
 * known owner prefixes.
 */

const LIST_PAGE_SIZE = 1000;
const REMOVE_BATCH_SIZE = 100;
const STORAGE_CALL_TIMEOUT_MS = 8_000;

/**
 * Storage clients whose gateway proved it has no `/object/list` v2 route.
 * Keyed by the storage object so one failed probe is not repeated on every
 * listing within the same process, while fresh clients probe again.
 */
const listV2Unsupported = new WeakSet();

function isUnsupportedListV2Error(error) {
  const status = Number(error?.status ?? error?.statusCode ?? 0);
  if (status === 404 || status === 405 || status === 501) return true;
  const message = String(error?.message ?? error?.error ?? '');
  return /FeatureNotEnabled|not implemented|no route|unknown endpoint|cannot (?:POST|GET) /i.test(message);
}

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

async function listV2Page(client, prefix, cursor) {
  const { data, error } = await withTimeout(
    client.listV2({ prefix, limit: LIST_PAGE_SIZE, ...(cursor ? { cursor } : {}) }),
    `storage.listV2 ${prefix}`,
  );
  if (error) throw error;
  if (!data || !Array.isArray(data.objects) || typeof data.hasNext !== 'boolean') {
    throw new Error('Storage listing is incomplete.');
  }
  return data;
}

/**
 * One flat known-prefix listing of every object under `prefix` via list-v2:
 * a direct `storage.objects` LIKE query on the owner prefix, never the
 * Storage `search` function and never a bucket-wide scan. Paginates with the
 * server's continuation cursor.
 */
async function collectPathsV2(client, prefix, paths) {
  let cursor;
  for (let page = 0; page < 10_000; page += 1) {
    const data = await listV2Page(client, prefix, cursor);
    for (const item of data.objects) {
      const key = item?.name;
      if (typeof key !== 'string' || !key) throw new Error('Invalid storage object name.');
      // The LIKE match starts at the raw prefix; enforce owner containment
      // here so a hypothetical prefix-sharing key can never be removed.
      if (key !== prefix && !key.startsWith(`${prefix}/`)) {
        throw new Error('Storage listing returned an object outside the requested owner prefix.');
      }
      paths.push(key);
    }
    if (!data.hasNext) return;
    if (!data.nextCursor) throw new Error('Storage listing needs another retry.');
    cursor = data.nextCursor;
  }
  throw new Error('Storage listing needs another retry.');
}

async function collectForOwnersLegacy(client, userIds) {
  const paths = [];
  for (const userId of userIds) {
    assertValidUserId(userId);
    await collectPaths(client, userId, 0, paths);
  }
  return paths;
}

/**
 * List every object under each owner's known prefix. Prefers one flat
 * list-v2 listing per owner (direct prefix query, no `storage.search`);
 * falls back to the recursive one-level listing when the client or gateway
 * has no list-v2 endpoint.
 */
async function collectForOwners(storage, client, userIds) {
  if (listV2Unsupported.has(storage) || typeof client.listV2 !== 'function') {
    return collectForOwnersLegacy(client, userIds);
  }
  const paths = [];
  for (const userId of userIds) {
    assertValidUserId(userId);
    try {
      await collectPathsV2(client, userId, paths);
    } catch (error) {
      if (!isUnsupportedListV2Error(error)) throw error;
      listV2Unsupported.add(storage);
      paths.length = 0;
      return collectForOwnersLegacy(client, userIds);
    }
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
  const paths = await collectForOwners(storage, client, ids);
  if (!paths.length) return 0;
  // Verify by listing rather than trusting remove's returned array: a
  // partial API response is not proof the objects are gone.
  await removePaths(client, paths, { missingOk: true });
  let remaining = await collectForOwners(storage, client, ids);
  if (remaining.length) {
    await removePaths(client, remaining, { missingOk: true });
    remaining = await collectForOwners(storage, client, ids);
  }
  if (remaining.length) throw remainingError(bucket, remaining);
  return paths.length;
}

/** List every object under one owner's known prefix. Returns full paths. */
export async function collectUserStoragePaths(storage, bucket, userId) {
  assertValidUserId(userId);
  return collectForOwners(storage, storage.from(bucket), [userId]);
}

export async function clearUserStorage(storage, bucket, userId, { beforeDelete = async () => {} } = {}) {
  assertValidUserId(userId);
  const client = storage.from(bucket);
  const paths = await collectForOwners(storage, client, [userId]);
  // This check follows the last listing. If another worker finished while a
  // Storage response was delayed, discard the snapshot without removing it.
  await beforeDelete();
  if (!paths.length) return 0;
  await removePaths(client, paths, { missingOk: true });
  let remaining = await collectForOwners(storage, client, [userId]);
  if (remaining.length) {
    await removePaths(client, remaining, { missingOk: true });
    remaining = await collectForOwners(storage, client, [userId]);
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
