import { expect as baseExpect, test } from './helpers/isolated-test.mjs';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { assertE2ESupabaseApiTarget } from '../../scripts/assert-e2e-supabase-target.mjs';
import { acquireTestUser, releaseTestUser } from '../../scripts/lib/e2e-user-pool.mjs';
import { finishAfterAiFailure, finishUnheard } from '../../lib/b1b2/week-speaking-checks.mjs';
import { NOT_HEARD_MESSAGE } from '../../lib/b1b2/speaking-feedback.mjs';
import { canUseReadingGateFixture, signInExistingLearnerForE2E } from './helpers/reading-gate.mjs';
import { openStep, openStepKey } from './helpers/phone-steps.mjs';
import { openWeekTask } from './helpers/week-tasks.mjs';

/**
 * When the check goes wrong, the learner never pays for it: a recording we could
 * not hear can be made again at once, and an answer the AI could not check is
 * never marked wrong. Only the paid calls are fakes. Storage, RLS and SQL are
 * real, and so is the Review route: this server has no AI key, which is the same as
 * an AI that is down. The mediation route is covered by mediation.test.mjs.
 */

const expect = baseExpect.configure({ timeout: 20_000 });
test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });

const canUseFixture = Boolean(
  process.env.E2E_SUPABASE_URL && process.env.E2E_SUPABASE_SERVICE_ROLE_KEY && canUseReadingGateFixture,
);

async function withLearner(page, name, body) {
  test.skip(!canUseFixture, 'Isolated E2E Supabase admin credentials are unavailable.');
  test.setTimeout(180_000);
  const target = assertE2ESupabaseApiTarget();
  const admin = createClient(target.projectUrl, target.serviceRoleKey, { auth: { persistSession: false } });
  const learner = await acquireTestUser(admin, name);
  try {
    await signInExistingLearnerForE2E(page, learner);
    await body(admin, learner);
  } finally { await releaseTestUser(admin, learner.id); }
}

async function fakeMicrophone(page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }) } });
    window.AudioContext = class {
      constructor() { this.state = 'running'; }
      createAnalyser() { return { fftSize: 64, frequencyBinCount: 32, getByteFrequencyData() {} }; }
      createMediaStreamSource() { return { connect() {} }; }
      close() { this.state = 'closed'; return Promise.resolve(); }
    };
    window.MediaRecorder = class {
      static isTypeSupported(type) { return type.startsWith('audio/webm'); }
      constructor() { this.mimeType = 'audio/webm'; this.state = 'inactive'; }
      start() { this.state = 'recording'; }
      stop() {
        this.state = 'inactive';
        this.ondataavailable?.({ data: new Blob(['synthetic recording'], { type: 'audio/webm' }) });
        this.onstop?.();
      }
    };
  });
}

const FEEDBACK = {
  transcript: 'I worked in a shop and then I moved to a new city.',
  improvedResponse: "I worked in a shop. Since then, I've met friendly neighbours.",
  highlights: [], wordsToBetter: null, showExampleFirst: false, cuePoints: [], soundTips: [],
  areas: {
    grammar_and_vocabulary: { score: 4, strength: 'Clear past simple verbs.', improvement: 'Add present perfect.' },
    discourse_management: { score: 4, strength: 'A clear order.', improvement: 'Use although.' },
    pronunciation: null, interactive_communication: null,
  },
  fluency: { wordCount: 22, seconds: 31, wordsPerMinute: 43, pauses: 1 },
};

/** The next checks end as `outcomes` says, through the same SQL and the same helpers as the real route. */
async function fakeChecks(page, admin, userId, outcomes) {
  await page.route('**/api/week/speaking/check', async (route) => {
    const { takeId } = route.request().postDataJSON();
    const checkId = randomUUID();
    const take = await admin.from('week_speaking_takes').select('kind').eq('id', takeId).eq('user_id', userId).single();
    if (take.error) throw take.error;
    const reserved = await admin.rpc('reserve_week_speaking_check', { p_user_id: userId, p_take_id: takeId, p_check_id: checkId });
    if (reserved.error) throw reserved.error;
    const check = { userId, checkId, takeId };
    const outcome = outcomes.shift();
    if (outcome === 'unheard') {
      await finishUnheard(admin, { ...check, weekNumber: 1, kind: take.data.kind });
      await route.fulfill({ status: 422, json: { error: NOT_HEARD_MESSAGE } });
    } else if (outcome === 'ai-failed') {
      await finishAfterAiFailure(admin, check);
      await route.fulfill({ status: 503, json: { error: 'We can’t check your work right now.' } });
    } else {
      const finished = await admin.rpc('finish_week_speaking_check', {
        p_user_id: userId, p_check_id: checkId, p_status: 'succeeded', p_transcript: FEEDBACK.transcript, p_feedback: FEEDBACK,
      });
      if (finished.error || !finished.data) throw finished.error || new Error('Could not finish the fake check');
      await route.fulfill({ status: 200, json: { ...FEEDBACK, takeId, weekRecorded: take.data.kind === 'first' ? true : null } });
    }
  });
}

/** What the weekly speaking task has used: checks this week, and later tries. */
async function used(admin, userId) {
  const { data, error } = await admin.from('week_speaking_flows').select('checks_used, retry_count').eq('user_id', userId).eq('week_number', 1).single();
  if (error) throw error;
  return { checks: data.checks_used, laterTries: data.retry_count };
}

async function record(step, name) {
  await step.getByRole('button', { name, exact: true }).click();
  await step.getByRole('button', { name: 'Stop recording', exact: true }).click();
}

test('try 2 with no speech: record again at once, it is still try 2, and no check is used', async ({ page }) => {
  await withLearner(page, 'fair-short-try', async (admin, learner) => {
    await fakeMicrophone(page);
    await fakeChecks(page, admin, learner.id, ['ok', 'unheard', 'unheard', 'ok']);
    await page.goto('/week/1/speaking');
    await openWeekTask(page, 'speaking-practice');
    const flow = page.locator('[data-step-flow="week-1-speaking"]');
    await openStep(flow, 'try1');
    const try1 = flow.locator('[data-step-key="try1"]');
    await record(try1, 'Record try 1');
    await try1.getByRole('button', { name: 'Keep and check this recording', exact: true }).click();
    await expect.poll(() => openStepKey(flow)).toBe('feedback');
    await flow.getByRole('button', { name: 'Next: Record try 2' }).click();
    const try2 = flow.locator('[data-step-key="try2"]');

    // Twice in a row: no number of short tries may lock the learner out.
    for (let turn = 0; turn < 2; turn += 1) {
      await record(try2, 'Record try 2');
      await expect(page.getByRole('alert').filter({ hasText: "We didn't hear enough. Please record again." })).toBeVisible();
      await expect(try2.getByRole('button', { name: 'Record try 2', exact: true })).toBeEnabled();
      await expect.poll(() => used(admin, learner.id)).toEqual({ checks: 1, laterTries: 0 });
    }
    // A reload does not bring the short try back as "Try 2" or as an unfinished check.
    await page.reload();
    await openWeekTask(page, 'speaking-practice');
    await openStep(flow, 'try2');
    await expect(try2.getByRole('heading', { name: 'Try 2', exact: true })).toHaveCount(0);

    await record(try2, 'Record try 2');
    await expect(try2.getByRole('button', { name: 'Record try 3', exact: true })).toBeVisible();
    await expect.poll(() => used(admin, learner.id)).toEqual({ checks: 2, laterTries: 1 });
  });
});

test('an AI failure never uses a weekly check, and the learner can finish later', async ({ page }) => {
  await withLearner(page, 'fair-ai-down', async (admin, learner) => {
    await fakeMicrophone(page);
    // More failures than the five weekly checks, then the AI is back.
    const failures = 6;
    await fakeChecks(page, admin, learner.id, [...Array(failures).fill('ai-failed'), 'ok']);
    await page.goto('/week/1/speaking');
    await openWeekTask(page, 'speaking-practice');
    const flow = page.locator('[data-step-flow="week-1-speaking"]');
    await openStep(flow, 'try1');
    const try1 = flow.locator('[data-step-key="try1"]');
    await record(try1, 'Record try 1');
    const check = try1.getByRole('button', { name: 'Keep and check this recording', exact: true });
    for (let failure = 1; failure <= failures; failure += 1) {
      const answered = page.waitForResponse('**/api/week/speaking/check');
      await check.click();
      expect((await answered).status()).toBe(503);
      await expect(page.getByRole('alert').filter({ hasText: 'We can’t check your work right now.' })).toBeVisible();
      await expect.poll(async () => (await used(admin, learner.id)).checks).toBe(0);
      await expect(check).toBeEnabled();
    }
    // Later, on a new visit: the same recording is still there to check.
    await page.reload();
    await openWeekTask(page, 'speaking-practice');
    await openStep(flow, 'try1');
    await check.click();
    await expect.poll(() => openStepKey(flow)).toBe('feedback');
    expect(await used(admin, learner.id)).toEqual({ checks: 1, laterTries: 0 });
  });
});

test('Review with the AI down: never marked wrong, and the learner chooses the result', async ({ page }) => {
  await withLearner(page, 'fair-review', async (admin, learner) => {
    const seeded = await admin.from('error_review_cards').insert({
      user_id: learner.id, category: 'other', prompt_sentence: 'She suggested me to take the train.',
      corrected_sentence: 'She suggested taking the train.', explanation: 'After "suggest", use the -ing form.',
      due_at: new Date(Date.now() - 300_000).toISOString(), reps: 1, lapses: 0, interval_days: 0, stability: 1, difficulty: 5, fsrs_state: 2,
    }).select('id').single();
    if (seeded.error) throw seeded.error;
    const card = async () => (await admin.from('error_review_cards').select('reps, lapses, due_at').eq('id', seeded.data.id).single()).data;
    const before = await card();

    await page.goto('/review');
    // Also correct, but not the card's own sentence: only the AI could say so.
    await page.getByLabel('Your corrected sentence').fill('She suggested that I take the train.');
    await page.getByRole('button', { name: /Check my answer/i }).click();

    const box = page.getByTestId('review-unchecked');
    await expect(box).toContainText('We couldn’t check your answer. Compare it with this one:');
    await expect(box).toContainText('She suggested that I take the train.');
    await expect(page.getByText('She suggested taking the train.', { exact: true })).toBeVisible();
    await expect(page.getByText('One correct answer', { exact: true })).toBeVisible();
    await expect(page.getByText('Your answer can be different and still be correct.', { exact: true })).toBeVisible();
    await expect(page.getByText(/Not quite|This card comes back once more/)).toHaveCount(0);
    for (const name of [/^Again/, /^Hard/, /^Good/, /^Easy/]) await expect(page.getByRole('button', { name })).toBeVisible();
    // Nothing is scheduled until the learner chooses.
    expect(await card()).toEqual(before);

    const saved = page.waitForResponse((res) => new URL(res.url()).pathname === '/api/srs/review');
    await page.getByRole('button', { name: /^Good/ }).click();
    expect((await saved).ok()).toBe(true);
    const after = await card();
    expect([after.reps, after.lapses]).toEqual([2, 0]);
    expect(new Date(after.due_at).getTime()).toBeGreaterThan(Date.now());
  });
});

test('mediation with the AI down says so, and shows no invented notes', async ({ page }) => {
  await withLearner(page, 'fair-mediation', async () => {
    // What the real route returns when the answer is saved but the AI failed.
    await page.route('**/api/mediation/feedback', (route) => route.fulfill({ json: {
      unavailable: true, criteria: [], readerNeed: '', feedback: '', suggestion: '', attemptId: randomUUID(), saved: true, needsReview: true, reviewReason: 'low_ai_confidence',
    } }));
    await page.goto('/review?week=4');
    await page.getByRole('button', { name: 'Type instead' }).click();
    await page.getByPlaceholder(/^Write your /).fill('The museum is open until six and it is free on Sundays.');
    await page.getByRole('button', { name: 'Get mediation feedback' }).click();
    await expect(page.getByTestId('mediation-unavailable')).toHaveText('We can’t give you feedback right now. Your answer is saved, and your teacher can read it.');
    await expect(page.getByText(/Did the reader get what they need|Next time:/)).toHaveCount(0);
  });
});
