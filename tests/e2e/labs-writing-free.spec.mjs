import { expect, test } from './helpers/isolated-test.mjs';
import { createClient } from '@supabase/supabase-js';
import { acquireTestUser, releaseTestUser } from '../../scripts/lib/e2e-user-pool.mjs';

/**
 * Free Labs writing (no week): the draft is checked and saved as a Labs row,
 * a second draft can follow it, and a skipped second draft is counted "with help".
 *
 * Only pool users from the isolated E2E project are used (never createTestUser).
 * The AI provider in this job fails by design, so the check itself is mocked and
 * the save is asserted through the real database: a Labs row with no week must
 * be accepted by migration 0091, and the real skip route must update it.
 */

const url = process.env.E2E_SUPABASE_URL;
const key = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY;

const DRAFT_1 = 'Last weekend I went to the market with my friend. We bought fresh bread and some cheese for lunch.';
const DRAFT_1_CORRECTED = 'Last weekend I went to the market with my friend. We bought fresh bread and some cheese for lunch.';
const DRAFT_2 = 'Last weekend I went to the market with my friend, and we bought fresh bread and some cheese for lunch.';
const MODEL = 'To begin with, I visited a lively market with a friend. Afterwards, we chose fresh food for a relaxed lunch.';
const SKIP_REASON = 'I am out of time, so I will finish later.';

function areas(organisation) {
  return {
    content: { score: 3, strength: 'You covered the trip.', improvement: 'Add one more detail.' },
    communicative_achievement: { score: 3, strength: 'Friendly tone.', improvement: 'Good.' },
    organisation: { score: organisation, strength: 'Clear paragraphs.', improvement: 'Use linkers.' },
    language: { score: 3, strength: 'Clear sentences.', improvement: 'Check articles.' },
  };
}

function checkResponse(submissionId, text) {
  return {
    submissionId,
    corrected: text,
    feedback: 'A friendly account of your market trip.',
    notes: [],
    corrections: [],
    b2Upgrades: [],
    b2Text: text,
    closingNote: null,
    areas: areas(2),
    wordCount: 19,
    contentCappedUnder100: false,
    wordCountTip: null,
    passed: false,
    saved: true,
    savingFailed: false,
    modelAnswer: MODEL,
    weekRecorded: null,
  };
}

async function signIn(page, user) {
  await page.goto('/login');
  await page.getByLabel(/Email/i).fill(user.email);
  await page.getByLabel('Password', { exact: true }).fill(user.password);
  await page.getByRole('button', { name: /Sign in/i }).click();
  await page.waitForURL(/\/dashboard|\/labs/);
}

test.setTimeout(180_000);

test('a free practice check uses the current week for feedback and Draft 2 links back to Draft 1', async ({ page }) => {
  test.skip(!url || !key, 'the isolated E2E project is required');
  const admin = createClient(url, key, { auth: { persistSession: false } });
  const user = await acquireTestUser(admin, 'labs-free-writing');
  const calls = [];

  try {
    await signIn(page, user);
    await page.route('**/api/writing/correct', async (route) => {
      const payload = route.request().postDataJSON();
      calls.push(payload);
      const id = calls.length === 1 ? '22222222-3333-4444-8555-666666666661' : '22222222-3333-4444-8555-666666666662';
      await route.fulfill({ json: checkResponse(id, calls.length === 1 ? DRAFT_1_CORRECTED : DRAFT_2) });
    });

    await page.goto('/labs/writing');
    const body = page.locator('#writing');
    await body.locator('textarea').first().fill(DRAFT_1);
    await body.getByRole('button', { name: 'Check and save Draft 1' }).first().click();
    await expect.poll(() => calls.length).toBe(1);

    // Practice is saved as Labs work, but uses the current week for grammar feedback.
    expect(calls[0].source).toBe('labs');
    expect(calls[0].weekNumber).toBe(1);
    expect(calls[0].revisedFrom).toBeUndefined();

    // The checked task supplies a comparison model, so the same
    // four-choice noticing step appears before Draft 2.
    const model = body.getByRole('region', { name: 'Model answer' });
    await expect(model).toContainText(MODEL);
    await expect(model.getByTestId('model-answer-text').getByRole('button')).toHaveCount(2);
    const noticing = model.getByRole('region', { name: 'Compare with the model' });
    await expect(noticing.getByRole('button')).toHaveCount(4);
    await noticing.getByRole('button', { name: 'It groups ideas into clear paragraphs.' }).click();
    await noticing.getByRole('button', { name: 'It uses more precise words.' }).click();
    await model.getByRole('button', { name: 'Improve it' }).click();
    const selfCheck = body.getByRole('region', { name: 'Draft 2 self-check' });
    await expect(selfCheck.getByRole('checkbox')).toHaveCount(3);
    await expect(selfCheck.getByText(/^Reminder:/)).toHaveCount(3);
    await body.locator('textarea').first().fill(DRAFT_2);
    await expect(body.getByRole('button', { name: 'Check and save Draft 2' })).toBeEnabled();
    await body.getByRole('button', { name: 'Check and save Draft 2' }).click();
    await expect.poll(() => calls.length).toBe(2);
    expect(calls[1].source).toBe('labs');
    expect(calls[1].weekNumber).toBe(1);
    expect(calls[1].revisedFrom).toBe('22222222-3333-4444-8555-666666666661');
  } finally {
    await releaseTestUser(admin, user.id);
  }
});

test('a free Labs row is accepted by the database and a skipped second draft is counted with help', async ({ page }) => {
  test.skip(!url || !key, 'the isolated E2E project is required');
  const admin = createClient(url, key, { auth: { persistSession: false } });
  const user = await acquireTestUser(admin, 'labs-free-skip');

  try {
    // The same shape the route writes for a free Labs draft: no week, no task.
    const row = await admin.from('writing_submissions').insert({
      user_id: user.id, source: 'labs', body: DRAFT_1,
      word_count: 19, status: 'evaluated',
      feedback: { summary: 'A friendly account.', corrected: DRAFT_1_CORRECTED, areas: areas(2) },
    }).select('id').single();
    expect(row.error, 'a Labs row with no week must be accepted (migration 0091)').toBeNull();

    await signIn(page, user);
    const skip = await page.request.post('/api/writing/revision-skip', {
      data: { submissionId: row.data.id, reason: SKIP_REASON },
    });
    expect(skip.status()).toBe(200);
    expect(await skip.json()).toEqual({ ok: true, countedAs: 'with help' });

    await page.goto('/portfolio');
    const writing = page.getByTestId('portfolio-writing');
    await expect(writing.getByTestId('portfolio-skip').first()).toContainText('counted as with help');
    await expect(writing.getByTestId('portfolio-skip').first()).toContainText(SKIP_REASON);
  } finally {
    await releaseTestUser(admin, user.id);
  }
});

test('Use a frame puts the cursor after the new words in the free Lab', async ({ page }) => {
  test.skip(!url || !key, 'the isolated E2E project is required');
  const admin = createClient(url, key, { auth: { persistSession: false } });
  const user = await acquireTestUser(admin, 'labs-writing-frame');
  try {
    await signIn(page, user);
    await page.goto('/labs/writing');
    const body = page.locator('#writing');
    const box = body.getByTestId('writing-box');
    const frame = body.getByRole('button', { name: /^Use / }).first();
    await expect(frame).toBeVisible();
    await box.fill('End.');
    await box.evaluate((element) => element.setSelectionRange(0, 0));
    await frame.click();
    await expect(box).toBeFocused();
    const inserted = (await box.inputValue()).slice(0, -'End.'.length);
    expect(inserted.length).toBeGreaterThan(0);
    expect(await box.evaluate((element) => [element.selectionStart, element.selectionEnd])).toEqual([inserted.length, inserted.length]);
    await page.keyboard.type('x');
    await expect(box).toHaveValue(`${inserted}xEnd.`);
  } finally {
    await releaseTestUser(admin, user.id);
  }
});
