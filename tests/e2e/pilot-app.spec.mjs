import { expect as baseExpect, test } from './helpers/isolated-test.mjs';
import { createClient } from '@supabase/supabase-js';
import { assertE2ESupabaseApiTarget } from '../../scripts/assert-e2e-supabase-target.mjs';
import { acquireTestUser, releaseTestUser } from '../../scripts/lib/e2e-user-pool.mjs';
import { canUseReadingGateFixture, signInExistingLearnerForE2E } from './helpers/reading-gate.mjs';
import { openInputAfter } from './helpers/week-tasks.mjs';
import { openStep } from './helpers/phone-steps.mjs';

/** Findings 10, 15, 27 and 35 of the pilot check, as a signed-in learner on a phone. */
const expect = baseExpect.configure({ timeout: 20_000 });
const canUseFixture = Boolean(
  process.env.E2E_SUPABASE_URL && process.env.E2E_SUPABASE_SERVICE_ROLE_KEY && canUseReadingGateFixture,
);

test.describe('pilot check fixes', () => {
  let admin;
  let learner;

  test.beforeEach(async ({ page }) => {
    test.skip(!canUseFixture, 'needs the job-local Supabase stack and its user pool');
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 390, height: 844 });
    const target = assertE2ESupabaseApiTarget();
    admin = createClient(target.projectUrl, target.serviceRoleKey, { auth: { persistSession: false } });
    learner = await acquireTestUser(admin, 'pilot-app');
    await signInExistingLearnerForE2E(page, learner);
  });

  test.afterEach(async () => {
    if (learner) await releaseTestUser(admin, learner);
    learner = null;
  });

  for (const [skill, finder] of [['listening', 'Answer the listening questions first'], ['reading', 'Answer the reading questions first']]) {
    test(`27: the last ${skill} step counts each checked answer without a reload`, async ({ page }) => {
      await page.goto(`/week/1/${skill}`);
      const area = page.locator(`#${skill}-practice`);
      await openInputAfter(area);
      if (skill === 'reading') await area.locator('summary', { hasText: 'Go further' }).click();
      const line = area.locator('p', { hasText: finder });
      await expect(line).toContainText(/You have answered 0 of \d+/);
      await line.getByRole('link', { name: 'Go to the questions' }).click();
      const item = area.locator('[data-answer-item]:visible').first();
      await item.locator('label').first().click();
      await expect(item.locator('input[type="radio"]').first()).toBeChecked();
      await item.getByRole('button', { name: 'Check', exact: true }).click();
      await expect(item.getByRole('status')).toBeVisible();
      await openInputAfter(area);
      await expect(line).toContainText(/You have answered 1 of \d+/);
    });
  }

  test('15: a placement result that is not saved says so, keeps the answers and can be saved again', async ({ page }) => {
    await page.route('**/api/placement/score', (route) => route.fulfill({ json: { score: 15, total: 24, placement: 'stage1' } }));
    let fail = true;
    await page.route('**/api/placement/complete', (route) => fail ? route.abort('connectionreset') : route.continue());
    await page.goto('/onboarding/placement');
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    for (let index = 0; index < 24; index += 1) {
      await expect(page.getByRole('heading', { name: `Question ${index + 1} of 24` })).toBeVisible();
      await page.getByTestId('placement-not-sure').click();
      await page.getByTestId('placement-continue').click();
    }
    await page.getByRole('button', { name: 'Skip sample' }).click();
    const notSaved = page.getByTestId('placement-not-saved');
    await expect(notSaved).toContainText("We couldn't save your result. Try again.");
    const progress = () => page.evaluate(() => Object.keys(localStorage).some((key) => key.startsWith('fluency:placement:')));
    expect(await progress()).toBe(true);

    fail = false;
    await notSaved.getByRole('button', { name: 'Try again' }).click();
    await expect(notSaved).toHaveCount(0);
    expect(await progress()).toBe(false);
    const saved = await admin.from('profiles').select('placement_result').eq('id', learner.id).single();
    expect(saved.data?.placement_result).toMatchObject({ score: 15, band: 'Stage 1' });
  });

  test('10: when feedback is down, a saved text is called saved', async ({ page }) => {
    await page.route('**/api/writing/correct', (route) => route.fulfill({
      status: 503,
      json: { error: "Feedback isn't working right now. Please copy your text before you try again.", code: 'ai_unavailable' },
    }));
    await page.goto('/week/1/writing');
    const flow = page.locator('[data-step-flow="week-1-writing"]');
    await openStep(flow, 'draft1');
    const box = flow.locator('[data-step-key="draft1"] textarea').first();
    await box.fill('Last year I moved to a new city. I did not know anyone, but now I have good friends here.');
    await expect(flow.getByTestId('draft-save-status').first()).toContainText('Saved ✓');
    await expect(flow.getByText('Write at least 100 words to get a better mark for Content.').first()).toBeVisible();
    await flow.locator('[data-step-key="draft1"]').getByRole('button', { name: /^Check/ }).click();
    await expect(page.getByText("Feedback isn't working right now. Your text is saved. Please try again later.")).toBeVisible();
    await expect(page.getByText(/Please copy your text/)).toHaveCount(0);

    // Not saved: the learner is still told to copy it.
    await page.route('**/api/writing/draft', (route) => route.abort('connectionreset'));
    await box.fill('Last year I moved to a new city. I did not know anyone, but now I have two good friends here.');
    await flow.locator('[data-step-key="draft1"]').getByRole('button', { name: /^Check/ }).click();
    await expect(page.getByText(/Please copy your text before you try again/)).toBeVisible();
  });

  test('35: small links are at least 44 px high on a phone', async ({ page, browser }) => {
    await page.goto('/dashboard');
    const link = page.getByRole('link', { name: 'Practise your mistakes →' });
    expect((await link.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await expect(page.getByText('This includes Review, second tries and extra listening.')).toBeVisible();
    const guest = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const login = await guest.newPage();
    await login.goto(new URL('/login', page.url()).href);
    const toggle = login.getByRole('button', { name: /^(?:Sign up|Switch to login)$/ }).last();
    expect((await toggle.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await guest.close();
  });
});
