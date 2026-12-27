import { test, expect } from './helpers/isolated-test.mjs';
import { createClient } from '@supabase/supabase-js';
import { wordClipUrl } from '../../lib/curriculum/word-clips.mjs';
import { acquireTestUser, releaseTestUser } from '../../scripts/lib/e2e-user-pool.mjs';

/**
 * The Listen button on a word card in Review. It also runs in the iPhone engine,
 * where sound starts only inside the tap. Audio is fake, so the test needs no
 * MP3 support and downloads nothing, from the live site or anywhere else.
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

test.describe('Listen in Review', () => {
  test.skip(!url || !key, 'Needs the service key of the isolated E2E project');

  // "turning point" left the course, so it can never have a clip.
  for (const [term, hasClip] of [['get used to', true], ['turning point', false]]) {
    test(`"${term}" ${hasClip ? 'plays its clip on a tap, and not before' : 'has no Listen button'}`, async ({ page }, info) => {
      test.setTimeout(150_000);
      const admin = createClient(url, key, { auth: { persistSession: false } });
      const user = await acquireTestUser(admin, `review-audio-${info.project.name}-${term.replace(/\s+/g, '-')}`);
      try {
        await page.addInitScript(() => {
          window.played = [];
          window.Audio = class {
            constructor(src) { this.src = src; this.currentTime = 0; }
            pause() {}
            async play() { window.played.push({ src: this.src, tap: navigator.userActivation?.isActive ?? true }); }
          };
        });
        const items = await admin.from('vocab_items').select('id, vocab_decks!inner(slug)').eq('term', term);
        if (items.error) throw items.error;
        const item = items.data.find((row) => row.vocab_decks.slug === 'weeks-01-04') ?? items.data[0];
        await signIn(page, user);
        const seeded = await admin.from('vocab_cards').insert({
          user_id: user.id,
          vocab_item_id: item.id,
          due_at: new Date(Date.now() - 3 * 86_400_000).toISOString(),
          reps: 2,
          interval_days: 3,
          stability: 3,
          difficulty: 5,
          fsrs_state: 2,
          last_review_at: new Date(Date.now() - 6 * 86_400_000).toISOString(),
        });
        if (seeded.error) throw seeded.error;

        await page.goto('/review');
        await expect(page.getByText(term, { exact: true }).first()).toBeVisible({ timeout: 30_000 });
        const listen = page.getByRole('button', { name: /^Listen/ });
        if (!hasClip) {
          await expect(listen).toHaveCount(0);
          return;
        }
        await expect(listen).toBeVisible();
        expect(await page.evaluate(() => window.played)).toEqual([]);
        const box = await listen.boundingBox();
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
        await listen.click();
        const played = await page.evaluate(() => window.played);
        expect(played).toHaveLength(1);
        expect(played[0].src).toBe(wordClipUrl(1, { target: term, audioUrl: '/audio/module-1/get-used-to.mp3' }));
        expect(played[0].tap).toBe(true);
      } finally {
        await releaseTestUser(admin, user.id);
      }
    });
  }
});
