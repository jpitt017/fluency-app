import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { test, expect as baseExpect } from './helpers/isolated-test.mjs';
import { assertE2ESupabaseApiTarget } from '../../scripts/assert-e2e-supabase-target.mjs';
import { acquireTestUser, releaseTestUser } from '../../scripts/lib/e2e-user-pool.mjs';
import { canUseReadingGateFixture, signInExistingLearnerForE2E } from './helpers/reading-gate.mjs';

/**
 * Review marks a typed answer wrong only when the word rules prove the mistake.
 * The route, the database and the page are real. This server has no AI key, so
 * an answer that needs the AI ends as "We couldn't check your answer".
 */
const expect = baseExpect.configure({ timeout: 20_000 });
test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });

async function shot(page, name) {
  if (!process.env.REVIEW_SHOTS) return;
  mkdirSync(process.env.REVIEW_SHOTS, { recursive: true });
  await page.screenshot({ path: join(process.env.REVIEW_SHOTS, `${name}.png`), fullPage: true });
}

async function withCard(page, name, { prompt, corrected, explanation }, body) {
  test.skip(!process.env.E2E_SUPABASE_SERVICE_ROLE_KEY || !canUseReadingGateFixture, 'Isolated E2E Supabase admin credentials are unavailable.');
  test.setTimeout(150_000);
  const target = assertE2ESupabaseApiTarget();
  const admin = createClient(target.projectUrl, target.serviceRoleKey, { auth: { persistSession: false } });
  const learner = await acquireTestUser(admin, name);
  try {
    await signInExistingLearnerForE2E(page, learner);
    const seeded = await admin.from('error_review_cards').insert({
      user_id: learner.id, category: 'tense', prompt_sentence: prompt, corrected_sentence: corrected, explanation,
      due_at: new Date(Date.now() - 300_000).toISOString(), reps: 1, lapses: 0, interval_days: 0, stability: 1, difficulty: 5, fsrs_state: 2,
    });
    if (seeded.error) throw seeded.error;
    await page.goto('/review');
    await body();
  } finally { await releaseTestUser(admin, learner.id); }
}

async function check(page, answer) {
  await page.getByLabel('Your corrected sentence').fill(answer);
  const [response] = await Promise.all([
    page.waitForResponse((res) => new URL(res.url()).pathname === '/api/review/check-rewrite'),
    page.getByRole('button', { name: /Check my answer/i }).click(),
  ]);
  return response.json();
}

const SEEN = { prompt: 'Yesterday I have seen Ana.', corrected: 'Yesterday I saw Ana.', explanation: 'Yesterday is a finished time, so use the past simple.' };

test('the same sentence with its time phrase moved is correct, with no AI', async ({ page }) => {
  await withCard(page, 'fair-words-moved', SEEN, async () => {
    await check(page, 'I saw Ana yesterday.');
    await expect(page.getByText('Correct.', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Good/ })).toBeVisible();
    // The learner typed a whole sentence, so no other one is shown as the full one.
    await expect(page.getByText(/Full sentence:/)).toHaveCount(0);
    await shot(page, '1-time-phrase-moved');
  });
});

test('a typed part of the sentence is correct and shows the full sentence', async ({ page }) => {
  await withCard(page, 'fair-words-bare', SEEN, async () => {
    await check(page, 'saw');
    await expect(page.getByText('Full sentence: Yesterday I saw Ana.', { exact: true })).toBeVisible();
    await shot(page, '6-typed-only-a-part');
  });
});

test('another correct wording is never called wrong when the AI is down', async ({ page }) => {
  const card = { prompt: 'He is more tall than me.', corrected: 'He is taller than me.', explanation: 'Add -er to a short adjective: tall → taller.' };
  await withCard(page, 'fair-words-other', card, async () => {
    const body = await check(page, 'He is taller than I am.');
    expect(body.unchecked).toBe(true);
    expect('fixed' in body).toBe(false);
    await expect(page.getByTestId('review-unchecked')).toContainText('We couldn’t check your answer.');
    await expect(page.getByText(/Not quite|Not this time|You fixed/)).toHaveCount(0);
    await expect(page.getByText('About this answer: Add -er to a short adjective: tall → taller.', { exact: true })).toBeVisible();
    await shot(page, '2-ai-down-not-wrong');
  });
});

test('the original mistake is refused with no AI, and the answer stays hidden until the second try', async ({ page }) => {
  await withCard(page, 'fair-words-wrong', SEEN, async () => {
    const first = await check(page, 'I have seen Ana yesterday.');
    expect([first.fixed, first.retry, first.correctedSentence]).toEqual([false, true, null]);
    expect(JSON.stringify(first)).not.toContain('I saw Ana');
    await expect(page.getByText('Not quite. Try again.')).toBeVisible();
    await shot(page, '3-mistake-still-there-first-try');

    await check(page, 'I have seen Ana, yesterday.');
    await expect(page.getByText(/Not this time/i)).toBeVisible();
    await expect(page.getByText('Your answer → Better')).toBeVisible();
    // The explanation is on the card once; the other line names the mistake.
    await expect(page.getByText("Not yet. 'have seen' is still wrong here.", { exact: true })).toBeVisible();
    await expect(page.getByText(/Yesterday is a finished time/)).toHaveCount(1);
    // A minimal edit: "yesterday" stays where the learner put it.
    await expect(page.getByText('Better: I saw Ana yesterday.', { exact: true })).toBeVisible();
    await expect(page.locator('del')).toHaveText(['have seen']);
    await shot(page, '4-mistake-still-there-second-try');
  });
});

test('"You fixed part of it" shows when one mistake is fixed and one is left', async ({ page }) => {
  const card = { prompt: 'I must to finish my homeworks today.', corrected: 'I must finish my homework today.', explanation: 'Use must + base verb, and homework with no -s.' };
  await withCard(page, 'fair-words-part', card, async () => {
    await check(page, 'I must to finish my homework today.');
    await check(page, 'I must to finish my homework today!');
    await expect(page.getByText("You fixed part of it, but 'must to finish' is still wrong here.")).toBeVisible();
    await shot(page, '5-fixed-part-of-it');
  });
});
