import { DELETION_EPOCH_HEADER, DELETION_OWNER_HEADER, DELETION_UPLOAD_EXPLICIT_HEADER, parseDeletionEpoch } from './deletion-epoch.mjs';

/**
 * Why an upload/recording epoch check failed. Routes used to answer every
 * failure with "Please refresh the page", but a server-side failure (no
 * service-role client, an unreadable marker or safety config) can never be
 * fixed by a refresh — the learner is stuck and the log says nothing. Errors
 * now carry `code`:
 *   - 'upload_epoch_stale'       → the page or recording predates a data
 *                                  deletion, or has no usable epoch: refresh;
 *   - 'upload_epoch_unavailable' → a server/configuration problem: retry later.
 * and a short `reason` for the log (never a key, id or header value).
 */
export const UPLOAD_EPOCH_STALE = 'upload_epoch_stale';
export const UPLOAD_EPOCH_UNAVAILABLE = 'upload_epoch_unavailable';
function stale(reason) {
  return Object.assign(new Error('Refresh before uploading'), { code: UPLOAD_EPOCH_STALE, reason });
}
function unavailable(message, reason) {
  return Object.assign(new Error(message), { code: UPLOAD_EPOCH_UNAVAILABLE, reason });
}

/** The proxy removes any incoming copy of its internal marker and derives it
 * only from a valid epoch explicitly sent by this authenticated workflow. */
export function hasExplicitUploadGeneration(requestHeaders, userId) {
  const owner = requestHeaders?.get?.(DELETION_OWNER_HEADER);
  const pinned = requestHeaders?.get?.(DELETION_EPOCH_HEADER);
  return requestHeaders?.get?.(DELETION_UPLOAD_EXPLICIT_HEADER) === '1'
    && typeof owner === 'string' && owner.toLowerCase() === userId.toLowerCase()
    && Boolean(parseDeletionEpoch(`${userId}.${pinned}`));
}

/** Read the generation pinned at request/recording start. On 0080, use the
 * compatible legacy form; a post-deletion request without context fails closed. */
export async function readDeletionGeneration(admin, userId, requestHeaders) {
  return (await readGenerations(admin, userId, requestHeaders))?.pinned ?? null;
}

/**
 * Like readDeletionGeneration, but a request that explicitly pinned an epoch a
 * completed deletion has since replaced is refused as `epoch_changed` before
 * anything is reserved or uploaded — the route can then tell the learner the
 * data was deleted on another device, instead of a Storage-trigger failure
 * surfacing as "could not save". Same single marker read; null on 0080.
 */
export async function requireCurrentDeletionGeneration(admin, userId, requestHeaders) {
  const generations = await readGenerations(admin, userId, requestHeaders);
  if (!generations) return null;
  if (generations.pinned !== generations.current) throw stale('epoch_changed');
  return generations.pinned;
}

async function readGenerations(admin, userId, requestHeaders) {
  const marker = await admin.from('profiles').select('data_deletion_generation,data_deletion_completed_at').eq('id', userId).maybeSingle();
  if (marker.error) {
    if (['42703', 'PGRST204'].includes(marker.error.code)) return null;
    throw unavailable('Upload generation is unavailable', 'marker_read_failed');
  }
  const current = parseDeletionEpoch(`${userId}.${marker.data?.data_deletion_generation}`);
  if (!current) throw unavailable('Upload generation is unavailable', marker.data ? 'marker_invalid' : 'profile_missing');
  if (!hasExplicitUploadGeneration(requestHeaders, userId)) {
    // A stale page can share a fresh cookie with a different tab. During
    // overlap it still works; after cutover it must explicitly refresh. The
    // Storage trigger checks the same workflow marker at final commit, so a
    // request which began just before activation cannot slip across the fence.
    const config = await admin.from('data_deletion_safety_config').select('enforce_legacy_fence').eq('singleton', true).maybeSingle();
    if (config.error || typeof config.data?.enforce_legacy_fence !== 'boolean') throw unavailable('Upload safety configuration is unavailable', 'safety_config_unreadable');
    if (config.data.enforce_legacy_fence) throw stale('no_explicit_epoch');
  }
  const owner = requestHeaders?.get?.(DELETION_OWNER_HEADER);
  const pinned = requestHeaders?.get?.(DELETION_EPOCH_HEADER);
  if (typeof owner === 'string' && owner.toLowerCase() === userId.toLowerCase()) {
    const epoch = parseDeletionEpoch(`${userId}.${pinned}`);
    if (epoch) return { pinned: epoch.generation, current: current.generation };
  }
  if (marker.data?.data_deletion_completed_at != null) throw stale('no_epoch_after_deletion');
  // A new account / old page with no cookie can still write before its first
  // deletion; if deletion races this read, the Storage/row trigger rejects it.
  return { pinned: current.generation, current: current.generation };
}

/** Gate transient audio endpoints too. The proxy supplies a verified owner;
 * those routes still perform their normal authentication separately. */
export async function requireUploadEpochForFencedRequest(admin, requestHeaders) {
  const owner = requestHeaders?.get?.(DELETION_OWNER_HEADER);
  if (!owner) return; // unauthenticated requests are rejected by the route's auth guard
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(owner)) {
    throw stale('owner_unverified');
  }
  if (!admin) throw unavailable('Upload safety configuration is unavailable', 'admin_client_missing');
  const pinned = await readDeletionGeneration(admin, owner, requestHeaders);
  if (pinned === null) return; // 0080 has no generation marker yet
  // Unlike saved uploads, transient audio has no Storage commit trigger. A
  // current-format request may still be from a recording begun before data
  // deletion, so compare it to the live marker before sending it to AI.
  const marker = await admin.from('profiles').select('data_deletion_generation').eq('id', owner).maybeSingle();
  const current = parseDeletionEpoch(`${owner}.${marker.data?.data_deletion_generation}`);
  if (marker.error || !current) throw unavailable('Upload generation is unavailable', 'marker_read_failed');
  if (pinned !== current.generation) throw stale('epoch_changed');
}

/**
 * For saves that are not upload-fenced (writing-draft autosave): true only
 * when this request explicitly pinned a valid epoch and the learner's current
 * marker, read through their own client, is a different one — the page is
 * from before a completed deletion. Any read problem, an old page without an
 * explicit epoch, or the 0080 schema answers false, so saving keeps working
 * exactly as before in every case except "deleted on another device".
 */
export async function explicitEpochWasReplaced(client, userId, requestHeaders) {
  if (!client || !userId || !hasExplicitUploadGeneration(requestHeaders, userId)) return false;
  const pinned = requestHeaders.get(DELETION_EPOCH_HEADER);
  try {
    const marker = await client.from('profiles').select('data_deletion_generation').eq('id', userId).maybeSingle();
    if (marker.error || !marker.data) return false;
    const current = parseDeletionEpoch(`${userId}.${marker.data.data_deletion_generation}`);
    return Boolean(current && current.generation !== String(pinned).toLowerCase());
  } catch {
    return false;
  }
}
