import { expect as baseExpect, test } from './helpers/isolated-test.mjs';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { assertE2ESupabaseApiTarget, E2E_LOCAL_PROJECT_REF } from '../../scripts/assert-e2e-supabase-target.mjs';
import { acquireTestUser, releaseTestUser } from '../../scripts/lib/e2e-user-pool.mjs';
import { readDeletionGeneration, hasExplicitUploadGeneration } from '../../lib/b1b2/deletion-generation.mjs';
import { freshRecordingKeyId } from '../../lib/b1b2/recording-key.mjs';
import { PART3_BUCKET, part3TurnHref } from '../../lib/b1b2/speaking-part3.mjs';
import { PARTICIPLE_GROUP_LABELS, participleFor } from '../../lib/curriculum/past-participles.mjs';
import { canUseReadingGateFixture } from './helpers/reading-gate.mjs';
import { advanceStep, openWeekTask, inputTaskBar, itemButton, openInputQuestions, openLastItem, openInputAfter } from './helpers/week-tasks.mjs';
import { goToStep, openStep, openStepKey, stepFlow, stepHeading, stepInList } from './helpers/phone-steps.mjs';

/**
 * Full phone-sized (375 px) learner pilot journey:
 *   sign in -> placement -> dashboard -> Week 1 (grammar incl. finality rules +
 *   Fix your mistakes + Participle check, vocabulary incl. gap text, reading,
 *   listening, speaking Part 2 + spoken Part 3, writing Draft 1 + Draft 2) ->
 *   Review (answer + Report this card) -> free Labs writing (no week) ->
 *   portfolio -> "Problem? Tell us" page + server time -> sign out ->
 *   sign in on a fresh browser context -> verify persistence & ticks.
 *
 * Uses pool learners only. Every database row, Storage upload, deletion-fence
 * check, RLS read and private 302 playback route runs for real; only the paid
 * LLM/Whisper provider calls are intercepted with handlers backed by the real
 * database RPCs and tables.
 *
 * Literal route strings in LEARNER_PAGES also keep scripts/lib/affected-e2e-specs.mjs
 * selecting this spec on every PR that touches any learner page or component.
 */

const PHONE_VIEWPORT = { width: 375, height: 667 };

const LEARNER_PAGES = [
  '/',
  '/login',
  '/onboarding/placement',
  '/dashboard',
  '/week/1',
  '/review',
  '/labs',
  '/labs/writing',
  '/labs/speaking',
  '/labs/pronunciation',
  '/labs/verb-forms',
  '/labs/discuss',
  '/portfolio',
  '/privacy',
  '/terms',
  '/offline',
  '/pricing',
];

const expect = baseExpect.configure({ timeout: 20_000 });
const canUseFixture = Boolean(
  process.env.E2E_SUPABASE_URL
  && process.env.E2E_SUPABASE_SERVICE_ROLE_KEY
  && canUseReadingGateFixture,
);

const details = JSON.parse(
  readFileSync(new URL('../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json', import.meta.url), 'utf8'),
);
const vocabBank = JSON.parse(
  readFileSync(new URL('../../supabase-b1-b2/content/curriculum/vocabulary-exercises-weeks-01-04-v2.json', import.meta.url), 'utf8'),
);
const inputReasons = JSON.parse(
  readFileSync(new URL('../../lib/curriculum/input-reasons.json', import.meta.url), 'utf8'),
);

const week1Grammar = Object.fromEntries(
  details.weeks.find((week) => week.number === 1).grammar.practice.items.map((item) => [item.id, item]),
);
const week1Reading = details.reading.weeks.find((week) => week.week === 1).questions;
const week1Listening = details.listening.weeks.find((week) => week.week === 1).questions;
const week1Vocab = vocabBank.weeks.find((week) => week.week === 1);

const WEEK1_DRAFT_1 = 'Three years ago I moved to Bristol for a new job. I was nervous at first because I had never lived abroad before. Every week I go to a local book club and met friendly neighbours. Gradually I got used to the weather and the busy buses in the city centre.';
const WEEK1_DRAFT_1_CORRECTED = 'Three years ago I moved to Bristol for a new job. I was nervous at first because I had never lived abroad before. Every week I went to a local book club and met friendly neighbours. Gradually I got used to the weather and the busy buses in the city centre.';
const WEEK1_DRAFT_2 = 'Three years ago, I moved to Bristol for a new job. I was nervous at first because I had never lived abroad before. However, every week I went to a local book club and met friendly neighbours. Since then, I have made good friends and gradually got used to the weather and busy buses.';
const FREE_LABS_WRITING = 'Last weekend I visited a quiet coastal town with my sister. Although the train was delayed by rain, we walked along the harbour, tried fresh seafood and took photographs before heading home in the evening.';

const PART2_TRANSCRIPT = 'Three years ago I moved to a new city for work. Since then, I have made good friends and I have got used to living here.';
const PART3_TURN_1 = 'I think joining a local club is the best way to meet people when you move to a new city.';
const PART3_REPLY_1 = 'That sounds practical. What about taking an evening class as another option?';
const PART3_TURN_2 = 'An evening class is helpful too, so I would combine a local club with a weekly class.';
const PART3_REPLY_2 = 'Great choice — combining both gives you regular ways to settle in.';
// Task 20: the extra recorded report turn after the decision.
const PART3_REPORT = 'We chose joining a local club and an evening class because both help me meet people every week.';
const PART3_REPORT_REPLY = 'Thank you — that is a clear summary of your decision.';

function makeWritingAreas(organisationScore) {
  return {
    content: { score: 4, strength: 'Answers every part of the prompt clearly.', improvement: 'Add one short reflection at the end.' },
    communicative_achievement: { score: 4, strength: 'Natural, friendly B1–B2 tone.', improvement: 'Keep the tone consistent throughout.' },
    organisation: { score: organisationScore, strength: 'Ideas follow a clear order.', improvement: 'Link contrasting ideas with however or although.' },
    language: { score: 3, strength: 'Good everyday vocabulary.', improvement: 'Watch past simple forms in finished-time clauses.' },
  };
}

function resolveOption(options, key) {
  const flatKey = Array.isArray(key) ? key.join(' ... ') : String(key);
  const exact = options.find((opt) => opt === flatKey);
  if (exact) return exact;
  const prefix = options.find((opt) => flatKey.startsWith(`${opt} `) || flatKey.startsWith(`${opt}(`));
  if (prefix) return prefix;
  throw new Error(`Could not match key ${JSON.stringify(key)} in options ${JSON.stringify(options)}`);
}

async function expectFitsPhone(page, label) {
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    overflow.scrollWidth,
    `${label}: horizontal overflow (${overflow.scrollWidth} > ${overflow.innerWidth})`,
  ).toBeLessThanOrEqual(overflow.innerWidth);
}

async function installFakeMicrophone(page) {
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
        this.ondataavailable?.({ data: new Blob(['synthetic pilot audio'], { type: 'audio/webm' }) });
        this.onstop?.();
      }
    };
  });
}

async function signInAtLogin(page, user) {
  await page.goto('/login');
  await page.getByLabel(/Email/i).fill(user.email);
  await page.getByLabel('Password', { exact: true }).fill(user.password);
  await page.getByRole('button', { name: /Sign in/i }).click();
  await page.waitForURL(/\/dashboard|\/onboarding\/placement|\/labs/, { timeout: 60_000 });
}

async function submitAndWait(page, button, pathname) {
  const [response] = await Promise.all([
    page.waitForResponse(
      (res) => new URL(res.url()).pathname === pathname && res.request().method() === 'POST',
      { timeout: 30_000 },
    ),
    button.click(),
  ]);
  expect(response.ok(), `POST ${pathname} failed with HTTP ${response.status()}`).toBe(true);
  return response.json();
}

async function checkGrammarItem(page, region, id, overrideAnswer) {
  const authored = week1Grammar[id];
  const card = region.locator(`#practice-item-${id}`);
  await expect(card).toBeVisible();
  if (authored.options.length > 0) {
    const choice = overrideAnswer ?? resolveOption(authored.options, authored.key);
    const optionIndex = authored.options.indexOf(choice);
    expect(optionIndex, `option ${choice} in ${id}`).toBeGreaterThanOrEqual(0);
    await card.locator('input[type="radio"]').nth(optionIndex).check();
  } else {
    const value = overrideAnswer ?? (Array.isArray(authored.key) ? authored.key.join(' ') : authored.key);
    await card.getByRole('textbox').first().fill(value);
  }
  return submitAndWait(page, card.getByRole('button', { name: 'Check', exact: true }), '/api/week/grammar/mark');
}

async function answerInputTask(page, section, questions) {
  await openInputQuestions(section);
  for (let i = 0; i < questions.length; i += 1) {
    const q = questions[i];
    await expect(section.getByRole('heading', { name: `Question ${i + 1} of ${questions.length}` })).toBeVisible();
    if (q.options.length === 0) {
      await section.getByLabel(`Answer to question ${i + 1}`).fill(q.key);
    } else {
      const target = resolveOption(q.options, q.key);
      const radio = section.locator(`input[type="radio"][name="${q.id}"]`).filter({
        has: page.locator('xpath=.'),
      });
      if ((await radio.count()) > 0) {
        await section.locator(`input[type="radio"][name="${q.id}"][value=${JSON.stringify(target)}]`).check();
      } else {
        await section.getByRole('button', { name: target, exact: true }).click();
      }
    }
    const result = await submitAndWait(
      page,
      section.getByRole('button', { name: 'Check', exact: true }),
      '/api/week/input/mark',
    );
    expect(result.correct, `${q.id} should be marked right`).toBe(true);
    if (i < questions.length - 1) {
      await inputTaskBar(section).getByRole('button', { name: 'Next question' }).click();
    }
  }
}

async function expectSavedInputTask(section, questions, skill) {
  await openInputQuestions(section);
  await expect(section.locator(`#${skill}-questions`).getByText(`You answered ${questions.length} of ${questions.length}. ${questions.length} were right.`)).toBeVisible();
  const first = questions[0];
  await section.getByRole('tab', { name: new RegExp(`^Go to question 1 of ${questions.length}`) }).click();
  const firstPanel = section.getByRole('tabpanel', { name: new RegExp(`^Go to question 1 of ${questions.length}`) });
  const chosen = firstPanel.locator(`input[type="radio"][name="${first.id}"][value=${JSON.stringify(resolveOption(first.options, first.key))}]`);
  await expect(chosen).toBeChecked();
  await expect(chosen).toBeDisabled();
  await expect(firstPanel.getByText('Correct.', { exact: true })).toBeVisible();
  const reviewed = inputReasons.items.find((entry) => entry.week === 1 && entry.skill === skill && entry.id === first.id);
  const quote = reviewed.sourceLine.replace(/^\p{Ll}/u, (letter) => letter.toUpperCase());
  // The teaching comes first; its one evidence quote is a line of its own.
  const feedback = firstPanel.getByTestId('input-choice-feedback');
  await expect(feedback.getByText(reviewed.reason, { exact: true })).toBeVisible();
  await expect(feedback.getByText(`“${quote}”`, { exact: true })).toBeVisible();
  expect((await feedback.textContent()).split(quote).length - 1).toBe(1);

  const last = questions.at(-1);
  await section.getByRole('tab', { name: new RegExp(`^Go to question ${questions.length} of ${questions.length}`) }).click();
  const lastPanel = section.getByRole('tabpanel', { name: new RegExp(`^Go to question ${questions.length} of ${questions.length}`) });
  const typed = lastPanel.getByLabel(`Answer to question ${questions.length}`);
  await expect(typed).toHaveValue(last.key);
  await expect(typed).toBeDisabled();
  await expect(lastPanel.getByText('Correct.', { exact: true })).toBeVisible();
}

async function expectLocalListeningFixture(section) {
  const player = section.getByTestId('listening-trial-player');
  await openInputQuestions(section);
  await expect(player).toBeVisible();
  // The sound is beside the controls, so it plays on when they move to the bar.
  const audio = section.getByTestId('listening-task').locator('audio').first();
  await expect.poll(() => audio.evaluate((element) => Number.isFinite(element.duration) ? element.duration : 0))
    .toBeGreaterThan(0);
}

async function expectPrivateRedirect(page, href) {
  const response = await page.request.get(href, { maxRedirects: 0 });
  expect(response.status(), `${href} should redirect to a short-lived signed URL`).toBe(302);
  const cacheControl = (response.headers()['cache-control'] ?? '').toLowerCase();
  expect(cacheControl, `${href} must be private, no-store`).toContain('no-store');
  expect(cacheControl, `${href} must be private`).toContain('private');
  const location = response.headers().location ?? '';
  expect(location, `${href} redirect location must include a signed token`).toContain('token=');
}

async function sendIssueReport(page, pathWithQuery, message) {
  const beforeMs = Date.now();
  await page.goto(pathWithQuery);
  const trigger = page.getByRole('button', { name: 'Problem? Tell us' });
  await expect(trigger).toBeVisible();
  await trigger.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('What would you like to tell us?').selectOption('idea');
  await dialog.getByLabel('Tell us what happened').fill(message);
  await submitAndWait(page, dialog.getByRole('button', { name: 'Send report' }), '/api/issues');
  await expect(dialog.getByText("Thank you! We'll look at this soon.")).toBeVisible();
  await dialog.getByRole('button', { name: 'Close', exact: true }).last().click();
  const afterMs = Date.now();
  return { beforeMs, afterMs };
}

test('"Problem? Tell us" button appears on every learner page at 375px', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize(PHONE_VIEWPORT);
  await page.emulateMedia({ reducedMotion: 'reduce' });

  for (const path of LEARNER_PAGES) {
    const response = await page.goto(path);
    expect(response?.status(), `${path} status`).toBeLessThan(400);
    const button = page.getByRole('button', { name: 'Problem? Tell us' });
    await expect(button, `"Problem? Tell us" missing on ${path}`).toBeVisible();
    await button.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog, `report dialog did not open on ${path}`).toBeVisible();
    await expect(dialog.getByText('Please sign in to send a report.')).toBeVisible();
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(dialog).toBeHidden();
  }
});

test('reading and listening restore final wrong choices and a typed first retry', async ({ page }) => {
  test.skip(!canUseFixture, 'Isolated E2E Supabase admin credentials are unavailable.');
  test.setTimeout(180_000);
  const target = assertE2ESupabaseApiTarget();
  const admin = createClient(target.projectUrl, target.serviceRoleKey, { auth: { persistSession: false } });
  const learner = await acquireTestUser(admin, 'pilot-input-resume');
  try {
    await page.setViewportSize(PHONE_VIEWPORT);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await signInAtLogin(page, learner);
    for (const [skill, questions] of [['reading', week1Reading], ['listening', week1Listening]]) {
      const choice = questions[0];
      const wrong = choice.options.find((option) => option !== resolveOption(choice.options, choice.key));
      const typed = questions.at(-1);
      const firstChoice = await page.request.post('/api/week/input/mark', {
        data: { week: 1, skill, id: choice.id, answer: wrong },
      });
      expect(firstChoice.ok()).toBe(true);
      const choiceMark = await firstChoice.json();
      expect(choiceMark.correct).toBe(false);
      expect(choiceMark.retry).toBe(false);
      expect(choiceMark.correctAnswer).toBe(resolveOption(choice.options, choice.key));
      expect(choiceMark.reason).toBeTruthy();

      const firstTyped = await page.request.post('/api/week/input/mark', {
        data: { week: 1, skill, id: typed.id, answer: 'completely wrong' },
      });
      expect(firstTyped.ok()).toBe(true);
      const retryMark = await firstTyped.json();
      expect(retryMark.retry).toBe(true);
      expect(retryMark.correctAnswer).toBeNull();
      expect(retryMark.reason).toBeNull();

      await page.goto(`/week/1#${skill}-practice`);
      await page.reload();
      await openWeekTask(page, `${skill}-practice`);
      const section = page.locator(`#${skill}-practice`);
      if (skill === 'listening' && target.projectRef === E2E_LOCAL_PROJECT_REF) await expectLocalListeningFixture(section);
      await expect(section.getByText('0 of 1 correct so far.')).toBeVisible();
      await section.getByRole('tab', { name: new RegExp(`^Go to question 1 of ${questions.length}`) }).click();
      const savedChoice = section.locator(`input[type="radio"][name="${choice.id}"][value=${JSON.stringify(wrong)}]`);
      await expect(savedChoice).toBeChecked();
      await expect(savedChoice).toBeDisabled();
      const feedback = section.getByTestId('input-choice-feedback').filter({ visible: true });
      const quote = choiceMark.sourceLine.replace(/^\p{Ll}/u, (letter) => letter.toUpperCase());
      await expect(feedback.getByText(choiceMark.reason, { exact: true })).toBeVisible();
      await expect(feedback.getByText(`“${quote}”`, { exact: true })).toBeVisible();
      expect((await feedback.textContent()).split(quote).length - 1).toBe(1);
      await expect(section.getByRole('status').filter({ hasText: 'Correct answer:' })).toContainText(choiceMark.correctAnswer);

      await section.getByRole('tab', { name: new RegExp(`^Go to question ${questions.length} of ${questions.length}`) }).click();
      const input = section.getByLabel(`Answer to question ${questions.length}`);
      await expect(input).toHaveValue('completely wrong');
      await expect(input).toBeEnabled();
      await expect(section.getByText('Not quite. Try again.')).toBeVisible();
      await expect(section.getByRole('status').filter({ hasText: 'Not quite. Try again.' })).not.toContainText(typed.key);
      await input.fill(typed.key);
      const second = await submitAndWait(page, section.getByRole('button', { name: 'Check', exact: true }), '/api/week/input/mark');
      expect(second.correct).toBe(true);
      expect(second.withHelp).toBe(true);
      await expect(section.getByText('1 of 2 correct so far.')).toBeVisible();
    }
  } finally {
    await releaseTestUser(admin, learner.id);
  }
});

/**
 * The ✓ is on the week page and the task is on its own page, so read the card in
 * a second tab: the task the learner is in the middle of stays as it is.
 */
async function expectTaskDone(page, key, done, message) {
  const hub = await page.context().newPage();
  try {
    await hub.goto('/week/1');
    const status = hub.locator(`a[data-task-card="${key}"] [data-status]`);
    if (done) await expect(status, message).toHaveText('Done ✓');
    else await expect(status, message).not.toHaveText(/✓/);
  } finally {
    await hub.close();
  }
}

test('full pilot learner journey at 375px persists across sign-out and a new browser context', async ({ page, browser, baseURL }) => {
  test.skip(!canUseFixture, 'Isolated E2E Supabase admin credentials are unavailable.');
  test.setTimeout(360_000);

  const target = assertE2ESupabaseApiTarget();
  const admin = createClient(target.projectUrl, target.serviceRoleKey, { auth: { persistSession: false } });
  const learner = await acquireTestUser(admin, 'pilot-journey');

  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  const state = {
    part2TakeId: null,
    part3TurnIds: [],
    part3AudioPath: null,
    part3AttemptId: null,
    draft1Id: null,
    draft2Id: null,
    freeLabsId: null,
    writingRequests: [],
    reviewedCardCount: 0,
    reportedIssueWindows: [],
  };

  try {
    await page.setViewportSize(PHONE_VIEWPORT);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await installFakeMicrophone(page);

    // Intercept paid AI/Whisper routes while executing the real database RPCs,
    // real Storage uploads and real table writes underneath.
    await page.route('**/api/week/speaking/check', async (route) => {
      const { takeId } = route.request().postDataJSON();
      state.part2TakeId = takeId;
      const checkId = randomUUID();
      const reserved = await admin.rpc('reserve_week_speaking_check', {
        p_user_id: learner.id,
        p_take_id: takeId,
        p_check_id: checkId,
      });
      if (reserved.error) throw reserved.error;
      const feedback = {
        transcript: PART2_TRANSCRIPT,
        improvedResponse: 'Three years ago, I moved to a new city for work. Since then, I have made good friends and gradually got used to living here.',
        highlights: [
          { substring: 'Since then, I have made', label: 'Present perfect', explanation: 'Connects the past move to now.' },
        ],
        showExampleFirst: false,
        areas: {
          grammar_and_vocabulary: { score: 4, strength: 'Clear past simple and present perfect.', improvement: 'Add a linker like however.' },
          discourse_management: { score: 4, strength: 'Clear timeline from past to now.', improvement: 'Add one example of a challenge.' },
          pronunciation: null,
          interactive_communication: null,
        },
        structure: {
          original: PART2_TRANSCRIPT,
          upgraded: 'Although I was nervous, I moved to a new city for work.',
          explanation: 'Use although to contrast feelings and action.',
          structure: 'although',
        },
        cuePoints: [{ label: 'The change', quote: 'moved to a new city' }],
        fluency: { wordCount: 25, seconds: 32, wordsPerMinute: 47, pauses: 1 },
        soundTips: [{ word: 'moved', label: 'Past ending /d/', tip: 'Here -ed sounds like /d/.' }],
      };
      const finished = await admin.rpc('finish_week_speaking_check', {
        p_user_id: learner.id,
        p_check_id: checkId,
        p_status: 'succeeded',
        p_transcript: PART2_TRANSCRIPT,
        p_feedback: feedback,
      });
      if (finished.error || !finished.data) throw finished.error || new Error('finish_week_speaking_check failed');
      await route.fulfill({ status: 200, json: { ...feedback, takeId, weekRecorded: true } });
    });

    await page.route('**/api/speaking/part3/turn', async (route) => {
      const headers = new Headers(route.request().headers());
      const rawBody = route.request().postDataBuffer();
      const parsedReq = new Request('http://127.0.0.1/api/speaking/part3/turn', {
        method: 'POST',
        headers: { 'content-type': headers.get('content-type') || '' },
        body: rawBody,
      });
      const form = await parsedReq.formData();
      const history = JSON.parse(String(form.get('messages')));
      if (state.part3TurnIds.length > 0) {
        expect(history).toContainEqual({ role: 'user', content: PART3_TURN_1 });
        expect(history).toContainEqual({ role: 'assistant', content: PART3_REPLY_1 });
      }
      const audio = form.get('audio');
      expect(audio && typeof audio.size === 'number' && audio.size > 0, 'Part 3 turn must upload recorded audio').toBe(true);
      const weekNumber = Number(form.get('weekNumber'));
      expect(weekNumber).toBe(1);

      const generation = await readDeletionGeneration(admin, learner.id, headers);
      const turnId = await freshRecordingKeyId(admin, generation);
      const reserved = await admin.rpc('reserve_speaking_part3_turn', {
        p_user_id: learner.id,
        p_week_number: weekNumber,
        p_turn_id: turnId,
        p_extension: 'webm',
      });
      if (reserved.error || !reserved.data?.path) {
        throw reserved.error || new Error('reserve_speaking_part3_turn failed');
      }
      const audioBytes = Buffer.from(await audio.arrayBuffer());
      const uploaded = await admin.storage.from(PART3_BUCKET).upload(reserved.data.path, audioBytes, {
        contentType: 'audio/webm',
        upsert: false,
        ...(generation ? {
          metadata: {
            data_deletion_generation: generation,
            data_deletion_client: hasExplicitUploadGeneration(headers, learner.id) ? 'v1' : 'legacy',
          },
        } : {}),
      });
      if (uploaded.error) throw uploaded.error;

      const turnNumber = state.part3TurnIds.length;
      const transcript = turnNumber === 0 ? PART3_TURN_1 : turnNumber === 1 ? PART3_TURN_2 : PART3_REPORT;
      const reply = turnNumber === 0 ? PART3_REPLY_1 : turnNumber === 1 ? PART3_REPLY_2 : PART3_REPORT_REPLY;
      const finished = await admin.rpc('finish_speaking_part3_upload', {
        p_user_id: learner.id,
        p_turn_id: turnId,
        p_success: true,
        p_transcript: transcript,
        p_reply: reply,
      });
      if (finished.error || finished.data !== true) {
        throw finished.error || new Error('finish_speaking_part3_upload failed');
      }
      state.part3TurnIds.push(turnId);
      state.part3AudioPath = reserved.data.path;
      await route.fulfill({
        status: 200,
        json: {
          turnId,
          turnIndex: Number(reserved.data.turnIndex),
          weekNumber,
          href: part3TurnHref(turnId),
          transcript,
          reply,
        },
      });
    });

    await page.route('**/api/speaking/evaluate', async (route) => {
      const body = route.request().postDataJSON();
      expect(body.partType).toBe('discuss_and_decide');
      expect(body.weekNumber).toBe(1);
      expect(body.part3TurnId).toBe(state.part3TurnIds.at(-1));
      // Task 20: the feedback request carries the full conversation, report
      // turn included, so the model can judge the two interaction facts.
      expect(Array.isArray(body.conversation)).toBe(true);
      expect(body.conversation.some((entry) => entry.role === 'user' && entry.content === PART3_REPORT)).toBe(true);
      const areas = {
        grammar_and_vocabulary: { score: 4, strength: 'Clear opinions and linking.', improvement: 'Try adding would rather.' },
        discourse_management: { score: 4, strength: 'Stays focused on the decision goal.', improvement: 'Give one brief reason against another option.' },
        pronunciation: null,
        interactive_communication: { score: 4, strength: 'Responds directly to partner suggestions.', improvement: 'Ask your partner a question back.' },
      };
      const interaction = { followUp: true, disagreement: true };
      const feedback = {
        summary: 'You compared options clearly and reached a sensible decision.',
        nextStep: 'Ask your partner which option they prefer.',
        improvedResponse: PART3_REPORT,
        wordsToBetter: null, // no verified language errors: do not invent a rewrite
        highlights: [],
        showExampleFirst: false,
        examplePromptMessage: null,
        tips: ['Respond to your partner before choosing.'],
        areas,
        interaction,
        partType: 'discuss_and_decide',
      };
      const inserted = await admin.from('speaking_attempts').insert({
        user_id: learner.id,
        week_number: 1,
        source: 'week',
        audio_path: state.part3AudioPath,
        mime_type: 'audio/webm',
        duration_seconds: 18,
        transcript: body.transcript,
        word_count: String(body.transcript).trim().split(/\s+/).length,
        fluency: 4,
        lexical_range: 4,
        grammar_accuracy: 4,
        coherence: 4,
        feedback,
        status: 'evaluated',
      }).select('id').single();
      if (inserted.error) throw inserted.error;
      state.part3AttemptId = inserted.data.id;
      await route.fulfill({
        status: 200,
        json: {
          attemptId: inserted.data.id,
          discussionSaved: true,
          weekRecorded: true,
          transcript: body.transcript,
          feedback: feedback.summary,
          nextStep: feedback.nextStep,
          improvedResponse: feedback.improvedResponse,
          wordsToBetter: feedback.wordsToBetter,
          highlights: [],
          showExampleFirst: false,
          strengths: ['Clear decision.'],
          improvements: ['Invite your partner to agree.'],
          corrections: [],
          errorPatterns: [],
          tips: feedback.tips,
          areas,
          interaction,
          soundTips: [],
          newBadges: [],
        },
      });
    });

    await page.route('**/api/writing/correct', async (route) => {
      const body = route.request().postDataJSON();
      state.writingRequests.push({ weekNumber: body.weekNumber ?? null, revisedFrom: body.revisedFrom ?? null });
      const text = String(body.text ?? '').trim();
      const words = text.split(/\s+/).filter(Boolean).length;
      const isWeek = body.weekNumber === 1;
      const isRevision = Boolean(body.revisedFrom);
      const areas = makeWritingAreas(isRevision ? 3 : 2);
      const corrected = isWeek && !isRevision ? WEEK1_DRAFT_1_CORRECTED : text;
      const b2Text = isWeek
        ? 'Three years ago, I relocated to Bristol for a new role. Although I felt anxious initially, attending a weekly book club helped me settle in.'
        : 'Last weekend I visited a peaceful coastal town with my sister; despite the rainy train delay, we thoroughly enjoyed the harbour walk.';
      const summary = isRevision
        ? 'Clearer linking and past tenses in Draft 2.'
        : isWeek
          ? 'Friendly story about moving to Bristol; check one past simple verb.'
          : 'Clear, natural free practice writing.';
      const closingNote = isRevision ? 'Great revision — your linkers flow nicely.' : 'Strong start.';
      const corrections = isWeek && !isRevision
        ? [{ original: 'go', corrected_sentence: 'went', explanation: 'Use past simple for a finished weekly habit here.', error_category: 'tense' }]
        : [];
      const b2Upgrades = [{ original: 'friendly neighbours', b2: 'welcoming neighbours', reason: 'More precise B2 adjective.' }];

      if (isRevision) {
        expect(body.revisedFrom).toBe(state.draft1Id);
      }

      const inserted = await admin.from('writing_submissions').insert({
        user_id: learner.id,
        source: isWeek ? 'week' : 'labs',
        ...(isWeek ? { week_number: 1 } : {}),
        ...(isRevision ? { revised_from: body.revisedFrom } : {}),
        body: text,
        word_count: words,
        task_response: areas.content.score,
        organisation: areas.organisation.score,
        grammar_accuracy: areas.language.score,
        lexical_range: areas.language.score,
        style: areas.communicative_achievement.score,
        status: 'evaluated',
        corrections,
        feedback: {
          summary,
          corrected,
          b2Upgrades,
          b2Text,
          closingNote,
          notes: [],
          errorPatterns: [],
          variety: 'British',
          areas,
          wordCount: words,
        },
      }).select('id').single();
      if (inserted.error) throw inserted.error;

      // Mirror the real route: clear the saved working draft on submission.
      const clearDraft = isWeek
        ? admin.from('writing_drafts').delete().eq('user_id', learner.id).eq('source', 'week').eq('week_number', 1)
        : admin.from('writing_drafts').delete().eq('user_id', learner.id).eq('source', 'labs').is('week_number', null);
      await clearDraft;

      if (isWeek) {
        const marker = await admin.from('week_output_submissions').upsert(
          { user_id: learner.id, week_number: 1, skill: 'writing' },
          { onConflict: 'user_id,week_number,skill' },
        );
        if (marker.error) throw marker.error;
        if (isRevision) state.draft2Id = inserted.data.id;
        else state.draft1Id = inserted.data.id;
      } else {
        state.freeLabsId = inserted.data.id;
      }

      await route.fulfill({
        status: 200,
        json: {
          modelAnswer: isWeek ? 'Model answer unlocked for Week 1.' : null,
          weekRecorded: isWeek ? true : null,
          submissionId: inserted.data.id,
          saved: true,
          savingFailed: false,
          corrected,
          b2Upgrades,
          b2Text,
          closingNote,
          feedback: summary,
          notes: [],
          corrections,
          errorPatterns: [],
          areas,
          wordCount: words,
          contentCappedUnder100: false,
          wordCountTip: null,
          newBadges: [],
          cached: false,
        },
      });
    });

    // 1. Sign in at phone size.
    await signInAtLogin(page, learner);

    // 2. Placement (24 v2 questions + Skip sample -> Foundation -> Week 1).
    await page.goto('/onboarding/placement');
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    await expectFitsPhone(page, 'placement');
    // Task 49 (7.65): no report button or Sign out during the test.
    await expect(page.getByRole('button', { name: 'Problem? Tell us' })).toBeHidden();
    await expect(page.getByRole('button', { name: 'Sign out' })).toBeHidden();
    for (let i = 0; i < 24; i += 1) {
      await page.getByTestId('placement-option').first().click();
      const label = i === 23 ? /Continue to Writing Sample/i : /^Next Question$/i;
      await page.getByRole('button', { name: label }).click();
    }
    await expect(page.getByRole('heading', { name: 'Write a short text (optional)' })).toBeVisible();
    const [placementSave] = await Promise.all([
      page.waitForResponse((response) => new URL(response.url()).pathname === '/api/placement/complete'
        && response.request().method() === 'POST'),
      page.getByRole('button', { name: 'Skip sample', exact: true }).click(),
    ]);
    expect(placementSave.ok(), `placement save returned HTTP ${placementSave.status()}`).toBe(true);
    expect(await placementSave.json()).toMatchObject({ saved: true, currentWeek: 1 });
    await expect(page.getByRole('heading', { name: 'Your result' })).toBeVisible();
    await expect(page.getByText('Your level: Below B1')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Start Week 1 →' })).toBeVisible();
    const placedProfile = await admin.from('profiles').select('current_week').eq('id', learner.id).single();
    if (placedProfile.error) throw placedProfile.error;
    expect(placedProfile.data.current_week).toBe(1);

    // 3. Dashboard after placement: Week 1, 0 of 6 tasks done.
    await page.getByRole('link', { name: 'Open Dashboard', exact: true }).click();
    await page.waitForURL(/\/dashboard/);
    await expectFitsPhone(page, 'dashboard-initial');
    await expect(page.getByText(/^Week 1:/)).toBeVisible();
    await expect(page.getByText('0 of 6 tasks done')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Start this week' })).toHaveAttribute('href', '/week/1');
    await expect(page.getByRole('progressbar', { name: "This week's task progress" })).toHaveAttribute('aria-valuenow', '0');

    // Open Week 1 from the dashboard.
    await page.goto('/week/1/grammar');
    await expectFitsPhone(page, 'week-1');

    // 4a. Week 1 Grammar (25 counted items, incl. 1 final wrong choice W1-C2 and 1 typed 2-try W1-G1).
    const grammar = page.getByTestId('grammar-practice');
    await expect(grammar.getByRole('heading', { name: 'Step 1 of 6 · See it' })).toBeVisible();
    for (const id of ['W1-M1', 'W1-M2', 'W1-M3']) {
      const res = await checkGrammarItem(page, grammar, id);
      expect(res.correct, id).toBe(true);
      if (id !== 'W1-M3') await itemButton(grammar, 'Next').click();
    }
    await advanceStep(grammar);

    // Step 2: Learn it (the forms, with an optional "Say it").
    await expect(grammar.getByRole('heading', { name: 'Step 2 of 6 · Learn it' })).toBeVisible();
    await expectFitsPhone(page, 'week-1-learn-it');
    await advanceStep(grammar);

    // Step 3: Practise (17 paged items: Verb forms, choices, completions, Light).
    await expect(grammar.getByRole('heading', { name: 'Step 3 of 6 · Practise' })).toBeVisible();
    const practiseIds = [
      'W1-VF1', 'W1-VF2', 'W1-VF3', 'W1-C1', 'W1-C2', 'W1-C7', 'W1-C4', 'W1-C5', 'W1-C6',
      'W1-G1', 'W1-G2', 'W1-G3', 'W1-G4', 'W1-G5', 'W1-L1', 'W1-L4', 'W1-L5',
    ];
    for (let i = 0; i < practiseIds.length; i += 1) {
      const id = practiseIds[i];
      await expect(grammar.getByRole('heading', { name: `Item ${i + 1} of ${practiseIds.length}` })).toBeVisible();
      if (id === 'W1-C2') {
        // Choice finality rule: wrong choice is final on the first check.
        const wrong = await checkGrammarItem(page, grammar, id, 'made');
        expect(wrong.correct).toBe(false);
        expect(wrong.retry).toBeFalsy();
      } else if (id === 'W1-G1') {
        // Typed two-try rule: wrong first try asks to try again; second try succeeds.
        const firstTry = await checkGrammarItem(page, grammar, id, 'will drive');
        expect(firstTry.correct).toBe(false);
        expect(firstTry.retry).toBe(true);
        await expect(grammar.locator('#practice-item-W1-G1').getByText('Not quite. Try again.')).toBeVisible();
        const secondTry = await checkGrammarItem(page, grammar, id, 'were driving');
        expect(secondTry.correct).toBe(true);
      } else {
        const res = await checkGrammarItem(page, grammar, id);
        expect(res.correct, id).toBe(true);
      }
      if (i < practiseIds.length - 1) {
        await itemButton(grammar, 'Next').click();
      }
    }
    await advanceStep(grammar);

    // Step 4: Fix it (13/14 core items >= 90%, so adaptive Rewrite is hidden leaving 3 Fix items).
    await expect(grammar.getByRole('heading', { name: 'Step 4 of 6 · Fix it' })).toBeVisible();
    const fixIds = ['W1-F1', 'W1-F4', 'W1-F3'];
    for (let i = 0; i < fixIds.length; i += 1) {
      const id = fixIds[i];
      await expect(grammar.getByRole('heading', { name: `Item ${i + 1} of 3` })).toBeVisible();
      const res = await checkGrammarItem(page, grammar, id);
      expect(res.correct, id).toBe(true);
      if (i < 2) {
        await itemButton(grammar, 'Next').click();
      }
    }
    await advanceStep(grammar);

    // Step 5: Use it (optional personal AI sentences) -> advance to Step 6.
    await expect(grammar.getByRole('heading', { name: 'Step 5 of 6 · Use it' })).toBeVisible();
    await advanceStep(grammar);

    // Step 6: Remember (two reviews of this week; the Extra items stay hidden at 90%+).
    await expect(grammar.getByRole('heading', { name: 'Step 6 of 6 · Remember' })).toBeVisible();
    const rememberIds = ['W1-V3', 'W1-V4'];
    for (let i = 0; i < rememberIds.length; i += 1) {
      const id = rememberIds[i];
      await expect(grammar.getByRole('heading', { name: `Item ${i + 1} of ${rememberIds.length}` })).toBeVisible();
      const res = await checkGrammarItem(page, grammar, id);
      expect(res.correct, id).toBe(true);
      if (i < rememberIds.length - 1) {
        await itemButton(grammar, 'Next').click();
      }
    }

    // Finish grammar -> generates W1-C2 Review card; tick stays off until fixed.
    await submitAndWait(page, grammar.getByRole('button', { name: 'Finish grammar', exact: true }), '/api/week/practice/finish');
    await expect(grammar.getByRole('button', { name: 'Fix your mistakes', exact: true })).toBeVisible();
    await expectTaskDone(page, 'grammar', false);

    // Fix your mistakes (W1-C2 -> 'have made').
    await grammar.getByRole('button', { name: 'Fix your mistakes', exact: true }).click();
    const fixPanel = grammar.getByTestId('fix-mistakes-panel');
    await expect(fixPanel).toBeVisible();
    await fixPanel.locator('input[type="radio"][value="have made"]').check();
    await submitAndWait(page, fixPanel.getByRole('button', { name: 'Check', exact: true }), '/api/week/practice/fix');
    await expect(fixPanel.getByTestId('fix-mistake-feedback')).toContainText(/Correct/);
    await expect(grammar.getByText(/All 1 mistake checked in Fix your mistakes\./)).toBeVisible();

    // 4b. Verb forms is a Practice page, not a grammar step.
    await expect(grammar.getByRole('button', { name: /Verb forms/ })).toHaveCount(0);
    await page.goto('/labs');
    await page.locator('[data-practice-card="verb-forms"]').click();
    await expectFitsPhone(page, 'practice-verb-forms');
    const participleSection = page.locator('section#verb-forms');
    // A–B–C verbs have three different forms, so a round has choices too.
    await participleSection.getByRole('radio', { name: PARTICIPLE_GROUP_LABELS.ABC, exact: true }).click();
    await participleSection.getByRole('button', { name: 'Start verb practice', exact: true }).click();
    const participleCards = participleSection.locator('article[data-participle-item]');
    await expect(participleCards).toHaveCount(10);
    let testedParticipleRetry = false;
    let testedParticipleWrongChoice = false;
    for (let i = 0; i < 10; i += 1) {
      const card = participleCards.nth(i);
      const itemId = await card.getAttribute('data-participle-item');
      const [, base, kindCode] = itemId.split('-');
      const entry = participleFor(base);
      expect(entry, `participle entry for ${base}`).toBeTruthy();
      if (kindCode === 'c') {
        const radios = card.getByRole('radio');
        // Task 49 changed Week 1's verbs (no "know" item now), so the wrong
        // choice is tried on the first choice card: any option that is not
        // the past participle.
        if (!testedParticipleWrongChoice) {
          testedParticipleWrongChoice = true;
          const wrongOpt = (await radios.evaluateAll((all) => all.map((radio) => radio.value))).find((txt) => txt.trim() !== entry.participle);
          await card.getByRole('radio', { name: wrongOpt.trim(), exact: true }).click();
          const res = await submitAndWait(page, card.getByRole('button', { name: 'Check', exact: true }), '/api/participle/mark');
          expect(res.correct).toBe(false);
          expect(res.final).toBe(true);
          expect(res.cardCreated).toBe(true);
          await expect(card.getByText('We added this verb to your Review.')).toBeVisible();
        } else {
          const targetOpt = (await radios.evaluateAll((all) => all.map((radio) => radio.value))).find((txt) => txt.trim() === entry.participle);
          await card.getByRole('radio', { name: targetOpt.trim(), exact: true }).click();
          const res = await submitAndWait(page, card.getByRole('button', { name: 'Check', exact: true }), '/api/participle/mark');
          expect(res.correct).toBe(true);
        }
      } else if (kindCode === 'g') {
        const input = card.getByLabel('Your answer');
        if (!testedParticipleRetry) {
          testedParticipleRetry = true;
          await input.fill(`${base}ed`);
          const retryRes = await submitAndWait(page, card.getByRole('button', { name: 'Check', exact: true }), '/api/participle/mark');
          expect(retryRes.retry).toBe(true);
          await expect(card.getByText('Not quite. Try again.')).toBeVisible();
        }
        await input.fill(entry.participle);
        const res = await submitAndWait(page, card.getByRole('button', { name: 'Check', exact: true }), '/api/participle/mark');
        expect(res.correct).toBe(true);
      } else {
        await card.getByLabel('Your answer').fill(entry.example);
        const res = await submitAndWait(page, card.getByRole('button', { name: 'Check', exact: true }), '/api/participle/mark');
        expect(res.correct).toBe(true);
      }
    }
    expect(testedParticipleWrongChoice).toBe(true);
    await expect(participleSection.getByText('10 of 10 done')).toBeVisible();

    // 4c. Week 1 Vocabulary (steps 1-7, 16 counted items, incl. gap text + typed 2-try).
    await page.goto('/week/1');
    await openWeekTask(page, 'vocabulary-practice');
    const vocab = page.locator('#vocabulary-practice');
    await expect(vocab.locator('[data-practice-step-heading]')).toContainText('Words');
    await advanceStep(vocab);

    // Step 2: Match (3 words, one at a time, with answer cards).
    await expect(vocab.locator('[data-practice-step-heading]')).toContainText('Match');
    for (const [i, item] of week1Vocab.match.items.entries()) {
      const box = vocab.locator(`#practice-item-${item.id}`);
      await box.locator(`input[type="radio"][value=${JSON.stringify(item.meaning)}]`).check();
      const res = await submitAndWait(page, box.getByRole('button', { name: 'Check', exact: true }), '/api/week/vocabulary/mark');
      expect(res.correct, item.id).toBe(true);
      if (i < week1Vocab.match.items.length - 1) await itemButton(vocab, 'Next').click();
    }
    await advanceStep(vocab);

    // Step 3: Complete the text (interactive gap buttons + word box).
    await expect(vocab.locator('[data-practice-step-heading]')).toContainText('Complete the text');
    for (const item of week1Vocab.text.items) {
      await vocab.getByTestId(`gap-button-${item.gap}`).click();
      await vocab.getByTestId('gap-word-box').getByRole('button', { name: item.key, exact: true }).click();
    }
    await vocab.getByTestId('gap-check').click();
    await expect(vocab.getByTestId('gap-summary')).toContainText('You got 5 of 5 right.');
    await advanceStep(vocab);

    // Step 4: Choose the verb (3 paged radio items).
    await expect(vocab.locator('[data-practice-step-heading]')).toContainText('Choose the verb');
    for (let i = 0; i < week1Vocab.chooseVerb.length; i += 1) {
      const item = week1Vocab.chooseVerb[i];
      const box = vocab.locator(`#practice-item-${item.id}`);
      await expect(box).toBeVisible();
      const target = item.options[item.answer_index];
      await box.locator(`input[type="radio"][value=${JSON.stringify(target)}]`).check();
      const res = await submitAndWait(page, box.getByRole('button', { name: 'Check', exact: true }), '/api/week/vocabulary/mark');
      expect(res.correct, item.id).toBe(true);
      if (i < week1Vocab.chooseVerb.length - 1) {
        await itemButton(vocab, 'Next').click();
      }
    }
    await advanceStep(vocab);

    // Step 5: Word forms (2 paged radio items).
    await expect(vocab.locator('[data-practice-step-heading]')).toContainText('Word forms');
    for (let i = 0; i < week1Vocab.wordForms.length; i += 1) {
      const item = week1Vocab.wordForms[i];
      const box = vocab.locator(`#practice-item-${item.id}`);
      await expect(box).toBeVisible();
      const target = item.options[item.answer_index];
      await box.locator(`input[type="radio"][value=${JSON.stringify(target)}]`).check();
      const res = await submitAndWait(page, box.getByRole('button', { name: 'Check', exact: true }), '/api/week/vocabulary/mark');
      expect(res.correct, item.id).toBe(true);
      if (i < week1Vocab.wordForms.length - 1) {
        await itemButton(vocab, 'Next').click();
      }
    }
    await advanceStep(vocab);

    // Step 6: Type the word (3 paged typed recall items; test 2-try rule on first item).
    await expect(vocab.locator('[data-practice-step-heading]')).toContainText('Type the word');
    for (let i = 0; i < week1Vocab.typeTheWord.items.length; i += 1) {
      const item = week1Vocab.typeTheWord.items[i];
      const box = vocab.locator(`#practice-item-${item.id}`);
      await expect(box).toBeVisible();
      if (i === 0) {
        await box.locator(`input#${item.id}`).fill('take on');
        const firstTry = await submitAndWait(page, box.getByRole('button', { name: 'Check', exact: true }), '/api/week/vocabulary/mark');
        expect(firstTry.correct).toBe(false);
        expect(firstTry.spelling).not.toBe(true);
        expect(firstTry.retry).toBe(true);
        expect(firstTry.correctAnswer).toBeNull();
        await expect(box.getByText('Not quite. Try again.')).toBeVisible();
        const savedWrong = await admin.from('week_vocabulary_attempts')
          .select('answer,correct').eq('user_id', learner.id).eq('week_number', 1).eq('item_id', item.id).single();
        expect(savedWrong.error).toBeNull();
        expect(savedWrong.data).toEqual({ answer: 'take on', correct: false });
      }
      await box.locator(`input#${item.id}`).fill(item.key);
      const res = await submitAndWait(page, box.getByRole('button', { name: 'Check', exact: true }), '/api/week/vocabulary/mark');
      expect(res.correct, item.id).toBe(true);
      if (i === 0) expect(res.withHelp).toBe(true);
      if (i < week1Vocab.typeTheWord.items.length - 1) {
        await itemButton(vocab, 'Next').click();
      }
    }
    await advanceStep(vocab);

    // Step 7: Your sentences -> Finish vocabulary.
    await expect(vocab.locator('[data-practice-step-heading]')).toContainText('Your sentences');
    await openLastItem(vocab);
    await submitAndWait(page, vocab.getByRole('button', { name: 'Finish vocabulary', exact: true }), '/api/week/practice/finish');
    await expect(vocab.getByText(/16\s+(?:of|\/)\s+16/i)).toBeVisible();

    // 4d. Week 1 Reading (10 questions + Finish and save).
    await openWeekTask(page, 'reading-practice');
    const reading = page.locator('#reading-practice');
    await answerInputTask(page, reading, week1Reading);
    await submitAndWait(page, reading.getByRole('button', { name: 'Finish and save', exact: true }), '/api/week/input');
    await expect(reading.getByTestId('end-screen')).toContainText(/You answered 10 of 10\./);

    // 4e. Week 1 Listening (10 questions; 10th answer auto-saves completion and unlocks transcript).
    await openWeekTask(page, 'listening-practice');
    const listening = page.locator('#listening-practice');
    if (target.projectRef === E2E_LOCAL_PROJECT_REF) await expectLocalListeningFixture(listening);
    await answerInputTask(page, listening, week1Listening);
    await expect(listening.getByText(/10\s+(?:of|\/)\s+10/i).first()).toBeVisible();

    // 4f. Week 1 Speaking: Part 2 recording + spoken Part 3 (Discuss and decide).
    await openWeekTask(page, 'speaking-practice');
    const speaking = page.locator('#speaking-practice');
    // Task 27: at 375 px the task is one step at a time with its own Next button,
    // so the recording step is reached by walking the steps, not by scrolling.
    const speakingFlow = stepFlow(speaking);
    await expect(speakingFlow).toBeVisible();
    await expect(stepHeading(speakingFlow)).toHaveText(/^Step 1 of \d+ · /);
    await goToStep(speakingFlow, 'try1');

    // Part 2 real capture -> real Storage -> RPC-backed check.
    await speakingFlow.locator('#week-1-speaking-step-try1').getByRole('button', { name: 'Record try 1', exact: true }).click();
    await submitAndWait(page, speaking.getByRole('button', { name: 'Stop recording', exact: true }), '/api/week/speaking/capture');
    const keepBtn = speaking.getByRole('button', { name: 'Keep and check this recording', exact: true });
    await expect(keepBtn).toBeVisible();
    await keepBtn.click();
    // The feedback is the next step and opens by itself once the check lands.
    await expect.poll(() => openStepKey(speakingFlow), { timeout: 60_000 }).toBe('feedback');
    await expect(speaking.getByText('Your first recording counts for Week 1.')).toBeVisible();
    const moreFeedback = speaking.getByRole('button', { name: 'More feedback' }).first();
    await expect(moreFeedback).toBeVisible();
    if ((await moreFeedback.getAttribute('aria-expanded')) !== 'true') await moreFeedback.click();
    await speaking.locator('summary').filter({ hasText: 'Your transcript' }).first().click();
    await expect(speaking.getByText(PART2_TRANSCRIPT).first()).toBeVisible();
    expect(state.part2TakeId).toBeTruthy();
    await expectPrivateRedirect(page, `/api/week/speaking/take/${state.part2TakeId}`);
    await expectTaskDone(page, 'speaking', false);

    // Part 3 spoken Discuss and decide (required, no text input box), own step.
    await goToStep(speakingFlow, 'part3');
    const part3 = speaking.locator('section[aria-label="Part 3 discuss and decide"]');
    await expect(part3).toBeVisible();
    await expect(part3.getByRole('textbox')).toHaveCount(0);

    await part3.getByRole('button', { name: 'Record your first answer', exact: true }).click();
    await part3.getByRole('button', { name: 'Stop recording', exact: true }).click();
    await expect(part3.getByText(PART3_TURN_1)).toBeVisible();
    await expect(part3.getByText(PART3_REPLY_1)).toBeVisible();
    await expect(part3.getByText('1 English answer · 1 recording — speak, then stop to send.')).toBeVisible();
    await expectTaskDone(page, 'speaking', false);

    // A reload in the middle of the conversation keeps both sides of the turn
    // and its private playable recording; an unfinished discussion is not done,
    // so the reload lands on the Part 3 step the learner was on.
    await page.reload();
    await openWeekTask(page, 'speaking-practice');
    await expect.poll(() => openStepKey(speakingFlow)).toBe('part3');
    await expect(part3.getByText(PART3_TURN_1)).toBeVisible();
    await expect(part3.getByText(PART3_REPLY_1)).toBeVisible();
    await expect(part3.getByText('1 English answer · 1 recording — speak, then stop to send.')).toBeVisible();
    const restoredRecording = `/api/speaking/part3/recording/${state.part3TurnIds[0]}`;
    await expect(part3.locator(`audio[src="${restoredRecording}"]`)).toHaveCount(1);
    await expectPrivateRedirect(page, restoredRecording);
    const playback = await page.request.get(restoredRecording);
    expect(playback.status()).toBe(200);
    expect(await playback.text()).toBe('synthetic pilot audio');
    await expectTaskDone(page, 'speaking', false);

    await part3.getByRole('button', { name: 'Record your next answer', exact: true }).click();
    await part3.getByRole('button', { name: 'Stop recording', exact: true }).click();
    await expect(part3.getByText(PART3_TURN_2)).toBeVisible();
    await expect(part3.getByText(PART3_REPLY_2)).toBeVisible();
    await expect(part3.getByText('2 English answers · 2 recordings — speak, then stop to send.')).toBeVisible();

    expect(state.part3TurnIds).toHaveLength(2);
    for (const turnId of state.part3TurnIds) {
      await expectPrivateRedirect(page, `/api/speaking/part3/recording/${turnId}`);
    }

    // Task 20: Finish first asks for the recorded report turn, then the three
    // self-check ratings, and only then returns the AI feedback.
    await part3.getByRole('button', { name: 'Finish and get feedback', exact: true }).click();
    await expect(part3.getByText('Tell me what you decided and why (about 30 seconds).')).toBeVisible();
    await part3.getByRole('button', { name: 'Record your report', exact: true }).click();
    await part3.getByRole('button', { name: 'Stop recording', exact: true }).click();
    await expect(part3.getByText(PART3_REPORT)).toBeVisible();
    await expect(part3.getByText('3 English answers · 3 recordings — speak, then stop to send.')).toBeVisible();
    expect(state.part3TurnIds).toHaveLength(3);

    await expect(part3.getByRole('group', { name: 'I spoke clearly' })).toBeVisible();
    for (const label of ['I spoke clearly', 'I reacted to my partner', "I used this week's phrases"]) {
      await part3.getByRole('group', { name: label }).getByRole('button', { name: /🙂/ }).click();
    }
    await part3.getByRole('button', { name: 'See my feedback', exact: true }).click();

    await expect(part3.getByText('Discussion finished and saved.')).toBeVisible();
    // The page refreshes and marks Part 3 done. The feedback below must still be
    // on screen after that, so wait for the tick before reading it.
    await expect(await stepInList(speakingFlow, 'Part 3')).toHaveAccessibleName(/, done$/);
    expect(await openStepKey(speakingFlow)).toBe('part3');
    // D2 (task 37): after the discussion is saved, the next-answer recording
    // control is hidden. The learner can still ask for the feedback again.
    await expect(part3.getByRole('button', { name: 'Record your next answer', exact: true })).toHaveCount(0);
    await expect(part3.getByRole('button', { name: 'Finish and get feedback', exact: true })).toBeVisible();
    await expect(part3.getByRole('button', { name: 'Finish and get feedback', exact: true })).toBeEnabled();
    await expect(part3.getByText('Ask your partner which option they prefer.')).toBeVisible();
    await expect(part3.getByTestId('improved-answer-card')).toHaveCount(0);
    const part3More = part3.getByRole('button', { name: 'More feedback' });
    await expect(part3More).toBeVisible();
    if ((await part3More.getAttribute('aria-expanded')) !== 'true') await part3More.click();
    await expect(part3.locator('details').filter({ has: page.locator('summary', { hasText: 'Your transcript' }) })).toContainText(PART3_REPORT);
    // The self-check sits beside the AI feedback; the interaction facts are stated in B1.
    await expect(part3.getByText('Your self-check')).toBeVisible();
    await expect(part3.getByText('I spoke clearly 🙂')).toBeVisible();
    await expect(part3.getByRole('region', { name: 'Talking with your partner' }).getByText('You asked your partner a follow-up question — that kept the conversation going.')).toBeVisible();
    await expect(part3.getByRole('region', { name: 'Talking with your partner' }).getByText("You answered your partner's disagreement and kept the discussion friendly.")).toBeVisible();
    expect(state.part3AttemptId).toBeTruthy();
    const part3Attempt = await admin.from('speaking_attempts').select('feedback').eq('id', state.part3AttemptId).single();
    expect(part3Attempt.error).toBeNull();
    expect(part3Attempt.data.feedback.interaction).toEqual({ followUp: true, disagreement: true });
    await expectTaskDone(page, 'speaking', true);

    const checkpoint = await page.request.get(`/api/checkpoints/recording/${state.part3AttemptId}`, { maxRedirects: 0 });
    expect(checkpoint.status()).toBeGreaterThanOrEqual(300);
    expect(checkpoint.status()).toBeLessThan(400);
    expect(checkpoint.headers()['cache-control']).toBe('private, no-store, max-age=0');
    expect(checkpoint.headers().location).toContain('token=');

    // 5. Intermediate dashboard check (5 of 6 Week 1 tasks done; Writing still open).
    await page.goto('/dashboard');
    await expect(page.getByText(/^Week 1:/)).toBeVisible();
    await expect(page.getByText('5 of 6 tasks done')).toBeVisible();
    await expect(page.getByRole('progressbar', { name: "This week's task progress" })).toHaveAttribute('aria-valuenow', '5');
    for (const label of ['Grammar', 'Vocabulary', 'Reading', 'Listening', 'Speaking']) {
      await expect(page.getByRole('link', { name: new RegExp(`^${label}\\b`) })).toContainText('✓');
    }
    const writingDashLink = page.getByRole('link', { name: /^Writing\b/ });
    await expect(writingDashLink).not.toContainText('✓');

    // 4g. Week 1 Writing (autosave + Draft 1 + Draft 2).
    await writingDashLink.click();
    await page.waitForURL(/\/week\/1\/writing$/);
    const writing = page.locator('#writing-practice');
    // Task 27: Plan -> Draft 1 -> feedback -> compare -> self-check -> Draft 2,
    // one step at a time on the phone. The wall of text the learner used to
    // scroll is gone; each step has its own Next button.
    const writingFlow = stepFlow(writing);
    await expect(writingFlow).toBeVisible();
    await expect(stepHeading(writingFlow)).toHaveText(/^Step 1 of \d+ · /);
    await goToStep(writingFlow, 'draft1');
    const writingBox = writing.locator('textarea').first();
    await expect(writingBox).toBeVisible();

    const draftSavePromise = page.waitForResponse(
      (res) => new URL(res.url()).pathname === '/api/writing/draft' && res.request().method() === 'POST',
      { timeout: 20_000 },
    );
    await writingBox.fill(WEEK1_DRAFT_1);
    const draftSaveRes = await draftSavePromise;
    expect(draftSaveRes.ok()).toBe(true);
    await expect(writing.getByTestId('draft-save-status')).toContainText(/Saved/i);

    await writing.getByRole('button', { name: 'Check and save Draft 1', exact: true }).click();
    // Draft 1's feedback is its own step, opened by the check itself.
    await expect.poll(() => openStepKey(writingFlow), { timeout: 60_000 }).toBe('feedback');
    await expect(writing.getByTestId('writing-feedback')).toBeVisible();
    expect(state.draft1Id).toBeTruthy();

    // Draft 2 revision starts with two noticing choices from the model.
    await goToStep(writingFlow, 'compare');
    const noticing = writing.getByRole('region', { name: 'Compare with the model' });
    await noticing.getByRole('button', { name: 'It groups ideas into clear paragraphs.' }).click();
    await noticing.getByRole('button', { name: 'It uses more precise words.' }).click();
    // Improve it follows the two noticing choices inside the Model answer
    // section; it is a sibling of (not a child of) the comparison region.
    await writing.getByRole('region', { name: 'Model answer' })
      .getByRole('button', { name: 'Improve it', exact: true }).click();
    // Improving opens the self-check step; Draft 2 is one tap past it.
    await goToStep(writingFlow, 'draft2');
    await expect(writingBox).toBeVisible();
    await writingBox.fill(WEEK1_DRAFT_2);
    await writing.getByRole('button', { name: 'Check and save Draft 2', exact: true }).click();
    await expect(writing.getByTestId('revision-complete')).toBeVisible();
    await expect(writing.getByTestId('band-changes')).toContainText(/Easy to follow\?:\s*2\s*→\s*3/);
    await expect(writing.locator('mark[data-change="added"]').first()).toBeVisible();
    expect(state.draft2Id).toBeTruthy();

    // Reload /week/1: all 6 tasks are ticked ✓ and Listening transcript is unlocked.
    await page.goto('/week/1/grammar');
    for (const anchor of [
      'grammar-practice',
      'vocabulary-practice',
      'reading-practice',
      'listening-practice',
      'speaking-practice',
      'writing-practice',
    ]) {
      await expectTaskDone(page, anchor.replace('-practice', ''), true, `Week 1 tick missing for ${anchor}`);
    }
    await openWeekTask(page, 'reading-practice');
    await expectSavedInputTask(page.locator('#reading-practice'), week1Reading, 'reading');
    await openWeekTask(page, 'listening-practice');
    const listeningAfter = page.locator('#listening-practice');
    await expectSavedInputTask(listeningAfter, week1Listening, 'listening');
    await openInputAfter(listeningAfter);
    await expect(listeningAfter.getByText(/Your transcript is open\./i)).toBeVisible();
    await listeningAfter.locator('summary').filter({ hasText: /Go further/i }).click();
    await expect(listeningAfter.getByText(/Welcome back to Fresh Starts/i)).toBeVisible();

    // Wait for RefreshCurrentWeekOnVisit to advance current_week from 1 to 2.
    await expect.poll(async () => {
      const { data } = await admin.from('profiles').select('current_week').eq('id', learner.id).single();
      return data?.current_week;
    }, { timeout: 20_000 }).toBe(2);

    // 6. Review session (using real cards generated by Week 1 grammar + participle check, incl. Report this card).
    await page.goto('/review');
    await expectFitsPhone(page, 'review');
    await expect(page.getByRole('button', { name: 'Problem? Tell us' })).toBeVisible();

    const cardsBefore = await admin
      .from('error_review_cards')
      .select('id, prompt_sentence, corrected_sentence, suspended')
      .eq('user_id', learner.id);
    expect(cardsBefore.error).toBeNull();
    expect(cardsBefore.data.length, 'Week 1 mistakes should create at least 2 due Review cards').toBeGreaterThanOrEqual(2);

    // Complete Card 1 using its deterministic right answer.
    await expect(page.getByRole('button', { name: 'Report this card', exact: true })).toBeVisible();
    const choiceGroup = page.getByRole('radiogroup', { name: 'Choose the missing word or phrase' });
    if (await choiceGroup.isVisible().catch(() => false)) {
      await choiceGroup.getByRole('button', { name: 'have made', exact: true }).click();
      await submitAndWait(page, page.getByRole('button', { name: 'Check my answer', exact: true }), '/api/review/check-rewrite');
    } else {
      const input = page.getByRole('textbox', { name: /Your (?:corrected sentence|answer)/i });
      if (await input.isVisible().catch(() => false)) {
        const pageText = await page.locator('main').innerText();
        const answer = pageText.includes('since then')
          ? 'I have made a lot of new friends since then.'
          : "I'd known her for years before we worked together.";
        await input.fill(answer);
        await submitAndWait(page, page.getByRole('button', { name: 'Check my answer', exact: true }), '/api/review/check-rewrite');
      } else {
        await page.getByRole('button', { name: 'Show the meaning', exact: true }).click();
      }
    }
    await submitAndWait(page, page.getByRole('button', { name: /^Good\b/ }), '/api/srs/review');
    state.reviewedCardCount += 1;

    // Report Card 2 via "Report this card" -> "Send report & hide card".
    const reportCardBeforeMs = Date.now();
    await page.getByRole('button', { name: 'Report this card', exact: true }).click();
    await page.getByRole('button', { name: 'Unclear rule', exact: true }).click();
    await submitAndWait(
      page,
      page.getByRole('button', { name: 'Send report & hide card', exact: true }),
      '/api/review/report',
    );
    const reportCardAfterMs = Date.now();

    const suspendedCheck = await admin
      .from('error_review_cards')
      .select('id, suspended')
      .eq('user_id', learner.id)
      .eq('suspended', true);
    expect(suspendedCheck.error).toBeNull();
    expect(suspendedCheck.data).toHaveLength(1);

    // 7. Free Labs writing (no week query parameter).
    await page.goto('/labs#writing');
    await expectFitsPhone(page, 'labs');
    const labsWriting = page.locator('#writing');
    const labsBox = labsWriting.locator('textarea').first();
    await expect(labsBox).toBeVisible();
    const labsDraftSave = page.waitForResponse(
      (res) => new URL(res.url()).pathname === '/api/writing/draft' && res.request().method() === 'POST',
      { timeout: 20_000 },
    );
    await labsBox.fill(FREE_LABS_WRITING);
    expect((await labsDraftSave).ok()).toBe(true);
    await labsWriting.getByRole('button', { name: 'Check and save Draft 1', exact: true }).click();
    await expect(labsWriting.getByTestId('writing-feedback')).toBeVisible();
    expect(state.freeLabsId).toBeTruthy();
    expect(state.reviewedCardCount).toBe(1);
    expect(state.writingRequests).toEqual([
      { weekNumber: 1, revisedFrom: null },
      { weekNumber: 1, revisedFrom: state.draft1Id },
      { weekNumber: 2, revisedFrom: null },
    ]);

    const freeRow = await admin
      .from('writing_submissions')
      .select('id, week_number, source, body')
      .eq('id', state.freeLabsId)
      .single();
    expect(freeRow.error).toBeNull();
    expect(freeRow.data.week_number).toBeNull();
    expect(freeRow.data.source).toBe('labs');

    // 8. Portfolio (My work): Week 1 Draft 1 + Draft 2 pair, free Labs writing, Part 2 & Part 3 recordings.
    await page.goto('/portfolio');
    await expectFitsPhone(page, 'portfolio');
    const portfolioWriting = page.getByTestId('portfolio-writing');
    await expect(portfolioWriting).toContainText('Week 1');
    await expect(portfolioWriting).toContainText('Draft 1');
    await expect(portfolioWriting).toContainText('Draft 2');
    await expect(portfolioWriting).toContainText(/Easy to follow\?:\s*2\s*→\s*3/);
    await expect(portfolioWriting).toContainText(WEEK1_DRAFT_2);
    await expect(portfolioWriting).toContainText('Practice');
    await expect(portfolioWriting).toContainText(FREE_LABS_WRITING);

    await expect(page.getByText(PART2_TRANSCRIPT).first()).toBeVisible();
    // One card per discussion: the turns are inside the fold (Task 49 · 7.9).
    await expect(page.getByTestId('portfolio-discussion')).toHaveCount(1);
    await page.getByTestId('portfolio-discussion').locator('summary').click();
    await expect(page.getByText(PART3_TURN_1).first()).toBeVisible();
    await expect(page.locator(`audio[src="/api/week/speaking/take/${state.part2TakeId}"]`)).toHaveCount(1);
    await expect(page.locator(`audio[src="/api/speaking/part3/recording/${state.part3TurnIds[0]}"]`)).toHaveCount(1);

    // Every recording in My work is listed once and plays for its owner. A
    // mirrored week_speaking_attempts copy and the never-accepted
    // /first|/second URLs used to add a duplicate card whose audio 404ed.
    const myWorkAudio = await page.locator('audio[src]').evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute('src')).filter((src) => Boolean(src)));
    expect(myWorkAudio.length, 'My work should list the recordings made in this journey').toBeGreaterThan(0);
    expect(new Set(myWorkAudio).size, `duplicate recording in My work: ${myWorkAudio.join(', ')}`).toBe(myWorkAudio.length);
    for (const href of myWorkAudio) {
      expect(href, `My work must not link the rejected /first|/second form: ${href}`).not.toMatch(/\/(first|second)$/);
      expect(href, `unexpected recording source in My work: ${href}`).toMatch(/^\/api\/(week\/speaking\/take|week\/speaking\/recording|speaking\/part3\/recording|checkpoints\/recording)\//);
    }
    for (const href of myWorkAudio) {
      // Every recording route answers a signed redirect for its owner: the
      // weekly take and Part 3 routes redirect 302, the Labs checkpoint route
      // redirects 307. Either way it is audio, never a 404 or an error page.
      const response = await page.request.get(href, { maxRedirects: 0 });
      expect([302, 307], `${href} should play for its owner`).toContain(response.status());
      expect(response.headers().location ?? '', `${href} must hand over a signed link`).toContain('token=');
      const cacheControl = (response.headers()['cache-control'] ?? '').toLowerCase();
      // The weekly and Part 3 route handlers set private, no-store themselves;
      // the Labs checkpoint route's headers are covered by its own spec.
      if (/^\/api\/(week\/speaking\/take|speaking\/part3\/recording)\//.test(href)) {
        expect(cacheControl, `${href} must stay private`).toContain('private');
        expect(cacheControl, `${href} must not be cached`).toContain('no-store');
      }
      expect(cacheControl, `${href} must never be publicly cacheable`).not.toContain('public');
    }

    // 9. "Problem? Tell us" signed-in reports on Review, Labs & Portfolio (strip query string, record server time).
    for (const [pathWithQuery, expectedPath, message] of [
      ['/review?token=secret-review', '/review', 'Pilot issue from Review'],
      ['/labs?token=secret-labs', '/labs', 'Pilot issue from Labs'],
      ['/portfolio?token=secret-portfolio', '/portfolio', 'Pilot issue from Portfolio'],
    ]) {
      const window = await sendIssueReport(page, pathWithQuery, message);
      state.reportedIssueWindows.push({ expectedPath, message, ...window });
    }

    // Also confirm "Problem? Tell us" button is visible while signed in on /dashboard, /week/1, /privacy, /terms.
    for (const signedInPath of ['/dashboard', '/week/1', '/privacy', '/terms']) {
      await page.goto(signedInPath);
      await expect(page.getByRole('button', { name: 'Problem? Tell us' }), `missing on ${signedInPath}`).toBeVisible();
    }

    // 10. Sign out from the header menu and confirm private playback is blocked (401).
    await page.getByRole('button', { name: 'Open navigation menu' }).click();
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await page.waitForURL((url) => url.pathname === '/', { timeout: 30_000 });
    const unauthTake = await page.request.get(`/api/week/speaking/take/${state.part2TakeId}`, { maxRedirects: 0 });
    expect(unauthTake.status()).toBe(401);
    const unauthPart3 = await page.request.get(`/api/speaking/part3/recording/${state.part3TurnIds[0]}`, { maxRedirects: 0 });
    expect(unauthPart3.status()).toBe(401);
    const unauthCheckpoint = await page.request.get(`/api/checkpoints/recording/${state.part3AttemptId}`, { maxRedirects: 0 });
    expect(unauthCheckpoint.status()).toBe(401);
    expect(unauthCheckpoint.headers()['cache-control']).toBe('private, no-store, max-age=0');

    // 11. Sign in on a brand-new browser context (no cookies, no localStorage, no route intercepts).
    const freshContext = await browser.newContext({
      baseURL,
      viewport: PHONE_VIEWPORT,
      reducedMotion: 'reduce',
    });
    const freshPage = await freshContext.newPage();
    freshPage.on('pageerror', (err) => pageErrors.push(`fresh: ${err.message}`));
    try {
      await signInAtLogin(freshPage, learner);

      // Placement persisted on profile.
      const profile = await admin
        .from('profiles')
        .select('onboarding_completed, current_week, placement_result')
        .eq('id', learner.id)
        .single();
      expect(profile.error).toBeNull();
      expect(profile.data.onboarding_completed).toBe(true);
      expect(profile.data.placement_result?.band).toBe('Foundation');
      expect(profile.data.current_week).toBe(2);

      // Dashboard progressed cleanly to Week 2 after all Week 1 tasks finished.
      await freshPage.goto('/dashboard');
      await expect(freshPage.getByText(/^Week 2:/)).toBeVisible();
      await expect(freshPage.getByText('0 of 6 tasks done')).toBeVisible();
      await expect(freshPage.getByRole('link', { name: 'Start this week' })).toHaveAttribute('href', '/week/2');

      // Week 1 is not hidden now that Week 2 is current: its finished progress
      // stays on the dashboard and links to the week.
      const openedWeeks = freshPage.getByTestId('dashboard-opened-weeks');
      await expect(openedWeeks).toBeVisible();
      await expect(openedWeeks.getByTestId('dashboard-week-1-progress')).toHaveText('6 of 6 ✓');
      await expect(openedWeeks.getByTestId('dashboard-week-2-progress')).toHaveText('0 of 6');
      // A week that has not opened yet is never offered.
      await expect(freshPage.getByRole('link', { name: /^Week 3\b/ })).toHaveCount(0);

      // The link works for a back-to-an-earlier-week visit, and ?week= is honoured.
      await freshPage.goto('/dashboard?week=1');
      await expect(freshPage.getByText(/^Week 1:/)).toBeVisible();
      await expect(freshPage.getByText('6 of 6 tasks done')).toBeVisible();
      await expect(freshPage.getByRole('link', { name: 'Continue Week 1' })).toHaveAttribute('href', '/week/1');
      await openedWeeks.getByRole('link', { name: /Week 2/ }).click();
      await expect(freshPage).toHaveURL(/\/dashboard$/);
      await expect(freshPage.getByText(/^Week 2:/)).toBeVisible();
      // Asking for a week that has not opened still lands on the current week.
      await freshPage.goto('/dashboard?week=9');
      await expect(freshPage.getByText(/^Week 2:/)).toBeVisible();

      // Week 1 still has all 6 ticks ✓, Fix your mistakes status, listening transcript, speaking & writing.
      await freshPage.goto('/week/1/grammar');
      for (const anchor of [
        'grammar-practice',
        'vocabulary-practice',
        'reading-practice',
        'listening-practice',
        'speaking-practice',
        'writing-practice',
      ]) {
        await expectTaskDone(freshPage, anchor.replace('-practice', ''), true, `fresh context missing ✓ for ${anchor}`);
      }
      await expect(freshPage.getByTestId('grammar-practice').getByText(/All 1 mistake checked in Fix your mistakes\./)).toBeVisible();

      await openWeekTask(freshPage, 'reading-practice');
      await expectSavedInputTask(freshPage.locator('#reading-practice'), week1Reading, 'reading');
      await openWeekTask(freshPage, 'listening-practice');
      const freshListening = freshPage.locator('#listening-practice');
      await expectSavedInputTask(freshListening, week1Listening, 'listening');
      await openInputAfter(freshListening);
      await expect(freshListening.getByText(/Your transcript is open\./i)).toBeVisible();
      await freshListening.locator('summary').filter({ hasText: /Go further/i }).click();
      await expect(freshListening.getByText(/Welcome back to Fresh Starts/i)).toBeVisible();

      await openWeekTask(freshPage, 'speaking-practice');
      const freshSpeaking = freshPage.locator('#speaking-practice');
      // A device with no step history lands on the first unfinished step: the
      // feedback, which is where the saved take and its transcript live.
      const freshSpeakingFlow = stepFlow(freshSpeaking);
      await expect.poll(() => openStepKey(freshSpeakingFlow)).toBe('feedback');
      await expect(freshSpeaking.getByText('Your first recording counts for Week 1.')).toBeVisible();
      const freshMore = freshSpeaking.getByRole('button', { name: 'More feedback' }).first();
      await expect(freshMore).toBeVisible();
      if ((await freshMore.getAttribute('aria-expanded')) !== 'true') await freshMore.click();
      await freshSpeaking.locator('summary').filter({ hasText: 'Your transcript' }).first().click();
      await expect(freshSpeaking.getByText(PART2_TRANSCRIPT).first()).toBeVisible();
      await expectPrivateRedirect(freshPage, `/api/week/speaking/take/${state.part2TakeId}`);
      await goToStep(freshSpeakingFlow, 'part3');
      const freshPart3 = freshSpeaking.locator('section[aria-label="Part 3 discuss and decide"]');
      for (const text of [PART3_TURN_1, PART3_REPLY_1, PART3_TURN_2, PART3_REPLY_2]) {
        await expect(freshPart3.getByText(text, { exact: true })).toBeVisible();
      }
      await expect(freshPart3.getByText('Discussion finished and saved.')).toBeVisible();
      // D2 (task 37): after the discussion is saved, the next-answer recording
      // control is hidden and the only primary action is "Finish and get feedback".
      await expect(freshPart3.getByRole('button', { name: 'Record your next answer', exact: true })).toHaveCount(0);
      await expect(freshPart3.getByRole('button', { name: 'Finish and get feedback', exact: true })).toBeVisible();
      await expect(freshPart3.getByRole('button', { name: 'Finish and get feedback', exact: true })).toBeEnabled();
      for (const turnId of state.part3TurnIds) {
        await expect(freshPart3.locator(`audio[src="/api/speaking/part3/recording/${turnId}"]`)).toHaveCount(1);
        await expectPrivateRedirect(freshPage, `/api/speaking/part3/recording/${turnId}`);
      }

      // The completed, linked drafts also restore on a device with no local backup.
      await openWeekTask(freshPage, 'writing-practice');
      const freshWeekWriting = freshPage.locator('#writing-practice-body');
      await expect(freshWeekWriting.getByTestId('revision-complete')).toHaveText('Done ✓ Both drafts are saved — see them in My work');
      await expect(freshWeekWriting.getByTestId('revision-complete').getByRole('link', { name: 'My work' })).toHaveAttribute('href', '/portfolio');
      await expect(freshWeekWriting.locator('textarea')).toHaveCount(0);
      await expect(freshWeekWriting.getByRole('region', { name: 'Model answer' }).getByRole('button', { name: 'Improve it' })).toHaveCount(0);
      // A finished task opens on its last step, on a new device too.
      const freshWritingFlow = stepFlow(freshWeekWriting);
      await expect(stepHeading(freshWritingFlow)).toHaveText('Step 6 of 6 · Finish');
      await openStep(freshWritingFlow, 'feedback');
      await freshWeekWriting.getByRole('tab', { name: 'Draft 1' }).click();
      await expect(freshWeekWriting.getByRole('region', { name: 'Fix these first' })).toContainText('Use past simple for a finished weekly habit here.');

      // Portfolio still holds Draft 1 + Draft 2, free Labs writing, and Part 2 + Part 3 recordings.
      await freshPage.goto('/portfolio');
      const freshWriting = freshPage.getByTestId('portfolio-writing');
      await expect(freshWriting).toContainText(WEEK1_DRAFT_2);
      await expect(freshWriting).toContainText(/Easy to follow\?:\s*2\s*→\s*3/);
      await expect(freshWriting).toContainText('Practice');
      await expect(freshWriting).toContainText(FREE_LABS_WRITING);
      await expect(freshPage.getByText(PART2_TRANSCRIPT).first()).toBeVisible();
      await freshPage.getByTestId('portfolio-discussion').locator('summary').click();
      await expect(freshPage.getByText(PART3_TURN_1).first()).toBeVisible();

      // Review still hides the reported card and remembers the reviewed card.
      await freshPage.goto('/review');
      const cardsAfter = await admin
        .from('error_review_cards')
        .select('id, suspended, due_at')
        .eq('user_id', learner.id);
      expect(cardsAfter.error).toBeNull();
      expect(cardsAfter.data.filter((row) => row.suspended)).toHaveLength(1);
      expect(cardsAfter.data.some((row) => !row.suspended && Date.parse(row.due_at) > Date.now())).toBe(true);

      // Every issue report saved exact page_url (without query string) and valid server created_at.
      const issues = await admin
        .from('issue_reports')
        .select('message, page_url, created_at, type')
        .eq('user_id', learner.id)
        .order('created_at', { ascending: true });
      expect(issues.error).toBeNull();

      const cardReport = issues.data.find((row) => row.message?.includes('[Reported Review card]'));
      expect(cardReport, 'reported Review card row in issue_reports').toBeTruthy();
      expect(cardReport.page_url).toBe('/review');
      const cardReportTime = Date.parse(cardReport.created_at);
      expect(Number.isFinite(cardReportTime)).toBe(true);
      expect(cardReportTime).toBeGreaterThanOrEqual(reportCardBeforeMs - 10_000);
      expect(cardReportTime).toBeLessThanOrEqual(reportCardAfterMs + 10_000);

      for (const expected of state.reportedIssueWindows) {
        const row = issues.data.find((entry) => entry.message === expected.message);
        expect(row, `missing issue report: ${expected.message}`).toBeTruthy();
        expect(new URL(row.page_url).pathname).toBe(expected.expectedPath);
        expect(row.page_url).not.toContain('token=');
        const createdMs = Date.parse(row.created_at);
        expect(Number.isFinite(createdMs), `invalid created_at on ${expected.message}`).toBe(true);
        expect(createdMs).toBeGreaterThanOrEqual(expected.beforeMs - 10_000);
        expect(createdMs).toBeLessThanOrEqual(expected.afterMs + 10_000);
      }
    } finally {
      await freshContext.close();
    }

    expect(pageErrors, `Unexpected runtime page errors: ${pageErrors.join('; ')}`).toEqual([]);
  } finally {
    await releaseTestUser(admin, learner.id);
  }
});
