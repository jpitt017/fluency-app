import { expect, test } from './helpers/isolated-test.mjs';
import { createClient } from '@supabase/supabase-js';
import { acquireTestUser, releaseTestUser } from '../../scripts/lib/e2e-user-pool.mjs';
import details from '../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json' with { type: 'json' };

const url = process.env.E2E_SUPABASE_URL;
const key = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY;
test.setTimeout(180_000);

test('writing task selection changes the prompt and plan, and sends its task and week to feedback', async ({ page }) => {
  const admin = createClient(url, key, { auth: { persistSession: false } });
  const user = await acquireTestUser(admin, 'writing-lab-tasks');
  try {
    await page.goto('/login');
    await page.getByLabel(/Email/i).fill(user.email);
    await page.getByLabel('Password', { exact: true }).fill(user.password);
    await page.getByRole('button', { name: /Sign in/i }).click();
    await page.waitForURL(/\/dashboard|\/labs/);
    await page.goto('/labs/writing?week=1');
    const writing = page.locator('#writing');
    await expect(writing.getByText('Task from Week 1')).toBeVisible();
    await expect(writing.getByText(details.weeks[0].writing.prompt, { exact: true })).toBeVisible();
    const plan = writing.getByRole('region', { name: 'Plan your four paragraphs' });
    await expect(plan).toBeVisible();
    const oldPlan = await plan.innerText();
    page.on('dialog', (dialog) => dialog.accept());
    await writing.getByLabel('Choose a writing type').selectOption('review');
    await expect(writing.getByText('Extra task · Review')).toBeVisible();
    const prompt = 'Write a review of a café for a local website. Describe the food and service, and say who would enjoy visiting it. Write 120–150 words.';
    await expect(writing.getByText(prompt, { exact: true })).toBeVisible();
    await expect(writing.getByText('Introduce the café and your visit.', { exact: false }).first()).toBeVisible();
    await expect.poll(() => plan.innerText()).not.toBe(oldPlan);
    await expect(writing.getByText('A model answer for the café task.')).toHaveCount(0);
    let sent;
    await page.route('**/api/writing/correct', async (route) => {
      sent = route.request().postDataJSON();
      await route.fulfill({ json: {
        saved: true, submissionId: '11111111-2222-4333-8444-555555555551',
        corrected: 'The café is friendly.', correctedAvailable: true,
        feedback: 'A clear review.', corrections: [], notes: [], b2Text: '',
        modelAnswer: sent.labTaskId === 'w01-04-article-01'
          ? 'A different model answer for the article task.' : 'A model answer for the café task.', wordCount: 22,
        areas: Object.fromEntries(['content', 'communicative_achievement', 'organisation', 'language'].map((name) => [name, { score: 3, strength: 'Clear.', improvement: '' }])),
      } });
    });
    await writing.locator('textarea').first().fill('I went to the café with my friend. The food was fresh and the staff were friendly. I would recommend it to everyone.');
    await writing.getByRole('button', { name: 'Check and save Draft 1' }).click();
    await expect.poll(() => sent?.prompt).toContain(prompt);
    expect(sent.weekNumber).toBe(1);
    expect(sent.source).toBe('labs');
    expect(sent.labTaskId).toBe('w01-04-review-01');
    await expect(writing.getByText('A model answer for the café task.')).toBeVisible();
    await writing.getByLabel('Choose a writing type').selectOption('article');
    await expect(writing.getByText('Extra task · Article')).toBeVisible();
    await expect(writing.getByText(prompt, { exact: true })).toHaveCount(0);
    await expect(writing.getByText('A model answer for the café task.')).toHaveCount(0);
    await expect(writing.getByText('A different model answer for the article task.')).toHaveCount(0);
    await writing.locator('textarea').first().fill('Reading each evening is a useful habit. It helps me relax after work, and it gives me new ideas to discuss with my friends.');
    await writing.getByRole('button', { name: 'Check and save Draft 1' }).click();
    await expect.poll(() => sent?.labTaskId).toBe('w01-04-article-01');
    expect(sent.weekNumber).toBe(1);
    await expect(writing.getByText('A different model answer for the article task.')).toBeVisible();
    // Another task stays in the chosen type, and the week's own task is one choice away.
    await writing.getByRole('button', { name: 'Another task' }).click();
    await expect(writing.getByText('Extra task · Article')).toBeVisible();
    await expect(writing.getByLabel('Choose a writing type')).toHaveValue('article');
    await writing.getByLabel('Choose a writing type').selectOption({ label: 'Week 1 task' });
    await expect(writing.getByText('Task from Week 1')).toBeVisible();
    await expect(writing.getByText(details.weeks[0].writing.prompt, { exact: true })).toBeVisible();
  } finally {
    await releaseTestUser(admin, user.id);
  }
});
