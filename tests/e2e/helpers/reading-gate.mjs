import { readFileSync } from 'node:fs';
import { createServerClient } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';
import { assertE2ESupabaseApiTarget } from '../../../scripts/assert-e2e-supabase-target.mjs';
import { acquireTestUser, releaseTestUser } from '../../../scripts/lib/e2e-user-pool.mjs';

const url = process.env.E2E_SUPABASE_URL;
const key = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY;
const details = JSON.parse(readFileSync(new URL('../../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json', import.meta.url), 'utf8'));

export const canUseReadingGateFixture = Boolean(url && key);

/** Sign in an admin-created confirmed user without sending auth email. */
export async function signInExistingLearner(page, user) {
  // The login page sends a signed-in learner on, so drop any earlier session.
  await page.context().clearCookies();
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

/** Authenticate a fixture directly when the test is not about the login UI. */
export async function signInExistingLearnerForE2E(page, user) {
  const target = assertE2ESupabaseApiTarget();
  const cookieJar = new Map();
  const auth = createServerClient(target.projectUrl, target.anonKey, {
    cookies: {
      getAll: () => [...cookieJar.values()].map(({ name, value }) => ({ name, value })),
      setAll: (cookies) => {
        for (const cookie of cookies) {
          if (!cookie.value || cookie.options?.maxAge === 0) cookieJar.delete(cookie.name);
          else cookieJar.set(cookie.name, cookie);
        }
      },
    },
  });
  const { data, error } = await auth.auth.signInWithPassword({ email: user.email, password: user.password });
  if (error) throw new Error(`Could not authenticate E2E learner ${user.email}: ${error.message}`);
  if (!data.session || ![...cookieJar.keys()].some((name) => name.includes('-auth-token'))) {
    throw new Error(`Could not create an auth cookie for E2E learner ${user.email}`);
  }

  // The login page sends a signed-in learner on, so drop any earlier session.
  await page.context().clearCookies();
  await page.goto('/login');
  const origin = new URL(page.url()).origin;
  await page.context().addCookies([...cookieJar.values()].map(({ name, value, options = {} }) => ({
    name,
    value,
    url: origin,
    httpOnly: options.httpOnly ?? false,
    secure: new URL(origin).protocol === 'https:',
    sameSite: options.sameSite
      ? options.sameSite[0].toUpperCase() + options.sameSite.slice(1).toLowerCase()
      : 'Lax',
  })));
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
