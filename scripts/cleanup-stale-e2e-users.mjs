import { createClient } from '@supabase/supabase-js';
import { pathToFileURL } from 'node:url';
import { assertE2ESupabaseTarget } from './assert-e2e-supabase-target.mjs';
import { deleteTestUser } from './lib/test-user.mjs';
import { selectStaleE2EFixtures } from './lib/stale-e2e-fixtures.mjs';

/**
 * Delete fixture users left behind by earlier failed or cancelled E2E runs.
 *
 * This runs at the start of every E2E job, *after* the shared-project lock is
 * acquired, so it can never see another active run's users. It is guarded by
 * the same fail-closed target check as the rest of E2E: the pinned isolated
 * project ref, its API URL, its direct/session-pooler database URL, and no
 * legacy production credentials. It never targets live.
 *
 * Only users that match the reserved E2E fixture identities are candidates,
 * and only when their auth record is older than two hours. A normal learner
 * account cannot match either the `example.invalid` seed pattern or the
 * `example.test` tagged-fixture pattern plus server-controlled metadata.
 */
export async function cleanupStaleE2EUsers({
  admin,
  env = process.env,
  now = Date.now(),
  maxAgeMs = 2 * 60 * 60 * 1000,
  cleanupUser = deleteTestUser,
} = {}) {
  const target = assertE2ESupabaseTarget(env);
  if (admin.supabaseUrl !== target.projectUrl) {
    throw new Error('Refusing stale cleanup on a different Supabase client');
  }

  const users = [];
  // Collect before deleting: deleting while paginating can shift later users
  // onto earlier pages and leave fixtures behind.
  for (let page = 1; ; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error || !Array.isArray(data?.users)) {
      throw new Error(`Could not enumerate isolated E2E users: ${error?.message ?? 'invalid response'}`);
    }
    users.push(...data.users);
    if (data.users.length < 1000) break;
    if (page >= 1000) throw new Error('Too many E2E users to safely enumerate');
  }

  const stale = selectStaleE2EFixtures(users, { now, maxAgeMs });
  const failures = [];
  for (const user of stale) {
    try {
      if (typeof user.id !== 'string' || !user.id) throw new Error('A stale fixture has no user ID');
      // A killed browser can leave a durable deletion barrier. Release it only
      // for a positively identified stale fixture on the pinned isolated
      // project, before removing that fixture's rows and private files.
      const unlocked = await admin.from('week_speaking_deletion_locks').delete().eq('user_id', user.id);
      if (unlocked.error && !['42P01', 'PGRST205'].includes(unlocked.error.code)) {
        throw new Error(`Could not clear the stale fixture's deletion barrier: ${unlocked.error.message}`);
      }
      await cleanupUser(admin, user.id, { strict: true });
    } catch (error) {
      failures.push(error instanceof Error ? error.message : String(error));
    }
  }
  if (failures.length) {
    throw new Error(`Could not clean ${failures.length} stale isolated E2E user(s): ${failures.join('; ')}`);
  }
  console.log(`Deleted ${stale.length} stale isolated E2E fixture user(s) older than ${Math.round(maxAgeMs / 60000)} minutes.`);
  return { scanned: users.length, deleted: stale.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const target = assertE2ESupabaseTarget();
    const admin = createClient(target.projectUrl, process.env.E2E_SUPABASE_SERVICE_ROLE_KEY, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    await cleanupStaleE2EUsers({ admin });
  } catch (error) {
    console.error(`::error title=stale E2E cleanup::${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}