import { expect, test } from './helpers/isolated-test.mjs';
import { createClient } from '@supabase/supabase-js';
import { acquireTestUser, releaseTestUser } from '../../scripts/lib/e2e-user-pool.mjs';

/**
 * Task 36 · D2: the Labs-only Part 2 selector changes both the prompt and its
 * five-step plan on a 375 px phone viewport, while displaying the topic source.
 * This uses a pooled user in the job-local Supabase project, never a live
 * account or createTestUser.
 */
const url = process.env.E2E_SUPABASE_URL;
const key = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY;

test.setTimeout(180_000);

test('Another topic changes the Part 2 prompt and plan on a 375px viewport', async ({ page }) => {
  test.skip(!url || !key, 'the isolated E2E project is required');
  const admin = createClient(url, key, { auth: { persistSession: false } });
  const user = await acquireTestUser(admin, 'labs-speaking-topics');

  try {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/login');
    await page.getByLabel(/Email/i).fill(user.email);
    await page.getByLabel('Password', { exact: true }).fill(user.password);
    await page.getByRole('button', { name: /Sign in/i }).click();
    await page.waitForURL(/\/dashboard|\/labs/);

    await page.goto('/labs#speaking');
    const speaking = page.locator('#speaking');
    const planCard = speaking.getByTestId('speaking-plan-card');
    const prompt = planCard.locator('p').first();
    const route = planCard.getByRole('list', { name: 'Speaking route' });
    const source = speaking.getByTestId('lab-topic-source');
    const another = speaking.getByRole('button', { name: 'Another topic' });

    await expect(planCard).toBeVisible();
    await expect(prompt).toBeVisible();
    await expect(route.getByRole('listitem')).toHaveCount(5);
    await expect(source).toContainText(/^(Topic from Week \d+|Extra topic)/);
    await expect(another).toBeEnabled();
    const beforePrompt = (await prompt.innerText()).trim();
    const beforePlan = (await route.innerText()).trim();
    const beforeSource = (await source.innerText()).trim();

    await another.click();
    await expect.poll(async () => (await prompt.innerText()).trim()).not.toBe(beforePrompt);
    await expect.poll(async () => (await route.innerText()).trim()).not.toBe(beforePlan);
    await expect.poll(async () => (await source.innerText()).trim()).not.toBe(beforeSource);
    await expect(source).toContainText(/^(Topic from Week \d+|Extra topic)/);
    expect(await page.evaluate(() => window.innerWidth)).toBe(375);
  } finally {
    await releaseTestUser(admin, user.id);
  }
});
