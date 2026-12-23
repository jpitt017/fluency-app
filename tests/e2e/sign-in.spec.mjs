import { createClient } from '@supabase/supabase-js';
import { assertE2ESupabaseApiTarget } from '../../scripts/assert-e2e-supabase-target.mjs';
import { acquireTestUser, releaseTestUser } from '../../scripts/lib/e2e-user-pool.mjs';
import { expect, test } from './helpers/isolated-test.mjs';

const url = process.env.E2E_SUPABASE_URL;
const serviceRoleKey = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY;

test('a confirmed learner signs in through the password form', async ({ page }) => {
  test.skip(!url || !serviceRoleKey, 'The isolated E2E Supabase project is required.');
  test.setTimeout(120_000);

  const target = assertE2ESupabaseApiTarget();
  const admin = createClient(target.projectUrl, target.serviceRoleKey, { auth: { persistSession: false } });
  const learner = await acquireTestUser(admin, 'cross-browser-sign-in');

  try {
    await page.goto('/login');
    await page.getByLabel(/Email/i).fill(learner.email);
    await page.getByLabel('Password', { exact: true }).fill(learner.password);

    const authResponsePromise = page.waitForResponse((response) => {
      const request = response.request();
      return new URL(response.url()).pathname === '/auth/v1/token' && request.method() === 'POST';
    }, { timeout: 30_000 });
    await page.getByRole('button', { name: /^Sign in$/ }).click();
    const authResponse = await authResponsePromise;
    expect(authResponse.status(), 'the password endpoint should accept the confirmed test learner').toBe(200);

    try {
      await page.waitForURL(/\/dashboard|\/labs/, { timeout: 30_000, waitUntil: 'commit' });
    } catch {
      const alert = await page.getByRole('alert').innerText().catch(() => 'No login error was shown.');
      const hasSessionCookie = (await page.context().cookies()).some(
        (cookie) => cookie.name.startsWith('sb-') && cookie.name.includes('auth-token'),
      );
      throw new Error(
        `Password auth returned 200 but did not navigate from ${page.url()}; `
        + `session cookie present=${hasSessionCookie}; login message=${alert}`,
      );
    }

    await expect(page.getByRole('heading', { name: /^(Start this week|Continue Week \d+ · \d of 6 done)$/ })).toBeVisible();
    const hasSessionCookie = (await page.context().cookies()).some(
      (cookie) => cookie.name.startsWith('sb-') && cookie.name.includes('auth-token'),
    );
    expect(hasSessionCookie, 'the real browser sign-in must persist a Supabase session cookie').toBe(true);
  } finally {
    await releaseTestUser(admin, learner.id);
  }
});
