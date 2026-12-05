import { createClient } from '@supabase/supabase-js';
import { pathToFileURL } from 'node:url';
import { assertE2ESupabaseTarget } from './assert-e2e-supabase-target.mjs';
import { clearAllLeases, poolIdentity } from './lib/e2e-user-pool.mjs';
import { deleteTestUser, listAllAuthUsers, resetTestUsersData } from './lib/test-user.mjs';
import { e2eFixtureScope, isE2EFixture } from './lib/e2e-fixture-scope.mjs';

/**
 * Delete the seeded learner and any run-tagged fixtures from this exact
 * isolated run, then reset the reusable pool accounts' data (they are never
 * deleted) and clear pool leases. Pool accounts carry no run scope, so the
 * candidate filter below can never select them.
 */
export async function cleanupE2ESupabase({
  admin,
  env = process.env,
  cleanupUser = deleteTestUser,
  resetUsersData = resetTestUsersData,
  sweepLeases = null,
} = {}) {
  const target = assertE2ESupabaseTarget(env);
  if (admin.supabaseUrl !== target.projectUrl) throw new Error('Refusing cleanup on a different Supabase client');
  const scope = e2eFixtureScope(env);
  const seedEmail = env.E2E_USER_EMAIL.toLowerCase();
  // Collect all candidates before deleting; deleting while paginating can
  // shift later users onto earlier pages and leave fixtures behind.
  const users = await listAllAuthUsers(admin);
  const candidates = users.filter((user) => user.email?.toLowerCase() === seedEmail || isE2EFixture(user, scope));
  const failures = [];
  for (const user of candidates) {
    try {
      if (typeof user.id !== 'string' || !user.id) throw new Error('A matching fixture has no user ID');
      // A killed browser can leave a durable deletion barrier. Release it only
      // for a positively identified, run-scoped fixture on the pinned isolated
      // project, before removing that fixture's rows and private files. Normal
      // learner deletion must never bypass this barrier.
      const unlocked = await admin.from('week_speaking_deletion_locks').delete().eq('user_id', user.id);
      if (unlocked.error && !['42P01', 'PGRST205'].includes(unlocked.error.code)) {
        throw new Error(`Could not clear this fixture's deletion barrier: ${unlocked.error.message}`);
      }
      // Includes private Storage before deleting auth, and fails closed if any
      // bucket or row could not be cleaned so the user stays discoverable.
      await cleanupUser(admin, user.id, { strict: true });
    } catch (error) {
      failures.push(error instanceof Error ? error.message : String(error));
    }
  }

  // Reset (never delete) the pooled accounts so the next run borrows clean
  // slots even if a test was cancelled mid-flight. Batched into one `.in()`
  // delete per table for the whole pool.
  const poolUsers = users.filter((user) => poolIdentity(user));
  if (poolUsers.length) {
    try {
      await resetUsersData(admin, poolUsers.map((user) => user.id), {
        strict: true,
        profileMode: 'restore-defaults',
        emailsById: Object.fromEntries(poolUsers.map((user) => [user.id, user.email])),
      });
    } catch (error) {
      failures.push(error instanceof Error ? error.message : String(error));
    }
  }
  if (sweepLeases) await sweepLeases(env);

  if (failures.length) throw new Error(`Could not clean ${failures.length} isolated E2E user(s): ${failures.join('; ')}`);
  console.log(`Cleaned ${candidates.length} isolated E2E user(s) for run ${scope.runId}, attempt ${scope.runAttempt}; reset ${poolUsers.length} pooled user(s).`);
  return { deleted: candidates.length, poolReset: poolUsers.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const target = assertE2ESupabaseTarget();
    const admin = createClient(target.projectUrl, process.env.E2E_SUPABASE_SERVICE_ROLE_KEY, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    await cleanupE2ESupabase({
      admin,
      // Only sweep the runner-local lease directory when CI pinned one;
      // unit tests and ad-hoc invocations leave the local tmpdir alone.
      sweepLeases: process.env.E2E_POOL_LEASE_DIR ? (env) => clearAllLeases(env) : null,
    });
  } catch (error) {
    console.error(`::error title=E2E Supabase cleanup::${error.message}`);
    process.exitCode = 1;
  }
}
