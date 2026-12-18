import { randomBytes } from 'node:crypto';
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { assertE2ESupabaseApiTarget } from '../assert-e2e-supabase-target.mjs';
import {
  assertDeletionCoverage,
  assertUserConfirmedWithoutEmail,
  callWithTransientRetry,
  findAuthUserByEmail,
  resetTestUsersData,
} from './test-user.mjs';

/**
 * Fixed pool of reusable E2E auth users for the isolated project.
 *
 * Creating and deleting an auth user per test adds avoidable setup cost on
 * each disposable local E2E stack. CI keeps `E2E_USER_POOL_SIZE` confirmed accounts with reserved
 * `e2e-pool-<slot>@example.invalid` addresses and server-controlled
 * `arena_e2e_pool` metadata. A test borrows a slot with `acquireTestUser`
 * (which wipes every learner-data table and that user's Storage objects, then
 * restores the profile to fresh-account state) and returns it with
 * `releaseTestUser`. The auth account itself is
 * never deleted by a test; it is only recreated if a test's own account
 * deletion flow removed it.
 *
 * Leases are directories on the CI runner (`mkdir` is atomic across the
 * Playwright worker processes sharing the machine). A lease carries a random
 * token plus owner metadata; leases left behind by a killed worker expire
 * after `E2E_POOL_LEASE_MAX_AGE_MS` (default 15 minutes, longer than any
 * single test timeout) and can be stolen by the next borrower. Each CI run
 * owns its local Supabase stack, while leases serialize workers within that run.
 *
 * Pool use is fail-closed: it requires the verified local E2E API target
 * (pinned loopback URL + per-run keys) and `E2E_USER_PASSWORD`, so it cannot
 * run against a hosted project or fall back to per-test creation.
 */

export const E2E_USER_POOL_SIZE = 20;
/** Last N slots are reserved for delete / clean-state / security tests. */
export const E2E_EXCLUSIVE_POOL_SIZE = 8;

const EXCLUSIVE_POOL_PREFIXES = new Set([
  'week-finish-delete',
  'week-finish-guard',
  'sentence-api',
  'sentence-support-ui',
  'sentence-support-saved',
  'listening-e2e',
  'week-speaking-feedback',
  'grammar-position-delete',
  'late-delete',
]);

const EXCLUSIVE_POOL_PREFIX_STARTS = [
  'week-rec-',
  'retry-delete-',
  'data-deletion-',
  'fence-',
  'rollout-',
];

/** Tests that delete data or assert a clean/security state never share a slot with ordinary specs. */
export function isExclusivePoolPrefix(prefix) {
  const p = String(prefix);
  if (EXCLUSIVE_POOL_PREFIXES.has(p)) return true;
  return EXCLUSIVE_POOL_PREFIX_STARTS.some((start) => p.startsWith(start));
}

/** Slot numbers this acquire may lease. Exclusive prefixes never share the ordinary range. */
export function poolSlotsFor({ exclusive = false, size = E2E_USER_POOL_SIZE } = {}) {
  if (size !== E2E_USER_POOL_SIZE) {
    return Array.from({ length: size }, (_, i) => i);
  }
  const sharedCount = size - E2E_EXCLUSIVE_POOL_SIZE;
  if (exclusive) return Array.from({ length: E2E_EXCLUSIVE_POOL_SIZE }, (_, i) => sharedCount + i);
  return Array.from({ length: sharedCount }, (_, i) => i);
}

const POOL_EMAIL = /^e2e-pool-([0-9]{1,3})@example\.invalid$/;
const DEFAULT_LEASE_TIMEOUT_MS = 60_000;
const DEFAULT_LEASE_MAX_AGE_MS = 15 * 60_000;

export function poolEmail(slot) {
  return `e2e-pool-${slot}@example.invalid`;
}

/**
 * Identify a pool account by both its reserved address and the
 * server-controlled metadata written when it was created. Returns `{ slot }`
 * or null. Pool accounts are deliberately never run-scoped fixtures: final
 * and stale cleanup must not delete them.
 */
export function poolIdentity(user) {
  const email = typeof user?.email === 'string' ? user.email.toLowerCase() : '';
  const match = email.match(POOL_EMAIL);
  if (!match) return null;
  const slot = Number(match[1]);
  if (user?.app_metadata?.arena_e2e_pool !== true) return null;
  if (Number(user.app_metadata?.arena_e2e_pool_slot) !== slot) return null;
  return { slot };
}

export function isPoolUser(user) {
  return poolIdentity(user) !== null;
}

/** Pool accounts for the reserved slot emails, sorted by slot. Never lists every auth user. */
export async function listPoolUsers(admin, { size = E2E_USER_POOL_SIZE, retryDelaysMs } = {}) {
  const found = [];
  for (let slot = 0; slot < size; slot += 1) {
    const user = await findAuthUserByEmail(admin, poolEmail(slot), { retryDelaysMs });
    if (user && poolIdentity(user)?.slot === slot) {
      found.push({ slot, id: user.id, email: user.email, user });
    }
  }
  return found.sort((a, b) => a.slot - b.slot);
}

export function poolLeaseDir(env = process.env) {
  return env.E2E_POOL_LEASE_DIR || path.join(tmpdir(), 'fluency-e2e-user-pool-leases');
}

function requiredPassword(env) {
  const password = env.E2E_USER_PASSWORD;
  if (typeof password !== 'string' || !password) {
    throw new Error('Refusing to use the E2E user pool without E2E_USER_PASSWORD: pooled sign-in needs the shared CI password');
  }
  return password;
}

function assertPoolClient(admin, env) {
  const target = assertE2ESupabaseApiTarget(env);
  if (admin.supabaseUrl !== target.projectUrl) {
    throw new Error('Refusing to use the E2E user pool on a different Supabase client');
  }
  return target;
}

async function createPoolUser(admin, env, slot, { retryDelaysMs } = {}) {
  const email = poolEmail(slot);
  const password = requiredPassword(env);
  // Retried on transient gateway failures: if an attempt timed out after
  // committing, the retry's "already registered" error adopts the account
  // via the re-list below instead of creating a duplicate.
  const { data, error } = await callWithTransientRetry(() => admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    app_metadata: { arena_e2e_pool: true, arena_e2e_pool_slot: slot },
    // Task 47: adult (18+) test accounts; no one-time confirmation banner.
    user_metadata: { adult_confirmed_at: '2026-01-01T00:00:00.000Z', adult_confirmation_version: 1 },
  }), { retryDelaysMs });
  if (error || !data?.user) {
    // Another process may have created this slot first (or a test deleted and
    // a peer recreated it); adopt the existing account if it is now visible.
    const adopted = await findAuthUserByEmail(admin, email, { retryDelaysMs });
    if (adopted && poolIdentity(adopted)?.slot === slot) return { user: adopted, created: false };
    throw new Error(`Could not create E2E pool user ${email}: ${error?.message ?? 'no user returned'}`);
  }
  assertUserConfirmedWithoutEmail(data.user, email);
  return { user: data.user, created: true };
}

/** Find (or create) the pool account for one slot. */
export async function ensurePoolUser(admin, env = process.env, slot, { retryDelaysMs } = {}) {
  const existing = await findAuthUserByEmail(admin, poolEmail(slot), { retryDelaysMs });
  if (existing && poolIdentity(existing)?.slot === slot) return { user: existing, created: false };
  return createPoolUser(admin, env, slot, { retryDelaysMs });
}

/**
 * Create any missing pool accounts (the CI seed step calls this once per
 * run; steady-state runs create none). Returns creation/reuse counts so the
 * run log shows exactly how many auth users were created.
 */
export async function ensureE2EUserPool(admin, env = process.env, { size = E2E_USER_POOL_SIZE } = {}) {
  assertPoolClient(admin, env);
  requiredPassword(env);
  const users = [];
  let created = 0;
  for (let slot = 0; slot < size; slot += 1) {
    const ensured = await ensurePoolUser(admin, env, slot);
    if (ensured.created) created += 1;
    users.push({ slot, id: ensured.user.id, email: ensured.user.email });
  }
  return { created, reused: size - created, users };
}

// One directory per slot: `mkdir` on this exact path is the atomic mutex
// across worker processes. The random token lives in meta.json and proves
// ownership on release; putting it in the path would make every mkdir
// succeed and silently lease the same slot twice.
function leasePrefix(slot) {
  return `slot-${slot}`;
}

async function readLeaseMeta(leaseDirPath) {
  try {
    return JSON.parse(await readFile(path.join(leaseDirPath, 'meta.json'), 'utf8'));
  } catch {
    return null;
  }
}

async function stealExpiredLease(dir, slot, maxAgeMs) {
  const target = path.join(dir, leasePrefix(slot));
  try {
    const info = await stat(target);
    if (Date.now() - info.mtimeMs > maxAgeMs) await rm(target, { recursive: true, force: true });
  } catch {
    // Raced with the owner releasing; the mkdir retry decides.
  }
}

async function tryLeaseSlot(dir, slot, meta) {
  const token = randomBytes(6).toString('hex');
  const leasePath = path.join(dir, leasePrefix(slot));
  try {
    await mkdir(leasePath);
  } catch (error) {
    if (error?.code === 'EEXIST') return null;
    throw error;
  }
  try {
    await writeFile(path.join(leasePath, 'meta.json'), JSON.stringify({ ...meta, slot, token }));
  } catch (error) {
    await rm(leasePath, { recursive: true, force: true });
    throw error;
  }
  return { slot, token, leaseDir: leasePath };
}

async function leaseSlot(env, meta, { timeoutMs, maxAgeMs, slots, label }) {
  const dir = poolLeaseDir(env);
  await mkdir(dir, { recursive: true });
  const deadline = Date.now() + timeoutMs;
  // Start at a random slot so parallel workers do not all queue on slot 0.
  const start = Math.floor(Math.random() * slots.length);
  for (;;) {
    for (let offset = 0; offset < slots.length; offset += 1) {
      const slot = slots[(start + offset) % slots.length];
      const leased = await tryLeaseSlot(dir, slot, meta);
      if (leased) return leased;
      await stealExpiredLease(dir, slot, maxAgeMs);
      const retry = await tryLeaseSlot(dir, slot, meta);
      if (retry) return retry;
    }
    if (Date.now() >= deadline) {
      throw new Error(`E2E user pool exhausted: no ${label} slot of ${slots.length} became free within ${Math.round(timeoutMs / 1000)}s (leases in ${dir})`);
    }
    await new Promise((resolve) => { setTimeout(resolve, 250); });
  }
}

async function findLeaseByUserId(dir, userId) {
  let entries;
  try {
    entries = await readdir(dir);
  } catch {
    return null;
  }
  for (const entry of entries) {
    if (!entry.startsWith('slot-')) continue;
    const target = path.join(dir, entry);
    const meta = await readLeaseMeta(target);
    if (meta?.userId === userId) return target;
  }
  return null;
}

/**
 * Borrow a pooled user: lease a free slot that no other test currently holds,
 * ensure its auth account exists (looked up by the reserved slot email;
 * recreating it only if a previous test's account-deletion flow removed it),
 * wipe every learner-data table and that user's Storage objects, restore the
 * profile, and fail if any learner row remains. Credentials are shaped like
 * `createTestUser`'s result so specs sign in unchanged.
 *
 * Delete / clean-state / security prefixes lease from the exclusive slot
 * range so they never share a pool user with an ordinary spec. `prefix` is
 * otherwise recorded in the lease metadata for debugging; identity always
 * comes from the pool slot.
 */
export async function acquireTestUser(admin, prefix, env = process.env, {
  timeoutMs = DEFAULT_LEASE_TIMEOUT_MS,
  leaseMaxAgeMs = DEFAULT_LEASE_MAX_AGE_MS,
  size = E2E_USER_POOL_SIZE,
  exclusive = isExclusivePoolPrefix(prefix),
  // In-test acquires must fit inside Playwright test budgets, so their
  // transient-retry sleeps stay short; the timeout-free stale/seed/cleanup
  // steps keep the long backoff. Exhausting these retries fails the acquire
  // (and the test's own retry gets a second chance), never a dirty slot.
  retryDelaysMs = [1_000, 3_000, 9_000],
} = {}) {
  assertPoolClient(admin, env);
  const password = requiredPassword(env);
  const slots = poolSlotsFor({ exclusive, size });
  const leased = await leaseSlot(env, {
    prefix: String(prefix), exclusive, acquiredAt: new Date().toISOString(),
  }, {
    timeoutMs, maxAgeMs: leaseMaxAgeMs, slots,
    label: exclusive ? 'exclusive' : 'shared',
  });
  try {
    const { user } = await ensurePoolUser(admin, env, leased.slot, { retryDelaysMs });
    await writeFile(path.join(leased.leaseDir, 'meta.json'), JSON.stringify({
      prefix: String(prefix), exclusive, acquiredAt: new Date().toISOString(),
      slot: leased.slot, token: leased.token, userId: user.id, email: user.email,
    }));
    if (exclusive) await assertDeletionCoverage(admin);
    await resetTestUsersData(admin, [user.id], {
      strict: true,
      profileMode: 'restore-defaults',
      emailsById: { [user.id]: user.email },
      retryDelaysMs,
      storageMode: 'list',
    });
    return {
      id: user.id, email: user.email, password,
      slot: leased.slot, leaseToken: leased.token, leaseDir: leased.leaseDir,
      exclusive,
    };
  } catch (error) {
    await rm(leased.leaseDir, { recursive: true, force: true });
    throw error;
  }
}

/**
 * Return a borrowed pool user. Accepts the object from `acquireTestUser` or
 * a bare user id (the lease directory's metadata is scanned for the owner).
 * No rows or files are deleted here: the next borrower resets on acquire,
 * and the end-of-run cleanup resets every slot. The auth account is never
 * deleted by a test.
 */
export async function releaseTestUser(admin, userOrId, { strict = false, env = process.env } = {}) {
  const userId = typeof userOrId === 'string' ? userOrId : userOrId?.id;
  let leaseDir = typeof userOrId === 'string' ? null : userOrId?.leaseDir;
  if (leaseDir && typeof userOrId === 'object' && userOrId?.leaseToken) {
    // If our lease expired and was stolen, the directory now belongs to
    // another borrower (its meta carries a different token): never remove it,
    // and do not fall through to the by-id scan, which would find that same
    // slot's new lease (it carries the same pool user id).
    const meta = await readLeaseMeta(leaseDir);
    if (meta && meta.token !== userOrId.leaseToken) {
      const message = `E2E pool lease for test user ${userId} was already taken over`;
      if (strict) throw new Error(message);
      console.warn(message);
      return false;
    }
  }
  if (!leaseDir && userId) leaseDir = await findLeaseByUserId(poolLeaseDir(env), userId);
  if (!leaseDir) {
    const message = `No E2E pool lease found for test user ${userId ?? '(unknown)'}`;
    if (strict) throw new Error(message);
    console.warn(message);
    return false;
  }
  await rm(leaseDir, { recursive: true, force: true });
  return true;
}

/** Remove lease directories older than `maxAgeMs` (killed-worker leftovers). */
export async function sweepStaleLeases(env = process.env, { maxAgeMs = DEFAULT_LEASE_MAX_AGE_MS } = {}) {
  const dir = poolLeaseDir(env);
  let entries;
  try {
    entries = await readdir(dir);
  } catch {
    return 0;
  }
  let swept = 0;
  for (const entry of entries) {
    if (!entry.startsWith('slot-')) continue;
    const target = path.join(dir, entry);
    try {
      const info = await stat(target);
      if (Date.now() - info.mtimeMs > maxAgeMs) {
        await rm(target, { recursive: true, force: true });
        swept += 1;
      }
    } catch {
      // Raced with release/acquire; harmless.
    }
  }
  return swept;
}

/** Remove every lease directory (end-of-run cleanup, under the project lock). */
export async function clearAllLeases(env = process.env) {
  const dir = poolLeaseDir(env);
  let entries;
  try {
    entries = await readdir(dir);
  } catch {
    return 0;
  }
  let cleared = 0;
  for (const entry of entries) {
    if (!entry.startsWith('slot-')) continue;
    await rm(path.join(dir, entry), { recursive: true, force: true });
    cleared += 1;
  }
  return cleared;
}
