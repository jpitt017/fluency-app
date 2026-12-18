// A browser keeps the generation that was current when a page/request began.
// It is not an authorization credential: row ownership is still enforced by
// Supabase RLS and the server verifies the signed-in user independently.
export const DELETION_EPOCH_COOKIE = 'fluency-data-generation';
export const DELETION_EPOCH_HEADER = 'x-fluency-data-generation';
// Internal proxy marker: a browser cannot set this directly. It distinguishes a
// current workflow's explicit start epoch from a cookie shared with an old tab.
export const DELETION_UPLOAD_EXPLICIT_HEADER = 'x-fluency-upload-epoch-explicit';
export const DELETION_OWNER_HEADER = 'x-fluency-data-owner';
export const DELETION_TARGET_EPOCH_HEADER = 'x-fluency-target-generation';
/** Set-Cookie value that deletes only a Partitioned copy of the epoch cookie. */
export const STALE_PARTITIONED_EPOCH_COOKIE =
  `${DELETION_EPOCH_COOKIE}=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Secure; SameSite=None; Partitioned`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseDeletionEpoch(value) {
  if (typeof value !== 'string') return null;
  const parts = value.split('.');
  if (parts.length !== 2 || !UUID.test(parts[0]) || !UUID.test(parts[1])) return null;
  return { owner: parts[0].toLowerCase(), generation: parts[1].toLowerCase() };
}

export function formatDeletionEpoch(owner, generation) {
  const epoch = parseDeletionEpoch(`${owner}.${generation}`);
  return epoch ? `${epoch.owner}.${epoch.generation}` : null;
}

// The generation the server read for the page that is open now. A page that
// records or saves learner work renders <DeletionEpochSync> with the value it
// loaded from `profiles` on this very request, so the browser never has to
// trust a stored copy. The JS-readable cookie is only a fallback: a browser can
// hold two cookies with this name (one Partitioned, one not), the browser
// reads the first and the server the last, and a reload refreshes only one of
// them — which is how an Android phone kept a pre-deletion epoch after reload.
let pageGeneration = null;
let pageGenerationToken = 0;

/** Set by <DeletionEpochSync>; returns a token so an unmount clears only its own value. */
export function setPageDeletionGeneration(generation) {
  const parsed = typeof generation === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(generation)
    ? generation.toLowerCase() : null;
  pageGeneration = parsed;
  pageGenerationToken += 1;
  return pageGenerationToken;
}

export function clearPageDeletionGeneration(token) {
  if (token === undefined || token === pageGenerationToken) pageGeneration = null;
}

export function pageDeletionGeneration() {
  return pageGeneration;
}

/** Every distinct generation the cookie header carries for this name. */
export function cookieDeletionGenerations(cookie) {
  if (typeof cookie !== 'string') return [];
  const out = [];
  for (const part of cookie.split(';')) {
    const item = part.trim();
    if (!item.startsWith(`${DELETION_EPOCH_COOKIE}=`)) continue;
    try {
      const generation = parseDeletionEpoch(decodeURIComponent(item.slice(DELETION_EPOCH_COOKIE.length + 1)))?.generation;
      if (generation && !out.includes(generation)) out.push(generation);
    } catch { /* ignore a malformed copy */ }
  }
  return out;
}

/** Pin at the start of a browser workflow, not after an awaited operation.
 * With no argument, the server-loaded page generation wins over the cookie. */
export function browserDeletionGeneration(cookie) {
  if (cookie === undefined && pageGeneration) return pageGeneration;
  if (cookie === undefined) {
    try { cookie = typeof document === 'undefined' ? '' : document.cookie; }
    catch { return 'missing'; }
  }
  if (typeof cookie !== 'string') return 'missing';
  const item = cookie.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${DELETION_EPOCH_COOKIE}=`));
  if (!item) return 'missing';
  try { return parseDeletionEpoch(decodeURIComponent(item.slice(DELETION_EPOCH_COOKIE.length + 1)))?.generation ?? 'missing'; }
  catch { return 'missing'; }
}

/** Add an epoch to direct browser database writes, but not auth/Storage calls.
 * An explicit header set at a workflow's start wins over a newer cookie. */
export function browserDeletionFetch(nextFetch, supabaseUrl, getCookie = () => document.cookie) {
  const restOrigin = `${supabaseUrl.replace(/\/$/, '')}/rest/v1/`;
  return (input, init = {}) => {
    const target = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const method = String(init.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
    if (!target.startsWith(restOrigin) || method === 'GET' || method === 'HEAD') return nextFetch(input, init);
    const outgoing = new Headers(init.headers ?? (input instanceof Request ? input.headers : undefined));
    if (!outgoing.has(DELETION_EPOCH_HEADER) && pageGeneration) {
      outgoing.set(DELETION_EPOCH_HEADER, pageGeneration);
    } else if (!outgoing.has(DELETION_EPOCH_HEADER)) {
      let cookie = '';
      try { cookie = getCookie(); } catch { /* fail closed after a deletion */ }
      outgoing.set(DELETION_EPOCH_HEADER, browserDeletionGeneration(cookie));
    }
    return nextFetch(input, { ...init, headers: outgoing });
  };
}
