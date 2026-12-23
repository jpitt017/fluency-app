import { test, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { acquireTestUser, releaseTestUser } from '../../scripts/lib/e2e-user-pool.mjs';

/**
 * Capture every learner page at 375 px (a phone) and at 1280 px (a desktop)
 * into one folder per width, plus an index.html gallery per width, so the set
 * can be reviewed side by side. E2 of task 37 asks for before/after captures
 * at both widths: CI runs this after the E2E suite (the "after" set) and
 * again against a server built from the PR base (the "before" set), each
 * uploaded as its own artifact. `SCREENS_OUT` chooses the output folder so
 * the two runs never overwrite each other.
 *
 * Nothing here asserts layout; it only needs the pages to render.
 */

const OUT = resolve(process.env.SCREENS_OUT || 'test-results/learner-screens');
const VIEWPORTS = [
  { width: 375, height: 667, tag: '375' },
  { width: 1280, height: 800, tag: 'desktop' },
];

const url = process.env.E2E_SUPABASE_URL;
const key = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY;

const pages = [
  { name: '01-login', path: '/login', signedOut: true },
  { name: '02-placement', path: '/onboarding/placement', signedOut: true },
  { name: '03-dashboard', path: '/dashboard' },
  { name: '04-week-overview', path: '/week/1#week-overview' },
  { name: '05-grammar', path: '/week/1/grammar' },
  { name: '06-vocabulary', path: '/week/1/vocabulary' },
  { name: '07-reading', path: '/week/1/reading' },
  { name: '08-listening', path: '/week/1/listening' },
  { name: '09-speaking', path: '/week/1/speaking' },
  { name: '10-writing', path: '/week/1/writing' },
  { name: '11-course-week', path: '/curriculum/weeks/1' },
  { name: '12-review', path: '/review' },
  { name: '13-my-work', path: '/portfolio' },
  { name: '14-account-privacy', path: '/privacy' },
  { name: '15-practice', path: '/labs' },
  { name: '16-practice-writing', path: '/labs/writing' },
  { name: '17-practice-speaking', path: '/labs/speaking' },
  { name: '18-practice-pronunciation', path: '/labs/pronunciation' },
  { name: '19-practice-verb-forms', path: '/labs/verb-forms' },
  { name: '20-practice-discuss', path: '/labs/discuss' },
];

test('capture every learner page at 375 px and desktop width', async ({ page }) => {
  test.skip(!url || !key, 'Screenshots need the isolated E2E Supabase stack');
  const admin = createClient(url, key, { auth: { persistSession: false } });
  const user = await acquireTestUser(admin, 'learner-screens');
  const byWidth = Object.fromEntries(VIEWPORTS.map((view) => [view.tag, []]));

  try {
    // Signed-out pages first, at both widths, before the session exists:
    // /login redirects once there is one.
    for (const view of VIEWPORTS) {
      await page.setViewportSize({ width: view.width, height: view.height });
      mkdirSync(resolve(OUT, view.tag), { recursive: true });
      for (const entry of pages.filter((item) => item.signedOut)) {
        await page.goto(entry.path);
        await page.waitForLoadState('networkidle').catch(() => {});
        const file = `${entry.name}.png`;
        await page.screenshot({ path: resolve(OUT, view.tag, file), fullPage: true });
        byWidth[view.tag].push({ ...entry, file });
      }
    }

    await page.setViewportSize({ width: VIEWPORTS[0].width, height: VIEWPORTS[0].height });
    await page.goto('/login');
    await page.getByLabel(/Email/i).fill(user.email);
    await page.getByLabel('Password', { exact: true }).fill(user.password);
    await page.getByRole('button', { name: /Sign in/i }).click();
    await page.waitForURL(/\/dashboard|\/labs/, { timeout: 60_000 });

    for (const view of VIEWPORTS) {
      await page.setViewportSize({ width: view.width, height: view.height });
      for (const entry of pages.filter((item) => !item.signedOut)) {
        await page.goto(entry.path);
        await page.waitForLoadState('networkidle').catch(() => {});
        const file = `${entry.name}.png`;
        await page.screenshot({ path: resolve(OUT, view.tag, file), fullPage: true });
        byWidth[view.tag].push({ ...entry, file });
      }
      // Matching bottom-of-page captures make the footer/launcher easy to
      // inspect at both widths, using the same isolated account.
      await page.goto('/labs?week=1');
      await page.locator('footer').scrollIntoViewIfNeeded();
      const footerFile = `footer-${view.tag}.png`;
      await page.screenshot({ path: resolve(OUT, view.tag, footerFile) });
      byWidth[view.tag].push({ name: `footer-${view.tag}`, path: '/labs?week=1 (footer)', file: footerFile });
    }

    for (const view of VIEWPORTS) {
      writeFileSync(resolve(OUT, view.tag, 'index.html'), gallery(byWidth[view.tag], view), 'utf8');
    }
    writeFileSync(resolve(OUT, 'index.html'), rootGallery(), 'utf8');
  } finally {
    // Return the pooled account empty for the next borrower.
    await releaseTestUser(admin, user.id).catch(() => {});
  }

  const perWidth = pages.length + 1; // every page plus the footer view
  expect(
    Object.values(byWidth).every((list) => list.length === perWidth),
    'every learner page and the footer view were captured at each width',
  ).toBe(true);
});

function gallery(items, view) {
  const cards = items.map((item) => `<figure><figcaption>${item.name} — <code>${item.path}</code></figcaption><img src="${item.file}" alt="${item.name}" loading="lazy"></figure>`).join('\n');
  return `<!doctype html>
<html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Fluency Studio — learner pages at ${view.width} px</title>
<style>
  body { font-family: system-ui, sans-serif; margin: 0; padding: 16px; background: #fafaf9; color: #1c1917; }
  h1 { font-size: 1.25rem; }
  figure { margin: 0 0 24px; background: #fff; border: 1px solid #e7e5e4; border-radius: 12px; padding: 12px; }
  figcaption { font-size: .9rem; margin-bottom: 8px; }
  img { width: 100%; height: auto; border-radius: 8px; }
</style></head>
<body><h1>Learner pages at ${view.width} px wide</h1>${cards}</body></html>`;
}

function rootGallery() {
  const links = VIEWPORTS.map((view) => `<li><a href="${view.tag}/index.html">${view.width} px — every learner page</a></li>`).join('\n');
  return `<!doctype html>
<html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Fluency Studio — learner page captures</title>
<style>body { font-family: system-ui, sans-serif; margin: 0; padding: 16px; background: #fafaf9; color: #1c1917; }</style>
</head><body><h1>Learner page captures</h1><ul>${links}</ul></body></html>`;
}
