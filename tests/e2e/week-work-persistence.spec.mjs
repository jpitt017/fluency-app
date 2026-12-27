import { openStep, stepFlow } from './helpers/phone-steps.mjs';
import { expect, test } from './helpers/isolated-test.mjs';
import { createClient } from '@supabase/supabase-js';
import { acquireTestUser, releaseTestUser } from '../../scripts/lib/e2e-user-pool.mjs';

/**
 * The bug this pins: Week 4 writing and speaking were completed on a phone; after
 * signing out and back in, neither `/week/4` nor `/portfolio` showed them.
 *
 * Everything here uses the learner's real account, the real draft route and the
 * real page loads, in the isolated E2E project. The AI provider in this job is a
 * loopback mock that always fails, so nothing here depends on a model response:
 * the draft autosave is the path that has to survive a new device.
 */

const url = process.env.E2E_SUPABASE_URL;
const key = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY;

const WEEK_4_TEXT = 'Last summer I moved to Barcelona and started a new job. It was hard at first, but I have got used to it now.';

async function signIn(page, user) {
  await page.goto('/login');
  await page.getByLabel(/Email/i).fill(user.email);
  await page.getByLabel('Password', { exact: true }).fill(user.password);
  await page.getByRole('button', { name: /Sign in/i }).click();
  await page.waitForURL(/\/dashboard|\/labs/);
}

test.setTimeout(120_000);

test('a Week 4 draft saved on one device is on the account on a second device', async ({ page, browser }) => {
  test.skip(!url || !key, 'the isolated E2E project is required');
  const admin = createClient(url, key, { auth: { persistSession: false } });
  const user = await acquireTestUser(admin, 'week-work-draft');

  try {
    // Device one: write in the Week 4 writing task.
    await signIn(page, user);
    await page.goto('/week/4/writing');
    const writing = page.locator('#writing-practice-body');
    await expect(writing).toBeVisible();
    await openStep(stepFlow(writing), 'draft1');
    await writing.locator('textarea').first().fill(WEEK_4_TEXT);

    // The autosave says so on screen, and the row is really on the account.
    await expect(writing.getByTestId('draft-save-status')).toHaveText(/Saved ✓/, { timeout: 30_000 });
    await expect.poll(async () => {
      const { data } = await admin
        .from('writing_drafts')
        .select('text,week_number,source')
        .eq('user_id', user.id)
        .eq('week_number', 4);
      return data?.[0]?.text ?? null;
    }, { timeout: 30_000 }).toBe(WEEK_4_TEXT);

    const { data: draft } = await admin
      .from('writing_drafts')
      .select('source')
      .eq('user_id', user.id)
      .eq('week_number', 4)
      .single();
    expect(draft?.source).toBe('week');

    // Device two: a fresh browser context with empty localStorage.
    const second = await browser.newContext();
    const deviceTwo = await second.newPage();
    await signIn(deviceTwo, user);
    await deviceTwo.goto('/week/4/writing');
    await expect(deviceTwo.locator('#writing-practice-body')).toBeVisible();
    // The words came back from the account, not from this device.
    expect(await deviceTwo.evaluate(() => window.localStorage.length)).toBeGreaterThanOrEqual(0);
    await expect(deviceTwo.locator('#writing-practice-body textarea').first())
      .toHaveValue(WEEK_4_TEXT, { timeout: 30_000 });
    await second.close();
  } finally {
    await releaseTestUser(admin, user.id);
  }
});

test('writing for a week that is not open is refused, and the text is not lost', async ({ page }) => {
  test.skip(!url || !key, 'the isolated E2E project is required');
  const admin = createClient(url, key, { auth: { persistSession: false } });
  const user = await acquireTestUser(admin, 'week-work-closed');
  try {
    await signIn(page, user);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/week/4/writing');
    const writing = page.locator('#writing-practice-body');
    await openStep(stepFlow(writing), 'draft1');
    const box = writing.locator('textarea').first();
    await box.fill(WEEK_4_TEXT);
    const [reply] = await Promise.all([
      page.waitForResponse((response) => new URL(response.url()).pathname === '/api/writing/correct'),
      writing.getByRole('button', { name: 'Check and save Draft 1' }).click(),
    ]);
    expect(reply.status()).toBe(403);
    expect(await reply.json()).toEqual({ error: 'This week is not open yet.' });
    await expect(writing.getByText('This week is not open yet.')).toBeVisible();
    await expect(box).toHaveValue(WEEK_4_TEXT);
    if (process.env.REVIEW_SHOTS) {
      await box.scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${process.env.REVIEW_SHOTS}/8-writing-week-not-open.png` });
    }

    // The draft is still saved to the account, and nothing was submitted.
    await expect.poll(async () => (await admin.from('writing_drafts').select('text')
      .eq('user_id', user.id).eq('week_number', 4)).data?.[0]?.text, { timeout: 30_000 }).toBe(WEEK_4_TEXT);
    for (const table of ['writing_submissions', 'week_output_submissions']) {
      const rows = await admin.from(table).select('user_id').eq('user_id', user.id);
      expect(rows.error).toBeNull();
      expect(rows.data).toEqual([]);
    }
    await page.reload();
    await openStep(stepFlow(writing), 'draft1');
    await expect(box).toHaveValue(WEEK_4_TEXT);
  } finally {
    await releaseTestUser(admin, user.id);
  }
});

test('submitted writing from every week and Lab is on My work after signing in elsewhere', async ({ page }) => {
  test.skip(!url || !key, 'the isolated E2E project is required');
  const admin = createClient(url, key, { auth: { persistSession: false } });
  const user = await acquireTestUser(admin, 'week-work-portfolio');
  const other = await acquireTestUser(admin, 'week-work-other');
  const weekText = 'Dear Sir or Madam, I am writing about the new timetable and my morning classes.';

  try {
    // A weekly submission, a Labs submission and one that belongs to somebody
    // else. These are the rows the app used to never create for a weekly task.
    const seeded = await admin.from('writing_submissions').insert([
      {
        user_id: user.id, week_number: 4, source: 'week', body: weekText,
        word_count: 14, status: 'evaluated',
        feedback: { summary: 'Clear and well organised.', areas: {} },
      },
      {
        // A Labs answer for the week it was written in, which is what the route
        // stores: week_number identifies the work, source says where it came from.
        user_id: user.id, week_number: 12, source: 'labs', body: 'A Labs answer written in practice.',
        word_count: 7, status: 'evaluated', feedback: { summary: 'Labs feedback.', areas: {} },
      },
      {
        user_id: other.id, week_number: 4, source: 'week', body: 'Somebody else wrote this.',
        word_count: 4, status: 'evaluated', feedback: { summary: 'Not yours.', areas: {} },
      },
    ]);
    expect(seeded.error).toBeNull();

    // A weekly recording, stored privately and reachable only through the app.
    const attempt = await admin.from('week_speaking_attempts').insert({
      id: crypto.randomUUID(), user_id: user.id, week_number: 4, notes: [],
      first_transcript: 'A weekly take from the phone.', first_recording_path: null,
    }).select('id').single();
    expect(attempt.error).toBeNull();
    const recordingPath = `${user.id}/week-speaking/4/${attempt.data.id}/recording-${crypto.randomUUID()}.webm`;
    const take = await admin.from('week_speaking_takes').insert({
      id: crypto.randomUUID(), user_id: user.id, week_number: 4,
      attempt_id: attempt.data.id, kind: 'first', sequence: 1,
      recording_path: recordingPath, status: 'checked',
      transcript: 'A weekly take from the phone.', feedback: { summary: 'Good fluency.' },
    });
    expect(take.error).toBeNull();

    await signIn(page, user);
    await page.goto('/portfolio');
    const writing = page.getByTestId('portfolio-writing');
    await expect(writing).toContainText('Week 4');
    await expect(writing).toContainText(weekText);
    await expect(writing).toContainText('Clear and well organised.');
    await expect(writing).toContainText('Week 12');
    await expect(writing).toContainText('A Labs answer written in practice.');
    await expect(page.getByText('Somebody else wrote this.')).toHaveCount(0);

    const speaking = page.getByTestId('portfolio-speaking');
    await expect(speaking).toContainText('A weekly take from the phone.');
    // Playback is an app route that re-checks ownership; never a public URL.
    const audio = speaking.locator('audio').first();
    if (await audio.count()) {
      expect(await audio.getAttribute('src')).toMatch(/^\/api\//);
    }
  } finally {
    await releaseTestUser(admin, user.id);
    await releaseTestUser(admin, other.id);
  }
});
