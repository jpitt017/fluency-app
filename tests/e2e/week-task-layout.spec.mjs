import { test, expect } from './helpers/isolated-test.mjs';
import { readFileSync } from 'node:fs';
import { weekTaskCard, openInputQuestions } from './helpers/week-tasks.mjs';
import { answerReadingAndFinish, canUseReadingGateFixture, createReadingLearner, removeReadingLearner } from './helpers/reading-gate.mjs';

const details = JSON.parse(
  readFileSync(new URL('../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json', import.meta.url), 'utf8'),
);

const TASKS = [
  ['Grammar', 'grammar-practice'],
  ['Vocabulary', 'vocabulary-practice'],
  ['Reading', 'reading-practice'],
  ['Listening', 'listening-practice'],
  ['Speaking', 'speaking-practice'],
  ['Writing', 'writing-practice'],
];

/**
 * The short week page and the task pages (task 49 · 7.46, 7.47): six cards with
 * the time and a status in words, one page per task with a "Next: … →" link at
 * the end. Checked at a phone width and a desktop width.
 */
for (const [width, height] of [[375, 667], [1280, 800]]) {
  test(`at ${width} px: the week page is a hub and each task has its own page`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/week/1');

    const overview = page.locator('#week-overview');
    await expect(overview.locator('a')).toHaveCount(6);
    for (const [label, anchor] of TASKS) {
      const card = weekTaskCard(page, anchor);
      await expect(card).toContainText(label);
      await expect(card).toContainText(/\d+ min/);
      await expect(card).toContainText('Not started');
      await expect(page.locator(`#${anchor}`), 'no task runs on the hub').toHaveCount(0);
    }
    // The tasks that open the next week are marked in words.
    await expect(overview).toContainText('To open Week 2, finish Speaking, Writing, and either Reading or Listening.');
    await expect(weekTaskCard(page, 'speaking-practice')).toContainText('Needed');
    await expect(weekTaskCard(page, 'grammar-practice')).not.toContainText('Needed');

    // A card opens the task page and moves focus to its heading.
    await weekTaskCard(page, 'speaking-practice').click();
    await expect(page).toHaveURL(/\/week\/1\/speaking$/);
    await expect(page.locator('#speaking-practice h1')).toBeFocused();

    // Every task ends with "Next: … →"; the last one goes back to the hub.
    await page.getByRole('link', { name: 'Next: Writing →' }).click();
    await expect(page).toHaveURL(/\/week\/1\/writing$/);
    await expect(page.locator('#writing-practice h1')).toBeFocused();
    await page.getByRole('link', { name: 'Next: Week overview →' }).click();
    await expect(page).toHaveURL(/\/week\/1$/);
    await expect(overview).toBeVisible();
  });
}

test('old links open the right page, and Back does not trap the learner', async ({ page }) => {
  await page.goto('/privacy');
  for (const [, anchor] of TASKS) {
    await page.goto(`/week/1#${anchor}`);
    await expect(page).toHaveURL(new RegExp(`/week/1/${anchor.replace('-practice', '')}$`));
    await expect(page.locator(`#${anchor}-body`)).toBeVisible();
  }
  await page.goto('/week/1#reading-questions');
  await expect(page).toHaveURL(/\/week\/1\/reading#reading-questions$/);
  await page.goto('/privacy');
  await page.goto('/week/1#speaking-practice');
  await expect(page).toHaveURL(/\/week\/1\/speaking$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/privacy$/);
  const missing = await page.goto('/week/1/nothing');
  expect(missing?.status()).toBe(404);
});

test('at 375 px: the task bar moves through a grammar step and stays on the screen', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/week/1/grammar');
  const bar = page.getByRole('group', { name: 'Grammar navigation' });
  await expect(bar).toBeInViewport({ ratio: 1 });
  await expect(bar).toContainText('Step 1 of 6');
  await expect(bar.getByRole('link', { name: 'Back to Week 1' })).toHaveAttribute('href', '/week/1');
  await bar.getByRole('button', { name: 'Next item' }).click();
  await expect(bar).toContainText('2 of 3 questions');
  await expect(bar).toBeInViewport({ ratio: 1 });
  await bar.getByRole('button', { name: 'Back to the previous item' }).click();
  await expect(bar).toContainText('1 of 3 questions');
  for (const button of await bar.locator('a, button').all()) {
    const box = await button.boundingBox();
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.width).toBeGreaterThanOrEqual(44);
  }
});

for (const path of ['/week/1', '/week/1/grammar', '/week/1/vocabulary', '/week/1/reading', '/week/1/listening', '/week/1/speaking', '/week/1/writing']) {
  test(`at 320 px: ${path} never scrolls sideways`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(path);
    await expect(page.locator('main')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  });
}

test('the listening picture box is hidden until the week has a picture', async ({ page }) => {
  await page.goto('/week/1/listening');
  await expect(page.locator('#listening-practice-body')).toBeVisible();
  await expect(page.getByTestId('listening-picture-placeholder')).toHaveCount(0);
  await expect(page.getByTestId('listening-picture')).toHaveCount(0);
});

for (const [width, height] of [[375, 667], [1280, 800]]) {
  test(`at ${width} px: learner text is at least 14px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/week/1');
    const cardText = await page.locator('#week-overview a span').evaluateAll((nodes) => nodes.map((el) => parseFloat(getComputedStyle(el).fontSize)));
    expect(Math.min(...cardText), 'card text').toBeGreaterThanOrEqual(14);
    await page.goto('/week/1/reading');
    const samples = [
      '#reading-practice h1',      // task heading
      '#reading-practice-body p',         // task copy
      '#reading-practice-body button',    // a control label
    ];
    for (const selector of samples) {
      const size = await page.locator(selector).first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
      expect(size, selector).toBeGreaterThanOrEqual(14);
    }
  });
}

test('the done mark comes from completions and saved attempts', async ({ page }) => {
  test.skip(!canUseReadingGateFixture, 'Needs a service-key test learner');
  test.setTimeout(240_000);
  const { admin, user } = await createReadingLearner(page, 'week-task-done');
  try {
    await answerReadingAndFinish(page);
    await page.goto('/week/1');
    const readingCard = page.locator('#week-overview a[data-task-card="reading"]');
    await expect(readingCard).toContainText('✓');
    // Nothing else is finished for this learner yet.
    const grammarCard = page.locator('#week-overview a[data-task-card="grammar"]');
    await expect(grammarCard).not.toContainText('✓');
  } finally {
    await removeReadingLearner(admin, user);
  }
});

test('checked answers are green with a ✓ when correct and red with a ✗ when wrong, never by colour alone', async ({ page }) => {
  test.setTimeout(240_000);
  const questions = details.reading.weeks[0].questions;
  const { admin, user } = await createReadingLearner(page, 'week-task-colours');
  try {
    // This spec verifies feedback styling only; the marking contract is covered
    // separately. Stub the endpoint so the assertions do not depend on writes.
    await page.route('**/api/week/input/mark', async (route) => {
      const body = route.request().postDataJSON();
      const correct = body.id === questions[1].id;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          correct,
          verdict: correct ? 'correct' : 'wrong',
          retry: false,
          tries: 1,
          maxTries: 1,
          reason: 'This response is only for the UI colour assertion.',
          correctAnswer: correct ? undefined : questions[0].key,
          addedToReview: false,
        }),
      });
    });
    await page.goto('/week/1/reading');
    await openInputQuestions(page.locator('#reading-practice'));
    const panel = page.locator('#reading-questions').getByRole('tabpanel');
    async function answer(option) {
      const button = panel.getByRole('button', { name: option, exact: true });
      if (await button.count()) await button.click();
      else await panel.getByRole('radio', { name: option, exact: true }).check();
      await panel.getByRole('button', { name: 'Check', exact: true }).click();
    }
    async function mark() {
      return panel.getByRole('status').filter({ hasText: /Correct|Not quite/ }).first();
    }
    // The stored key can carry its reason ("False (…)") or match an option
    // exactly; the clicked option is the one the key starts with.
    const correctOption = (question) =>
      question.options.find((option) => (question.key ?? '').startsWith(option)) ?? question.options[0];
    const wrongOption = (question) =>
      question.options.find((option) => !(question.key ?? '').startsWith(option)) ?? question.options[0];
    const first = questions[0];
    const second = questions[1];
    expect(first.options.length).toBeGreaterThanOrEqual(2);
    expect(second.options.length).toBeGreaterThanOrEqual(2);
    await answer(wrongOption(first));
    const wrongMark = await mark();
    await expect(wrongMark).toContainText('Not quite');
    const wrongClass = await wrongMark.getAttribute('class');
    // Amber is only for "nearly right" (task 49, session C decision 3).
    expect(wrongClass).toContain('rose');
    expect(wrongClass).not.toMatch(/amber/);
    await expect(panel.locator('[data-option-state="wrong"] svg')).toBeVisible();
    await expect(panel.locator('[data-option-state="wrong"]')).toContainText('Your answer');
    await expect(panel.locator('[data-option-state="answer"]')).toContainText('Correct answer');

    // Wait for the pager to expose question two before targeting its controls.
    const secondTab = page.locator('#reading-questions').getByRole('tab', { name: `Go to question 2 of ${questions.length}` });
    await secondTab.click();
    await expect(secondTab).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#reading-questions').getByRole('heading', { name: `Question 2 of ${questions.length}` })).toBeVisible();
    await answer(correctOption(second));
    await expect(await mark()).toContainText('Correct');
    expect(await (await mark()).getAttribute('class')).toContain('emerald');
    await expect(panel.locator('[data-option-state="correct"] svg')).toBeVisible();
  } finally {
    await removeReadingLearner(admin, user);
  }
});
