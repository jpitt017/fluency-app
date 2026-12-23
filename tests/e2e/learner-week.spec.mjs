import { expect, test } from './helpers/isolated-test.mjs';
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { acquireTestUser, releaseTestUser } from '../../scripts/lib/e2e-user-pool.mjs';
import { inputTaskBar, openInputAfter, openInputQuestions } from './helpers/week-tasks.mjs';
import { goToStep, stepFlow } from './helpers/phone-steps.mjs';

const bank = JSON.parse(readFileSync(new URL('../fixtures/placement-questions-v2.json', import.meta.url)));
const details = JSON.parse(readFileSync(new URL('../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json', import.meta.url)));
const speakingRoutes = JSON.parse(readFileSync(new URL('../../supabase-b1-b2/content/curriculum/speaking-routes-weeks-01-04.json', import.meta.url)));

function correctReadingAnswer(question) {
  if (!question.options.length) return question.key;
  if (question.options.includes(question.key)) return question.key;
  return /^(True|False)\s*\(/i.exec(question.key)?.[1] ?? question.key;
}

async function checkReadingAnswer(page, panel, question) {
  const [response] = await Promise.all([
    page.waitForResponse((candidate) => {
      const request = candidate.request();
      return new URL(candidate.url()).pathname === '/api/week/input/mark'
        && request.method() === 'POST'
        && request.postDataJSON()?.id === question.id;
    }, { timeout: 30_000 }),
    panel.getByRole('button', { name: 'Check', exact: true }).click(),
  ]);
  const body = await response.json().catch(() => null);
  expect(response.ok(), `Check ${question.id} returned HTTP ${response.status()}: ${JSON.stringify(body)}`).toBe(true);
}

test('learner week 1 renders safe content and opens the weekly practice task', async ({ page }) => {
  const response = await page.goto('/week/1');
  expect(response?.status()).toBe(200);
  await expect(page.getByText('By the end of this week I can…', { exact: false })).toBeVisible();
  await expect(page.locator('[data-task-card]')).toHaveCount(6);
  await page.goto('/week/1/reading');
  await expect(page.getByRole('heading', { name: /Reading:/ })).toBeVisible();
  await page.goto('/week/1/listening');
  await openInputQuestions(page.locator('#listening-practice'));
  // Listening audio depends on the approval flag in `listening_audio_trials`:
  // an unreleased week says "Audio coming soon."; an approved AI trial week
  // shows the player, always labelled as a trial recording.
  const audioComingSoon = page.getByText('Audio coming soon.');
  const trialPlayer = page.getByText('AI voice (British)');
  await expect(audioComingSoon.or(trialPlayer)).toBeVisible();
  await page.goto('/week/1/speaking');
  // Task 49 (1.16): each plan point is shown once with its starter, so the
  // one-line cue card is gone; the Part 2 prompt is what the learner reads.
  await expect(page.getByText('Tell me about a change in your life:', { exact: false }).first()).toBeVisible();
  const html = await page.content();
  expect(html).not.toContain('"answer_index"');
  expect(html).not.toContain('"accepted"');
  expect(html).not.toContain('"reason"');
  // The first speaking model stays server-gated until a saved first recording;
  // the writing model and answer keys remain hidden too.
  // D7: step numbering is owned by PhoneStepFlow; card heading has no hardcoded number.
  await expect(page.getByRole('heading', { name: 'Plan before your talk' })).toBeVisible();
  const warmup = page.locator('section[aria-label="Part 1 optional warm-up"]');
  const warmupBeforePlan = await warmup.evaluate((element) => {
    const plan = document.querySelector('[data-step-key="plan"]');
    const step = element.closest('[data-step-key="part1"]');
    return Boolean(plan && step && (step.compareDocumentPosition(plan) & Node.DOCUMENT_POSITION_FOLLOWING));
  });
  expect(warmupBeforePlan).toBe(true);
  await expect(page.getByRole('heading', { name: 'Speaking: model answer' })).toHaveCount(0);
  expect(html).not.toContain(details.weeks[0].speaking.model);
  expect(html).not.toContain(details.weeks[0].writing.modelAnswer);
  await page.goto('/week/1/writing');
  await page.getByRole('link', { name: 'Start writing task' }).click();
  await expect(page).toHaveURL(/\/labs\/writing\?week=1$/);
  // The way back is on screen above the task, and the task counts for the week.
  const writingSection = page.locator('#writing');
  const back = page.getByRole('link', { name: '← Back to Week 1' });
  await expect(back).toBeInViewport();
  await expect(back).toHaveAttribute('href', '/week/1');
  await expect(writingSection.getByText('This task counts for Week 1.')).toBeVisible();
  const signInHref = await page.getByRole('link', { name: 'Sign in for AI feedback →' }).getAttribute('href');
  expect(new URL(signInHref, 'http://localhost').searchParams.get('next')).toBe('/labs/writing?week=1');
  await expect(page.getByText(details.weeks[0].writing.prompt)).toBeVisible();
  const writingHtml = await page.content();
  expect(writingHtml).not.toContain(details.weeks[0].speaking.model);
  expect(writingHtml).not.toContain(details.weeks[0].writing.modelAnswer);
  // Weeks 1–4 have a dedicated speaking flow on the week page rather than a
  // duplicate weekly task in the lab. The lab remains available for practice.
  // An old link to the speaking part of Practice opens its own page.
  await page.goto('/labs?week=1#speaking');
  await expect(page).toHaveURL(/\/labs\/speaking\?week=1$/);
  const speaking = page.locator('#speaking');
  await expect(speaking.getByText(details.weeks[0].speaking.prompt)).toHaveCount(0);
  await expect(speaking.getByText('Speak for 60–90 seconds.', { exact: false })).toBeVisible();
  await expect(speaking.getByTestId('lab-topic-source')).toHaveText('Topic from Week 1 · Personal experiences and change');
  await expect(speaking.getByText(speakingRoutes.weeks[0].prompt)).toBeVisible();
  await expect(speaking.getByText(/Practise speaking for 1[–-]2 minutes/)).toHaveCount(0);
  await expect(speaking.getByRole('link', { name: 'record it on the Week 1 page' })).toHaveAttribute('href', '/week/1/speaking');
  await expect(speaking.getByText(/This task counts for Week/)).toHaveCount(0);
  const labsHtml = await page.content();
  expect(labsHtml).not.toContain(details.weeks[0].speaking.model);
  expect(labsHtml).not.toContain(details.weeks[0].writing.modelAnswer);
});

test('free Labs speaking starts with the current week task and keeps pronunciation practice', async ({ page }) => {
  // Practice is five cards, and each one opens its own page.
  await page.goto('/labs');
  await expect(page.locator('[data-practice-card]')).toHaveText([/^Writing/, /^Speaking/, /^Pronunciation/, /^Verb forms/, /^Discuss and decide/]);
  await page.locator('[data-practice-card="writing"]').click();
  await expect(page).toHaveURL(/\/labs\/writing$/);
  const writing = page.locator('#writing');
  await expect(writing.getByText('Task from Week 1', { exact: true })).toBeVisible();
  await expect(writing.getByText(details.weeks[0].writing.prompt, { exact: true })).toBeVisible();
  await expect(writing.getByText('Practise speaking for 1–2 minutes.', { exact: false })).toHaveCount(0);
  await page.getByRole('link', { name: '← Practice', exact: true }).click();
  await page.locator('[data-practice-card="speaking"]').click();
  const speaking = page.locator('#speaking');
  await expect(speaking.getByText('Speak for 60–90 seconds.', { exact: false })).toBeVisible();
  await expect(speaking.getByText(/Pronunciation tip for weeks/)).toHaveCount(0);
  await expect(speaking.getByText(/Speaking & fluency focus/)).toHaveCount(0);
  await expect(speaking.getByTestId('lab-topic-source')).toHaveText('Topic from Week 1 · Personal experiences and change');
  await expect(speaking.getByText(speakingRoutes.weeks[0].prompt)).toBeVisible();
  await expect(speaking.getByText(/Practise speaking for 1[–-]2 minutes/)).toHaveCount(0);
  await expect(speaking.getByText(/This task counts for Week/)).toHaveCount(0);
  await page.goto('/labs/pronunciation');
  await expect(page.getByRole('button', { name: 'Week 1 · Sentence 1' })).toBeVisible();
  // Free practice has no recorded clip, so the sentence stays and the note
  // replaces the Listen button; the browser voice is never used.
  await expect(page.locator('#shadowing-audio-coming-soon')).toHaveText('Audio coming soon.');
  await expect(page.getByRole('button', { name: 'Listen to the sentence', exact: true })).toHaveCount(0);

  // Current-week pronunciation notes use the B1 "short sound" wording without
  // changing the teacher's authored bank.
  await page.goto('/labs/pronunciation?week=2');
  await expect(page.getByRole('button', { name: 'Week 2 · Sentence 1' })).toBeVisible();
  await expect(page.getByText('to has a short sound ("tuh"); stress on look, for and see')).toBeVisible();
});

test('signing in from a weekly writing task keeps the week in the submitted request', async ({ page }) => {
  const url = process.env.E2E_SUPABASE_URL;
  const key = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY;
  test.skip(!url || !key, 'The sign-in flow needs a confirmed test user');
  test.setTimeout(120_000);
  const admin = createClient(url, key, { auth: { persistSession: false } });
  const user = await acquireTestUser(admin, 'week-return');
  try {
    await page.goto('/week/1/writing');
    await page.getByRole('link', { name: 'Start writing task' }).click();
    await page.getByRole('link', { name: 'Sign in for AI feedback →' }).click();
    await page.waitForURL(/\/login/);
    await page.getByRole('textbox', { name: /Email/i }).fill(user.email);
    await page.getByLabel('Password', { exact: true }).fill(user.password);
    await page.getByRole('button', { name: /Sign in/i }).click();
    await page.waitForURL(/\/labs\/writing\?week=1(?:[&#]|$)/, { timeout: 60_000 });

    const writing = page.locator('#writing');
    await expect(page.getByRole('link', { name: '← Back to Week 1' })).toBeVisible();
    await expect(writing.getByText('This task counts for Week 1.')).toBeVisible();

    // Intercept only the AI response: this checks the actual browser request
    // without spending AI quota. The server-side recording path is pinned by
    // learner-week-ui.test.mjs and is unchanged by the wording work.
    let sent = null;
    await page.route('**/api/writing/correct', async (route) => {
      sent = route.request().postDataJSON();
      await route.fulfill({ json: { corrected: 'This is my corrected work.', score: 80 } });
    });
    await writing.locator('textarea').fill('I am writing about a change in my life. I moved to a new city and made some friends.');
    await writing.getByRole('button', { name: 'Check and save Draft 1' }).click();
    await expect(writing.getByTestId('changed-text')).toContainText('This is my corrected work.');
    expect(sent?.weekNumber).toBe(1);
    expect(sent?.prompt.startsWith(details.weeks[0].writing.prompt)).toBe(true);
  } finally {
    await releaseTestUser(admin, user.id);
  }
});

test('checked reading answers are saved and Finish records the week', async ({ page }) => {
  const url = process.env.E2E_SUPABASE_URL;
  const key = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY;
  test.skip(!url || !key, 'The saved-answer flow needs a confirmed test user');
  test.setTimeout(240_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const admin = createClient(url, key, { auth: { persistSession: false } });
  const user = await acquireTestUser(admin, 'reading-finish');
  try {
    await page.goto('/login');
    await page.getByLabel(/Email/i).fill(user.email);
    await page.getByLabel('Password', { exact: true }).fill(user.password);
    await page.getByRole('button', { name: /Sign in/i }).click();
    await page.waitForURL(/\/dashboard|\/labs/, { timeout: 60_000 });
    await page.goto('/week/1/reading');
    const section = page.locator('#reading-practice');
    const questionsRegion = section.locator('#reading-questions');
    const bank = details.reading.weeks[0].questions;
    const count = bank.length;
    await openInputQuestions(section);
    await expect(questionsRegion.getByRole('heading', { name: `Question 1 of ${count}` })).toBeVisible();
    await expect(questionsRegion.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '1');
    // One question at a time: Next advances, the bar jumps back to any question,
    // and each panel keeps its own Check, mark and reason.
    for (let index = 0; index < count; index += 1) {
      await expect(questionsRegion.getByRole('heading', { name: `Question ${index + 1} of ${count}` })).toBeVisible();
      const panel = questionsRegion.getByRole('tabpanel');
      const question = bank[index];
      const answer = correctReadingAnswer(question);
      if (question.options.length) {
        await panel.getByRole('radio', { name: answer, exact: true }).check();
      } else {
        await panel.locator('input:not([type="radio"])').fill(answer);
      }
      await checkReadingAnswer(page, panel, question);
      if (index < count - 1) {
        const answerOutcome = panel.getByRole('status').filter({ hasText: /Correct|Not quite/ });
        const answerError = panel.getByRole('alert');
        await expect.poll(async () => {
          if (await answerOutcome.count()) return 'feedback';
          if (await answerError.count()) return `error: ${await answerError.textContent()}`;
          return 'pending';
        }, { timeout: 30_000 }).toBe('feedback');
        await inputTaskBar(section).getByRole('button', { name: 'Next question' }).click();
      } else {
        // The last saved answer refreshes the server tree and replaces its
        // per-item status with the authoritative completion summary.
        await expect(section.locator('#reading-questions, [data-testid="reading-question-column"]').getByText(/You answered 10 of 10\. \d+ (?:was|were) right\./).first()).toBeVisible();
      }
    }
    // A saved choice is final. The answer controls stay locked and the checked
    // mark remains part of the complete task; choosing by text avoids depending
    // on the independently shuffled radio order.
    await questionsRegion.getByRole('tab', { name: new RegExp(`^Go to question 1 of ${count}`) }).click();
    const first = questionsRegion.getByRole('tabpanel');
    const firstAnswer = correctReadingAnswer(bank[0]);
    await expect(first.getByRole('radio', { name: firstAnswer, exact: true })).toBeChecked();
    await expect(first.getByRole('radio', { name: firstAnswer, exact: true })).toBeDisabled();

    // The last answer already saved the score, so the last step shows the end
    // screen and leads on; the Finish request itself still works.
    await openInputAfter(section);
    await expect(section.getByTestId('end-screen')).toContainText(/You answered 10 of 10\. \d+ (?:was|were) right\./);
    await expect(section.getByRole('link', { name: 'Next: Listening →' }).first()).toBeVisible();
    const finishResponse = await page.request.post('/api/week/input', { data: { week: 1, skill: 'reading' } });
    const finishBody = await finishResponse.json().catch(() => null);
    expect(finishResponse.ok(), `Finish returned HTTP ${finishResponse.status()}: ${JSON.stringify(finishBody)}`).toBe(true);

    const saved = await admin.from('week_input_answers').select('item_id').eq('user_id', user.id).eq('week_number', 1).eq('skill', 'reading');
    if (saved.error) throw saved.error;
    expect(saved.data).toHaveLength(count);
    const completed = await admin.from('week_input_submissions').select('week_number,skill').eq('user_id', user.id).eq('week_number', 1).eq('skill', 'reading').maybeSingle();
    if (completed.error) throw completed.error;
    expect(completed.data).toEqual({ week_number: 1, skill: 'reading' });
  } finally {
    await releaseTestUser(admin, user.id);
  }
});

for (const [placement, score, target, label] of [
  ['foundation', 5, '/week/1', 'Start Week 1'],
  ['stage1', 15, '/week/1', 'Start Week 1'],
  ['stage2', 22, '/week/1', 'Start Week 1'],
]) {
  test(`placement ${placement} button routes to ${target}`, async ({ page }) => {
    await page.route('**/api/placement/score', (route) => route.fulfill({ json: { score, total: 24, placement } }));
    await page.goto('/onboarding/placement');
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    for (let i = 0; i < 24; i++) {
      await expect(page.getByRole('heading', { name: `Question ${i + 1} of 24` })).toBeVisible();
      await page.getByRole('button', { name: bank.questions[i].options[0], exact: true }).click();
      await page.getByRole('button', { name: i === 23 ? /Continue to Writing Sample/ : 'Next Question' }).click();
    }
    await page.getByRole('button', { name: 'Skip sample' }).click();
    await expect(page.getByText(`Your level: ${placement === 'foundation' ? 'Below B1' : placement === 'stage1' ? 'B1' : 'B1+'}`, { exact: true })).toBeVisible();
    await page.getByRole('button', { name: label }).click();
    await expect(page).toHaveURL(new RegExp(`${target.replace('/', '\\/')}(?:[?#]|$)`));
  });
}

test('week and labs writing show each useful phrase once under its paragraph with a grey example at 375px', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const example = "You mustn't use the washing machine after 10 p.m. because it's very loud.";

  // Both URLs are the same Week 3 writing task and therefore the same draft, and
  // this visitor is signed out, so the only copy is the local backup. Start every
  // navigation with empty storage, like a learner opening the second page on a
  // fresh device, so the first page's text is not carried into the editor.
  await page.addInitScript(() => {
    try {
      window.localStorage.clear();
    } catch {
      /* storage unavailable: nothing to carry over anyway */
    }
  });

  for (const target of [
    { path: '/week/3/writing', section: '#writing-practice' },
    { path: '/labs/writing?week=3', section: '#writing' },
  ]) {
    await page.goto(target.path);
    const writing = page.locator(target.section);
    await expect(writing).toBeVisible();
    // The week page walks writing one step at a time at 375 px (task 27), so the
    // phrases now live in the only Plan step. Use opens Draft 1 on the week
    // page; Labs still shows the whole task.
    if (target.path.startsWith('/week/')) await goToStep(stepFlow(writing), 'plan');
    await expect(writing.getByRole('heading', { name: 'Useful phrases' })).toHaveCount(0);

    const paragraphTwo = writing.getByRole('group', { name: 'Paragraph 2 useful phrases' });
    await expect(paragraphTwo).toBeVisible();
    // Task 49 (1.19): the starter is a button; its grey example shows only
    // after a tap, and Use inserts the starter only.
    const starter = paragraphTwo.getByRole('button', { name: "You mustn't… because…", exact: true });
    await expect(starter).toBeVisible();
    const exampleText = paragraphTwo.getByText(example, { exact: true });
    await expect(exampleText).toBeHidden();
    await starter.click();
    await expect(exampleText).toBeVisible();
    await expect(exampleText).toHaveClass(/text-stone-500/);
    await expect(writing.getByRole('button', { name: "You mustn't… because…", exact: true })).toHaveCount(1);

    await paragraphTwo.getByRole('button', { name: "Use You mustn't… because…" }).click();
    await expect(writing.locator('textarea')).toHaveValue("You mustn't… because ");

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow, `Expected no horizontal overflow at 375px on ${target.path}`).toBeLessThanOrEqual(1);
  }
});

test('learner navigation remembers the last opened week and hides staff links', async ({ page }) => {
  await page.goto('/week/4/speaking');
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  await expect(nav.getByRole('link', { name: 'This week' })).toHaveAttribute('href', '/week/4');
  for (const label of ['Practice', 'Review', 'My work', 'Dashboard']) {
    await expect(nav.getByRole('link', { name: label })).toBeVisible();
  }
  for (const label of ['Curriculum', 'Assessments', 'Teacher', 'Pricing']) {
    await expect(nav.getByRole('link', { name: label })).toHaveCount(0);
  }
  await expect(page.locator('[data-practice-step-heading]')).toHaveText(/^Step 1 of \d+ · Plan/);
  await page.getByRole('button', { name: 'Next: Record try 1' }).click();
  await expect(page.getByRole('heading', { name: '2. Record · 60–90 seconds' })).toBeVisible();
  await page.reload();
  await expect(nav.getByRole('link', { name: 'This week' })).toHaveAttribute('href', '/week/4');
});

test('Labs loads week-specific B1 targets, hides C1 terms, steps through B1 writing plan -> write -> highlighted model -> improve it, and fits 375px viewports', async ({ page }) => {
  // 1. Practice with no week selected: empty targets and zero C1 terms, on the
  // hub and on every tool page.
  for (const path of ['/labs', '/labs/speaking', '/labs/pronunciation', '/labs/verb-forms', '/labs/discuss', '/labs/writing']) {
    await page.goto(path);
    const labsNoWeekText = await page.locator('body').innerText();
    for (const forbidden of ['Hedging & concession', 'compelling evidence', 'concede a point', 'on balance']) {
      expect(labsNoWeekText, path).not.toContain(forbidden);
    }
  }
  await expect(page.locator('#writing')).toBeVisible();
  await expect(page.locator('#writing').getByText('Grammar:', { exact: true })).toHaveCount(0);
  await expect(page.locator('#writing').getByText('Target words:', { exact: true })).toHaveCount(0);

  // 2. /labs?week=2#writing: Week 2 plain-English grammar + <= 4 target words + stepped B1 writing UI.
  await page.goto('/labs/writing?week=2');
  const writing = page.locator('#writing');
  await expect(writing.getByText(/Plans: I'm going to/)).toBeVisible();
  for (const targetWord of ['goal', 'intend to', 'career', 'look forward to']) {
    await expect(writing.getByText(targetWord, { exact: true }).first()).toBeVisible();
  }
  await expect(writing.getByText('Writing · Week 2 task · Counts for Week 2', { exact: true })).toBeVisible();
  const wordLists = writing.getByTestId('writing-word-list');
  await expect(wordLists.filter({ hasText: 'Words to use' })).toContainText('intend to');
  await expect(wordLists.filter({ hasText: 'Linkers' })).toContainText('in order to');
  const labsWeek2Text = await page.locator('body').innerText();
  for (const forbidden of ['Hedging & concession', 'compelling evidence', 'concede a point', 'on balance']) {
    expect(labsWeek2Text).not.toContain(forbidden);
  }

  await expect(writing.getByText('Plan your four paragraphs')).toBeVisible();
  await expect(writing.getByText('Write (120–150 words)')).toBeVisible();
  await expect(writing.getByRole('heading', { name: 'Useful phrases' })).toHaveCount(0);
  const plan = writing.getByRole('region', { name: 'Plan your four paragraphs' });
  await expect(plan).toHaveCount(1);
  await expect(plan.locator('input')).toHaveCount(4);
  await expect(plan.getByText('Paragraph 1 · Who you are and your goal', { exact: true })).toBeVisible();
  await expect(plan.getByText("Say a little about yourself and your goal.", { exact: true })).toBeVisible();
  await expect(writing.locator('input[type="text"]')).toHaveCount(4);

  // Each authored phrase appears once, under its own paragraph, with the grey
  // example underneath. Use inserts only the phrase start, never the example.
  const paragraphOne = writing.getByRole('group', { name: 'Paragraph 1 useful phrases' });
  // The grey example appears only after a tap on the starter (19 Dec rules).
  const goalStarter = paragraphOne.getByRole('button', { name: 'My goal is to…', exact: true });
  await expect(goalStarter).toBeVisible();
  await expect(paragraphOne.getByText('My goal is to become a nurse.', { exact: true })).toBeHidden();
  await goalStarter.click();
  await expect(goalStarter).toHaveAttribute('aria-expanded', 'true');
  await expect(paragraphOne.getByText('My goal is to become a nurse.', { exact: true })).toBeVisible();
  await expect(paragraphOne.getByRole('button', { name: "Dear Sam, I'm… and I work in…", exact: true })).toBeVisible();
  await expect(writing.getByRole('button', { name: 'My goal is to…', exact: true })).toHaveCount(1);
  await paragraphOne.getByRole('button', { name: 'Use My goal is to…' }).click();
  await expect(writing.locator('textarea')).toHaveValue('My goal is to ');

  // Mock AI evaluation to exercise live word counter + post-check highlighted Model answer + Improve it.
  const calls = [];
  await page.route('**/api/writing/correct', async (route) => {
    const payload = route.request().postDataJSON();
    calls.push(payload);
    await route.fulfill({
      json: {
        submissionId: calls.length === 1 ? 'sub-first-1' : 'sub-second-2',
        modelAnswer: details.weeks[1].writing.modelAnswer,
        corrected: payload.text,
        feedback: 'Clear friendly email to Sam with concrete plans.',
        notes: [],
        corrections: [],
        errorPatterns: [],
        areas: {
          content: { score: 4, strength: 'Covered all four points.', improvement: 'Keep details concrete.' },
          communicative_achievement: { score: 4, strength: 'Friendly email tone.', improvement: 'Good closing question.' },
          organisation: { score: 4, strength: 'Four clear paragraphs.', improvement: 'Good linkers.' },
          language: { score: 4, strength: 'Clear future forms.', improvement: 'Keep checking prepositions.' },
        },
        wordCount: 110,
        contentCappedUnder100: false,
        wordCountTip: null,
      },
    });
  });

  await writing.locator('textarea').fill(details.weeks[1].writing.modelAnswer);
  await expect(writing.getByText(/Target met \(120–150 words\)/)).toBeVisible();
  await writing.getByRole('button', { name: 'Check and save Draft 1' }).click();

  // Highlighted Model answer unlocks after first check and reveals 1-line B1 reason on tap.
  const modelSection = writing.getByRole('region', { name: 'Model answer' });
  await expect(modelSection).toBeVisible();
  await expect(modelSection.getByTestId('model-answer-text').getByRole('button')).toHaveCount(13);
  const modelHighlights = modelSection.getByTestId('model-answer-text').getByRole('button');
  await modelSection.getByRole('button', { name: /my goal is to/i }).first().click();
  await expect(modelSection.getByText('States your main goal clearly at the start.')).toBeVisible();
  for (let index = 0; index < 13; index += 1) {
    await modelHighlights.nth(index).click();
    await expect(modelHighlights.nth(index)).toHaveAttribute('aria-expanded', 'true');
    await expect(modelSection.getByRole('region', { name: 'Model phrase reason' })).toBeVisible();
  }

  // The learner first notices two differences in the model; then "Improve it"
  // unlocks the revision and links revisedFrom to the first submission.
  const noticing = modelSection.getByRole('region', { name: 'Compare with the model' });
  await noticing.getByRole('button', { name: 'It answers every part of the task.' }).click();
  await noticing.getByRole('button', { name: 'It uses linking words to connect ideas.' }).click();
  await modelSection.getByRole('button', { name: 'Improve it' }).click();
  await writing.locator('textarea').fill(`${details.weeks[1].writing.modelAnswer} Talk soon!`);
  const selfCheck = writing.getByRole('region', { name: 'Draft 2 self-check' });
  await expect(selfCheck.locator('input[type="checkbox"]')).toHaveCount(3);
  await expect(selfCheck.getByText(/I covered:.*the goal/i)).toBeVisible();
  await expect(selfCheck.getByText('Reminder:', { exact: false })).toHaveCount(3);
  await writing.getByRole('button', { name: 'Check and save Draft 2' }).click();
  await expect.poll(() => calls.length).toBe(2);
  expect(calls[1].revisedFrom).toBe('sub-first-1');

  // 3. 375px mobile viewport check on /week/1 and /labs?week=1#writing (zero horizontal overflow).
  await page.setViewportSize({ width: 375, height: 812 });
  for (const path of ['/week/1', '/week/1/speaking', '/labs/writing?week=1']) {
    await page.goto(path);
    await expect(page.locator('main')).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow, `Expected no horizontal overflow at 375px on ${path}`).toBeLessThanOrEqual(1);
  }
});
