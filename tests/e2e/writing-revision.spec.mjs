import { openStep, openStepKey, stepFlow, stepHeading } from './helpers/phone-steps.mjs';
import { LEARNER_MESSAGES } from '../../lib/curriculum/learner-messages.mjs';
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

function areas(organisation, language = 3) {
  return {
    content: { score: 3, strength: 'You covered the trip.', improvement: 'Add one more detail.' },
    communicative_achievement: { score: 3, strength: 'Friendly tone.', improvement: 'Good.' },
    organisation: { score: organisation, strength: 'Clear paragraphs.', improvement: 'Use linkers.' },
    language: { score: language, strength: 'Clear sentences.', improvement: 'Check articles.' },
  };
}

function firstDraftResponse() {
  return {
    submissionId: '11111111-2222-4333-8444-555555555551',
    corrected: DRAFT_1_CORRECTED,
    feedback: 'A clear account of your trip to Pamplona.',
    notes: [],
    developmentPoint: {
      area: 'content',
      label: 'Task completion',
      advice: 'Add one sentence saying which place you like best and why.',
      reason: 'Answer every part of the task.',
    },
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
    areas: areas(2, 5),
    wordCount: 26,
    contentCappedUnder100: false,
    wordCountTip: null,
    passed: false,
    saved: true,
    savingFailed: false,
    modelAnswer: 'My model answer describes a place I enjoyed visiting.',
    weekRecorded: true,
  };
}

function secondDraftResponse() {
  return {
    ...firstDraftResponse(),
    submissionId: '11111111-2222-4333-8444-555555555552',
    corrected: DRAFT_2,
    developmentPoint: null,
    corrections: [],
    b2Upgrades: [],
    b2Text: DRAFT_2,
    closingNote: null,
    areas: areas(3, 4),
  };
}

async function chooseTwoNoticingPoints(writing) {
  const noticing = writing.getByRole('region', { name: 'Compare with the model' });
  await noticing.getByRole('button', { name: 'It groups ideas into clear paragraphs.' }).click();
  await noticing.getByRole('button', { name: 'It uses more precise words.' }).click();
  await expect(noticing.getByText('2 selected — now improve your draft.')).toBeVisible();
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

    await page.goto('/week/4/writing');
    const body = page.locator('#writing-practice-body');
    await expect(body).toBeVisible();
    const flow = stepFlow(body);
    await openStep(flow, 'draft1');
    await body.locator('textarea').first().fill(DRAFT_1);
    await body.getByRole('button', { name: 'Check and save Draft 1' }).click();

    // Draft 1 feedback: the fixes first, then Corrected, Make it B2 and the B2 text.
    await expect(body.getByText('Fix these in Draft 2', { exact: true })).toBeVisible();
    const mainPoints = body.getByRole('region', { name: 'Fix these first' });
    await expect(mainPoints.getByTestId('writing-development-point')).toContainText('Task completion');
    await expect(mainPoints.getByTestId('writing-development-point')).toContainText('which place you like best and why');
    await expect(mainPoints.locator('li')).toHaveCount(3);
    await expect(body.getByText('Your words → Better', { exact: true })).toBeVisible();
    // A2: extra detail is under "More feedback" (collapsed by default).
    const moreFeedback = body.getByRole('button', { name: 'More feedback' });
    await expect(moreFeedback).toBeVisible();
    if ((await moreFeedback.getAttribute('aria-expanded')) !== 'true') await moreFeedback.click();
    await expect(body.getByText('Make it B2', { exact: true })).toBeVisible();
    await expect(body.getByText('Your text at B2', { exact: true })).toBeVisible();
    await expect(body.getByText(/How you did \(estimate\)/)).toBeVisible();
    // The same sentence also labels the summary, so check the main-point explanation specifically.
    await expect(body.getByRole('region', { name: 'Fix these first' }).getByText('Careful: Spanish un camping means a campsite.')).toBeVisible();
    await expect(body.getByText('A better way to say it')).toHaveCount(0);
    // Capitals are only a closing note, never a main point.
    await expect(body.getByText('Remember capital letters for I, names and the start of sentences.')).toBeVisible();

    // The model action must restore the learner's own Draft 1, not the model.
    const box = body.locator('textarea').first();
    await openStep(flow, 'draft1');
    // Draft 1 counted, so it is for reading only.
    await expect(body.getByTestId('draft-1-saved')).toHaveText(DRAFT_1);
    await expect(body.locator('textarea')).toHaveCount(0);
    const model = body.getByRole('region', { name: 'Model answer' });
    await openStep(flow, 'compare');
    await chooseTwoNoticingPoints(body);
    await model.getByRole('button', { name: 'Improve it', exact: true }).click();
    // The reminders come first, with the focus on their heading; then the box.
    await expect.poll(() => openStepKey(flow)).toBe('selfCheck');
    await expect(stepHeading(flow)).toBeFocused();
    await openStep(flow, 'draft2');
    await expect(box).toHaveValue(DRAFT_1);
    await expect(box).toBeVisible();
    await expect(body.getByText('Your Draft 1 is in the box. Change it, then press Check and save Draft 2.', { exact: true })).toBeVisible();
    // Draft 2: a changed text is required, then it is checked and kept as a second draft.
    await box.fill(DRAFT_2);
    await body.getByRole('button', { name: 'Check and save Draft 2' }).click();
    await expect.poll(() => calls.length).toBe(2);
    expect(calls[1].revisedFrom).toBe('11111111-2222-4333-8444-555555555551');

    const tabs = body.getByRole('tab');
    await expect(tabs).toHaveCount(2);
    await openStep(flow, 'feedback');
    await expect(body.getByRole('tab', { name: 'Draft 2' })).toHaveAttribute('aria-selected', 'true');
    await expect(body.getByTestId('band-changes')).toContainText('Went up: Easy to follow?: 2 → 3');
    await expect(body.getByTestId('band-changes')).toContainText('Went down: Grammar and words: 5 → 4');
    await expect(body.getByTestId('band-changes')).not.toContainText('Went up: Grammar and words: 5 → 4');
    await expect(body.getByTestId('revision-complete')).toHaveText('Done ✓ Both drafts are saved — see them in My work');
    await expect(body.getByTestId('revision-complete').getByRole('link', { name: 'My work' })).toHaveAttribute('href', '/portfolio');
    await expect(body.locator('textarea')).toHaveCount(0);
    await expect(model.getByRole('button', { name: 'Improve it', exact: true })).toHaveCount(0);
    const empty = body.getByTestId('writing-feedback');
    await expect(empty.getByText('No corrections needed')).toBeVisible();
    // Task 48a: the draft is shown unchanged, with nothing highlighted.
    await expect(empty.getByRole('region', { name: 'Corrected' })).toContainText(DRAFT_2);
    await expect(empty.getByRole('region', { name: 'Corrected' }).locator('mark')).toHaveCount(0);
    await expect(empty.getByText('Your text at B2', { exact: true })).toHaveCount(0);
    await expect(empty.getByText('Highlighted words are the changes.')).toHaveCount(0);
    // New words are highlighted in the changed text.
    await expect(body.locator('mark[data-change="added"]').first()).toBeVisible();

    await body.getByRole('tab', { name: 'Draft 1' }).click();
    await expect(body.getByRole('tab', { name: 'Draft 1' })).toHaveAttribute('aria-selected', 'true');
    await expect(body.getByText('Fix these in Draft 2', { exact: true })).toBeVisible();
  } finally {
    await releaseTestUser(admin, user.id);
  }
});

test('the skip reason is saved through the real route and shows on My work, counted as with help', async ({ page }) => {
  test.skip(!url || !key, 'the isolated E2E project is required');
  const admin = createClient(url, key, { auth: { persistSession: false } });
  const user = await acquireTestUser(admin, 'writing-revision-skip');

  try {
    // Week 1 is open to this new learner; a later week is refused until they reach it.
    const first = await admin.from('writing_submissions').insert({
      user_id: user.id, week_number: 1, source: 'week', body: DRAFT_1,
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
      feedback: { summary: 'A clear account.', corrected: DRAFT_1_CORRECTED, areas: areas(2, 5) },
    }).select('id').single();
    expect(first.error).toBeNull();

    const second = await admin.from('writing_submissions').insert({
      user_id: user.id, week_number: 4, source: 'week', body: DRAFT_2,
      word_count: 33, status: 'evaluated', revised_from: first.data.id,
      feedback: {
        summary: 'A clearer account.', corrected: DRAFT_2,
        b2Upgrades: [{ original: 'a festival', b2: 'a festival, which is held every July', reason: 'Relative clause.' }],
        b2Text: DRAFT_2, areas: areas(3, 4),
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
    await expect(pair.getByTestId('portfolio-band-changes')).toContainText('Went up: Easy to follow?: 2 → 3');
    await expect(pair.getByTestId('portfolio-band-changes')).toContainText('Went down: Grammar and words: 5 → 4');
    await expect(pair.getByTestId('portfolio-band-changes')).not.toContainText('Went up: Grammar and words: 5 → 4');
    await expect(pair).toContainText('How you did (estimate)');
    await expect(pair.getByText('Make it B2', { exact: true })).toBeVisible();
    await expect(pair.getByText('Your text at B2', { exact: true })).toBeVisible();
  } finally {
    await releaseTestUser(admin, user.id);
  }
});

test('saved weekly Draft 1 can be improved after reload, and a linked saved Draft 2 restores Done', async ({ page }) => {
  test.skip(!url || !key, 'the isolated E2E project is required');
  const admin = createClient(url, key, { auth: { persistSession: false } });
  const user = await acquireTestUser(admin, 'writing-revision-reload');
  try {
    const first = await admin.from('writing_submissions').insert({
      user_id: user.id, week_number: 4, source: 'week', body: DRAFT_1,
      word_count: 26, status: 'evaluated',
      feedback: { summary: 'A clear account.', corrected: DRAFT_1_CORRECTED, b2Upgrades: [], areas: areas(2, 5) },
      corrections: firstDraftResponse().corrections,
    }).select('id').single();
    expect(first.error).toBeNull();
    const marker = await admin.from('week_output_submissions').upsert(
      { user_id: user.id, week_number: 4, skill: 'writing' },
      { onConflict: 'user_id,week_number,skill' },
    );
    expect(marker.error).toBeNull();

    await signIn(page, user);
    await page.goto('/week/4/writing');
    const body = page.locator('#writing-practice-body');
    const box = body.locator('textarea').first();
    const model = body.getByRole('region', { name: 'Model answer' });
    const flow = stepFlow(body);
    await openStep(flow, 'compare');
    await expect(model.getByRole('button', { name: 'Improve it' })).toBeVisible();
    await chooseTwoNoticingPoints(body);
    await model.getByRole('button', { name: 'Improve it' }).click();
    await expect.poll(() => openStepKey(flow)).toBe('selfCheck');
    await openStep(flow, 'draft2');
    await expect(box).toHaveValue(DRAFT_1);
    await expect(box).toBeVisible();
    await expect(body.getByText('Your Draft 1 is in the box. Change it, then press Check and save Draft 2.')).toBeVisible();

    const second = await admin.from('writing_submissions').insert({
      user_id: user.id, week_number: 4, source: 'week', body: DRAFT_2,
      word_count: 33, status: 'evaluated', revised_from: first.data.id,
      feedback: { summary: 'A clear revision.', corrected: DRAFT_2, b2Upgrades: [], b2Text: DRAFT_2, areas: areas(3, 4) },
    }).select('id').single();
    expect(second.error).toBeNull();
    // The page sends the restored words to the server again shortly after it
    // opens. Let that save finish, so the draft written below is the newest one.
    const resaved = page.waitForResponse((response) => response.url().endsWith('/api/writing/draft') && response.request().method() === 'POST');
    await page.reload();
    await expect(body.getByTestId('revision-complete')).toHaveText('Done ✓ Both drafts are saved — see them in My work');
    await expect(body.getByTestId('revision-complete').getByRole('link', { name: 'My work' })).toHaveAttribute('href', '/portfolio');
    await expect(body.locator('textarea')).toHaveCount(0);
    await expect(model.getByRole('button', { name: 'Improve it' })).toHaveCount(0);
    await openStep(flow, 'feedback');
    // A2: band changes are under "More feedback" (collapsed by default).
    const moreFeedback = body.getByRole('button', { name: 'More feedback' });
    if (await moreFeedback.count() > 0 && (await moreFeedback.getAttribute('aria-expanded')) !== 'true') await moreFeedback.click();
    await expect(body.getByTestId('band-changes')).toContainText('Went down: Grammar and words: 5 → 4');
    await expect(body.getByTestId('writing-feedback')).toContainText('No corrections needed');

    // A newer, different offline draft must not be hidden by the saved pair.
    expect((await resaved).status()).toBe(200);
    const newer = 'A new piece that I have not checked yet.';
    const hydrationErrors = [];
    page.on('pageerror', (error) => { if (/hydrat/i.test(error.message)) hydrationErrors.push(error.message); });
    await page.evaluate((text) => localStorage.setItem('fluency:writing-draft:week:4', JSON.stringify({
      text, planNotes: [], updatedAt: new Date().toISOString(),
    })), newer);
    await page.reload();
    await expect(body.locator('textarea').first()).toHaveValue(newer);
    await openStep(flow, 'draft1');
    await expect(body.getByRole('button', { name: 'Check and save Draft 1' })).toBeEnabled();
    await expect(body.getByTestId('revision-complete')).toHaveCount(0);
    expect(hydrationErrors).toEqual([]);
  } finally {
    await releaseTestUser(admin, user.id);
  }
});

test('checking waits for an in-flight autosave and keeps a failed check retryable', async ({ page }) => {
  test.skip(!url || !key, 'the isolated E2E project is required');
  const admin = createClient(url, key, { auth: { persistSession: false } });
  const user = await acquireTestUser(admin, 'writing-autosave-before-check');
  let releaseSave = () => {};
  const saveGate = new Promise((resolve) => { releaseSave = resolve; });
  let checks = 0;
  try {
    await signIn(page, user);
    await page.route('**/api/writing/draft', async (route) => {
      await saveGate;
      await route.fulfill({ json: { updatedAt: new Date().toISOString() } });
    });
    await page.route('**/api/writing/correct', async (route) => {
      checks += 1;
      await route.fulfill({ json: { ...firstDraftResponse(), saved: false, savingFailed: true, submissionId: null, modelAnswer: null, weekRecorded: false } });
    });
    await page.goto('/labs/writing?week=1');
    const writing = page.locator('#writing');
    const box = writing.locator('textarea');
    const saveStarted = page.waitForRequest('**/api/writing/draft');
    await box.fill(DRAFT_1);
    await saveStarted;
    await writing.getByRole('button', { name: 'Check and save Draft 1' }).click();
    await expect(box).toBeDisabled();
    await expect(writing.getByRole('button', { name: 'Checking…' })).toBeDisabled();
    expect(checks).toBe(0, 'the check must not overtake an in-flight draft save');
    releaseSave();
    await expect(writing.getByRole('alert')).toContainText(LEARNER_MESSAGES.saveFailed);
    await expect(box).toHaveValue(DRAFT_1);
    await expect(box).toBeEnabled();
    await expect(writing.getByRole('button', { name: 'Check and save Draft 1' })).toBeEnabled();
    expect(checks).toBe(1);
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('fluency:writing-draft:week:1') || 'null'));
    expect(stored.text).toBe(DRAFT_1);
  } finally {
    releaseSave();
    await releaseTestUser(admin, user.id);
  }
});
