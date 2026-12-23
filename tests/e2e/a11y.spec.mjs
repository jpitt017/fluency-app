import { test, expect } from './helpers/isolated-test.mjs';
import AxeBuilder from '@axe-core/playwright';
import { createClient } from '@supabase/supabase-js';
import { acquireTestUser, releaseTestUser } from '../../scripts/lib/e2e-user-pool.mjs';
import { signInExistingLearner } from './helpers/reading-gate.mjs';

/**
 * Task 37 · G1: an automated accessibility check on the four learner screens
 * the review named — dashboard, week page, Review and the writing page.
 *
 * Scope is exactly what the task asks for: no unnamed controls and no colour
 * contrast failures (WCAG 2 AA). Every other axe rule stays out of scope so
 * this check cannot be "fixed" by weakening an unrelated assertion.
 */

const url = process.env.E2E_SUPABASE_URL;
const key = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY;

const NAMED_CONTROL_RULES = [
  'button-name',
  'link-name',
  'aria-command-name',
  'aria-toggle-field-name',
  'aria-input-field-name',
  // axe has no input-button-alt rule; image inputs are the alt-text rule.
  'input-image-alt',
  'select-name',
];

const RULES = [...NAMED_CONTROL_RULES, 'color-contrast'];

async function audit(page, label) {
  const results = await new AxeBuilder({ page }).withRules(RULES).analyze();
  const failures = results.violations.map((violation) => ({
    id: violation.id,
    total: violation.nodes.length,
    targets: violation.nodes.slice(0, 5).map((node) => node.target.join(' ')),
  }));
  expect(failures, `${label}: unnamed controls or colour-contrast failures`).toEqual([]);
}

const PAGES = [
  { path: '/dashboard', label: 'dashboard' },
  { path: '/week/1', label: 'week page' },
  { path: '/week/1/grammar', label: 'grammar task page' },
  { path: '/week/1/vocabulary', label: 'vocabulary task page' },
  { path: '/week/1/reading', label: 'reading task page' },
  { path: '/week/1/listening', label: 'listening task page' },
  { path: '/week/1/speaking', label: 'speaking task page' },
  { path: '/week/1/writing', label: 'writing task page' },
  { path: '/labs', label: 'practice page' },
  { path: '/labs/speaking', label: 'practice speaking page' },
  { path: '/labs/pronunciation', label: 'pronunciation page' },
  { path: '/labs/verb-forms', label: 'verb forms page' },
  { path: '/labs/discuss', label: 'discuss and decide page' },
  { path: '/review', label: 'review' },
  { path: '/labs/writing?week=1', label: 'writing page' },
];

test('dashboard, week, Review and writing have named controls and AA contrast', async ({ page }) => {
  test.skip(!url || !key, 'the isolated E2E project is required');
  test.setTimeout(300_000);

  const admin = createClient(url, key, { auth: { persistSession: false } });
  const user = await acquireTestUser(admin, 'a11y');
  try {
    await signInExistingLearner(page, user);

    for (const target of PAGES) {
      await page.goto(target.path);
      await expect(page.locator('main').first()).toBeVisible();
      if (target.path.includes('#writing')) {
        await expect(page.locator('#writing').first()).toBeVisible();
      }
      await audit(page, target.label);
    }
  } finally {
    await releaseTestUser(admin, user.id);
  }
});
