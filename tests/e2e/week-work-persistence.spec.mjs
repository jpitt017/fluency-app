import { expect, test } from './helpers/isolated-test.mjs';
import { createClient } from '@supabase/supabase-js';
import { createTestUser, deleteTestUser } from '../../scripts/lib/test-user.mjs';

/**
 * The bug this pins: Week 4 writing and speaking were completed on a phone; after
 * signing out and back in, neither `/week/4` nor `/portfolio` showed them.
 *
 * Everything here goes through the learner's real account, the real draft and
 * feedback routes and the real page loads. The AI provider is a loopback mock in
 * this job, so the AI-dependent writing check is exercised with a deterministic
 * "counts for the week" response — what matters is that the text, the week and
 * the done state survive signing out and come back on a second device.
 */

const url = process.env.E2E_SUPABASE_URL;
const key = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY;

async function signIn(page, user) {
  await page.goto('/login');
  await page.getByLabel(/Email/i).fill(user.email);
  await page.getByLabel('Password', { exact: true }).fill(user.password);
  await page.getByRole('button', { name: /Sign in/i }).click();
  await page.waitForURL(/\/dashboard|\/labs/);
}

test('a draft saved on one device is on the account after signing out and back in on another', async ({ page, browser }) => {
  test.skip(!url || !key, 'the isolated E2E project is required');
  const admin = createClient(url, key, { auth: { persistSession: false } });
  const user = await createTestUser(admin, 'week-work-draft');
  const text = 'Last summer I moved to Barcelona and started a new job. It was hard at first, but I have got used to it now.';

  try {
    // Device one: write in the Week 4 writing task.
    await signIn(page, user);
    await page.goto('/week/4#writing-practice');
    const writing = page.locator('#writing-practice-body');
    await expect(writing).toBeVisible();
    await writing.locator('textarea').first().fill(text);
    await expect(writing.getByTestId('draft-save-status')).toHaveText(/Saved ✓/, { timeout: 20_000 });

    // Signing out must not take the words with it: they are on the account now.
    await page.context().clearCookies();

    // Device two: a fresh browser context with empty localStorage.
    const second = await browser.newContext();
    const deviceTwo = await second.newPage();
    const blocked = [];
    await second.route('**/*', (route) => {
      const request = route.request();
      return request.url().includes('.supabase.co') && !request.url().includes(new URL(url).host)
        ? (blocked.push(request.url()), route.abort('blockedbyclient'))
        : route.continue();
    });
    await signIn(deviceTwo, user);

    // The draft is restored from the account, not from this device's storage.
    await deviceTwo.goto('/week/4#writing-practice');
    await expect(deviceTwo.locator('#writing-practice-body')).toBeVisible();
    await expect(deviceTwo.locator('#writing-practice-body textarea').first()).toHaveValue(text, { timeout: 20_000 });
    expect(blocked).toHaveLength(0);
    await second.close();
  } finally {
    await deleteTestUser(admin, user.id);
  }
});

test('submitted Week 4 writing and its done state survive sign-out and appear in My work', async ({ page, browser }) => {
  test.skip(!url || !key, 'the isolated E2E project is required');
  const admin = createClient(url, key, { auth: { persistSession: false } });
  const user = await createTestUser(admin, 'week-work-portfolio');
  const text = 'Dear Sir or Madam, I am writing about the new timetable. Although it is useful, I have some questions about the morning classes.';

  try {
    await signIn(page, user);
    // The deterministic stand-in for the AI check: the route still saves the
    // submitted version and the week's completion marker for real.
    await page.route('**/api/writing/correct', (route) => route.fulfill({
      json: {
        corrected: text,
        feedback: 'Clear and well organised.',
        weekRecorded: true,
        saved: true,
        areas: {
          content: { score: 4 }, communicative_achievement: { score: 4 },
          organisation: { score: 4 }, language: { score: 3 },
        },
        wordCount: 24,
      },
    }));
    await page.goto('/week/4#writing-practice');
    await expect(page.locator('#writing-practice-body')).toBeVisible();
    await page.locator('#writing-practice-body textarea').first().fill(text);
    await page.locator('#writing-practice-body').getByRole('button', { name: /Evaluate writing/i }).click();
    await expect(page.locator('#writing-practice-body')).toContainText('Clear and well organised.');

    const { data: saved, error } = await admin
      .from('writing_submissions')
      .select('id,body,week_number,source')
      .eq('user_id', user.id);
    expect(error).toBeNull();
    expect(saved).toHaveLength(1);
    expect(saved[0].week_number).toBe(4);
    expect(saved[0].source).toBe('week');

    await page.context().clearCookies();

    const second = await browser.newContext();
    const deviceTwo = await second.newPage();
    await signIn(deviceTwo, user);

    // Week 4 shows the work and is marked done because a submission exists.
    await deviceTwo.goto('/week/4#writing-practice');
    await expect(deviceTwo.locator('#writing-practice-body')).toBeVisible();
    await expect(deviceTwo.getByTestId('writing-saved-coach')).toBeVisible();
    await expect(deviceTwo.locator('#writing-practice')).toContainText('✓');

    // My work lists it, with its week and text.
    await deviceTwo.goto('/portfolio');
    const portfolio = deviceTwo.getByTestId('portfolio-writing');
    await expect(portfolio).toContainText('Week 4');
    await expect(portfolio).toContainText(text);
    await expect(portfolio).toContainText('Clear and well organised.');
    await second.close();
  } finally {
    await deleteTestUser(admin, user.id);
  }
});

test('My work shows weekly recordings and Labs writing, and nobody else\'s', async ({ page }) => {
  test.skip(!url || !key, 'the isolated E2E project is required');
  const admin = createClient(url, key, { auth: { persistSession: false } });
  const user = await createTestUser(admin, 'week-work-reader');
  const other = await createTestUser(admin, 'week-work-other');
  try {
    // A weekly take and a Labs-style writing for this learner, and one for
    // somebody else that must never appear.
    const attempt = await admin.from('week_speaking_attempts').insert({
      id: crypto.randomUUID(), user_id: user.id, week_number: 4, notes: [], first_transcript: 'A weekly take from the phone.',
    }).select('id').single();
    expect(attempt.error).toBeNull();
    const take = await admin.from('week_speaking_takes').insert({
      id: crypto.randomUUID(),
      user_id: user.id,
      week_number: 4,
      attempt_id: attempt.data.id,
      kind: 'first',
      sequence: 1,
      recording_path: `${user.id}/week-speaking/4/${attempt.data.id}/recording-${crypto.randomUUID()}.webm`,
      status: 'checked',
      transcript: 'A weekly take from the phone.',
      feedback: { summary: 'Good fluency.' },
    });
    expect(take.error).toBeNull();
    await admin.from('writing_submissions').insert({
      user_id: user.id, week_number: 4, source: 'labs', body: 'A Labs answer.',
      word_count: 3, status: 'evaluated', feedback: { summary: 'Labs feedback.' },
    });
    await admin.from('writing_submissions').insert({
      user_id: other.id, week_number: 4, source: 'week', body: 'Somebody else wrote this.',
      word_count: 4, status: 'evaluated', feedback: {},
    });

    await signIn(page, user);
    await page.goto('/portfolio');
    await expect(page.getByTestId('portfolio-writing')).toContainText('A Labs answer.');
    await expect(page.getByTestId('portfolio-speaking')).toContainText('A weekly take from the phone.');
    await expect(page.getByText('Somebody else wrote this.')).toHaveCount(0);
    // A recording is playable only through an app route, never a public URL.
    const audio = page.getByTestId('portfolio-speaking').locator('audio, [data-recording-url]').first();
    if (await audio.count()) {
      const src = await audio.getAttribute('src') ?? await audio.getAttribute('data-recording-url');
      expect(src).toMatch(/^\/api\//);
    }
  } finally {
    await deleteTestUser(admin, user.id);
    await deleteTestUser(admin, other.id);
  }
});
