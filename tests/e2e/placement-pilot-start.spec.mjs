import { createClient } from '@supabase/supabase-js';
import { expect, test } from './helpers/isolated-test.mjs';
import { assertE2ESupabaseApiTarget, E2E_LOCAL_PROJECT_REF } from '../../scripts/assert-e2e-supabase-target.mjs';
import { acquireTestUser, releaseTestUser } from '../../scripts/lib/e2e-user-pool.mjs';
import { signInExistingLearner } from './helpers/reading-gate.mjs';

const url = process.env.E2E_SUPABASE_URL;
const key = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY;

test('a legacy Stage 2 placement stays on Week 1 until the recommendation is ready', async ({ page }) => {
  test.skip(!url || !key, 'This guard requires the isolated local E2E Supabase stack');
  const target = assertE2ESupabaseApiTarget();
  test.skip(target.projectRef !== E2E_LOCAL_PROJECT_REF, 'This write test is local-stack-only');
  test.setTimeout(120_000);

  const admin = createClient(url, key, { auth: { persistSession: false } });
  const user = await acquireTestUser(admin, 'placement-pilot-start');
  try {
    const seeded = await admin.from('profiles').update({
      role: 'learner',
      onboarding_completed: true,
      placement_result: { score: 22, total: 24, writing_score: null, band: 'Stage 2' },
      current_week: 17,
    }).eq('id', user.id).select('id').single();
    if (seeded.error) throw seeded.error;

    await signInExistingLearner(page, user);
    await page.goto('/dashboard');
    await expect(page.getByText(/^Week 1:/)).toBeVisible();
    await expect(page.getByRole('link', { name: /^(Start this week|Continue Week \d+ · \d of 6 done)$/ })).toHaveAttribute('href', '/week/1');

    await expect.poll(async () => {
      const { data, error } = await admin.from('profiles').select('current_week').eq('id', user.id).single();
      if (error) throw error;
      return data.current_week;
    }).toBe(1);
  } finally {
    await releaseTestUser(admin, user.id);
  }
});
