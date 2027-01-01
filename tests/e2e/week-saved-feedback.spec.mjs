import { expect as baseExpect, test } from './helpers/isolated-test.mjs';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { LIVE_PROJECT_REF } from '../../scripts/assert-e2e-supabase-target.mjs';
import { acquireTestUser, releaseTestUser } from '../../scripts/lib/e2e-user-pool.mjs';
import { canUseReadingGateFixture, signInExistingLearner } from './helpers/reading-gate.mjs';
import { openStep } from './helpers/phone-steps.mjs';

/**
 * Record on the computer, open the week page on the phone, and see the feedback.
 *
 * The pages, the rows, sign-in and deletion are real. Only the microphone and
 * the AI answer are synthetic: the fake check saves the row that the real
 * evaluate route saves.
 */
const expect = baseExpect.configure({ timeout: 20_000 });
test.use({ serviceWorkers: 'block', viewport: { width: 1280, height: 800 } });

const week1 = JSON.parse(readFileSync(new URL('../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json', import.meta.url), 'utf8')).weeks[0];
const PHONE = { width: 375, height: 812 };
const PARTS = ['Fix these', 'Better', 'Sounds', "This week's grammar"];

const feedbackFor = (partType, word) => ({
  partType, summary: `You gave a clear reason (${word}).`, nextStep: 'Add one detail.',
  tryTwoFixes: [{ before: `I go to the ${word} yesterday`, after: `I went to the ${word} yesterday`, reason: 'Use the past simple for yesterday.' }],
  wordsToBetter: { text: `I went to the ${word} yesterday because I needed a walk.`, changes: [] },
  pronunciation: { hardWords: [{ word, sentence: `I go to the ${word} yesterday.` }], keyPhrases: [] },
  targetChecklist: [{ form: 'used to', used: false }], grammarTip: 'Try one sentence with used to.',
  improvedResponse: '', highlights: [], showExampleFirst: false, tips: [], corrections: [], errorPatterns: [], soundTips: [],
  areas: { grammar_and_vocabulary: null, discourse_management: null, pronunciation: null, interactive_communication: null },
});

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

async function save(admin, table, rows) {
  const { error } = await admin.from(table).insert(rows);
  if (error) throw new Error(`Could not save ${table}: ${error.message}`);
}

/** The saved row of one checked answer. */
const answerRow = (userId, feedback, transcript, extra = {}) => ({
  user_id: userId, week_number: 1, source: 'labs', transcript, feedback, status: 'evaluated', ...extra,
});

/** Open the fold under one answer and check the four parts. */
async function expectFeedback(page, label, word) {
  const row = page.getByTestId('week-saved-speaking').getByRole('listitem').filter({ hasText: label }).filter({ has: page.getByTestId('week-saved-feedback') });
  await expect(row).toHaveCount(1);
  const fold = row.getByTestId('week-saved-feedback');
  const summary = fold.locator('summary');
  await expect(summary).toContainText('See feedback');
  expect((await summary.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await expect(fold.getByTestId('saved-speaking-feedback')).toBeHidden();
  await summary.click();
  for (const part of PARTS) await expect(fold.getByRole('region', { name: part, exact: true })).toBeVisible();
  await expect(fold.getByRole('region', { name: 'Fix these', exact: true })).toContainText(`I went to the ${word} yesterday`);
  await expect(fold.getByRole('region', { name: 'Better', exact: true })).toContainText('because I needed a walk.');
  return fold;
}

test('record on the computer, then see the saved feedback on the phone', async ({ page, browser }) => {
  test.skip(!process.env.E2E_SUPABASE_URL || !process.env.E2E_SUPABASE_SERVICE_ROLE_KEY || !canUseReadingGateFixture, 'Requires the isolated E2E Supabase project.');
  test.setTimeout(180_000);
  const admin = createClient(process.env.E2E_SUPABASE_URL, process.env.E2E_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  const learner = await acquireTestUser(admin, 'week-saved-feedback');
  const second = await browser.newContext({ serviceWorkers: 'block', viewport: PHONE, isMobile: true, hasTouch: true });
  await second.route((url) => url.origin === `https://${LIVE_PROJECT_REF}.supabase.co` || /(^|\.)(groq|openai|anthropic)\.com$/.test(url.hostname), (route) => route.abort());
  try {
    // The computer: record the Part 1 answer on the week page.
    await fakeMicrophone(page);
    await page.route('**/api/speaking/evaluate', async (route) => {
      const feedback = feedbackFor('questions_about_you', 'market');
      const transcript = 'I go to the market yesterday.';
      await save(admin, 'speaking_attempts', answerRow(learner.id, feedback, transcript));
      await route.fulfill({ status: 200, json: { ...feedback, attemptId: randomUUID(), transcript, feedback: feedback.summary, modelAnswer: null, weekRecorded: null, strengths: [], improvements: [], newBadges: [] } });
    });
    await signInExistingLearner(page, learner);
    await page.goto('/week/1/speaking');
    await expect(page.getByTestId('week-saved-speaking')).toHaveCount(0);
    const flow = page.locator('[data-step-flow="week-1-speaking"]');
    await openStep(flow, 'part1');
    const part1 = flow.locator('section[aria-label="Part 1 optional warm-up"]');
    await part1.getByRole('button', { name: 'Record Part 1 answer', exact: true }).click();
    await part1.getByRole('button', { name: /^Stop/ }).click();
    await expect(part1.getByText('I went to the market yesterday').first()).toBeVisible();

    // A refresh on the computer keeps it.
    await page.reload();
    await expectFeedback(page, 'Part 1 answer', 'market');

    // A discussion with two turns and two checks, a Part 4 answer, and one without feedback.
    const turns = [randomUUID(), randomUUID()].map((id, index) => ({
      id, user_id: learner.id, week_number: 1, turn_index: index + 1, status: 'ready', extension: 'webm',
      recording_path: `${learner.id}/part3/1/${id}.webm`, transcript: `Discussion turn ${index + 1}.`, reply: 'What do you think?',
    }));
    await save(admin, 'speaking_part3_turns', turns);
    const last = { audio_path: turns[1].recording_path, mime_type: 'audio/webm' };
    await save(admin, 'speaking_attempts', answerRow(learner.id, { ...feedbackFor('discuss_and_decide', 'museum') }, 'First check.', last));
    await save(admin, 'speaking_attempts', answerRow(learner.id, { ...feedbackFor('discuss_and_decide', 'park') }, 'Second check.', last));
    await save(admin, 'speaking_attempts', answerRow(learner.id, feedbackFor('follow_up', 'station'), 'I go to the station yesterday.'));
    await save(admin, 'speaking_attempts', answerRow(learner.id, { partType: 'follow_up' }, 'An answer without feedback.'));

    // The phone: a new browser with nothing stored.
    const phone = await second.newPage();
    const aiCalls = [];
    phone.on('request', (request) => { if (/\/api\/(speaking|week\/speaking)\//.test(request.url()) && request.method() === 'POST') aiCalls.push(request.url()); });
    await signInExistingLearner(phone, learner);
    await phone.goto('/week/1/speaking');
    const saved = phone.getByTestId('week-saved-speaking');
    await expect(saved).toContainText('An answer without feedback.');
    await expect(saved.getByText('Part 3 turn')).toHaveCount(2);
    await expect(saved.getByTestId('week-saved-feedback')).toHaveCount(3);
    await expectFeedback(phone, 'Part 1 answer', 'market');
    await expectFeedback(phone, 'Part 3 discussion', 'park');
    await expectFeedback(phone, 'Part 4 answer', 'station');
    await expect(saved).not.toContainText('the museum');
    expect(await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 'no sideways scroll').toBeLessThanOrEqual(0);
    // The model talk is still locked: Part 2 is not recorded.
    expect(await phone.content()).not.toContain(week1.speaking.model.slice(0, 60));
    expect(aiCalls).toEqual([]);
    if (process.env.REVIEW_SHOTS) await saved.screenshot({ path: `${process.env.REVIEW_SHOTS}/week-saved-feedback-phone.png` });

    // My work has the same feedback.
    await phone.goto('/portfolio');
    const work = phone.getByTestId('portfolio-speaking').getByTestId('saved-speaking-feedback');
    await expect(work).toHaveCount(3);
    for (const word of ['market', 'park', 'station']) await expect(work.filter({ hasText: `I went to the ${word} yesterday` })).toHaveCount(1);
    if (process.env.REVIEW_SHOTS) await phone.getByTestId('portfolio-speaking').screenshot({ path: `${process.env.REVIEW_SHOTS}/my-work-phone.png` });

    // "Delete my data" on the computer takes the feedback away from the phone too.
    await page.goto('/privacy');
    await page.getByRole('button', { name: 'Delete my learning data & recordings' }).click();
    await page.getByLabel('Type DELETE to confirm').fill('DELETE');
    await page.getByRole('button', { name: 'Delete my data', exact: true }).click();
    await expect(page.getByText('Your data has been deleted.')).toBeVisible();
    await phone.goto('/week/1/speaking');
    await expect(phone.locator('#speaking-practice-body')).toBeVisible();
    await expect(phone.getByTestId('week-saved-speaking')).toHaveCount(0);
    expect(await phone.content()).not.toContain('I went to the market yesterday');
  } finally {
    await second.close();
    await releaseTestUser(admin, learner.id);
  }
});

test('Part 2 feedback is still there after a refresh and on a second device', async ({ page, browser }) => {
  test.skip(!process.env.E2E_SUPABASE_URL || !process.env.E2E_SUPABASE_SERVICE_ROLE_KEY || !canUseReadingGateFixture, 'Requires the isolated E2E Supabase project.');
  test.setTimeout(120_000);
  const admin = createClient(process.env.E2E_SUPABASE_URL, process.env.E2E_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  const learner = await acquireTestUser(admin, 'week-saved-part2');
  const second = await browser.newContext({ serviceWorkers: 'block', viewport: PHONE });
  try {
    // One checked take, through the real reservation and check functions.
    const call = async (name, args) => {
      const { data, error } = await admin.rpc(name, { p_user_id: learner.id, ...args });
      if (error) throw error;
      return data;
    };
    const takeId = randomUUID();
    const checkId = randomUUID();
    const reserved = await call('reserve_week_speaking_take', { p_week_number: 1, p_take_id: takeId, p_kind: 'first', p_extension: 'webm', p_notes: [], p_phrases: [], p_source_take_id: null });
    const uploaded = await admin.storage.from('speaking-recordings').upload(reserved.path, new Blob(['synthetic'], { type: 'audio/webm' }), { contentType: 'audio/webm' });
    if (uploaded.error) throw uploaded.error;
    await call('finish_week_speaking_upload', { p_take_id: takeId, p_success: true });
    await call('reserve_week_speaking_check', { p_take_id: takeId, p_check_id: checkId });
    await call('finish_week_speaking_check', { p_check_id: checkId, p_status: 'succeeded', p_transcript: 'I go to the beach yesterday.', p_feedback: feedbackFor('long_turn', 'beach') });

    await signInExistingLearner(page, learner);
    const phone = await second.newPage();
    await signInExistingLearner(phone, learner);
    for (const device of [page, page, phone]) {
      await device.goto('/week/1/speaking');
      const flow = device.locator('[data-step-flow="week-1-speaking"]');
      await openStep(flow, 'feedback');
      await expect(flow.locator('[data-step-key="feedback"]').getByText('I went to the beach yesterday').first()).toBeVisible();
    }
  } finally {
    await second.close();
    await releaseTestUser(admin, learner.id);
  }
});
