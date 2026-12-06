import { test, expect } from './helpers/isolated-test.mjs';
import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';
import { acquireTestUser, releaseTestUser } from '../../scripts/lib/e2e-user-pool.mjs';

const details = JSON.parse(readFileSync(new URL('../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json', import.meta.url)));
const vocabularyBank = JSON.parse(readFileSync(new URL('../../supabase-b1-b2/content/curriculum/vocabulary-exercises-weeks-01-04-v2.json', import.meta.url)));
const weekOneVocabulary = vocabularyBank.weeks.find((entry) => entry.week === 1);
const grammarItems = details.weeks[0].grammar.practice.items;
const vocabularyItems = [
  ...weekOneVocabulary.match.items,
  ...weekOneVocabulary.text.items,
  ...weekOneVocabulary.chooseVerb,
  ...weekOneVocabulary.wordForms,
  ...weekOneVocabulary.typeTheWord.items,
];

const url = process.env.E2E_SUPABASE_URL;
const key = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY;

test('the dashboard reload reflects completion records for all six weekly tasks', async ({ page }) => {
  test.skip(!url || !key, 'Live test needs the isolated E2E service key');
  test.setTimeout(180_000);
  const admin = createClient(url, key, { auth: { persistSession: false } });
  const user = await acquireTestUser(admin, 'dashboard-week-progress');
  try {
    // Seed the exact server-side records each completed task leaves behind;
    // the page must derive its display from those rows after a fresh request.
    const writes = await Promise.all([
      admin.from('week_grammar_attempts').insert(grammarItems.map((item) => ({
        user_id: user.id, week_number: 1, item_id: item.id, answer: 'saved', correct: true,
      }))),
      admin.from('week_vocabulary_attempts').insert(vocabularyItems.map((item) => ({
        user_id: user.id, week_number: 1, item_id: item.id, answer: 'saved', correct: true,
      }))),
      admin.from('week_input_submissions').insert([
        { user_id: user.id, week_number: 1, skill: 'reading' },
        { user_id: user.id, week_number: 1, skill: 'listening' },
      ]),
      admin.from('week_input_answers').insert(['reading', 'listening'].flatMap((skill) =>
        details[skill].weeks[0].questions.map((question) => ({
          user_id: user.id, week_number: 1, skill, item_id: question.id, answer: 'saved', correct: true,
        })),
      )),
      admin.from('week_speaking_attempts').insert({
        id: crypto.randomUUID(), user_id: user.id, week_number: 1, first_recording_path: `${user.id}/week-1/first.webm`,
      }),
      // A finished weekly writing now leaves both a submitted version (the work
      // itself) and the completion marker the app has always written. The page
      // must count it because the submission exists, not because of the marker.
      admin.from('writing_submissions').insert({
        user_id: user.id, week_number: 1, source: 'week', body: 'A saved Week 1 answer.',
        word_count: 5, status: 'evaluated', feedback: { summary: 'Saved.', areas: {} },
      }),
      admin.from('week_output_submissions').insert({ user_id: user.id, week_number: 1, skill: 'writing' }),
    ]);
    for (const result of writes) if (result.error) throw result.error;

    await page.goto('/login');
    await page.getByLabel(/Email/i).fill(user.email);
    await page.getByLabel('Password', { exact: true }).fill(user.password);
    await page.getByRole('button', { name: /Sign in/i }).click();
    await page.waitForURL(/\/dashboard|\/labs/, { timeout: 60_000 });
    await page.goto('/dashboard');
    await page.reload();

    await expect(page.getByText('6 of 6 tasks done')).toBeVisible();
    await expect(page.getByRole('progressbar', { name: "This week's task progress" })).toHaveAttribute('aria-valuenow', '6');
    for (const task of ['Grammar', 'Vocabulary', 'Reading', 'Listening', 'Speaking', 'Writing']) {
      const link = page.getByRole('link', { name: new RegExp(`^${task}\\b`) });
      await expect(link).toBeVisible();
      await expect(link).toContainText('✓');
    }
    await expect(page.getByText(/cards due today · \d+ cards finished/)).toBeVisible();

    // The false tick this branch fixes: a completion marker with nothing saved
    // behind it must not count. Removing only the submitted version leaves the
    // marker in place, exactly like the live Week 4 row.
    const removed = await admin.from('writing_submissions').delete().eq('user_id', user.id);
    if (removed.error) throw removed.error;
    await page.reload();
    await expect(page.getByText('5 of 6 tasks done')).toBeVisible({ timeout: 30_000 });
    const writingLink = page.getByRole('link', { name: /^Writing\b/ });
    await expect(writingLink).not.toContainText('✓');
  } finally {
    await releaseTestUser(admin, user.id);
  }
});
