import { createClient } from '@supabase/supabase-js';
import { pathToFileURL } from 'node:url';
import { assertE2ESupabaseTarget } from './assert-e2e-supabase-target.mjs';
import { sweepStaleLeases } from './lib/e2e-user-pool.mjs';
import { selectStaleE2EFixtures } from './lib/stale-e2e-fixtures.mjs';
import { callWithTransientRetry, listAllAuthUsers, resetTestUsersData } from './lib/test-user.mjs';

/**
 * Delete fixture users left behind by earlier failed or cancelled E2E runs.
 *
 * This runs at the start of every E2E job, *after* the shared-project lock is
 * acquired, so it can never see another active run's users. It is guarded by
 * the same fail-closed target check as the rest of E2E: the pinned isolated
 * project ref, its API URL, its direct/session-pooler database URL, and no
 * legacy production credentials. It never targets live.
 *
 * Only legacy per-run fixture identities are candidates (the seeded learner
 * and run-tagged accounts), and only when their auth record is older than
 * two hours. Reusable pool accounts (`e2e-pool-*`) are never deleted here —
 * they belong to no run; borrowers reset their data on acquire. Deletion is
 * batched across all stale accounts: one `.in()` delete per table, one
 * known-prefix Storage listing per owner per bucket with shared remove
 * batches, and one auth delete per account.
 */
async function deleteFixtureUsersBatch(admin, stale) {
  const ids = [];
  for (const user of stale) {
    if (typeof user.id !== 'string' || !user.id) throw new Error('A stale fixture has no user ID');
    ids.push(user.id);
  }
  if (!ids.length) return;

  // A killed browser can leave a durable deletion barrier. Release it only
  // for positively identified stale fixtures on the pinned isolated project,
  // before removing their rows and private files.
  for (let start = 0; start < ids.length; start += 100) {
    const chunk = ids.slice(start, start + 100);
    const unlocked = await callWithTransientRetry(
      () => admin.from('week_speaking_deletion_locks').delete().in('user_id', chunk),
    );
    if (unlocked.error && !['42P01', 'PGRST205'].includes(unlocked.error.code)) {
      throw new Error(`Could not clear the stale fixtures' deletion barrier: ${unlocked.error.message}`);
    }
  }

  // Strict: if any Storage bucket or row cannot be cleaned, throw before the
  // auth deletes so every stale account stays discoverable for a retry.
  await resetTestUsersData(admin, ids, { strict: true, profileMode: 'delete' });

  const failures = [];
  let next = 0;
  async function deleteNext() {
    while (next < ids.length) {
      const id = ids[next];
      next += 1;
      const { error } = await callWithTransientRetry(() => admin.auth.admin.deleteUser(id));
      // "User not found" means an earlier partial cleanup (or the account's
      // own deletion flow) already removed the auth row; rows were cleared
      // above, so the goal state is reached and this is not a failure.
      if (error && !/user not found/i.test(error.message ?? '')) {
        failures.push(`Could not delete stale fixture ${id}: ${error.message}`);
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(5, ids.length) }, () => deleteNext()));
  if (failures.length) throw new Error(failures.join('; '));
}

export async function cleanupStaleE2EUsers({
  admin,
  env = process.env,
  now = Date.now(),
  maxAgeMs = 2 * 60 * 60 * 1000,
  deleteUsersBatch = deleteFixtureUsersBatch,
  sweepLeases = null,
} = {}) {
  const target = assertE2ESupabaseTarget(env);
  if (admin.supabaseUrl !== target.projectUrl) {
    throw new Error('Refusing stale cleanup on a different Supabase client');
  }

  // Collect before deleting: deleting while paginating can shift later users
  // onto earlier pages and leave fixtures behind.
  const users = await listAllAuthUsers(admin);

  const stale = selectStaleE2EFixtures(users, { now, maxAgeMs });
  if (stale.length) await deleteUsersBatch(admin, stale);
  if (sweepLeases) await sweepLeases(env);
  console.log(`Deleted ${stale.length} stale isolated E2E fixture user(s) older than ${Math.round(maxAgeMs / 60000)} minutes.`);
  return { scanned: users.length, deleted: stale.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const target = assertE2ESupabaseTarget();
    const admin = createClient(target.projectUrl, process.env.E2E_SUPABASE_SERVICE_ROLE_KEY, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    await cleanupStaleE2EUsers({
      admin,
      sweepLeases: process.env.E2E_POOL_LEASE_DIR ? (env) => sweepStaleLeases(env) : null,
    });
  } catch (error) {
    console.error(`::error title=stale E2E cleanup::${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
