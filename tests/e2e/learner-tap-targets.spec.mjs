import { test, expect } from './helpers/isolated-test.mjs';
import { createClient } from '@supabase/supabase-js';
import { acquireTestUser, releaseTestUser } from '../../scripts/lib/e2e-user-pool.mjs';

/**
 * The main actions — Check, Save, Next, Finish, Start — must be at least
 * 44 × 44 px on a phone, on every learner page. The same shared class is
 * asserted statically in tests/unit/learner-tap-targets.test.mjs; this spec
 * measures what the browser actually lays out at 375 px.
 */

const url = process.env.E2E_SUPABASE_URL;
const key = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY;

// Short, exact labels only: a small icon or an inline word can stay smaller,
// a main action cannot.
const MAIN_ACTION = /^(?:Check|Check my answer|Check four words|Finish|Finish grammar|Finish vocabulary|Next|Back|All steps|Next: .+|Save|Saved ✓|Start|Start recording|Record try \d+|Start speaking task|Start writing task|Keep and check this recording|Sign in|Show the text|Improve it|Try again)$/;

async function tapTargetViolations(page) {
  return page.evaluate((patternSource) => {
    const pattern = new RegExp(patternSource);
    const violations = [];
    for (const element of document.querySelectorAll('button, a[role="button"], a')) {
      const label = (element.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (!pattern.test(label)) continue;
      const style = window.getComputedStyle(element);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const box = element.getBoundingClientRect();
      if (box.width === 0 && box.height === 0) continue;
      if (box.height < 44 || box.width < 44) {
        violations.push(`${label || element.tagName}: ${Math.round(box.width)}×${Math.round(box.height)}`);
      }
    }
    return violations;
  }, MAIN_ACTION.source);
}

test('main actions are at least 44 × 44 px at 375 px wide', async ({ page }) => {
  test.skip(!url || !key, 'Live test needs the isolated E2E service key');
  test.setTimeout(180_000);
  const admin = createClient(url, key, { auth: { persistSession: false } });
  const user = await acquireTestUser(admin, 'tap-targets');
  try {
    await page.setViewportSize({ width: 375, height: 667 });

    // Signed out: sign-in and the placement start are the first two actions.
    await page.goto('/login');
    expect(await tapTargetViolations(page), 'login').toEqual([]);
    await page.goto('/onboarding/placement');
    expect(await tapTargetViolations(page), 'placement').toEqual([]);

    await page.goto('/login');
    await page.getByLabel(/Email/i).fill(user.email);
    await page.getByLabel('Password', { exact: true }).fill(user.password);
    await page.getByRole('button', { name: /Sign in/i }).click();
    await page.waitForURL(/\/dashboard|\/labs/, { timeout: 60_000 });

    for (const [name, path] of [
      ['dashboard', '/dashboard'],
      ['week overview', '/week/1#week-overview'],
      ['review', '/review'],
      ['my work', '/portfolio'],
      ['account and privacy', '/privacy'],
      ['practice', '/labs'],
      ['practice: speaking', '/labs/speaking'],
      ['practice: writing', '/labs/writing'],
      ['practice: discuss', '/labs/discuss'],
      ['practice: verb forms', '/labs/verb-forms'],
      ['practice: pronunciation', '/labs/pronunciation'],
    ]) {
      await page.goto(path);
      await page.waitForLoadState('networkidle').catch(() => {});
      expect(await tapTargetViolations(page), name).toEqual([]);
    }

    for (const task of ['grammar-practice', 'vocabulary-practice', 'reading-practice', 'listening-practice', 'speaking-practice', 'writing-practice']) {
      await page.goto(`/week/1#${task}`);
      await page.waitForLoadState('networkidle').catch(() => {});
      expect(await tapTargetViolations(page), task).toEqual([]);
    }
  } finally {
    await releaseTestUser(admin, user.id).catch(() => {});
  }
});
