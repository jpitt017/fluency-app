import { expect as baseExpect, test } from './helpers/isolated-test.mjs';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { assertE2ESupabaseApiTarget } from '../../scripts/assert-e2e-supabase-target.mjs';
import { acquireTestUser, releaseTestUser } from '../../scripts/lib/e2e-user-pool.mjs';
import { canUseReadingGateFixture, signInExistingLearnerForE2E } from './helpers/reading-gate.mjs';
import { backButton, stepHeading, stepInList } from './helpers/phone-steps.mjs';
import { advanceStep, openWeekTask } from './helpers/week-tasks.mjs';
import { SPEAKING_STEP_LABELS, WRITING_STEP_LABELS } from '../../lib/curriculum/learner-steps.mjs';

/**
 * Task 27: the speaking and writing tasks, one step at a time on a phone.
 *
 * A phone used to scroll one long column: plan, warm-up, record, feedback,
 * another try, the discussion, the model. These tests walk the steps at 375 px
 * in the two engines the report names — Android Chrome and iPhone WebKit — and
 * pin what the learner asked for: each step is reachable with Next, a reload
 * returns to the first unfinished step, "Record try 2" is visible after try 1
 * without scrolling, no step is more than about two screens, the writing boxes
 * are big enough to type in, and the signed-out header shows the placement
 * link. Screenshots of every step are saved for the CI artifact.
 *
 * The real capture, Storage, RLS and SQL run; only the paid provider call is
 * stubbed, exactly as week-speaking-feedback.spec.mjs does it.
 */

const expect = baseExpect.configure({ timeout: 20_000 });
// The app registers an offline service worker on every page; disable it here
// so WebKit requests still pass through Playwright's route interception.
test.use({ serviceWorkers: 'block' });

const canUseFixture = Boolean(
  process.env.E2E_SUPABASE_URL
  && process.env.E2E_SUPABASE_SERVICE_ROLE_KEY
  && canUseReadingGateFixture,
);

/** A 375 px phone: the narrowest width the report names. */
const PHONE = { width: 375, height: 812 };
// Playwright clears `test-results/` at the start of every run, and CI runs the
// screens spec after this one, so the step captures live in their own folder.
const SHOTS = resolve('phone-step-shots/learner-steps-375');
const SPEAKING = '[data-step-flow="week-1-speaking"]';
const WRITING = '[data-step-flow="week-1-writing"]';

async function captureStep(page, key) {
  mkdirSync(SHOTS, { recursive: true });
  const project = test.info().project.name.replace(/[^a-z0-9-]/gi, '');
  await page.screenshot({ path: resolve(SHOTS, `${project}-${key}.png`), fullPage: true });
}

async function fakeMicrophone(page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }) },
    });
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
        this.ondataavailable?.({ data: new Blob(['synthetic phone step recording'], { type: 'audio/webm' }) });
        this.onstop?.();
      }
    };
  });
}

/** Keep real capture, Storage, RLS and SQL; stub only the paid provider check. */
async function fakeSpeakingCheck(page, admin, userId) {
  await page.route('**/api/week/speaking/check', async (route) => {
    const { takeId } = route.request().postDataJSON();
    const take = await admin.from('week_speaking_takes')
      .select('kind,sequence,source_take_id').eq('id', takeId).eq('user_id', userId).single();
    if (take.error) throw take.error;
    const checkId = randomUUID();
    const reserved = await admin.rpc('reserve_week_speaking_check', {
      p_user_id: userId, p_take_id: takeId, p_check_id: checkId,
    });
    if (reserved.error) {
      return route.fulfill({ status: 409, json: { error: 'No checks remain.' } });
    }
    const transcript = take.data.kind === 'first'
      ? 'Before last year I worked in a small shop, and when I moved to a new city, I did not know anyone.'
      : "Since then, I've made friends and I am happier now.";
    const feedback = {
      transcript,
      improvedResponse: "Before last year, I worked in a small shop. Since then, I've met friendly neighbours.",
      highlights: [{ substring: "Since then, I've", label: 'Present perfect', explanation: 'Connects the past change to now.' }],
      showExampleFirst: false,
      areas: {
        grammar_and_vocabulary: { score: 4, strength: 'You used "worked" and "moved" clearly for past events.', improvement: 'Add present perfect for results now.' },
        discourse_management: { score: 4, strength: 'Your story follows a clear order.', improvement: 'Use although to join contrasting points.' },
        pronunciation: null,
        interactive_communication: null,
      },
      structure: { original: transcript, upgraded: 'Although I was nervous, I moved to a new city.', explanation: 'Use although to show a contrast.', structure: 'although' },
      cuePoints: [{ label: take.data.kind === 'first' ? 'The change' : 'Now', quote: 'moved' }],
      fluency: { wordCount: 22, seconds: 31, wordsPerMinute: 43, pauses: 1 },
      soundTips: [{ word: 'moved', label: 'Past ending /d/', tip: 'Here -ed sounds like /d/.' }],
      // A1 ②: first-take feedback always carries a concrete fix to try next.
      tryTwoFixes: take.data.kind === 'first'
        ? [{ before: 'I did not know anyone', after: "I didn't know anyone there", reason: 'Make it sound more natural and complete.' }]
        : [],
      nextStep: 'Use one present perfect sentence about the result now.',
    };
    const finished = await admin.rpc('finish_week_speaking_check', {
      p_user_id: userId, p_check_id: checkId, p_status: 'succeeded', p_transcript: transcript, p_feedback: feedback,
    });
    if (finished.error || !finished.data) throw finished.error || new Error('Could not finish the fake check');
    await route.fulfill({
      status: 200,
      json: { ...feedback, takeId, weekRecorded: take.data.kind === 'first' ? true : null },
    });
  });
}

const WRITING_AREAS = {
  content: { score: 3, strength: 'You covered the change.', improvement: 'Add one more detail.' },
  communicative_achievement: { score: 3, strength: 'A friendly tone.', improvement: 'Add a greeting.' },
  organisation: { score: 3, strength: 'Clear paragraphs.', improvement: 'Use linkers.' },
  language: { score: 3, strength: 'Clear sentences.', improvement: 'Check articles.' },
};

const DRAFT_1 = 'Three years ago I moved to a new city for work. At first I did not know anyone here.';

const DRAFT_2 = 'Three years ago I moved to a new city for work. At first I did not know anyone here, although I soon met my neighbours.';

/** Stub only the paid evaluation; keep successful weekly saves reloadable. */
async function fakeWritingCheck(page, admin, userId) {
  let checks = 0;
  await page.route('**/api/writing/correct', async (route) => {
    checks += 1;
    const payload = route.request().postDataJSON();
    const second = checks > 1 || Boolean(payload.revisedFrom);
    const text = String(payload.text ?? '');
    const wordCount = text.trim().split(/\s+/).filter(Boolean).length;
    const weekNumber = Number(payload.weekNumber ?? 1);
    const feedback = {
      summary: 'Your story is clear. Watch the tense in the second sentence.',
      corrected: text,
      correctedAvailable: true,
      b2Upgrades: [],
      b2Text: text,
      closingNote: 'British spelling: realised, organised, colour.',
      notes: [],
      areas: WRITING_AREAS,
      wordCount,
      contentCappedUnder100: false,
      wordCountTip: null,
    };
    const inserted = await admin.from('writing_submissions').insert({
      user_id: userId,
      source: 'week',
      week_number: weekNumber,
      ...(payload.revisedFrom ? { revised_from: payload.revisedFrom } : {}),
      body: text,
      word_count: wordCount,
      task_response: WRITING_AREAS.content.score,
      organisation: WRITING_AREAS.organisation.score,
      grammar_accuracy: WRITING_AREAS.language.score,
      lexical_range: WRITING_AREAS.language.score,
      style: WRITING_AREAS.communicative_achievement.score,
      corrections: [],
      feedback,
      status: 'evaluated',
      ai_model: 'playwright-fixture',
      evaluated_at: new Date().toISOString(),
    }).select('id').single();
    if (inserted.error) throw inserted.error;
    // The isolated test learner may have a restored draft from an earlier
    // check. A counted submission is authoritative, so remove only this test
    // user's Week 1 draft before the reload assertion.
    const clearedDraft = await admin.from('writing_drafts').delete()
      .eq('user_id', userId).eq('source', 'week').eq('week_number', weekNumber);
    if (clearedDraft.error) throw clearedDraft.error;
    const marker = await admin.from('week_output_submissions').upsert(
      { user_id: userId, week_number: weekNumber, skill: 'writing' },
      { onConflict: 'user_id,week_number,skill' },
    );
    if (marker.error) throw marker.error;

    await route.fulfill({
      json: {
        submissionId: inserted.data.id,
        saved: true,
        savingFailed: false,
        weekRecorded: true,
        modelAnswer: 'When things changed, I found a new way to feel at home.',
        corrected: text,
        corrections: [],
        b2Upgrades: [],
        b2Text: text,
        closingNote: feedback.closingNote,
        feedback: feedback.summary,
        notes: [],
        areas: WRITING_AREAS,
        wordCount,
        contentCappedUnder100: false,
        wordCountTip: null,
        passed: second,
      },
    });
  });
}

/** The step that is open on the phone: the flow's own data attribute. */
async function openStepKey(flow) {
  return flow.locator('[data-step-open="true"]').first().getAttribute('data-step-key');
}

/** Wait until smooth scrolling and the writing box's geometry have settled. */
async function waitForStablePosition(locator) {
  await locator.evaluate(async (element) => {
    const position = () => {
      const rect = element.getBoundingClientRect();
      return [window.scrollX, window.scrollY, rect.x, rect.y, rect.width, rect.height];
    };
    let previous = position();
    let stableFrames = 0;
    for (let frame = 0; frame < 180; frame += 1) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const current = position();
      if (current.every((value, index) => value === previous[index])) stableFrames += 1;
      else stableFrames = 0;
      if (stableFrames >= 4) return;
      previous = current;
    }
    throw new Error('Timed out waiting for the writing box to stop moving');
  });
}

async function goToStep(flow, key, max = 10) {
  for (let attempt = 0; attempt < max; attempt += 1) {
    if ((await openStepKey(flow)) === key) return;
    const next = flow.getByRole('button', { name: /^Next: / });
    if (!(await next.isVisible().catch(() => false))) break;
    await next.click();
  }
  await expect.poll(() => openStepKey(flow)).toBe(key);
}

test('the signed-out header keeps Level test visible at 375 px', async ({ page }) => {
  await page.setViewportSize(PHONE);
  for (const path of ['/', '/login']) {
    await page.goto(path);
    const link = page.locator('header').getByRole('link', { name: 'Level test', exact: true });
    await expect(link).toBeVisible();
    await expect(link).toBeInViewport();
    expect((await link.boundingBox()).height).toBeGreaterThanOrEqual(44);
  }
});

test('speaking at 375 px: every step with Next, a reload back to the first unfinished step, and Record try 2 in view', async ({ page }) => {
  test.skip(!canUseFixture, 'Isolated E2E Supabase admin credentials are unavailable.');
  test.setTimeout(240_000);
  const target = assertE2ESupabaseApiTarget();
  const admin = createClient(target.projectUrl, target.serviceRoleKey, { auth: { persistSession: false } });
  const learner = await acquireTestUser(admin, 'phone-steps-speaking');

  try {
    await page.setViewportSize(PHONE);
    await fakeMicrophone(page);
    await signInExistingLearnerForE2E(page, learner);
    await fakeSpeakingCheck(page, admin, learner.id);

    await page.goto('/week/1/speaking');
    await openWeekTask(page, 'speaking-practice');
    const flow = page.locator(SPEAKING);
    await expect(flow).toBeVisible();

    // One step at a time: step 1 is open, everything else is closed.
    await expect(flow.locator('[data-step-open="true"]')).toHaveCount(1);
    // The total is the final one from the start, and nothing else on the page counts parts.
    await expect(stepHeading(flow)).toHaveText(`Step 1 of 6 · ${SPEAKING_STEP_LABELS.plan}`);
    await expect(page.getByRole('progressbar', { name: 'Step 1 of 6', exact: true })).toBeVisible();
    await expect(flow.getByText(/\d parts/)).toHaveCount(0);
    // The steps that come later are listed, but they cannot be opened yet.
    await flow.getByRole('button', { name: 'All steps', exact: true }).click();
    for (const name of ['3. Feedback, opens later', '5. Compare with the model, opens later', '6. Finish, opens later']) {
      const step = flow.getByRole('button', { name, exact: true });
      await expect(step).toBeDisabled();
      await expect(step.getByText('Opens later', { exact: true })).toBeVisible();
    }
    await flow.getByRole('button', { name: 'All steps', exact: true }).click();
    expect(await openStepKey(flow)).toBe('plan');
    const routePhrase = flow.getByRole('list', { name: 'Speaking plan' }).getByText("When I moved / started…, I'd never… before.");
    await expect(routePhrase).toBeVisible();
    const phraseLayout = await routePhrase.evaluate((el) => ({
      overflow: el.scrollWidth > el.clientWidth,
      whiteSpace: getComputedStyle(el).whiteSpace,
      textOverflow: getComputedStyle(el).textOverflow,
    }));
    expect(phraseLayout).toEqual({ overflow: false, whiteSpace: 'normal', textOverflow: 'clip' });
    await captureStep(page, 'speaking-1-plan');

    // The optional warm-up sits before the Part 2 plan in the page order and
    // does not add a counted progress step. It is available with Back.
    const warmupPrecedesPlan = await flow.locator('[data-step-key="part1"]').evaluate((element) => Boolean(
      element.compareDocumentPosition(document.querySelector('[data-step-key="plan"]')) & Node.DOCUMENT_POSITION_FOLLOWING,
    ));
    expect(warmupPrecedesPlan).toBe(true);
    await backButton(flow).click();
    await expect.poll(() => openStepKey(flow)).toBe('part1');
    await expect(stepHeading(flow)).toHaveText(/^Optional · /);
    await expect(flow.locator('[data-task-bar]')).toContainText('Optional step');
    await captureStep(page, 'speaking-2-part1');

    // Return to Plan and then continue to Record try 1; the optional warm-up
    // is never inserted between the plan and the recording step.
    await flow.getByRole('button', { name: `Next: ${SPEAKING_STEP_LABELS.plan}` }).click();
    await expect.poll(() => openStepKey(flow)).toBe('plan');
    // The link back to the week is in full below the top bar, not half under it.
    await expect.poll(async () => {
      const [link, header] = await Promise.all([page.getByRole('link', { name: /^← Week 1: / }).boundingBox(), page.getByRole('banner').boundingBox()]);
      return link.y >= header.y + header.height;
    }).toBe(true);
    await flow.getByRole('button', { name: `Next: ${SPEAKING_STEP_LABELS.try1}` }).click();
    await expect.poll(() => openStepKey(flow)).toBe('try1');
    const record = flow.locator('#week-1-speaking-step-try1').getByRole('button', { name: 'Record try 1', exact: true });
    await expect(record).toBeVisible();
    await expect(record).toBeInViewport();
    await captureStep(page, 'speaking-3-try1');

    // Record try 1 and keep it; the feedback step follows on its own.
    await record.click();
    const try1 = flow.locator('#week-1-speaking-step-try1');
    await try1.getByRole('button', { name: 'Stop recording', exact: true }).click();
    const keep = try1.getByRole('button', { name: 'Keep and check this recording', exact: true });
    const [checkResponse] = await Promise.all([
      page.waitForResponse((response) =>
        new URL(response.url()).pathname === '/api/week/speaking/check'
        && response.request().method() === 'POST',
        { timeout: 60_000 },
      ),
      keep.click(),
    ]);
    const checkBody = await checkResponse.json().catch(() => null);
    expect(checkResponse.ok(), `speaking check failed: HTTP ${checkResponse.status()} (${checkBody?.error ?? 'no error detail'})`).toBe(true);
    await expect.poll(() => openStepKey(flow), { timeout: 60_000 }).toBe('feedback');
    await expect(stepHeading(flow)).toHaveText(`Step 3 of 6 · ${SPEAKING_STEP_LABELS.feedback}`);
    // A1/A2 (Task 37): first screen shows ① positive, ② fixes, ③ next action;
    // "More feedback" is collapsed by default at 375 px.
    const moreFeedback = flow.getByRole('button', { name: 'More feedback' }).first();
    await expect(moreFeedback).toBeVisible();
    await expect(moreFeedback).toHaveAttribute('aria-expanded', 'false');
    await expect(flow.getByText(/^Good:/).first()).toBeVisible();
    await expect(flow.getByText(/Fix these in try 2/).first()).toBeVisible();
    await expect(flow.getByRole('button', { name: `Next: ${SPEAKING_STEP_LABELS.try2}` })).toBeVisible();
    await captureStep(page, 'speaking-4-feedback');
    await moreFeedback.click();
    await expect(flow.getByRole('heading', { name: 'One thing to try next time' })).toBeVisible();

    // A reload lands on the first unfinished step: the feedback just read.
    await page.reload();
    await openWeekTask(page, 'speaking-practice');
    await expect(flow.locator('[data-step-open="true"]')).toHaveCount(1);
    await expect.poll(() => openStepKey(flow)).toBe('feedback');

    // Feedback → Record try 2, whose button is on screen without scrolling.
    const next = flow.getByRole('button', { name: `Next: ${SPEAKING_STEP_LABELS.try2}` });
    await expect(next).toBeVisible();
    await next.click();
    await expect.poll(() => openStepKey(flow)).toBe('try2');
    const try2 = flow.locator('#week-1-speaking-step-try2');
    const retry = try2.getByRole('button', { name: 'Record try 2', exact: true });
    await expect(retry).toBeVisible();
    await expect(retry).toBeInViewport();
    const retryBox = await retry.boundingBox();
    expect(retryBox.height).toBeGreaterThanOrEqual(44);
    await captureStep(page, 'speaking-5-try2');
    // The history must be stored by the time the page shows the step as done;
    // storing it later is what made the check below unsteady. The observer
    // reads it in the same moment that the ✓ appears.
    await page.evaluate(() => {
      const steps = document.querySelector('nav[aria-label="Speaking steps"]');
      const isDone = () => [...steps.querySelectorAll('button')].some((button) => /Record try 3.*, done$/.test(button.getAttribute('aria-label') ?? button.textContent));
      new MutationObserver((_changes, observer) => {
        if (!isDone()) return;
        observer.disconnect();
        window.historyWhenDone = localStorage.getItem('fluency:steps:week-1-speaking');
      }).observe(steps, { subtree: true, childList: true, characterData: true, attributes: true });
    });
    await retry.click();
    await try2.getByRole('button', { name: 'Stop recording', exact: true }).click();
    // A saved try gives the step its ✓ and its label names the next try. The
    // new feedback is in this step, so the step stays open.
    const retryRow = await stepInList(flow, 'Record try 3');
    await expect(retryRow).toHaveAccessibleName(/, done$/);
    const seen = await page.evaluate(() => JSON.parse(localStorage.getItem('fluency:steps:week-1-speaking') ?? '[]'));
    expect(seen).toContain('try2');
    expect(JSON.parse(await page.evaluate(() => window.historyWhenDone))).toContain('try2');
    expect(await openStepKey(flow)).toBe('try2');
    await expect(try2.getByRole('heading', { name: 'Try 1', exact: true })).toBeVisible();
    await captureStep(page, 'speaking-5b-try2-saved');

    // Part 3, then the model: every remaining step is one tap away.
    await goToStep(flow, 'part3');
    await expect(stepHeading(flow)).toHaveText(`Step 4 of 6 · ${SPEAKING_STEP_LABELS.part3}`);
    await captureStep(page, 'speaking-6-part3');
    await goToStep(flow, 'model');
    await captureStep(page, 'speaking-7-model');
    await goToStep(flow, 'finish');
    await expect(stepHeading(flow)).toHaveText(`Step 6 of 6 · ${SPEAKING_STEP_LABELS.finish}`);
    await expect(flow.locator('[data-step-open="true"]').getByTestId('end-screen')).toBeVisible();
    // The last step leads out of the task, to Writing or back to the week.
    await expect(flow.getByRole('button', { name: /^Next: / })).toHaveCount(0);
    await expect(flow.locator('[data-task-bar]').getByRole('link', { name: 'Next: Writing →' })).toBeVisible();

    // Back works, and the bar says where the learner is.
    await backButton(flow).click();
    await expect.poll(() => openStepKey(flow)).toBe('model');

    // A finished step has ✓ in the step list, and choosing it reopens it.
    const try1Row = await stepInList(flow, SPEAKING_STEP_LABELS.try1);
    await expect(try1Row).toHaveAccessibleName(/, done$/);
    await try1Row.click();
    await expect.poll(() => openStepKey(flow)).toBe('try1');
    await expect(stepHeading(flow)).toContainText(SPEAKING_STEP_LABELS.try1);

    // No fixed recording bar came back with the steps.
    await expect(page.getByLabel('Speaking recording controls')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  } finally {
    await releaseTestUser(admin, learner.id);
  }
});

test('writing at 375 px: every step, a reload back to the feedback, and boxes that fit a thumb', async ({ page }) => {
  test.skip(!canUseFixture, 'Isolated E2E Supabase admin credentials are unavailable.');
  test.setTimeout(240_000);
  const target = assertE2ESupabaseApiTarget();
  const admin = createClient(target.projectUrl, target.serviceRoleKey, { auth: { persistSession: false } });
  const learner = await acquireTestUser(admin, 'phone-steps-writing');

  try {
    await page.setViewportSize(PHONE);
    // The phone regression is about writing steps, not the login form; seed the
    // verified fixture session without depending on WebKit's auth redirect.
    await signInExistingLearnerForE2E(page, learner);
    await fakeWritingCheck(page, admin, learner.id);

    await page.goto('/week/1/writing');
    await openWeekTask(page, 'writing-practice');
    const flow = page.locator(WRITING);
    await expect(flow).toBeVisible();
    await expect(flow.locator('[data-step-open="true"]')).toHaveCount(1);
    await expect(stepHeading(flow)).toHaveText(`Step 1 of 6 · ${WRITING_STEP_LABELS.plan}`);
    await captureStep(page, 'writing-1-plan');

    // Plan → Draft 1.
    await flow.getByRole('button', { name: `Next: ${WRITING_STEP_LABELS.draft1}` }).click();
    await expect.poll(() => openStepKey(flow)).toBe('draft1');

    const box = flow.getByTestId('writing-box');
    await expect(box).toBeVisible();
    const shape = await box.evaluate((element) => {
      const style = window.getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return {
        fontSize: Number.parseFloat(style.fontSize),
        lineHeight: Number.parseFloat(style.lineHeight),
        height: rect.height,
        width: rect.width,
      };
    });
    // 16 px so an iPhone does not zoom the page when the box takes focus.
    expect(shape.fontSize).toBeGreaterThanOrEqual(16);
    // At least eight lines, and the full phone width.
    expect(shape.height / shape.lineHeight).toBeGreaterThanOrEqual(7.5);
    expect(shape.width).toBeGreaterThanOrEqual(PHONE.width * 0.8);

    // It grows with the writing instead of scrolling inside a small box.
    await box.fill('One line.');
    const shortHeight = (await box.boundingBox()).height;
    await box.fill(Array.from({ length: 14 }, (_, index) => `This is line ${index + 1} of a longer draft.`).join('\n'));
    const longHeight = (await box.boundingBox()).height;
    expect(longHeight).toBeGreaterThan(shortHeight + 40);

    // The word count and Check button stay directly below the box. Let the
    // flow's smooth scroll finish before reading any rectangles, then keep the
    // original strict geometry assertions unchanged.
    const wordCount = page.getByText(/^\d+ words?$/).first();
    const check = flow.getByRole('button', { name: 'Check and save Draft 1' });
    await expect(wordCount).toBeVisible();
    await expect(check).toBeVisible();
    await waitForStablePosition(box);
    const [boxRect, countRect, checkRect] = await Promise.all([
      box.boundingBox(),
      wordCount.boundingBox(),
      check.boundingBox(),
    ]);
    expect(countRect.y).toBeGreaterThanOrEqual(boxRect.y + boxRect.height - 1);
    expect(checkRect.y).toBeGreaterThanOrEqual(countRect.y - 1);
    expect(checkRect.y - (boxRect.y + boxRect.height)).toBeLessThan(240);

    await box.fill(DRAFT_1);
    await captureStep(page, 'writing-2-draft1');
    await check.click();

    // Draft 1's feedback is the next step, on its own.
    await expect.poll(() => openStepKey(flow), { timeout: 60_000 }).toBe('feedback');
    await captureStep(page, 'writing-3-feedback');

    // A reload lands on the first unfinished step: the feedback just read.
    await page.reload();
    await openWeekTask(page, 'writing-practice');
    await expect.poll(() => openStepKey(flow)).toBe('feedback');

    // Feedback → Compare with the model → Improve it → Self-check → Draft 2.
    await flow.getByRole('button', { name: `Next: ${WRITING_STEP_LABELS.compare}` }).click();
    await expect.poll(() => openStepKey(flow)).toBe('compare');
    await captureStep(page, 'writing-4-compare');
    const noticing = flow.getByRole('region', { name: 'Compare with the model' });
    await noticing.getByRole('button', { name: 'It answers every part of the task.' }).click();
    await noticing.getByRole('button', { name: 'It uses linking words to connect ideas.' }).click();
    await flow.getByRole('button', { name: 'Improve it', exact: true }).click();

    await expect.poll(() => openStepKey(flow), { timeout: 30_000 }).toBe('selfCheck');
    await captureStep(page, 'writing-5-selfcheck');
    await flow.getByRole('button', { name: `Next: ${WRITING_STEP_LABELS.draft2}` }).click();
    await expect.poll(() => openStepKey(flow)).toBe('draft2');
    await captureStep(page, 'writing-6-draft2');

    // The Draft 2 box has the same phone sizing as Draft 1.
    const secondBox = flow.getByTestId('writing-box');
    await expect(secondBox).toBeVisible();
    const secondShape = await secondBox.evaluate((element) => {
      const style = window.getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return { fontSize: Number.parseFloat(style.fontSize), lineHeight: Number.parseFloat(style.lineHeight), height: rect.height };
    });
    expect(secondShape.fontSize).toBeGreaterThanOrEqual(16);
    expect(secondShape.height / secondShape.lineHeight).toBeGreaterThanOrEqual(7.5);
    await secondBox.fill(DRAFT_2);
    await flow.getByRole('button', { name: 'Check and save Draft 2' }).click();
    await expect(page.getByTestId('revision-complete')).toBeVisible({ timeout: 60_000 });
    await expect(stepHeading(flow)).toHaveText(`Step 3 of 6 · ${WRITING_STEP_LABELS.feedback}`);

    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  } finally {
    await releaseTestUser(admin, learner.id);
  }
});

test('grammar "Use it" gives the phone a sentence box it can see in', async ({ page }) => {
  test.skip(!canUseFixture, 'Isolated E2E Supabase admin credentials are unavailable.');
  test.setTimeout(180_000);
  const target = assertE2ESupabaseApiTarget();
  const admin = createClient(target.projectUrl, target.serviceRoleKey, { auth: { persistSession: false } });
  const learner = await acquireTestUser(admin, 'phone-steps-sentence');

  try {
    await page.setViewportSize(PHONE);
    await signInExistingLearnerForE2E(page, learner);
    await page.goto('/week/1/grammar');
    await openWeekTask(page, 'grammar-practice');
    const grammar = page.getByTestId('grammar-practice');
    // Step 5 of the grammar walk is "Use it": See it → Learn it → Practise → Fix it → Use it.
    for (let step = 0; step < 4; step += 1) await advanceStep(grammar);
    await expect(grammar.locator('[data-practice-step-heading]')).toContainText('Use it');

    // Earlier grammar steps keep their sentence boxes mounted but hidden. Walk
    // into the current step first, then query only its textbox.
    const openUseIt = grammar.locator('[data-practice-step="Use it"][data-practice-step-open="true"]');
    await expect(openUseIt).toBeVisible();
    const box = openUseIt.locator('textarea').first();
    await expect(box).toBeVisible();
    const shape = await box.evaluate((element) => {
      const style = window.getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return {
        fontSize: Number.parseFloat(style.fontSize),
        lineHeight: Number.parseFloat(style.lineHeight),
        height: rect.height,
        width: rect.width,
      };
    });
    expect(shape.fontSize).toBeGreaterThanOrEqual(16);
    // 3–4 lines for two or three sentences.
    expect(shape.height / shape.lineHeight).toBeGreaterThanOrEqual(2.5);
    expect(shape.width).toBeGreaterThanOrEqual(PHONE.width * 0.6);

    // It grows as the learner writes rather than trapping the text.
    await box.fill('I used to walk to school every day.');
    const shortHeight = (await box.boundingBox()).height;
    await box.fill(Array.from({ length: 7 }, (_, index) => `Sentence number ${index + 1} about my life.`).join(' '));
    expect((await box.boundingBox()).height).toBeGreaterThan(shortHeight);
    await captureStep(page, 'grammar-use-it-box');
  } finally {
    await releaseTestUser(admin, learner.id);
  }
});

test('Week 3 writing at 375 px: one plan, insert a frame, and block copied examples', async ({ page }) => {
  test.skip(!canUseFixture, 'Isolated E2E Supabase admin credentials are unavailable.');
  const target = assertE2ESupabaseApiTarget();
  const admin = createClient(target.projectUrl, target.serviceRoleKey, { auth: { persistSession: false } });
  const learner = await acquireTestUser(admin, 'phone-writing-own-words');
  try {
    await page.setViewportSize(PHONE);
    await signInExistingLearnerForE2E(page, learner);
    let markCalls = 0;
    await page.route('**/api/writing/correct', async (route) => {
      markCalls += 1;
      await route.fulfill({ status: 500, json: { error: 'Unexpected marking request' } });
    });
    await page.goto('/week/3/writing');
    await openWeekTask(page, 'writing-practice');
    const flow = page.locator('[data-step-flow="week-3-writing"]');
    const plan = flow.getByRole('region', { name: 'Plan your four paragraphs' });
    await expect(plan).toHaveCount(1);
    await expect(plan.getByText('Paragraph 1 · Welcome', { exact: true })).toBeVisible();
    await expect(plan.getByText(/\bP[1-4]\b|\b1\. 1\./)).toHaveCount(0);
    await expect(page.getByText(/Your notes — cover all four/)).toHaveCount(0);
    await plan.getByRole('button', { name: 'We have to…', exact: true }).click();
    await expect(plan.getByText('We have to clean the bathroom once a week.')).toBeVisible();
    const examples = await plan.getByTestId('writing-frame-example').allTextContents();
    await plan.getByRole('button', { name: 'Use We have to…', exact: true }).click();
    const box = flow.getByTestId('writing-box');
    await expect(box).toBeVisible();
    await expect(box).toHaveValue('We have to ');
    await expect(box).toBeFocused();
    expect(await box.evaluate((element) => element.selectionStart)).toBe('We have to '.length);
    await box.fill(examples.join('\n\n'));
    await flow.getByRole('button', { name: 'Check and save Draft 1' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Try to write it in your own words.' })).toBeVisible();
    await expect(flow.getByTestId('writing-feedback')).toHaveCount(0);
    expect(markCalls).toBe(0);
  } finally {
    await releaseTestUser(admin, learner.id);
  }
});

/**
 * Hold back the last animation frame that the next click asks for: the one that
 * opens the step. A slow phone does the same by chance. Every other frame runs
 * at once.
 */
async function openNextStepLate(page) {
  await page.evaluate(() => {
    const native = window.requestAnimationFrame.bind(window);
    window.addEventListener('click', () => {
      const asked = [];
      window.requestAnimationFrame = (callback) => { asked.push(callback); return -asked.length; };
      // This runs after the click and the render it caused.
      setTimeout(() => {
        window.requestAnimationFrame = native;
        const last = asked.pop();
        asked.forEach((callback) => native(callback));
        window.openLateStep = () => native(last);
      });
    }, { capture: true, once: true });
  });
}

test('Use a frame puts the cursor in the writing box, however late its step opens', async ({ page }) => {
  test.skip(!canUseFixture, 'Isolated E2E Supabase admin credentials are unavailable.');
  const target = assertE2ESupabaseApiTarget();
  const admin = createClient(target.projectUrl, target.serviceRoleKey, { auth: { persistSession: false } });
  const learner = await acquireTestUser(admin, 'phone-writing-late-step');
  try {
    await page.setViewportSize(PHONE);
    await signInExistingLearnerForE2E(page, learner);
    await page.goto('/week/3/writing');
    await openWeekTask(page, 'writing-practice');
    const flow = page.locator('[data-step-flow="week-3-writing"]');
    const heading = stepHeading(flow);
    const box = flow.getByTestId('writing-box');
    const open = flow.locator('[data-step-open="true"]');
    const caret = () => box.evaluate((element) => element.selectionStart);
    const frame = flow.getByRole('button', { name: 'Use We have to…', exact: true, includeHidden: true });
    await flow.getByRole('button', { name: 'We have to…', exact: true }).click();

    // The step opens long after the click, and only then does the focus move.
    await openNextStepLate(page);
    await frame.click();
    await page.waitForFunction(() => typeof window.openLateStep === 'function');
    await page.evaluate(() => new Promise((done) => {
      requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done)));
    }));
    await expect(open).toHaveAttribute('data-step-key', 'plan');
    await expect(box).toBeHidden();
    await page.evaluate(() => window.openLateStep());
    await expect(open).toHaveAttribute('data-step-key', 'draft1');
    await expect(box).toBeFocused();
    expect(await caret()).toBe('We have to '.length);
    await page.keyboard.type('clean');
    await expect(box).toHaveValue('We have to clean');

    // Every other way to open a step still moves the focus to its heading.
    await backButton(flow).click();
    await expect(open).toHaveAttribute('data-step-key', 'plan');
    await expect(heading).toBeFocused();
    await flow.getByRole('button', { name: /^Next: / }).click();
    await expect(open).toHaveAttribute('data-step-key', 'draft1');
    await expect(heading).toBeFocused();

    // The step is already open, and the cursor is in the middle of the text.
    await box.evaluate((element) => element.setSelectionRange(0, 0));
    await frame.dispatchEvent('click');
    await expect(box).toHaveValue('We have to We have to clean');
    await expect(box).toBeFocused();
    expect(await caret()).toBe('We have to '.length);
  } finally {
    await releaseTestUser(admin, learner.id);
  }
});
