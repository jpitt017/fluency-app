import { expect as baseExpect, test } from './helpers/isolated-test.mjs';
import { createClient } from '@supabase/supabase-js';
import { assertE2ESupabaseApiTarget, LIVE_PROJECT_REF } from '../../scripts/assert-e2e-supabase-target.mjs';
import { acquireTestUser, releaseTestUser } from '../../scripts/lib/e2e-user-pool.mjs';
import { canUseReadingGateFixture, signInExistingLearner } from './helpers/reading-gate.mjs';
import { goToStep } from './helpers/phone-steps.mjs';
import { openWeekTask } from './helpers/week-tasks.mjs';

// Live incident 2026-12-18: after "Delete my learning data" on the computer,
// the same learner's phone got 409 [upload-epoch] epoch_changed on its week
// page, and a normal reload did not fix it. Real app, real isolated Storage
// and SQL; only the microphone is synthetic, and the Part 2 capture used here
// needs no AI provider.
const expect = baseExpect.configure({ timeout: 20_000 });
test.use({ serviceWorkers: 'block' });
const canUseFixture = Boolean(process.env.E2E_SUPABASE_URL && process.env.E2E_SUPABASE_SERVICE_ROLE_KEY && canUseReadingGateFixture);
const DELETED_ELSEWHERE = 'Your learning data was deleted on another device. Please reload to start again.';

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

async function recordTry1(page) {
  const flow = page.locator('[data-step-flow="week-1-speaking"]');
  await goToStep(flow, 'try1');
  const step = flow.locator('#week-1-speaking-step-try1');
  await step.getByRole('button', { name: 'Record try 1', exact: true }).click();
  await step.getByRole('button', { name: 'Stop recording', exact: true }).click();
}

test('delete on device A → device B reload → week page shows server state and recording succeeds', async ({ page, browser }) => {
  test.skip(!canUseFixture, 'Requires the pinned isolated E2E Supabase project.');
  test.setTimeout(180_000);
  const target = assertE2ESupabaseApiTarget();
  const admin = createClient(target.projectUrl, target.serviceRoleKey, { auth: { persistSession: false } });
  const learner = await acquireTestUser(admin, 'deleted-elsewhere');
  // Device A ("the computer") is a separate browser profile for the same account.
  const computer = await browser.newContext({ serviceWorkers: 'block' });
  const liveOrigin = `https://${LIVE_PROJECT_REF}.supabase.co`;
  await computer.route((url) => url.origin === liveOrigin || /(^|\.)(groq|openai|anthropic)\.com$/.test(url.hostname), (route) => route.abort());
  try {
    const before = await admin.from('profiles').select('data_deletion_generation').eq('id', learner.id).single();
    if (before.error) throw before.error;
    const phone = page;
    await fakeMicrophone(phone);
    const captures = [];
    phone.on('response', (response) => {
      if (response.url().endsWith('/api/week/speaking/capture')) captures.push(response.status());
    });

    // Device B (the phone) has the week page open.
    await signInExistingLearner(phone, learner);
    await phone.goto('/week/1');
    await openWeekTask(phone, 'speaking-practice');

    // Device A deletes the learning data, then records on the computer.
    const desk = await computer.newPage();
    await signInExistingLearner(desk, learner);
    await desk.goto('/privacy');
    await desk.getByRole('button', { name: 'Delete my learning data & recordings' }).click();
    await desk.getByLabel('Type DELETE to confirm').fill('DELETE');
    await desk.getByRole('button', { name: 'Delete my data', exact: true }).click();
    await expect(desk.getByText('Your data has been deleted.')).toBeVisible();
    const after = await admin.from('profiles').select('data_deletion_generation,data_deletion_completed_at').eq('id', learner.id).single();
    if (after.error) throw after.error;
    expect(after.data.data_deletion_generation).not.toBe(before.data.data_deletion_generation);
    expect(after.data.data_deletion_completed_at).toBeTruthy();
    const computerRecording = await admin.from('speaking_attempts').insert({
      user_id: learner.id, week_number: 1, source: 'labs', status: 'evaluated',
      transcript: 'Recorded on the computer after the deletion.', feedback: { partType: 'follow_up' },
    });
    if (computerRecording.error) throw computerRecording.error;

    // The phone records on the page it already had open: told why, once.
    await recordTry1(phone);
    const notice = phone.getByTestId('data-deleted-elsewhere');
    await expect(notice).toBeVisible();
    await expect(notice).toContainText(DELETED_ELSEWHERE);
    expect(captures).toEqual([409]);
    expect((await admin.from('week_speaking_takes').select('id').eq('user_id', learner.id)).data).toHaveLength(0);

    // The phone in the incident held a second, stale copy of the epoch cookie
    // (a Partitioned one) that a reload never replaced, and the browser read
    // it first. Chromium accepts Partitioned cookies only over https, so make
    // the same shape here with a longer path: listed first in document.cookie
    // on /week/1, and untouched by the proxy's Path=/ cookie.
    const origin = new URL(phone.url()).origin;
    await phone.context().addCookies([{
      name: 'fluency-data-generation', value: `${learner.id}.${before.data.data_deletion_generation}`,
      domain: new URL(origin).hostname, path: '/week', sameSite: 'Lax',
    }]);

    // A normal reload — no sign-out, no clearing site data — then it works.
    await Promise.all([phone.waitForEvent('load'), notice.getByRole('button', { name: 'Reload' }).click()]);
    await expect(phone.getByTestId('data-deleted-elsewhere')).toHaveCount(0);
    const cookieCopies = await phone.evaluate(() => document.cookie.split(';').map((part) => part.trim())
      .filter((part) => part.startsWith('fluency-data-generation=')).map((part) => part.split('.').pop()));
    expect(cookieCopies).toEqual([before.data.data_deletion_generation, after.data.data_deletion_generation]);
    await openWeekTask(phone, 'speaking-practice');
    await expect(phone.getByTestId('week-saved-speaking')).toContainText('Recorded on the computer after the deletion.');
    await recordTry1(phone);
    await expect(phone.getByText('First recording version 1 of 3 is ready to keep.')).toBeVisible();
    expect(captures).toEqual([409, 200]);
    const takes = await admin.from('week_speaking_takes').select('id,status').eq('user_id', learner.id);
    expect(takes.error).toBeNull();
    expect(takes.data).toHaveLength(1);

    // Reloading again does not change the epoch: only a deletion does.
    await phone.reload();
    const still = await admin.from('profiles').select('data_deletion_generation').eq('id', learner.id).single();
    expect(still.data.data_deletion_generation).toBe(after.data.data_deletion_generation);
  } finally {
    await computer.close();
    await releaseTestUser(admin, learner);
  }
});
