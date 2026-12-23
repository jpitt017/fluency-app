import { test, expect } from './helpers/isolated-test.mjs';
import { createClient } from '@supabase/supabase-js';
import { acquireTestUser, releaseTestUser } from '../../scripts/lib/e2e-user-pool.mjs';

/**
 * Task 49a: migration 0109 was cancelled, so learners keep the Review cards of
 * words that left Weeks 1-4 (on live: module-1 "turning point" and module-3
 * "get around"). Such a card must still open in Review and save its grade.
 *
 * The card is seeded on the vocab item with the same term; the Review page
 * reads it through get_due_cards() whatever its deck, and the curriculum no
 * longer teaches the word, so the card falls back to its own stored meaning.
 */
const url = process.env.E2E_SUPABASE_URL;
const key = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY;

async function signIn(page, user) {
  await page.goto('/login');
  await page.getByLabel(/Email/i).fill(user.email);
  await page.getByLabel('Password', { exact: true }).fill(user.password);
  await page.getByRole('button', { name: /Sign in/i }).click();
  await page.waitForURL(/\/dashboard|\/labs/, { timeout: 60_000 });
}

test.describe('an old card for a replaced word', () => {
  test.skip(!url || !key, 'Needs the service key of the isolated E2E project');

  for (const term of ['turning point', 'get around']) {
    test(`"${term}" still opens in Review and saves its grade`, async ({ page }) => {
      test.setTimeout(150_000);
      const admin = createClient(url, key, { auth: { persistSession: false } });
      const user = await acquireTestUser(admin, `review-old-${term.replace(/\s+/g, '-')}`);
      try {
        const item = await admin.from('vocab_items').select('id, definition').eq('term', term).limit(1).single();
        if (item.error) throw item.error;
        await signIn(page, user);
        // Due well before any card that signing in may have created, so it is first.
        const seeded = await admin.from('vocab_cards').insert({
          user_id: user.id,
          vocab_item_id: item.data.id,
          due_at: new Date(Date.now() - 3 * 86_400_000).toISOString(),
          reps: 2,
          interval_days: 3,
          stability: 3,
          difficulty: 5,
          fsrs_state: 2,
          last_review_at: new Date(Date.now() - 6 * 86_400_000).toISOString(),
        }).select('id, reps, due_at').single();
        if (seeded.error) throw seeded.error;

        await page.goto('/review');
        await expect(page.getByText(term, { exact: true }).first()).toBeVisible({ timeout: 30_000 });
        await page.getByRole('button', { name: 'Show the meaning', exact: true }).click();
        await expect(page.getByText(item.data.definition, { exact: true })).toBeVisible();

        const [response] = await Promise.all([
          page.waitForResponse((res) => new URL(res.url()).pathname === '/api/srs/review' && res.request().method() === 'POST'),
          page.getByRole('button', { name: /^Good\b/ }).click(),
        ]);
        expect(response.ok(), await response.text()).toBe(true);

        const after = await admin.from('vocab_cards').select('reps, due_at').eq('id', seeded.data.id).single();
        if (after.error) throw after.error;
        expect(after.data.reps).toBeGreaterThan(seeded.data.reps);
        expect(new Date(after.data.due_at).getTime()).toBeGreaterThan(Date.now());
      } finally {
        await releaseTestUser(admin, user.id);
      }
    });
  }
});
