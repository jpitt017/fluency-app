import { createClient } from '@supabase/supabase-js';
import { expect, test } from './helpers/isolated-test.mjs';
import { createTestUser, deleteTestUser } from '../../scripts/lib/test-user.mjs';
import { signInExistingLearner } from './helpers/reading-gate.mjs';

const url = process.env.E2E_SUPABASE_URL;
const key = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY;

test('draft week pages, Review and Labs are hidden from learners but available to staff', async ({ page }) => {
  test.skip(!url || !key, 'This access test needs a confirmed learner in the isolated E2E project');
  test.setTimeout(120_000);
  const admin = createClient(url, key, { auth: { persistSession: false } });
  const user = await createTestUser(admin, 'week-readiness');
  try {
    const role = await admin.from('profiles').update({ role: 'learner' }).eq('id', user.id).select('id').single();
    if (role.error) throw role.error;
    await signInExistingLearner(page, user);

    for (const path of ['/week/5', '/labs?week=5', '/review?week=5']) {
      const response = await page.goto(path);
      expect(response?.status(), `learner must not access ${path}`).toBe(404);
    }
    const unverifiedWeek = await page.goto('/week/4');
    expect(unverifiedWeek?.status()).toBe(404);

    const teacherRole = await admin.from('profiles').update({ role: 'teacher' }).eq('id', user.id).select('id').single();
    if (teacherRole.error) throw teacherRole.error;
    for (const path of ['/week/5', '/labs?week=5', '/review?week=5']) {
      const response = await page.goto(path);
      expect(response?.status(), `teacher should be able to inspect ${path}`).toBe(200);
    }

    const promoted = await admin.from('profiles').update({ role: 'admin' }).eq('id', user.id).select('id').single();
    if (promoted.error) throw promoted.error;
    for (const path of ['/week/5', '/labs?week=5', '/review?week=5']) {
      const response = await page.goto(path);
      expect(response?.status(), `admin should be able to inspect ${path}`).toBe(200);
    }
  } finally {
    await deleteTestUser(admin, user.id);
  }
});
