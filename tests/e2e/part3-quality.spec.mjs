import { expect, test } from './helpers/isolated-test.mjs';
import { createClient } from '@supabase/supabase-js';
import { assertE2ESupabaseApiTarget } from '../../scripts/assert-e2e-supabase-target.mjs';
import { acquireTestUser, releaseTestUser } from '../../scripts/lib/e2e-user-pool.mjs';
import { canUseReadingGateFixture, signInExistingLearner } from './helpers/reading-gate.mjs';
import { openWeekTask } from './helpers/week-tasks.mjs';

const canUseFixture = Boolean(process.env.E2E_SUPABASE_URL && process.env.E2E_SUPABASE_SERVICE_ROLE_KEY && canUseReadingGateFixture);
const WEEKS = [1, 2, 8, 16, 32];
const OPTIONS = ['beach', 'museum', 'mountain walk', 'food market', 'historic town'];

async function fakeMicrophone(page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }) } });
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

async function openPart3(page, week) {
  await page.goto(`/week/${week}`);
  await openWeekTask(page, 'speaking-practice');
  const section = page.locator('#speaking-practice');
  const flow = section.locator('[data-step-flow^="week-"][data-step-flow$="-speaking"]');
  const openKey = () => flow.locator('[data-step-open="true"]').first().getAttribute('data-step-key');
  for (let attempt = 0; attempt < 12 && (await openKey()) !== 'part3'; attempt += 1) {
    await flow.getByRole('button', { name: /^Next: / }).click();
  }
  await expect.poll(openKey).toBe('part3');
  return flow.locator('[data-step-key="part3"] section[aria-label="Part 3 discuss and decide"]');
}

test('Part 3 scripted agreement exposes tappable self-check boxes at 375 px and desktop for weeks 1, 2, 8, 16 and 32', async ({ page }) => {
  test.skip(!canUseFixture, 'Part 3 layout E2E requires the job-local Supabase stack and its user pool.');
  test.setTimeout(240_000);
  page.setDefaultTimeout(15_000);
  page.setDefaultNavigationTimeout(30_000);
  const target = assertE2ESupabaseApiTarget();
  const admin = createClient(target.projectUrl, target.serviceRoleKey, { auth: { persistSession: false } });
  const learner = await acquireTestUser(admin, 'part3-quality');
  try {
    const { error: profileError } = await admin.from('profiles').update({ role: 'teacher' }).eq('id', learner.id);
    if (profileError) throw new Error(`Could not enable draft-week E2E visibility: ${profileError.message}`);
    await signInExistingLearner(page, learner);
    await fakeMicrophone(page);
    let selectedOption = OPTIONS[0];
    let selectedWeek = WEEKS[0];
    await page.route('**/api/speaking/part3/turn', async (route) => {
      const option = selectedOption;
      await route.fulfill({ status: 200, json: {
        turnId: 'f0000000-0000-8000-8000-000000000001', turnIndex: 1, weekNumber: selectedWeek,
        href: '/api/speaking/part3/recording/f0000000-0000-8000-8000-000000000001',
        transcript: `I agree on the ${option}.`,
        reply: `So we've agreed: the ${option}. Tap “Finish and get feedback” when you're ready.`,
        countsAsEnglish: true, turnsRemaining: 11,
      } });
    });

    for (const week of WEEKS) {
      await page.setViewportSize({ width: 375, height: 812 });
      const part3 = await openPart3(page, week);
      const options = part3.getByLabel('Five options to discuss').locator('li');
      await expect(options).toHaveCount(5);
      selectedWeek = week;
      selectedOption = (await options.first().innerText()).replace(/^\d+\.\s*/, '').trim();
      const record = part3.getByRole('button', { name: /^Record your (?:first|next) answer$/ });
      await expect(record).toBeVisible();
      await expect(record).toBeEnabled();
      await record.click();
      await part3.getByRole('button', { name: 'Stop recording', exact: true }).click();
      await expect(part3.getByText(/So we've agreed:/)).toBeVisible();
      await part3.getByRole('button', { name: 'Finish and get feedback', exact: true }).click();
      const selfCheck = part3.getByRole('group', { name: 'Part 3 checklist' });
      await expect(selfCheck.getByText('Part 3 checklist · Tick what you did')).toBeVisible();
      const boxes = selfCheck.locator('input[type="checkbox"]');
      await expect(boxes).toHaveCount(4);
      for (let i = 0; i < await boxes.count(); i += 1) {
        const box = boxes.nth(i);
        const label = box.locator('xpath=..');
        const labelBounds = await label.boundingBox();
        expect(labelBounds).not.toBeNull();
        expect(labelBounds.height).toBeGreaterThanOrEqual(44);
        expect(labelBounds.x + labelBounds.width).toBeLessThanOrEqual(376);
        await label.click();
        await expect(box).toBeChecked();
      }
      await page.setViewportSize({ width: 1280, height: 800 });
      for (const box of await boxes.all()) {
        const labelBounds = await box.locator('xpath=..').boundingBox();
        expect(labelBounds).not.toBeNull();
        expect(labelBounds.height).toBeGreaterThanOrEqual(44);
        expect(labelBounds.x + labelBounds.width).toBeLessThanOrEqual(1281);
      }
    }
  } finally {
    await releaseTestUser(admin, learner);
  }
});
