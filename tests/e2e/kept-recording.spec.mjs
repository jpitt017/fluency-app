import { expect as baseExpect, test } from './helpers/isolated-test.mjs';
import { createClient } from '@supabase/supabase-js';
import { assertE2ESupabaseApiTarget } from '../../scripts/assert-e2e-supabase-target.mjs';
import { acquireTestUser, releaseTestUser } from '../../scripts/lib/e2e-user-pool.mjs';
import { canUseReadingGateFixture, signInExistingLearnerForE2E } from './helpers/reading-gate.mjs';
import { PLAN_NOTES_PREFIX } from '../../lib/b1b2/speaking-plan-notes.mjs';
import { openStep, openStepKey } from './helpers/phone-steps.mjs';

/**
 * Pilot check, finding 1: a recording is never lost because saving it failed.
 *
 * The real capture route, Storage and database run. Only the connection fails,
 * and the microphone and the partner's paid answer are stand-ins.
 */
const expect = baseExpect.configure({ timeout: 20_000 });

// WebKit sends requests through the app's service worker past page.route, so it
// is off here. One test at the end keeps it on: it is what showed the offline page.
test.use({ serviceWorkers: 'block' });

const canUseFixture = Boolean(
  process.env.E2E_SUPABASE_URL
  && process.env.E2E_SUPABASE_SERVICE_ROLE_KEY
  && canUseReadingGateFixture,
);
const SECRET = 'synthetic kept recording';
const TITLE = "Your recording isn't saved yet";

/** Each recording has its own number in it, so the test can tell them apart. */
async function fakeMicrophone(page) {
  await page.addInitScript((words) => {
    let count = 0;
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
        count += 1;
        this.state = 'inactive';
        this.ondataavailable?.({ data: new Blob([`${words} ${count}`], { type: 'audio/webm' }) });
        this.onstop?.();
      }
    };
  }, SECRET);
}

/** Nothing of the recording may be in browser storage, only in the page. */
async function expectNothingStored(page) {
  const stored = await page.evaluate(async () => JSON.stringify({
    local: { ...localStorage },
    session: { ...sessionStorage },
    databases: ((await indexedDB.databases?.()) ?? []).map(({ name }) => name),
  }));
  expect(stored).not.toContain('blob:');
  expect(stored).not.toContain('synthetic kept');
  expect(JSON.parse(stored).databases).toEqual([]);
}

/** The note this device keeps for one plan point. */
async function savedPlanNote(page, label) {
  return page.evaluate(([key, name]) => JSON.parse(localStorage.getItem(key) ?? 'null')?.notes?.[name] ?? null, [`${PLAN_NOTES_PREFIX}1`, label]);
}

/** Keep the page's scripts waiting, as on a slow connection, until release() is called. */
async function holdScripts(page) {
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  await page.route('**/_next/static/**/*.js*', async (route) => {
    await held;
    await route.continue();
  });
  return release;
}

/** Answer the next "leave this page?" question, and return what it said. */
async function answerDialog(page, accept) {
  const dialog = await page.waitForEvent('dialog', { timeout: 10_000 });
  const message = dialog.message();
  if (accept) await dialog.accept(); else await dialog.dismiss();
  return message;
}

test.describe('a recording that could not be saved', () => {
  let admin;
  let learner;

  test.beforeEach(async ({ page }) => {
    test.skip(!canUseFixture, 'needs the job-local Supabase stack and its user pool');
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 390, height: 844 });
    const target = assertE2ESupabaseApiTarget();
    admin = createClient(target.projectUrl, target.serviceRoleKey, { auth: { persistSession: false } });
    learner = await acquireTestUser(admin, 'kept-recording');
    await fakeMicrophone(page);
    await signInExistingLearnerForE2E(page, learner);
  });

  test.afterEach(async () => {
    if (learner) await releaseTestUser(admin, learner);
    learner = null;
  });

  async function openPart2(page) {
    await page.goto('/week/1/speaking');
    const flow = page.locator('[data-step-flow="week-1-speaking"]');
    await openStep(flow, 'try1');
    return flow;
  }

  async function record(area, name) {
    await area.getByRole('button', { name, exact: true }).click();
    await area.getByRole('button', { name: 'Stop recording', exact: true }).click();
  }

  test('Part 2: the connection drops, the recording stays, and trying again saves it once', async ({ page, context }) => {
    const flow = await openPart2(page);
    await context.setOffline(true);
    await record(flow, 'Record try 1');

    const kept = flow.getByTestId('kept-recording');
    await expect(kept.getByText(TITLE)).toBeVisible();
    await expect(kept.getByText(/the connection dropped/)).toBeVisible();
    await expect(kept.getByRole('button', { name: 'Record again', exact: true })).toBeVisible();
    await expect(page).toHaveURL(/\/week\/1\/speaking$/);
    await expectNothingStored(page);

    // Still offline: nothing is lost by trying.
    await kept.getByRole('button', { name: 'Try saving again' }).click();
    await expect(kept.getByRole('button', { name: 'Try saving again' })).toBeEnabled();
    await expect(page).toHaveURL(/\/week\/1\/speaking$/);

    // The upload arrives, but its answer does not: the next try must not save a second copy.
    await context.setOffline(false);
    let lost = false;
    await page.route('**/api/week/speaking/capture', async (route) => {
      if (lost) return route.continue();
      lost = true;
      await route.fetch();
      return route.abort('connectionreset');
    });
    await kept.getByRole('button', { name: 'Try saving again' }).click();
    await expect.poll(() => lost).toBe(true);
    await expect(kept.getByRole('button', { name: 'Try saving again' })).toBeEnabled();
    await kept.getByRole('button', { name: 'Try saving again' }).click();

    await expect(kept).toHaveCount(0);
    await expect(flow.getByText('First recording version 1 of 3 is ready to keep.')).toBeVisible();
    const takes = await admin.from('week_speaking_takes').select('recording_path').eq('user_id', learner.id).eq('status', 'ready');
    if (takes.error) throw takes.error;
    expect(takes.data).toHaveLength(1);
    const file = await admin.storage.from('speaking-recordings').download(takes.data[0].recording_path);
    if (file.error) throw file.error;
    expect(await file.data.text()).toBe(`${SECRET} 1`);
  });

  test('Part 2: a link, Back and a reload ask first; staying keeps the recording', async ({ page }) => {
    await page.goto('/dashboard');
    await page.goto('/week/1/speaking');
    // One move inside the app, so Back is the router's and not a page load.
    await page.getByRole('link', { name: /← Week 1/ }).first().click();
    await expect(page).toHaveURL(/\/week\/1$/);
    await page.locator('[data-task-card="speaking"]').first().click();
    await expect(page).toHaveURL(/\/week\/1\/speaking$/);
    const flow = page.locator('[data-step-flow="week-1-speaking"]');
    await openStep(flow, 'try1');
    await page.route('**/api/week/speaking/capture', (route) => route.fulfill({ status: 503, json: { error: 'Please refresh the page.' } }));
    await record(flow, 'Record try 1');
    const kept = flow.getByTestId('kept-recording');
    await expect(kept.getByText(TITLE)).toBeVisible();
    await expect(page.getByText('Please refresh the page.')).toHaveCount(0);

    let question = answerDialog(page, false);
    await page.locator('header').getByRole('link').first().click();
    expect(await question).toContain("Your recording isn't saved yet. If you leave this page, you will lose it.");
    await expect(kept).toBeVisible();

    question = answerDialog(page, false);
    await page.evaluate(() => window.history.back());
    expect(await question).toContain('you will lose it');
    await expect(page).toHaveURL(/\/week\/1\/speaking$/);
    await expect(kept).toBeVisible();

    // A second question comes for a second Back, not one question for ever.
    question = answerDialog(page, true);
    await page.evaluate(() => window.history.back());
    await question;
    await expect(page).toHaveURL(/\/week\/1$/);
  });

  test('Part 2: deleting the learning data in another tab drops the recording', async ({ page, context }) => {
    const flow = await openPart2(page);
    await page.route('**/api/week/speaking/capture', (route) => route.abort());
    await record(flow, 'Record try 1');
    await expect(flow.getByTestId('kept-recording')).toBeVisible();

    const other = await context.newPage();
    await other.goto('/privacy');
    await other.getByRole('button', { name: /Delete my learning data/ }).click();
    await other.getByLabel('Type DELETE to confirm').fill('DELETE');
    await other.getByRole('button', { name: 'Delete my data', exact: true }).click();
    await expect(other.getByText('Your data has been deleted.')).toBeVisible();
    await expect(flow.getByTestId('kept-recording')).toHaveCount(0);
    await other.close();
  });

  test('Part 3: an answer that was not sent can be sent again', async ({ page }) => {
    await page.goto('/labs/discuss?week=1');
    const part3 = page.locator('section#discuss');
    let calls = 0;
    await page.route('**/api/speaking/part3/turn', async (route) => {
      calls += 1;
      if (calls === 1) return route.abort('connectionreset');
      return route.fulfill({ status: 200, json: {
        turnId: 'f0000000-0000-8000-8000-000000000001', turnIndex: 1, weekNumber: 1,
        href: '/api/speaking/part3/recording/f0000000-0000-8000-8000-000000000001',
        transcript: 'I agree.', reply: 'Good idea. What about the cost?', countsAsEnglish: true, turnsRemaining: 11,
      } });
    });
    await part3.getByRole('button', { name: /^Record your first answer$/ }).click();
    await part3.getByRole('button', { name: 'Stop recording', exact: true }).click();
    const kept = part3.getByTestId('kept-recording');
    await expect(kept.getByText(TITLE)).toBeVisible();
    await expectNothingStored(page);
    await kept.getByRole('button', { name: 'Try saving again' }).click();
    await expect(part3.getByText('Good idea. What about the cost?')).toBeVisible();
    await expect(kept).toHaveCount(0);
  });

  test('Practice: the recording waits, and Record again replaces it', async ({ page }) => {
    await page.goto('/labs/speaking');
    let calls = 0;
    const sizes = [];
    await page.route('**/api/speaking/evaluate', async (route) => {
      calls += 1;
      sizes.push(route.request().postDataBuffer()?.toString('latin1').match(/synthetic kept recording \d/)?.[0]);
      return route.abort('connectionreset');
    });
    const area = page.locator('main');
    await area.getByRole('button', { name: /^Start recording|^Record/ }).first().click();
    await area.getByRole('button', { name: 'Stop recording', exact: true }).click();
    const kept = area.getByTestId('kept-recording');
    await expect(kept.getByText(TITLE)).toBeVisible();
    await expect.poll(() => calls).toBe(1);
    await kept.getByRole('button', { name: 'Record again', exact: true }).click();
    await area.getByRole('button', { name: 'Stop recording', exact: true }).click();
    await expect.poll(() => calls).toBe(2);
    await expect(kept).toHaveCount(1);
    if (sizes.every(Boolean)) expect(sizes).toEqual([`${SECRET} 1`, `${SECRET} 2`]);
  });

  test('Review voice message: the recording waits, and is not read twice', async ({ page }) => {
    await page.goto('/review?week=4');
    let transcribed = 0;
    let checked = 0;
    await page.route('**/api/speaking/transcribe', (route) => {
      transcribed += 1;
      return transcribed === 1 ? route.abort('connectionreset') : route.fulfill({ json: { transcript: 'The meeting is on Friday.' } });
    });
    await page.route('**/api/mediation/feedback', (route) => {
      checked += 1;
      return checked === 1 ? route.fulfill({ status: 503, json: { error: 'Please refresh the page.' } }) : route.fulfill({ json: {
        attemptId: 'a', criteria: [{ label: 'Task fulfilment', note: 'You gave the day.' }],
        readerNeed: 'Yes', feedback: 'Clear message.', suggestion: 'Add the time.',
      } });
    });
    const area = page.getByRole('region', { name: 'Week 4 mediation task' });
    await area.getByRole('button', { name: 'Record voice message', exact: true }).click();
    await area.getByRole('button', { name: 'Start recording', exact: true }).click();
    await area.getByRole('button', { name: 'Stop recording', exact: true }).click();
    const kept = area.getByTestId('kept-recording');
    await expect(kept.getByText(TITLE)).toBeVisible();
    await expectNothingStored(page);
    const again = kept.getByRole('button', { name: 'Try saving again' });
    await again.click();
    await expect.poll(() => checked).toBe(1);
    await expect(again).toBeEnabled();
    await again.click();
    await expect(area.getByText('You gave the day.')).toBeVisible();
    await expect(kept).toHaveCount(0);
    expect(transcribed).toBe(2);
  });

  test('words typed in the plan before the page is ready are saved, and win over older notes', async ({ page }) => {
    await page.goto('/week/1/speaking');
    const flow = page.locator('[data-step-flow="week-1-speaking"]');
    const change = flow.getByLabel('Your notes: The change');
    const now = flow.getByLabel('Your notes: Now');
    await openStep(flow, 'plan');
    await change.fill('old city');
    await now.fill('good job');
    await expect.poll(() => savedPlanNote(page, 'Now')).toBe('good job');

    const release = await holdScripts(page);
    await page.reload({ waitUntil: 'commit' });
    await change.fill('new city');
    // The scripts have not run, so nothing can be saved yet.
    expect(await savedPlanNote(page, 'The change')).toBe('old city');
    release();
    await expect.poll(() => savedPlanNote(page, 'The change')).toBe('new city');
    expect(await savedPlanNote(page, 'Now')).toBe('good job');
    await expect(change).toHaveValue('new city');
    await expect(now).toHaveValue('good job');

    await page.reload();
    await expect.poll(() => openStepKey(flow)).toBe('try1');
    await openStep(flow, 'plan');
    await expect(change).toHaveValue('new city');
    await expect(now).toHaveValue('good job');
  });

  test('plan notes from before a deletion stay away when the learner types before the page is ready', async ({ page }) => {
    await page.goto('/week/1/speaking');
    const flow = page.locator('[data-step-flow="week-1-speaking"]');
    const change = flow.getByLabel('Your notes: The change');
    const now = flow.getByLabel('Your notes: Now');
    await openStep(flow, 'plan');
    await now.fill('deleted job');
    await expect.poll(() => savedPlanNote(page, 'Now')).toBe('deleted job');
    // The data was deleted on another device: this copy belongs to an older generation.
    await page.evaluate((key) => {
      const copy = JSON.parse(localStorage.getItem(key));
      localStorage.setItem(key, JSON.stringify({ ...copy, generation: '00000000-0000-4000-8000-000000000000' }));
    }, `${PLAN_NOTES_PREFIX}1`);

    const release = await holdScripts(page);
    await page.reload({ waitUntil: 'commit' });
    await change.fill('new city');
    await expect(now).toHaveValue('');
    release();
    await expect.poll(() => savedPlanNote(page, 'The change')).toBe('new city');
    await expect(change).toHaveValue('new city');
    await expect(now).toHaveValue('');
    expect(await page.evaluate((key) => localStorage.getItem(key), `${PLAN_NOTES_PREFIX}1`)).not.toContain('deleted job');
  });

  test('the Writing boxes open only when the page can save them', async ({ page }) => {
    const release = await holdScripts(page);
    await page.goto('/week/1/writing', { waitUntil: 'commit' });
    await expect(page.getByText('Loading your writing…')).toBeVisible();
    await expect(page.locator('#writing-practice textarea, #writing-practice input')).toHaveCount(0);
    release();
    const flow = page.locator('[data-step-flow="week-1-writing"]');
    await openStep(flow, 'draft1');
    const words = 'Last year I moved to a new city.';
    await flow.locator('[data-step-key="draft1"] textarea').first().fill(words);
    await expect(flow.getByTestId('draft-save-status').first()).toContainText('Saved ✓');
    await page.reload();
    await openStep(flow, 'draft1');
    await expect(flow.locator('[data-step-key="draft1"] textarea').first()).toHaveValue(words);
  });

  test('the plan notes come back after a reload', async ({ page }) => {
    await page.goto('/week/1/speaking');
    const flow = page.locator('[data-step-flow="week-1-speaking"]');
    await openStep(flow, 'plan');
    await flow.getByLabel('Your notes: The change').fill('new city');
    await expect.poll(() => savedPlanNote(page, 'The change')).toBe('new city');
    await page.reload();
    // The plan has key words, so the task opens at the next step.
    await expect.poll(() => openStepKey(flow)).toBe('try1');
    await expect(flow.getByRole('list', { name: 'Your plan' })).toContainText('The change: new city');
    await openStep(flow, 'plan');
    await expect(flow.getByLabel('Your notes: The change')).toHaveValue('new city');
    // The way to the warm-up is above the plan (finding 13).
    await flow.locator('[data-step-key="plan"]').getByRole('button', { name: 'Part 1 warm-up (optional)', exact: true }).click();
    await expect(flow.locator('[data-step-key="part1"]')).toBeVisible();
  });

  test.describe('with the service worker', () => {
    test.use({ serviceWorkers: 'allow' });

    test('losing the connection does not open the offline page', async ({ page, context }) => {
      const flow = await openPart2(page);
      await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
      await context.setOffline(true);
      await record(flow, 'Record try 1');
      await expect(flow.getByTestId('kept-recording').getByText(TITLE)).toBeVisible();
      // Long enough for the refresh and the page load that used to follow.
      await page.waitForTimeout(3_000);
      await expect(page).toHaveURL(/\/week\/1\/speaking$/);
      await expect(flow.getByTestId('kept-recording')).toBeVisible();
    });
  });
});
