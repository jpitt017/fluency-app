import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { expect, test } from './helpers/isolated-test.mjs';
import { acquireTestUser, releaseTestUser } from '../../scripts/lib/e2e-user-pool.mjs';
import { canUseReadingGateFixture, signInExistingLearner } from './helpers/reading-gate.mjs';

/**
 * The change from the old Supabase service key to the new secret key (or back).
 * Two servers from the same build use the same local stack, one with each key
 * type. Only the server key differs, and cookies do not depend on the port, so
 * the learner simply moves from one deployment to the next.
 */
const url = process.env.E2E_SUPABASE_URL;
const key = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY;
const otherKey = process.env.E2E_SUPABASE_OTHER_SERVICE_ROLE_KEY;
const canUseFixture = Boolean(url && key && otherKey) && canUseReadingGateFixture;
// Test files run at the same time, so each needs its own ports. Taken: 3000 (the
// main server), 3151-3152 (recording-retention), 3160 and up, one for each
// worker (sign-in), 3171-3172 (here).
const SERVERS = [{ port: 3171, serverKey: key }, { port: 3172, serverKey: otherKey }];
const cronSecret = randomUUID();
const children = [];

const must = ({ data, error }) => { if (error) throw new Error(error.message); return data; };

async function startServer({ port, serverKey }) {
  const child = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', String(port)], {
    env: { ...process.env, E2E_SUPABASE_SERVICE_ROLE_KEY: serverKey, CRON_SECRET: cronSecret }, stdio: 'ignore',
  });
  children.push(child);
  await expect.poll(async () => {
    if (child.exitCode !== null) throw new Error(`The server on port ${port} stopped`);
    return fetch(`http://127.0.0.1:${port}/login`).then((response) => response.status < 500, () => false);
  }, { timeout: 60_000 }).toBe(true);
}

test.describe('Supabase key change', () => {
  test.skip(!canUseFixture, 'Needs both key types of the isolated local stack.');
  test.afterEach(() => { for (const child of children.splice(0)) child.kill(); });

  test('a deletion that starts before the change finishes after it, in both directions', async ({ page }) => {
    test.setTimeout(180_000);
    // Never print a key: say only that the two types differ.
    expect(key.startsWith('sb_secret_') !== otherKey.startsWith('sb_secret_'), 'one new key and one old key').toBe(true);
    const admin = createClient(url, key, { auth: { persistSession: false } });
    await Promise.all(SERVERS.map(startServer));
    const origins = SERVERS.map(({ port }) => `http://127.0.0.1:${port}`);

    for (const origin of origins) {
      const job = await fetch(`${origin}/api/cron/deletion-safety`, { headers: { authorization: `Bearer ${cronSecret}` } });
      expect(job.status, 'the daily safety job runs with this key type').toBe(200);
    }

    const learner = await acquireTestUser(admin, 'retry-delete-key-change');
    try {
      await signInExistingLearner(page, learner);
      const send = (origin, data) => page.request.post(`${origin}/api/account/delete-data`, { data: { confirm: 'DELETE', ...data } });
      for (const [before, after] of [origins, [...origins].reverse()]) {
        const { data_deletion_generation: generation } = must(await admin.from('profiles')
          .select('data_deletion_generation').eq('id', learner.id).single());
        const file = `${learner.id}/deletion-v1/${generation}/${randomUUID()}.webm`;
        must(await admin.storage.from('speaking-recordings').upload(file, new Blob(['old work'], { type: 'audio/webm' }), { contentType: 'audio/webm' }));

        const begun = await send(before, { phase: 'begin' });
        expect(begun.status()).toBe(200);
        const { receipt } = await begun.json();
        const finished = await send(after, { phase: 'finish', receipt });
        expect(finished.status()).toBe(200);
        expect(await finished.json()).toMatchObject({ deleted: true, alreadyCompleted: false });
        expect((await admin.storage.from('speaking-recordings').download(file)).error).toBeTruthy();

        // The job is finished. The server that made the receipt still says so.
        // The other one cannot check it, so it refuses and deletes nothing.
        expect(await (await send(before, { phase: 'finish', receipt })).json()).toMatchObject({ deleted: true, alreadyCompleted: true });
        const refused = await send(after, { phase: 'finish', receipt });
        expect(refused.status()).toBe(400);
        expect((await refused.json()).code).toBe('stale_receipt');
      }
    } finally {
      must(await admin.from('week_speaking_deletion_locks').delete().eq('user_id', learner.id));
      await releaseTestUser(admin, learner.id);
    }
  });
});
