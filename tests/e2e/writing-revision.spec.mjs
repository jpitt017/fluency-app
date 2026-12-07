import { expect, test } from './helpers/isolated-test.mjs';
import { createClient } from '@supabase/supabase-js';
import { acquireTestUser, releaseTestUser } from '../../scripts/lib/e2e-user-pool.mjs';

/**
 * Task 13: Draft 1 → feedback → Draft 2 (or skip with a reason) → both drafts on
 * the account and in My work.
 *
 * Only pool users from the isolated E2E project are used (never createTestUser).
 * The AI provider in this job fails by design, so the Lab flow mocks
 * /api/writing/correct for the feedback itself. Saving is then checked through
 * rows seeded with the same shape the route writes, and the skip is posted to the
 * real /api/writing/revision-skip route.
 */

const url = process.env.E2E_SUPABASE_URL;
const key = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY;

const DRAFT_1 = 'In the summer I visited Pamplona with my family, we stayed outside the city in a camping. The city is famous for a festival called San Fermin.';
const DRAFT_1_CORRECTED = 'In the summer I visited Pamplona with my family. We stayed outside the city at a campsite. The city is famous for a festival called San Fermin.';
const DRAFT_2 = 'In the summer I visited Pamplona with my family. We stayed outside the city at a campsite. The city is famous for a festival called San Fermin, which is held every July.';
const SKIP_REASON = 'I am out of time, so I will finish later.';

function areas(organisation) {
  return {
    content: { score: 3, strength: 'You covered the trip.', improvement: 'Add one more detail.' },
    communicative_achievement: { score: 3, strength: 'Friendly tone.', improvement: 'Good.' },
    organisation: { score: organisation, strength: 'Clear paragraphs.', improvement: 'Use linkers.' },
    language: { score: 3, strength: 'Clear sentences.', improvement: 'Check articles.' },
  };
}

function firstDraftResponse() {
  return {
    submissionId: '11111111-2222-4333-8444-555555555551',
    corrected: DRAFT_1_CORRECTED,
    feedback: 'A clear account of your trip to Pamplona.',
    notes: [],
    corrections: [
      {
        original: 'with my family, we stayed',
        corrected_sentence: 'with my family. We stayed',
        explanation: 'Two full sentences need a full stop, not a comma.',
        error_category: 'punctuation',
      },
      {
        original: 'in a camping',
        corrected_sentence: 'at a campsite',
        explanation: 'Careful: Spanish un camping means a campsite.',
        error_category: 'word_choice',
      },
    ],
    b2Upgrades: [
      {
        original: 'The city is famous for a festival called San Fermin.',
        b2: 'The city is famous for a festival called San Fermin, which is held every July.',
        reason: 'A relative clause adds the detail in one sentence.',
      },
    ],
    b2Text: DRAFT_2,
    closingNote: 'Remember capital letters for I, names and the start of sentences.',
    areas: areas(2),
    wordCount: 26,
    contentCappedUnder100: false,
    wordCountTip: null,
    passed: false,
    saved: true,
    savingFailed: false,
    modelAnswer: null,
    weekRecorded: true,
  };
}

function secondDraftResponse() {
  return {
    ...firstDraftResponse(),
    submissionId: '11111111-2222-4333-8444-555555555552',
    corrected: DRAFT_2,
    corrections: [],
    b2Upgrades: [],
    b2Text: DRAFT_2,
    closingNote: null,
    areas: areas(3),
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

test('Draft 1 shows fixes, Corrected and Make it B2; Draft 2 shows tabs, highlights and the band change', async ({ page }) => {
  test.skip(!url || !key, 'the isolated E2E project is required');
  const admin = createClient(url, key, { auth: { persistSession: false } });
  const user = await acquireTestUser(admin, 'writing-revision-ui');
  const calls = [];

  try {
    await signIn(page, user);
    await page.route('**/api/writing/correct', async (route) => {
      const payload = route.request().postDataJSON();
      calls.push(payload);
      await route.fulfill({ json: calls.length === 1 ? firstDraftResponse() : secondDraftResponse() });
    });

    await page.goto('/week/4#writing-practice');
    const body = page.locator('#writing-practice-body');
    await expect(body).toBeVisible();
    await body.locator('textarea').first().fill(DRAFT_1);
    await body.getByRole('button', { name: 'Evaluate writing' }).click();

    // Draft 1 feedback: the fixes first, then Corrected, Make it B2 and the B2 text.
    await expect(body.getByText('Improve your writing')).toBeVisible();
    await expect(body.getByText('Corrected', { exact: true })).toBeVisible();
    await expect(body.getByText('Make it B2', { exact: true })).toBeVisible();
    await expect(body.getByText('Your text at B2', { exact: true })).toBeVisible();
    await expect(body.getByText(/Estimated band per area \(estimate/)).toBeVisible();
    // The same sentence also labels the summary, so check the main-point explanation specifically.
    await expect(body.getByRole('region', { name: 'Main points' }).getByText('Careful: Spanish un camping means a campsite.')).toBeVisible();
    await expect(body.getByText('A better way to say it')).toHaveCount(0);
    // Capitals are only a closing note, never a main point.
    await expect(body.getByText('Remember capital letters for I, names and the start of sentences.')).toBeVisible();

    // Draft 2: a changed text is required, then it is checked and kept as a second draft.
    await body.getByRole('button', { name: 'Write Draft 2' }).click();
    await body.locator('textarea').first().fill(DRAFT_2);
    await body.getByRole('button', { name: 'Check improved draft' }).click();
    await expect.poll(() => calls.length).toBe(2);
    expect(calls[1].revisedFrom).toBe('11111111-2222-4333-8444-555555555551');

    const tabs = body.getByRole('tab');
    await expect(tabs).toHaveCount(2);
    await expect(body.getByRole('tab', { name: 'Draft 2' })).toHaveAttribute('aria-selected', 'true');
    await expect(body.getByTestId('band-changes')).toContainText('Organisation: 2 → 3');
    await expect(body.getByTestId('revision-complete')).toBeVisible();
    // New words are highlighted in the changed text.
    await expect(body.locator('mark[data-change="added"]').first()).toBeVisible();

    await body.getByRole('tab', { name: 'Draft 1' }).click();
    await expect(body.getByRole('tab', { name: 'Draft 1' })).toHaveAttribute('aria-selected', 'true');
    await expect(body.getByText('Improve your writing')).toBeVisible();
  } finally {
    await releaseTestUser(admin, user.id);
  }
});

test('the skip reason is saved through the real route and shows on My work, counted as with help', async ({ page }) => {
  test.skip(!url || !key, 'the isolated E2E project is required');
  const admin = createClient(url, key, { auth: { persistSession: false } });
  const user = await acquireTestUser(admin, 'writing-revision-skip');

  try {
    const first = await admin.from('writing_submissions').insert({
      user_id: user.id, week_number: 4, source: 'week', body: DRAFT_1,
      word_count: 26, status: 'evaluated',
      feedback: { summary: 'A clear account.', corrected: DRAFT_1_CORRECTED, areas: areas(2) },
    }).select('id').single();
    expect(first.error).toBeNull();

    await signIn(page, user);
    const response = await page.request.post('/api/writing/revision-skip', {
      data: { submissionId: first.data.id, reason: SKIP_REASON },
    });
    expect(response.status()).toBe(200);
    expect(await response.json()).toEqual({ ok: true, countedAs: 'with help' });

    await page.goto('/portfolio');
    const writing = page.getByTestId('portfolio-writing');
    await expect(writing.getByTestId('portfolio-skip')).toContainText('counted as with help');
    await expect(writing.getByTestId('portfolio-skip')).toContainText(SKIP_REASON);

    // Another skip on a draft that is not the learner's is refused.
    const other = await acquireTestUser(admin, 'writing-revision-other');
    try {
      const foreign = await admin.from('writing_submissions').insert({
        user_id: other.id, week_number: 4, source: 'week', body: 'Not yours.',
        word_count: 2, status: 'evaluated', feedback: {},
      }).select('id').single();
      expect(foreign.error).toBeNull();
      const refused = await page.request.post('/api/writing/revision-skip', {
        data: { submissionId: foreign.data.id, reason: SKIP_REASON },
      });
      expect(refused.status()).toBe(404);
    } finally {
      await releaseTestUser(admin, other.id);
    }
  } finally {
    await releaseTestUser(admin, user.id);
  }
});

test('Draft 1 and Draft 2 both appear on My work, paired, with the band change', async ({ page }) => {
  test.skip(!url || !key, 'the isolated E2E project is required');
  const admin = createClient(url, key, { auth: { persistSession: false } });
  const user = await acquireTestUser(admin, 'writing-revision-portfolio');

  try {
    const first = await admin.from('writing_submissions').insert({
      user_id: user.id, week_number: 4, source: 'week', body: DRAFT_1,
      word_count: 26, status: 'evaluated',
      feedback: { summary: 'A clear account.', corrected: DRAFT_1_CORRECTED, areas: areas(2) },
    }).select('id').single();
    expect(first.error).toBeNull();

    const second = await admin.from('writing_submissions').insert({
      user_id: user.id, week_number: 4, source: 'week', body: DRAFT_2,
      word_count: 33, status: 'evaluated', revised_from: first.data.id,
      feedback: {
        summary: 'A clearer account.', corrected: DRAFT_2,
        b2Upgrades: [{ original: 'a festival', b2: 'a festival, which is held every July', reason: 'Relative clause.' }],
        b2Text: DRAFT_2, areas: areas(3),
      },
    });
    expect(second.error).toBeNull();

    await signIn(page, user);
    await page.goto('/portfolio');
    const writing = page.getByTestId('portfolio-writing');
    const pair = writing.getByTestId('portfolio-writing-pair');
    await expect(pair).toHaveCount(1);
    await expect(pair).toContainText('Draft 1 · first draft');
    await expect(pair).toContainText('Draft 2 · revised');
    await expect(pair.getByTestId('portfolio-band-up')).toContainText('Organisation: 2 → 3');
    await expect(pair).toContainText('Estimated band (estimate)');
    await expect(pair.getByText('Make it B2', { exact: true })).toBeVisible();
    await expect(pair.getByText('Your text at B2', { exact: true })).toBeVisible();
  } finally {
    await releaseTestUser(admin, user.id);
  }
});
