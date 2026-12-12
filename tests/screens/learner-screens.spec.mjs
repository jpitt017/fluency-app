import { test, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { acquireTestUser, releaseTestUser } from '../../scripts/lib/e2e-user-pool.mjs';

/**
 * Capture every learner page at 375 px wide (a phone) into one folder, plus an
 * index.html gallery, so the set can be reviewed from a phone.
 *
 * CI runs this after the E2E suite, against the same local Supabase stack, and
 * uploads `test-results/learner-screens` as an artifact. Nothing here asserts
 * layout; it only needs the pages to render.
 */

const OUT = resolve('test-results/learner-screens');

const url = process.env.E2E_SUPABASE_URL;
const key = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY;

const pages = [
  { name: '01-login', path: '/login', signedOut: true },
  { name: '02-placement', path: '/onboarding/placement', signedOut: true },
  { name: '03-dashboard', path: '/dashboard' },
  { name: '04-week-overview', path: '/week/1#week-overview' },
  { name: '05-grammar', path: '/week/1#grammar-practice' },
  { name: '06-vocabulary', path: '/week/1#vocabulary-practice' },
  { name: '07-reading', path: '/week/1#reading-practice' },
  { name: '08-listening', path: '/week/1#listening-practice' },
  { name: '09-speaking', path: '/week/1#speaking-practice' },
  { name: '10-writing', path: '/week/1#writing-practice' },
  { name: '11-course-week', path: '/curriculum/weeks/1' },
  { name: '12-review', path: '/review' },
  { name: '13-my-work', path: '/portfolio' },
  { name: '14-account-privacy', path: '/privacy' },
];

test('capture every learner page at 375 px', async ({ page }) => {
  test.skip(!url || !key, 'Screenshots need the isolated E2E Supabase stack');
  const admin = createClient(url, key, { auth: { persistSession: false } });
  const user = await acquireTestUser(admin, 'learner-screens');
  mkdirSync(OUT, { recursive: true });

  const captured = [];
  try {
    for (const entry of pages.filter((item) => item.signedOut)) {
      await page.goto(entry.path);
      await page.waitForLoadState('networkidle').catch(() => {});
      const file = `${entry.name}.png`;
      await page.screenshot({ path: resolve(OUT, file), fullPage: true });
      captured.push({ ...entry, file });
    }

    await page.goto('/login');
    await page.getByLabel(/Email/i).fill(user.email);
    await page.getByLabel('Password', { exact: true }).fill(user.password);
    await page.getByRole('button', { name: /Sign in/i }).click();
    await page.waitForURL(/\/dashboard|\/labs/, { timeout: 60_000 });

    for (const entry of pages.filter((item) => !item.signedOut)) {
      await page.goto(entry.path);
      await page.waitForLoadState('networkidle').catch(() => {});
      const file = `${entry.name}.png`;
      await page.screenshot({ path: resolve(OUT, file), fullPage: true });
      captured.push({ ...entry, file });
    }
    // Matching bottom-of-page captures make the footer/launcher change easy to
    // inspect at phone and desktop widths, using the same isolated account.
    for (const [width, height, name] of [[375, 667, 'footer-375'], [1280, 800, 'footer-desktop']]) {
      await page.setViewportSize({ width, height });
      await page.goto('/labs?week=1');
      await page.locator('footer').scrollIntoViewIfNeeded();
      await page.screenshot({ path: resolve(OUT, `${name}.png`) });
      captured.push({ name, path: '/labs?week=1 (footer)', file: `${name}.png` });
    }
  } finally {
    writeFileSync(resolve(OUT, 'index.html'), gallery(captured), 'utf8');
    // Return the pooled account empty for the next borrower.
    await releaseTestUser(admin, user.id).catch(() => {});
  }

  expect(captured.length, 'every learner page and both footer views were captured').toBe(pages.length + 2);
});

function gallery(items) {
  const cards = items.map((item) => `<figure><figcaption>${item.name} — <code>${item.path}</code></figcaption><img src="${item.file}" alt="${item.name}" loading="lazy"></figure>`).join('\n');
  return `<!doctype html>
<html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Fluency Studio — learner pages at 375 px</title>
<style>
  body { font-family: system-ui, sans-serif; margin: 0; padding: 16px; background: #fafaf9; color: #1c1917; }
  h1 { font-size: 1.25rem; }
  figure { margin: 0 0 24px; background: #fff; border: 1px solid #e7e5e4; border-radius: 12px; padding: 12px; }
  figcaption { font-size: .9rem; margin-bottom: 8px; }
  img { width: 100%; height: auto; border-radius: 8px; }
</style></head>
<body><h1>Learner pages at 375 px wide</h1>${cards}</body></html>`;
}
