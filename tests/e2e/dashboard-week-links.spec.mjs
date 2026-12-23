import { test, expect } from './helpers/isolated-test.mjs';
import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';
import { acquireTestUser, releaseTestUser } from '../../scripts/lib/e2e-user-pool.mjs';

// The exact Week 1 rows each finished task writes, so the earlier-week test
// seeds completion rather than asserting a hand-written progress number.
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

const sections = [
  ['Reading', 'reading-practice'],
  ['Listening', 'listening-practice'],
  ['Speaking', 'speaking-practice'],
  ['Writing', 'writing-practice'],
  ['Grammar', 'grammar-practice'],
  ['Vocabulary', 'vocabulary-practice'],
];
const url = process.env.E2E_SUPABASE_URL;
const key = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY;

async function expectSection(page, id) {
  const heading = page.locator(`#${id} h2`).first();
  await expect(heading).toBeVisible();
  await expect(heading).toBeFocused();
  await expect(heading).toBeInViewport();
  // A sticky header must not cover the focused heading on a phone.
  await expect.poll(async () => {
    const header = await page.locator('body > header').boundingBox();
    const bounds = await heading.boundingBox();
    return bounds.y - (header.y + header.height);
  }).toBeGreaterThanOrEqual(0);
}

test('week links focus each section on a phone and respect reduced motion', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 375, height: 667 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const [, id] of sections) {
    await page.goto(`/week/1#${id}`);
    await expectSection(page, id);
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior)).toBe('auto');
  }

  // Changing between section hashes on the same page also moves focus.
  await page.goto('/week/1#reading-practice');
  await page.evaluate(() => { window.location.hash = '#writing-practice'; });
  await expectSection(page, 'writing-practice');

  // Draft weeks are hidden from learners: a deep link must fail closed rather
  // than exposing a future week's content or its activity placeholder.
  const draftResponse = await page.goto('/week/5#grammar-practice');
  expect(draftResponse?.status()).toBe(404);
  await expect(page.getByRole('heading', { name: 'Week 5 opens after the pilot' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Back to this week' })).toHaveAttribute('href', '/dashboard');

  // A normal visit has no forced focus, and other existing hashes are untouched.
  await page.goto('/week/1');
  await expect(page.locator('#grammar-practice h2').first()).not.toBeFocused();
  await page.goto('/week/1#listening-questions');
  await expect(page.locator('#listening-practice h2').first()).not.toBeFocused();
});

test('deep links use smooth scrolling when reduced motion is not requested', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.addInitScript(() => {
    window.weekLinkScrolls = [];
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (options) {
      if (this.id === 'listening-practice') window.weekLinkScrolls.push(options?.behavior);
      return original.call(this, options);
    };
  });
  await page.goto('/week/1#listening-practice');
  await expectSection(page, 'listening-practice');
  expect(await page.evaluate(() => window.weekLinkScrolls)).toContain('smooth');
});

test('signed-in dashboard cards open the matching section of the current week', async ({ page }) => {
  test.skip(!url || !key, 'Live test needs the service key');
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 375, height: 667 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const admin = createClient(url, key, { auth: { persistSession: false } });
  const user = await acquireTestUser(admin, 'dashboard-week-links');
  try {
    await page.goto('/login');
    await page.getByLabel(/Email/i).fill(user.email);
    await page.getByLabel('Password', { exact: true }).fill(user.password);
    await page.getByRole('button', { name: /Sign in/i }).click();
    await page.waitForURL(/\/dashboard|\/labs/, { timeout: 60_000 });
    // A signed-in learner can look back at an earlier opened week, but a week
    // that has not opened yet (Week 4 for a new learner) is still not reachable.
    await page.goto('/dashboard?week=4');
    await expect(page.getByText(/^Week 1:/)).toBeVisible();
    await expect(page.getByRole('link', { name: /^Week 2\b/ })).toHaveCount(0);

    for (const [label, id] of sections) {
      const card = page.getByRole('link', { name: new RegExp(`^${label}\\b`) });
      await expect(card).toHaveAttribute('href', `/week/1#${id}`);
      await card.focus();
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(new RegExp(`/week/1#${id}$`));
      await expectSection(page, id);
      await page.goBack();
      await expect(page).toHaveURL(/\/dashboard\?week=4$/);
    }
    // Review and free-practice destinations still exist separately.
    await expect(page.getByRole('link', { name: /Practise your mistakes/ }).first()).toHaveAttribute('href', '/review');
  } finally {
    await releaseTestUser(admin, user.id);
  }
});

/**
 * Task 18b, bug 2. Once a learner finishes Week 1 the dashboard moves on to
 * Week 2 (the advance rule in `refresh_current_week()` is unchanged). Week 1
 * must not disappear: its finished progress stays on the dashboard and its
 * link still opens Week 1, while Week 3 — not open yet — is never offered.
 *
 * The advance happens exactly as it does for a learner: the dashboard's own
 * visit-time refresh POSTs `/api/week/refresh`, which calls the RPC as that
 * learner. Nothing here writes `profiles.current_week` by hand.
 */
test('the dashboard keeps earlier opened weeks after the current week moves on', async ({ page }) => {
  test.skip(!url || !key, 'Live test needs the service key');
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 375, height: 667 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const admin = createClient(url, key, { auth: { persistSession: false } });
  const user = await acquireTestUser(admin, 'dashboard-earlier-weeks');
  try {
    // Seed Week 1 work, but withhold the speaking completion marker until
    // after capturing the baseline. Sign-in itself can visit the dashboard and
    // run refresh_current_week(), so seeding every marker here would race the
    // first progress read against the advance to Week 2.
    const writes = await Promise.all([
      admin.from('week_grammar_attempts').insert(grammarItems.map((item) => ({
        user_id: user.id, week_number: 1, item_id: item.id, answer: 'saved', correct: true,
      }))),
      admin.from('week_vocabulary_attempts').insert(vocabularyItems.map((item) => ({
        // Typed recall is re-marked on read, so give it an accepted answer.
        user_id: user.id, week_number: 1, item_id: item.id, answer: item.key ?? 'saved', correct: true,
      }))),
      admin.from('week_input_submissions').insert([
        { user_id: user.id, week_number: 1, skill: 'reading' },
        { user_id: user.id, week_number: 1, skill: 'listening' },
      ]),
      admin.from('week_input_answers').insert(['reading', 'listening'].flatMap((skill) =>
        details[skill].weeks[0].questions.map((question) => ({
          user_id: user.id, week_number: 1, skill, item_id: question.id, answer: 'saved', correct: true,
        })))),
      admin.from('week_output_submissions').insert({
        user_id: user.id, week_number: 1, skill: 'writing',
      }),
      admin.from('writing_submissions').insert({
        user_id: user.id, week_number: 1, source: 'week', body: 'A saved Week 1 answer.',
        word_count: 5, status: 'evaluated', feedback: { summary: 'Saved.', areas: {} },
      }),
    ]);
    for (const result of writes) if (result.error) throw result.error;

    await page.goto('/login');
    await page.getByLabel(/Email/i).fill(user.email);
    await page.getByLabel('Password', { exact: true }).fill(user.password);
    await page.getByRole('button', { name: /Sign in/i }).click();
    await page.waitForURL(/\/dashboard|\/labs/, { timeout: 60_000 });

    // Week 1 is the current week here, so its own progress is the number every
    // later comparison must reproduce. Captured rather than hard-coded: this
    // test is about the number surviving the advance, not about how many tasks
    // the seeded rows happen to satisfy.
    await page.goto('/dashboard');
    await expect(page.getByText(/^Week 1:/)).toBeVisible();
    const weekOneBar = page.getByRole('progressbar', { name: "This week's task progress" });
    await expect(weekOneBar).toBeVisible();
    const weekOneDone = Number(await weekOneBar.getAttribute('aria-valuenow'));
    expect(weekOneDone, 'the seeded Week 1 work must be visible before the advance').toBeGreaterThan(0);
    const weekOneLine = `${weekOneDone} of 6${weekOneDone === 6 ? ' ✓' : ''}`;
    await expect(page.getByText(`${weekOneDone} of 6 tasks done`)).toBeVisible();
    // Only one week has opened, so there is no history list yet.
    await expect(page.getByTestId('dashboard-opened-weeks')).toHaveCount(0);

    // Simulate the last marker arriving, then let a real dashboard visit run
    // the unchanged advance rule. The test never writes profiles.current_week.
    const speakingMarker = await admin.from('week_output_submissions').insert({
      user_id: user.id, week_number: 1, skill: 'speaking',
    });
    if (speakingMarker.error) throw speakingMarker.error;
    await page.reload();
    await expect.poll(async () => {
      const { data } = await admin.from('profiles').select('current_week').eq('id', user.id).single();
      return data?.current_week;
    }, { timeout: 60_000 }).toBe(2);

    await page.goto('/dashboard');
    await expect(page.getByText(/^Week 2:/)).toBeVisible();
    const history = page.getByTestId('dashboard-opened-weeks');
    await expect(history).toBeVisible();
    // Week 1's progress is still shown, unchanged, after the move.
    await expect(page.getByTestId('dashboard-week-1-progress')).toHaveText(weekOneLine);
    await expect(page.getByTestId('dashboard-week-2-progress')).toHaveText('0 of 6');
    // Week 3 has not opened; it is not offered anywhere on the page.
    await expect(page.getByRole('link', { name: /^Week 3\b/ })).toHaveCount(0);
    await expect(page.locator('[data-testid="dashboard-week-3-progress"]')).toHaveCount(0);

    // The Week 1 line links to a working back-visit, and ?week= is honoured.
    await expect(history.getByRole('link', { name: /Week 1/ })).toHaveAttribute('href', '/dashboard?week=1');
    await history.getByRole('link', { name: /Week 1/ }).click();
    await expect(page).toHaveURL(/\/dashboard\?week=1$/);
    await expect(page.getByText(/^Week 1:/)).toBeVisible();
    await expect(page.getByText(`${weekOneDone} of 6 tasks done`)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Continue Week 1' })).toHaveAttribute('href', '/week/1');

    // A week that has not opened yet falls back to the current week instead of
    // showing content the learner has not reached.
    await page.goto('/dashboard?week=3');
    await expect(page.getByText(/^Week 2:/)).toBeVisible();
  } finally {
    await releaseTestUser(admin, user.id);
  }
});
