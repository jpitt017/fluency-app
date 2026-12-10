import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { acquireTestUser, releaseTestUser } from '../../../scripts/lib/e2e-user-pool.mjs';

const url = process.env.E2E_SUPABASE_URL;
const key = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY;
const details = JSON.parse(readFileSync(new URL('../../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json', import.meta.url), 'utf8'));

export const canUseReadingGateFixture = Boolean(url && key);

/** Sign in an admin-created confirmed user without sending auth email. */
export async function signInExistingLearner(page, user) {
  await page.goto('/login');
  await page.getByLabel(/Email/i).fill(user.email);
  await page.getByLabel('Password', { exact: true }).fill(user.password);
  // Start observing before the click and wait for navigation commit; WebKit can
  // stall while waiting for the destination page's full load after auth.
  await Promise.all([
    page.waitForURL(/\/dashboard|\/labs/, { timeout: 60_000, waitUntil: 'commit' }),
    page.getByRole('button', { name: /Sign in/i }).click(),
  ]);
}

/** Create a confirmed test learner and sign in without sending auth email. */
export async function createReadingLearner(page, prefix) {
  const admin = createClient(url, key, { auth: { persistSession: false } });
  const user = await acquireTestUser(admin, prefix);
  try {
    await signInExistingLearner(page, user);
    return { admin, user };
  } catch (error) {
    await releaseTestUser(admin, user.id);
    throw error;
  }
}

/** Mark every existing reading question through its server route, then finish. */
export async function answerReadingAndFinish(page, week = 1) {
  const questions = details.reading.weeks.find((entry) => entry.week === week)?.questions ?? [];
  for (const question of questions) {
    const answer = question.options?.[0] ?? question.key;
    const response = await page.request.post('/api/week/input/mark', {
      data: { week, skill: 'reading', id: question.id, answer },
    });
    if (!response.ok()) throw new Error(`Could not mark reading question ${question.id}: ${response.status()} ${(await response.text()).slice(0, 300)}`);
  }
  const finish = await page.request.post('/api/week/input', { data: { week, skill: 'reading' } });
  if (!finish.ok()) throw new Error(`Could not finish reading: ${finish.status()} ${(await finish.text()).slice(0, 300)}`);
}

export async function removeReadingLearner(admin, user) {
  if (admin && user) await releaseTestUser(admin, user.id);
}
