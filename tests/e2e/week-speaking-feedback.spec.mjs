import { LEARNER_MESSAGES } from '../../lib/curriculum/learner-messages.mjs';
import { expect as baseExpect, test } from './helpers/isolated-test.mjs';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { assertE2ESupabaseApiTarget } from '../../scripts/assert-e2e-supabase-target.mjs';
import { acquireTestUser, releaseTestUser } from '../../scripts/lib/e2e-user-pool.mjs';
import { canUseReadingGateFixture, signInExistingLearner } from './helpers/reading-gate.mjs';
import { openStep as openFlowStep, stepInList } from './helpers/phone-steps.mjs';
import { openWeekTask } from './helpers/week-tasks.mjs';

// The real isolated Storage and server refreshes can take longer than a local
// render. Still require each observable state; do not skip or mock the save.
const expect = baseExpect.configure({ timeout: 20_000 });
// The app registers its offline service worker on every page. Block it so the
// synthetic provider route always goes through Playwright interception.
test.use({ serviceWorkers: 'block' });
// Every fixture is synthetic and requires the explicitly pinned E2E project.
const canUseFixture = Boolean(process.env.E2E_SUPABASE_URL && process.env.E2E_SUPABASE_SERVICE_ROLE_KEY && canUseReadingGateFixture);

/**
 * Wait until the page has stopped scrolling, then let the caller assert the
 * final resting position. A smooth scroll from another component can start
 * just after the feedback's instant scroll; asserting the first position the
 * card reaches would miss that competing scroll.
 */
async function waitForScrollToSettle(page) {
  await page.evaluate(() => new Promise((resolve) => {
    let lastY = window.scrollY;
    let stableSince = performance.now();
    const deadline = stableSince + 5000;
    const tick = () => {
      const now = performance.now();
      if (window.scrollY !== lastY) {
        lastY = window.scrollY;
        stableSince = now;
      }
      if (now - stableSince >= 500 || now >= deadline) {
        resolve(true);
        return;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }));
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

/** Keep real capture, storage, RLS and SQL; stub only the paid provider check. */
async function fakeChecks(page, admin, userId, responses = []) {
  const diagnostics = [];
  await page.route('**/api/week/speaking/check', async (route) => {
    const { takeId } = route.request().postDataJSON();
    const next = responses.shift();
    if (next === 'quota') return route.fulfill({ status: 429, json: { error: 'Daily practice limit reached.' } });
    const take = await admin.from('week_speaking_takes').select('kind,sequence,source_take_id').eq('id', takeId).eq('user_id', userId).single();
    if (take.error) throw take.error;
    const checkId = randomUUID();
    const reserved = await admin.rpc('reserve_week_speaking_check', { p_user_id: userId, p_take_id: takeId, p_check_id: checkId });
    if (reserved.error) {
      diagnostics.push({ step: 'reserve-check', code: reserved.error.code, message: reserved.error.message });
      return route.fulfill({ status: 409, json: { error: 'No checks remain.' } });
    }
    if (next === 'failed') {
      const failed = await admin.rpc('finish_week_speaking_check', {
        p_user_id: userId, p_check_id: checkId, p_status: 'failed', p_transcript: null, p_feedback: null,
      });
      if (failed.error || failed.data !== true) throw failed.error || new Error('Could not close the failed check');
      return route.fulfill({ status: 503, json: { error: 'The check is unavailable. Please try again.' } });
    }
    const isPractice = take.data.kind === 'structure';
    const transcript = isPractice ? 'Although I was nervous, I moved.'
      : take.data.kind === 'first' ? 'Before last year I worked in a small shop, and when I moved to a new city, I did not know anyone at all.'
        : take.data.sequence === 1 ? "Since then, I've made some friends."
          : take.data.sequence === 2 ? "Since then, I've made friends and When I look back on my first week I smile."
            : "Since then, I've made friends, and I am happier now.";
    const feedback = isPractice ? { transcript, structure: 'although', used: true } : {
      transcript,
      improvedResponse: "Before last year, I worked in a small shop. When I look back on moving to a new city, it was hard at first. Since then, I've met friendly neighbours.",
      highlights: [
        { substring: "Since then, I've", label: 'Present perfect', explanation: 'Connects the past change to now.' },
        { substring: 'When I look back on', label: 'Looking back', explanation: 'Introduces your reflection clearly.' },
      ],
      wordsToBetter: { text: 'Before last year, I worked in a small shop. When I moved to a new city, I did not know anyone at all.', changes: [
        { before: 'Before last year I worked', after: 'Before last year, I worked', reason: 'Use a comma after the opening time phrase.' },
      ] },
      showExampleFirst: false,
      areas: {
        grammar_and_vocabulary: { score: 4, strength: 'Clear past simple verbs.', improvement: 'Add present perfect for results now.' },
        discourse_management: { score: 4, strength: 'Your story follows a clear order.', improvement: 'Use although to join contrasting points.' },
        pronunciation: null,
        interactive_communication: null,
      },
      structure: { original: transcript, upgraded: 'Although I was nervous, I moved to a new city.', explanation: 'Use although to show a contrast.', structure: 'although' },
      cuePoints: [{ label: take.data.kind === 'first' ? 'The change' : 'Now', quote: take.data.kind === 'first' ? 'moved to a new city' : "I've made" }],
      fluency: { wordCount: 24, seconds: 30 + take.data.sequence, wordsPerMinute: 48, pauses: 1 },
      soundTips: [{ word: 'moved', label: 'Past ending /d/', tip: 'Here -ed sounds like /d/.' }],
    };
    const finished = await admin.rpc('finish_week_speaking_check', {
      p_user_id: userId, p_check_id: checkId, p_status: 'succeeded', p_transcript: transcript, p_feedback: feedback,
    });
    if (finished.error || !finished.data) throw finished.error || new Error('Could not finish the fake check');
    await route.fulfill({ status: 200, json: { ...feedback, takeId, weekRecorded: take.data.kind === 'first' ? true : null } });
  });
  return diagnostics;
}

async function record(page, buttonName) {
  // Keep the locator inside the learner's actual recording step, and open that
  // step first: every screen shows one step at a time.
  const stepKey = buttonName === 'Record try 1' ? 'try1' : 'try2';
  await openStep(page, stepKey);
  const step = speakingStepContent(page, stepKey);
  await step.getByRole('button', { name: buttonName, exact: true }).click();
  await step.getByRole('button', { name: 'Stop recording', exact: true }).click();
}

/**
 * Task 27: a phone shows one speaking step at a time. The flow's own data
 * attributes say which step is open, so these helpers never guess from layout.
 */
function speakingFlow(page) {
  return page.locator('[data-step-flow="week-1-speaking"]');
}

/** The content panel, not the step-row button that repeats its label. */
function speakingStepContent(page, key) {
  return speakingFlow(page).locator(`#week-1-speaking-step-${key}`);
}

async function openStepKey(flow) {
  return flow.locator('[data-step-open="true"]').first().getAttribute('data-step-key');
}

const openStep = (page, key) => openFlowStep(speakingFlow(page), key);

async function goToStep(flow, key, max = 10) {
  for (let attempt = 0; attempt < max; attempt += 1) {
    if ((await openStepKey(flow)) === key) return;
    const next = flow.getByRole('button', { name: /^Next: / });
    if (!(await next.isVisible().catch(() => false))) break;
    await next.click();
  }
  await baseExpect.poll(() => openStepKey(flow)).toBe(key);
}

test('weekly versions, model, phrase card, three comparisons and deletion survive reload', async ({ page }) => {
  test.skip(!canUseFixture, 'Isolated E2E Supabase admin credentials are unavailable.');
  test.setTimeout(240_000);
  const target = assertE2ESupabaseApiTarget();
  const admin = createClient(target.projectUrl, target.serviceRoleKey, { auth: { persistSession: false } });
  const learner = await acquireTestUser(admin, 'week-speaking-feedback');
  try {
    await fakeMicrophone(page);
    await signInExistingLearner(page, learner);
    const checkDiagnostics = await fakeChecks(page, admin, learner.id);
    const captureStatuses = [];
    page.on('response', (response) => {
      if (response.url().endsWith('/api/week/speaking/capture')) captureStatuses.push(response.status());
    });
    await page.goto('/week/1');
    await openWeekTask(page, 'speaking-practice');
    // D7: step numbers are owned by PhoneStepFlow, not hardcoded in headings.
    await expect(page.getByRole('heading', { name: 'Your words → Better' })).toHaveCount(0);
    await expect(page.getByText("Since then, I've", { exact: true })).toHaveCount(0);

    await record(page, 'Record try 1');
    await expect(page.getByText('First recording version 1 of 3 is ready to keep.')).toBeVisible();
    await page.reload();
    await openWeekTask(page, 'speaking-practice');
    const firstRecordingStep = speakingStepContent(page, 'try1');
    const firstRecordButton = firstRecordingStep.getByRole('button', { name: 'Record try 1', exact: true });
    await expect(firstRecordButton).toBeVisible();
    await record(page, 'Record try 1');
    await expect(page.getByText('First recording version 2 of 3 is ready to keep.')).toBeVisible();
    await record(page, 'Record try 1');
    await expect(page.getByText('First recording version 3 of 3 is ready to keep.')).toBeVisible();
    await expect(firstRecordButton).toBeDisabled();
    expect((await admin.from('week_speaking_checks').select('id').eq('user_id', learner.id)).data).toHaveLength(0);
    expect((await admin.from('week_output_submissions').select('skill').eq('user_id', learner.id).eq('skill', 'speaking')).data).toHaveLength(0);

    await page.getByRole('button', { name: 'Keep and check this recording' }).click();
    await expect(page.getByText('Your first recording counts for Week 1.')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Build a better sentence' })).toHaveCount(0);
    await expect(page.getByText(/We do not know how you pronounced them/)).toHaveCount(0);
    await expect(page.getByText(/There are five checks in total/)).toHaveCount(0);
    // D7: step numbers are owned by PhoneStepFlow, not hardcoded in headings.
    // The nested Better card owns the only Better heading; the step is Your feedback.
    await expect(page.getByRole('heading', { name: 'Your words → Better', level: 4 })).toBeVisible();
    // A2: everything else is under one "More feedback" control (collapsed by default on phones).
    const moreFeedback = page.getByRole('button', { name: 'More feedback' });
    await expect(moreFeedback).toBeVisible();
    await moreFeedback.click();
    await expect(page.getByRole('heading', { name: 'One thing to try next time' })).toBeVisible();
    const improvedCard = page.getByTestId('improved-answer-card');
    await improvedCard.getByRole('button', { name: 'Before last year, I worked', exact: true }).click();
    await expect(improvedCard.getByText('Use a comma after the opening time phrase.')).toBeVisible();
    // Disabled server TTS leaves text, without a dead button or a device voice.
    await expect(improvedCard.getByRole('button', { name: 'Listen', exact: true })).toHaveCount(0);
    await expect(page.locator('summary').filter({ hasText: 'Practise these sounds' }).first()).toBeVisible();
    await expect(page.locator('summary').filter({ hasText: 'Your transcript' }).first()).toBeVisible();

    const flow = await admin.from('week_speaking_flows').select('*').eq('user_id', learner.id).eq('week_number', 1).single();
    const firstTakes = await admin.from('week_speaking_takes').select('*').eq('user_id', learner.id).eq('kind', 'first').order('sequence');
    expect(firstTakes.data).toHaveLength(3);
    expect(flow.data.first_take_id).toBe(firstTakes.data[2].id);
    expect(firstTakes.data.filter((row) => row.transcript)).toHaveLength(1);
    expect((await admin.from('week_output_submissions').select('skill').eq('user_id', learner.id).eq('skill', 'speaking')).data).toHaveLength(1);

    // The example has its own step.
    await openStep(page, 'model');
    await page.locator('summary').filter({ hasText: 'Another example' }).click();
    // This fixture week has no recorded model clip, so the player says so rather
    // than offering a transport bar or a browser voice. The script and structure
    // pickers must stay usable either way.
    await expect(page.getByTestId('speaking-model-player')).toContainText('Audio coming soon.');
    await page.getByRole('button', { name: 'Show the script' }).click();
    await expect(page.getByText('The change — Introduces the change.')).toBeVisible();
    await openStep(page, 'try2');
    await page.getByLabel('Useful sentence 1 (optional)').selectOption("Since then, I've");
    await page.getByLabel('Useful sentence 2 (optional)').selectOption('When I look back on');
    await expect(page.getByLabel('Useful sentences to keep')).toContainText("Since then, I've");
    await expect(page.getByLabel('Useful sentences to keep')).toContainText('When I look back on');

    for (const index of [1, 2, 3]) {
      // The first saved take is try 1; this loop records retries 2–4.
      await record(page, `Record try ${index + 1}`);
      // The result of a saved try is in this step, so the step stays open.
      try {
        await expect(page.getByRole('heading', { name: `Try ${index}`, exact: true })).toBeVisible();
        expect(await openStepKey(speakingFlow(page))).toBe('try2');
      } catch (error) {
        const takes = await admin.from('week_speaking_takes').select('kind,sequence,status').eq('user_id', learner.id);
        const flows = await admin.from('week_speaking_flows').select('retry_count,checks_used,active_upload_id,active_check_id').eq('user_id', learner.id);
        const alerts = await page.getByRole('alert').allTextContents();
        throw new Error(`Try ${index} unavailable; takes=${JSON.stringify(takes.data)}, flows=${JSON.stringify(flows.data)}, alerts=${JSON.stringify(alerts)}, captureStatuses=${JSON.stringify(captureStatuses)}, checkErrors=${JSON.stringify(checkDiagnostics)}`, { cause: error });
      }
      const comparison = page.getByLabel(`Compare try ${index} with the previous recording`);
      await comparison.locator('summary').click();
      const previousPhrase = index === 1 ? 'none found' : index === 2 ? "Since then, I've" : "Since then, I've · When I look back on";
      const nextPhrase = index === 2 ? "Since then, I've · When I look back on" : "Since then, I've";
      const previousSeconds = index === 1 ? 33 : 30 + index - 1;
      const previousPoint = index === 1 ? 'The change' : 'Now';
      await expect(comparison.locator('p').filter({ hasText: 'Phrases found:' }))
        .toHaveText(`Phrases found: ${previousPhrase} → ${nextPhrase}`);
      await expect(comparison.locator('p').filter({ hasText: 'Time:' }))
        .toHaveText(`Time: ${previousSeconds} seconds → ${30 + index} seconds`);
      await expect(comparison.locator('p').filter({ hasText: 'What you talked about:' }))
        .toHaveText(`What you talked about: ${previousPoint} → Now`);
    }
    await expect(page.getByText('You have recorded all three tries.')).toBeVisible();
    await page.reload();
    await openWeekTask(page, 'speaking-practice');
    await openStep(page, 'try2');
    await expect(speakingStepContent(page, 'try2').getByText('You can get feedback 1 more time this week').first()).toBeVisible();
    const allTakes = await admin.from('week_speaking_takes').select('id,recording_path,kind').eq('user_id', learner.id);
    expect(allTakes.data).toHaveLength(6);
    const html = await page.content();
    for (const take of allTakes.data) expect(html).not.toContain(take.recording_path);
    expect((await admin.from('week_speaking_checks').select('id').eq('user_id', learner.id)).data).toHaveLength(4);

    const deletion = await page.request.post('/api/account/delete-data', { data: { confirm: 'DELETE' } });
    expect(deletion.status()).toBe(200);
    expect((await admin.from('week_speaking_takes').select('id').eq('user_id', learner.id)).data).toHaveLength(0);
    for (const take of allTakes.data) {
      const downloaded = await admin.storage.from('speaking-recordings').download(take.recording_path);
      expect(downloaded.error).toBeTruthy();
    }
  } finally { await releaseTestUser(admin, learner.id); }
});

test('saved recordings recover from quota, provider and retry-check errors after reload', async ({ page }) => {
  test.skip(!canUseFixture, 'Isolated E2E Supabase admin credentials are unavailable.');
  test.setTimeout(240_000);
  const target = assertE2ESupabaseApiTarget();
  const admin = createClient(target.projectUrl, target.serviceRoleKey, { auth: { persistSession: false } });
  const learner = await acquireTestUser(admin, 'week-speaking-recovery');
  try {
    await fakeMicrophone(page);
    await signInExistingLearner(page, learner);
    const responses = ['quota', 'failed'];
    await fakeChecks(page, admin, learner.id, responses);
    let failCapture = true;
    await page.route('**/api/week/speaking/capture', (route) => {
      if (!failCapture) return route.continue();
      failCapture = false;
      return route.fulfill({ status: 503, json: { error: LEARNER_MESSAGES.saveFailed } });
    });
    await page.goto('/week/1');
    await openWeekTask(page, 'speaking-practice');
    const firstRecordingStep = speakingStepContent(page, 'try1');
    await record(page, 'Record try 1');
    await expect(page.getByRole('alert').filter({ hasText: LEARNER_MESSAGES.saveFailed })).toBeVisible();
    // The recording stays on the page; the learner chooses to record again.
    const kept = firstRecordingStep.getByTestId('kept-recording');
    await expect(kept.getByRole('button', { name: 'Try saving again' })).toBeEnabled();
    await kept.getByRole('button', { name: 'Record again' }).click();
    await kept.getByRole('button', { name: 'Stop recording' }).click();
    await expect(page.getByText('First recording version 1 of 3 is ready to keep.')).toBeVisible();

    await page.getByRole('button', { name: 'Keep and check this recording' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Daily practice limit reached.' })).toBeVisible();
    // B: checks remaining is hidden when N > 3 (5 remain here).
    await expect(page.getByText(/You can get feedback .* more times? this week/)).toHaveCount(0);
    await page.reload();
    await openWeekTask(page, 'speaking-practice');
    await expect(page.getByRole('button', { name: 'Keep and check this recording' })).toBeEnabled();
    await page.getByRole('button', { name: 'Keep and check this recording' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'The check is unavailable.' })).toBeVisible();
    // B: checks remaining is hidden when N > 3 (the AI failure used none, so 5 remain here).
    await expect(page.getByText(/You can get feedback .* more times? this week/)).toHaveCount(0);
    await page.getByRole('button', { name: 'Keep and check this recording' }).click();
    await expect(page.getByText('Your first recording counts for Week 1.')).toBeVisible();

    failCapture = true;
    await openStep(page, 'try2');
    const retryStep = speakingStepContent(page, 'try2');
    // D3: the step header and the Record button already say "Record try 2",
    // so the body line is gone; this legacy fixture has no ranked fixes, so
    // it must not claim any were shown either.
    await expect(retryStep.getByText(/fixes? above/)).toHaveCount(0);
    // Only the check that gave feedback counts, so 4 remain and no number is shown.
    await expect(page.getByText(/You can get feedback .* more times? this week/)).toHaveCount(0);
    await record(page, 'Record try 2');
    await expect(page.getByRole('alert').filter({ hasText: LEARNER_MESSAGES.saveFailed })).toBeVisible();
    responses.push('failed');
    // The recording is still on the page, so sending it again is enough.
    await retryStep.getByTestId('kept-recording').getByRole('button', { name: 'Try saving again' }).click();
    await expect(retryStep.getByRole('button', { name: 'Check your saved try' })).toBeVisible();
    await expect(page.getByText(/You can get feedback .* more times? this week/)).toHaveCount(0);
    await page.reload();
    await openWeekTask(page, 'speaking-practice');
    await openStep(page, 'try2');
    await speakingStepContent(page, 'try2').getByRole('button', { name: 'Check your saved try' }).click();
    // The checked try finishes the step, and its result stays open here.
    await expect(await stepInList(speakingFlow(page), 'Record try 3')).toHaveAccessibleName(/, done$/, { timeout: 30_000 });
    expect(await openStepKey(speakingFlow(page))).toBe('try2');
    await expect(retryStep.getByRole('heading', { name: 'Try 1', exact: true })).toBeVisible();
    await expect(retryStep.getByText('You can get feedback 3 more times this week').first()).toBeVisible();
  } finally { await releaseTestUser(admin, learner.id); }
});

test('the speaking lab shows recording, improved answer, one next step, Record again, and folded sound tips + transcript', async ({ page }) => {
  test.skip(!canUseFixture, 'Isolated E2E Supabase admin credentials are unavailable.');
  test.setTimeout(120_000);
  const target = assertE2ESupabaseApiTarget();
  const admin = createClient(target.projectUrl, target.serviceRoleKey, { auth: { persistSession: false } });
  const learner = await acquireTestUser(admin, 'speaking-lab-feedback');
  try {
    await fakeMicrophone(page);
    await signInExistingLearner(page, learner);
    let transcriptions = 0;
    await page.route('**/api/speaking/evaluate', (route) => route.fulfill({ status: 200, json: {
      transcript: 'I moved to a new city last year.',
      improvedResponse: 'I moved to a new city last year.',
      wordsToBetter: { text: 'I moved to a new city last year.', changes: [] },
      highlights: [
        { substring: 'Although I was nervous', label: 'Contrast linker', explanation: 'Adds a clear contrast with although.' },
      ],
      nextStep: 'Use although to join two contrasting ideas in one sentence.',
      soundTips: [{ word: 'moved', label: 'Past ending /d/', tip: 'The -ed ending sounds like /d/.' }, { word: 'city', label: 'A sound to practise', tip: 'Listen and compare.' }],
    } }));
    await page.route('**/api/speaking/transcribe', (route) => { transcriptions++; return route.fulfill({ status: 200, json: { transcript: 'Although I was nervous, I moved to a new city.' } }); });
    // The server flag is off on the isolated stack. Installing a device voice
    // must not make a Listen button appear.
    await page.addInitScript(() => {
      if ('speechSynthesis' in window) window.speechSynthesis.speak = () => { throw new Error('Device voice forbidden'); };
    });
    await page.goto('/labs/speaking');
    const lab = page.locator('#speaking');
    await expect(lab.getByLabel('Live audio waveform')).toBeHidden();
    await lab.getByRole('button', { name: 'Start recording' }).click();
    await expect(lab.getByLabel('Live audio waveform')).toBeVisible();
    await expect(lab.getByTestId('talk-timer')).toContainText('Target: 60–90 seconds');
    await expect(lab.getByRole('timer')).toHaveText(/^[1-9] seconds?$/);
    await lab.getByRole('button', { name: 'Stop recording' }).click();
    await expect(lab.getByLabel('Live audio waveform')).toBeHidden();
    await expect(lab.getByLabel('Your recording')).toBeVisible();
    await expect(lab.getByRole('heading', { name: 'Your words → Better' })).toBeVisible();
    await expect(lab.getByTestId('improved-answer-card')).toContainText('I moved to a new city last year.');
    // A2: extra detail is under one collapsed "More feedback" control.
    await lab.getByRole('button', { name: 'More feedback' }).click();
    await expect(lab.getByRole('heading', { name: 'One thing to try next time' })).toBeVisible();
    await expect(lab.getByRole('button', { name: 'Record again' })).toBeVisible();
    await expect(lab.getByRole('heading', { name: 'Build a better sentence' })).toHaveCount(0);
    await expect(lab.getByText(/We do not know how you pronounced them/)).toHaveCount(0);
    await expect(lab.locator('summary').filter({ hasText: 'Your transcript' })).toBeVisible();
    await lab.getByText('Practise these sounds', { exact: true }).click();
    await expect(lab.getByRole('button', { name: 'Listen to moved' })).toHaveCount(0);
    await lab.getByRole('button', { name: 'Record moved' }).click();
    await lab.getByRole('button', { name: 'Stop recording' }).click();
    await expect(lab.getByLabel('Your recording of moved')).toBeVisible();
    expect(transcriptions).toBe(0); // sound comparison stays on-device
    // On phones the post-feedback Record again bar remains fixed. The footer
    // needs enough clearance for its links even with that bar on screen.
    await page.setViewportSize({ width: 375, height: 812 });
    await page.locator('footer').scrollIntoViewIfNeeded();
    await expect(lab.getByRole('button', { name: 'Record again' }).last()).toBeVisible();
    await page.locator('footer').getByRole('link', { name: 'Privacy', exact: true }).click();
    await expect(page).toHaveURL(/\/privacy$/);
  } finally { await releaseTestUser(admin, learner.id); }
});

test('at 375px the phone shows the labelled Record try buttons, one step at a time', async ({ page }) => {
  test.skip(!canUseFixture, 'Isolated E2E Supabase admin credentials are unavailable.');
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 375, height: 812 });
  const target = assertE2ESupabaseApiTarget();
  const admin = createClient(target.projectUrl, target.serviceRoleKey, { auth: { persistSession: false } });
  const learner = await acquireTestUser(admin, 'phone-speaking-feedback');
  try {
    await fakeMicrophone(page);
    await signInExistingLearner(page, learner);
    await fakeChecks(page, admin, learner.id);
    await page.goto('/week/1');
    await openWeekTask(page, 'speaking-practice');
    const flow = speakingFlow(page);
    // One step at a time: the phone opens the recording step with its own Next.
    await goToStep(flow, 'try1');
    await expect(flow.locator('[data-step-open="true"]')).toHaveCount(1);
    await record(page, 'Record try 1');
    await expect(page.getByRole('button', { name: 'Keep and check this recording' })).toBeVisible();
    await page.getByRole('button', { name: 'Keep and check this recording' }).click();

    // The feedback is the next step and opens on its own, with the improved
    // answer on screen rather than several screens down.
    await expect.poll(() => openStepKey(flow), { timeout: 60_000 }).toBe('feedback');
    const card = page.getByTestId('improved-answer-card').first();
    await expect(card).toBeVisible();
    await expect(card).toBeInViewport();
    await waitForScrollToSettle(page);
    await expect(card).toBeInViewport();
    // A2: only ①②③ and "Your words → Better" are shown first; "More feedback" is collapsed on phones.
    const moreFeedbackBtn = page.getByRole('button', { name: 'More feedback' }).first();
    await expect(moreFeedbackBtn).toBeVisible();
    await expect(moreFeedbackBtn).toHaveAttribute('aria-expanded', 'false');
    await moreFeedbackBtn.click();
    await expect(page.getByRole('heading', { name: 'One thing to try next time' }).first()).toBeVisible();
    // Task 49: every score row stays inside its card, the long pronunciation one too.
    const scores = page.getByRole('region', { name: 'Speaking feedback by area' }).first();
    await expect(scores.getByText('4/5 — good')).toHaveCount(2);
    await expect(scores.getByText('See pronunciation practice above')).toBeVisible();
    const sticksOut = await scores.evaluate((card) => {
      const outer = card.getBoundingClientRect();
      return [...card.querySelectorAll('*')].filter((node) => {
        const row = node.closest('.rounded-lg').getBoundingClientRect();
        const box = node.getBoundingClientRect();
        return box.right > Math.min(outer.right, row === outer ? outer.right : row.right) + 0.5 || box.left < outer.left - 0.5;
      }).map((node) => node.textContent.slice(0, 60));
    });
    expect(sticksOut).toEqual([]);
    for (const text of ['Practise these sounds', 'Your transcript']) {
      const details = page.locator('details').filter({ has: page.locator('summary', { hasText: text }) }).first();
      await expect(details).not.toHaveAttribute('open', '');
    }
    // The retry control is the same labelled button as on a desktop. It used to
    // be desktop-only, with a fixed bar labelled "Record again" standing in for
    // it on a phone, so no button called "Record try 2" existed there.
    await expect(page.getByLabel('Speaking recording controls')).toHaveCount(0);
    await flow.getByRole('button', { name: 'Next: Record try 2' }).click();
    await expect.poll(() => openStepKey(flow)).toBe('try2');
    // One check was used for try 1, so four remain — hidden when N > 3 (Task 37 B).
    await expect(flow.locator('[data-step-open="true"]').getByText(/You can get feedback .* more times? this week/)).toHaveCount(0);

    // The retry step shows one labelled button: "Record try 2".
    // The try 1 recording and its feedback are replayable above this step.
    const retryStep = speakingStepContent(page, 'try2');
    const firstTry = retryStep.getByRole('button', { name: 'Record try 2', exact: true });
    await expect(firstTry).toBeVisible();
    await expect(firstTry).toBeInViewport();
    const firstBox = await firstTry.boundingBox();
    expect(firstBox.height).toBeGreaterThanOrEqual(44);
    await firstTry.click();
    await retryStep.getByRole('button', { name: 'Stop recording', exact: true }).click();
    // A saved try gives the step its ✓ and its label names the next try. The
    // new feedback is in this step, so the step stays open.
    const retryRow = await stepInList(flow, 'Record try 3');
    await expect(retryRow).toHaveAccessibleName(/, done$/);
    const seen = await page.evaluate(() => JSON.parse(localStorage.getItem('fluency:steps:week-1-speaking') ?? '[]'));
    expect(seen).toContain('try2');
    expect(await openStepKey(flow)).toBe('try2');
    await expect(retryStep.getByRole('heading', { name: 'Try 1', exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  } finally { await releaseTestUser(admin, learner.id); }
});

test('the plan card shows the week route, a skippable timer and keeps notes on screen while recording', async ({ page }) => {
  test.skip(!canUseFixture, 'Isolated E2E Supabase admin credentials are unavailable.');
  test.setTimeout(240_000);
  const target = assertE2ESupabaseApiTarget();
  const admin = createClient(target.projectUrl, target.serviceRoleKey, { auth: { persistSession: false } });
  const learner = await acquireTestUser(admin, 'week-speaking-feedback');
  try {
    await fakeMicrophone(page);
    await signInExistingLearner(page, learner);
    await fakeChecks(page, admin, learner.id);
    await page.goto('/week/1');
    await openWeekTask(page, 'speaking-practice');

    // The first step is the optional warm-up; Next opens the plan.
    await openStep(page, 'plan');
    // Shared wording: the Part 2 header counts the week, and the plan section
    // tells the learner to write only key words.
    await expect(page.getByText('Part 2 · Your talk · 60–90 seconds · Counts for Week 1', { exact: true })).toBeVisible();
    await expect(page.getByText('Plan (1 minute). Write 1–2 key words for each point, not sentences.', { exact: true })).toBeVisible();
    // The replaced "unlocks" line is gone until a first recording exists.
    await expect(page.getByText(/Your improved answer unlocks/)).toHaveCount(0);
    await expect(page.getByText(/Listen to yourself, then read your feedback\./)).toHaveCount(0);
    await expect(page.getByText('Speaking · Parts 2 and 3 count for the week', { exact: true })).toBeVisible();

    const plan = page.getByTestId('speaking-plan-card').first();
    await expect(plan).toBeVisible();
    await expect(plan.getByText('Tell me about a change in your life: what life was like before, what changed, what was difficult, what helped, and how things are now.')).toBeVisible();
    await expect(plan.getByText('1 · Before')).toBeVisible();
    // Each heading is shown once, with its one starter beside it.
    await expect(plan.getByText('I used to… / We would…')).toBeVisible();
    await expect(plan.getByText("Since then, I've…", { exact: true })).toBeVisible();
    await expect(plan.getByText(/Key phrases:/)).toHaveCount(0);
    await expect(plan.getByText(/Aim for 5–8 key words/)).toHaveCount(0);
    await expect(plan.getByLabel('After-recording checklist').getByText('☐ before and now')).toBeVisible();
    await expect(plan.getByLabel('After-recording checklist').getByText('☐ 60–90 seconds')).toBeVisible();

    // One optional timer. It only counts down: the notes and Record still work.
    await expect(speakingStepContent(page, 'plan').getByRole('button', { name: /timer|60-second/ })).toHaveCount(1);
    await plan.getByRole('button', { name: 'Start 1-minute timer' }).click();
    await expect(plan.getByLabel(/Planning time left: 0:5\d/)).toBeVisible();

    // Cue-card boxes are the only Part 2 notes. They remain editable and do
    // not create a second optional-notes box or a second planning step.
    const changeNote = plan.getByLabel('Your notes: The change');
    await expect(changeNote).toHaveAttribute('maxlength', '20');
    await changeNote.fill('new city, alone');
    await openStep(page, 'try1');
    const firstRecordingStep = speakingStepContent(page, 'try1');
    const planReminder = firstRecordingStep.getByRole('list', { name: 'Your plan' });
    await firstRecordingStep.getByRole('button', { name: 'Record try 1', exact: true }).click();
    // The seconds run while recording, beside the target.
    const timer = firstRecordingStep.getByTestId('talk-timer');
    await expect(timer).toContainText('Target: 60–90 seconds');
    await expect(timer.getByRole('timer')).toHaveText(/^[2-9] seconds$/);
    // The plan's points and the learner's key words stay on screen with Stop.
    await expect(planReminder).toBeInViewport();
    await expect(planReminder).toContainText('The change: new city, alone');
    await expect(firstRecordingStep.getByRole('button', { name: 'Stop recording', exact: true })).toBeInViewport();
    await firstRecordingStep.getByRole('button', { name: 'Stop recording', exact: true }).click();

    await expect(page.getByText('First recording version 1 of 3 is ready to keep.')).toBeVisible();
    await expect(timer).toHaveCount(0);
    await expect(planReminder).toBeVisible();
    await openStep(page, 'plan');
    await expect(plan.getByRole('list', { name: 'Speaking plan' })).toBeVisible();
    await expect(changeNote).toHaveValue('new city, alone');
    // After a recording, the plan section shows the listen-check-record line.
    await expect(page.getByText('Listen to yourself, then read your feedback. Did you talk about every point? Then record again.', { exact: true })).toBeVisible();

    // The warm-up's section precedes the Part 2 plan in document order. It is
    // optional and uncounted, and one step back from the plan.
    const part1Step = page.locator('[data-step-key="part1"]');
    const warmupBeforePlan = await part1Step.evaluate((element) => Boolean(
      element.compareDocumentPosition(document.querySelector('[data-step-key="plan"]')) & Node.DOCUMENT_POSITION_FOLLOWING,
    ));
    expect(warmupBeforePlan).toBe(true);
    await openStep(page, 'part1');
    await expect(part1Step).toBeVisible();
    // Part 1 says it does not count and shows the good-answer line per question.
    const part1 = page.locator('section[aria-label="Part 1 optional warm-up"]');
    await expect(part1.getByText("Part 1 · Optional warm-up · Doesn't count for Week 1", { exact: true })).toBeVisible();
    await expect(part1.getByText('Answer each question aloud for about 30 seconds. Give one reason or example.', { exact: true })).toBeVisible();
    await expect(part1.getByText('A good answer covers every part of the question, adds one detail and says why.').first()).toBeVisible();

    // Part 1 precedes the Part 2 plan; Part 3 keeps options, a closed notes
    // strip, key phrases and its recorder together on desktop and a 375 px phone.
    page.setDefaultTimeout(15_000);
    const part3 = page.locator('section[aria-label="Part 3 discuss and decide"]');
    await page.setViewportSize({ width: 1280, height: 900 });
    await openStep(page, 'part3');
    await part3.scrollIntoViewIfNeeded();
    const options = part3.getByLabel('Five options to discuss').locator('li');
    await expect(options).toHaveCount(5);
    const desktopRecord = part3.getByRole('button', { name: 'Record your first answer', exact: true });
    await expect(desktopRecord).toBeInViewport();
    for (const option of await options.all()) await expect(option).toBeInViewport();
    const conversation = part3.locator('div.overflow-y-auto').filter({ hasText: 'Partner' });
    await expect(conversation.getByText('Partner', { exact: true })).toBeVisible();
    // Start capture on desktop, then verify the same active recording layout at
    // 375 px. This keeps the test from clicking beneath a phone's sticky header.
    await expect(desktopRecord).toBeEnabled();
    await desktopRecord.click();
    await expect(part3.getByRole('button', { name: 'Stop recording', exact: true })).toBeInViewport();
    for (const option of await options.all()) await expect(option).toBeInViewport();
    await expect(conversation).toBeInViewport();

    await page.setViewportSize({ width: 375, height: 812 });
    await goToStep(speakingFlow(page), 'part3');
    await part3.scrollIntoViewIfNeeded();
    await expect(options).toHaveCount(5);
    const notes = part3.locator('details').filter({ hasText: 'My notes' });
    await expect(notes).toBeVisible();
    await expect(notes).toHaveJSProperty('open', false);
    await expect(part3.getByLabel('This week’s key phrases')).toBeVisible();
    const stopRecord = part3.getByRole('button', { name: 'Stop recording', exact: true });
    await expect(stopRecord).toBeVisible();
    await expect(stopRecord).toBeInViewport();
    for (const option of await options.all()) await expect(option).toBeInViewport();
    await expect(conversation).toBeInViewport();
    await expect(conversation.getByText('Partner', { exact: true })).toBeVisible();
  } finally { await releaseTestUser(admin, learner.id); }
});
