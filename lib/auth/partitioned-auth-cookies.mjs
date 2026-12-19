// Supabase auth cookies get a CHIPS `Partitioned` attribute only when the app
// really is framed by another site. Chrome stores a Partitioned cookie apart
// from the unpartitioned cookie of the same name, so a page that holds both
// sends two `sb-…` sessions: the browser client keeps the first copy it parses
// and the server keeps the last. With refresh-token rotation the two drift
// apart, and a write made with one session can fail against the other.
//
// Older code partitioned whenever a request arrived `cross-site` — including
// an ordinary top-level navigation from an email or search link — which is how
// the second copy was created. This module decides when to partition, and how
// to expire a Partitioned copy left by that older rule.

const AUTH_COOKIE_PREFIX = 'sb-';

/**
 * True only for a document loaded into a frame. `sec-fetch-site: cross-site`
 * alone describes how a navigation arrived, not where the page is shown.
 * @param {{ get(name: string): string | null }} headers
 * @param {boolean} isHttps
 */
export function isEmbeddedFrameRequest(headers, isHttps) {
  return Boolean(isHttps) && headers.get('sec-fetch-dest') === 'iframe';
}

/** Options merged into every auth cookie the server writes. */
export function authCookiePartitionPatch(headers, isHttps) {
  return isEmbeddedFrameRequest(headers, isHttps)
    ? { sameSite: 'none', secure: true, partitioned: true }
    : {};
}

/**
 * Names of auth cookies sent more than once in one raw Cookie header.
 * @param {string | null | undefined} cookieHeader
 * @returns {string[]}
 */
export function duplicateAuthCookieNames(cookieHeader) {
  const counts = new Map();
  for (const part of String(cookieHeader ?? '').split(';')) {
    const eq = part.indexOf('=');
    const name = (eq === -1 ? part : part.slice(0, eq)).trim();
    if (!name.startsWith(AUTH_COOKIE_PREFIX)) continue;
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts].filter(([, count]) => count > 1).map(([name]) => name).sort();
}

/**
 * Set-Cookie values that expire the Partitioned copy of every auth cookie on a
 * request that carries a duplicate. All `sb-` names are expired, not only the
 * duplicated ones: a chunked session (`…-auth-token.0`, `.1`) may differ in
 * chunk count between the two copies. Expiring a Partitioned cookie leaves the
 * unpartitioned one alone. Nothing is cleared inside a real frame, where the
 * Partitioned copy is the right one, or on plain http, where none can exist.
 * The learner may have to sign in once more if the surviving copy was stale.
 * @param {string | null | undefined} cookieHeader
 * @param {{ embedded: boolean, isHttps: boolean }} context
 * @returns {string[]}
 */
export function stalePartitionedAuthCookieClears(cookieHeader, { embedded, isHttps }) {
  if (embedded || !isHttps || duplicateAuthCookieNames(cookieHeader).length === 0) return [];
  const names = new Set();
  for (const part of String(cookieHeader ?? '').split(';')) {
    const eq = part.indexOf('=');
    const name = (eq === -1 ? part : part.slice(0, eq)).trim();
    if (name.startsWith(AUTH_COOKIE_PREFIX)) names.add(name);
  }
  return [...names].sort().map((name) =>
    `${name}=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Secure; SameSite=None; Partitioned`);
}
