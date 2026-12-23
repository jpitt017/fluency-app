import { inputTaskBar, openInputQuestions, openInputAfter } from './helpers/week-tasks.mjs';
import { expect, test } from './helpers/isolated-test.mjs';
import { readFileSync } from 'node:fs';
import {
  DOCKED_PLAYER_CLASS,
  READING_TEXT_INNER_CLASS,
  READING_TEXT_PANEL_CLASS,
  questionPositionLabel,
  wordPositionLabel,
} from '../../lib/curriculum/week-input-ui.mjs';
import { answerReadingAndFinish, canUseReadingGateFixture, createReadingLearner, removeReadingLearner } from './helpers/reading-gate.mjs';
import { E2E_LOCAL_PROJECT_REF } from '../../scripts/assert-e2e-supabase-target.mjs';

const content = JSON.parse(readFileSync(new URL('../../supabase-b1-b2/content/curriculum/reading-support-weeks-01-04.json', import.meta.url), 'utf8'));
const items = content.weeks.find((week) => week.week === 1).glossCheck;

test.beforeEach(async ({ page }) => {
  // The pager scrolls the current question into view; make that instant so the
  // viewport is stable before the next assertion or click.
  await page.emulateMedia({ reducedMotion: 'reduce' });
});

/** Measure a real Tailwind class string against the app's compiled stylesheet. */
async function measure(page, className) {
  return page.evaluate((value) => {
    let probe = document.getElementById('layout-probe');
    if (!probe) {
      probe = document.createElement('div');
      probe.id = 'layout-probe';
      document.body.appendChild(probe);
    }
    probe.className = value;
    const style = getComputedStyle(probe);
    return { position: style.position, display: style.display, bottom: style.bottom };
  }, className);
}

test('at 375 px: the reading text is on the page, then one question at a time', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto('/week/1/reading');
  const reading = page.locator('#reading-practice');
  const questions = reading.locator('#reading-questions');
  const panel = reading.getByTestId('reading-text-panel');
  await openInputQuestions(reading);

  // The passage is an ordinary card above the questions on a phone: no
  // overlay, no fixed button to find. It renders above the questions.
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('heading', { name: 'Reading text' })).toBeVisible();
  await expect(panel).toContainText('When I moved from Seville');
  expect(await panel.evaluate((el) => getComputedStyle(el).position)).toBe('static');
  await expect(page.getByTestId('show-reading-text')).toHaveCount(0);

  // A thumb scroll reaches it, and nothing fixed covers it once there.
  await panel.scrollIntoViewIfNeeded();
  const reached = await panel.evaluate((el) => {
    const box = el.getBoundingClientRect();
    const middle = document.elementFromPoint(box.x + box.width / 2, Math.min(box.bottom, document.querySelector('[data-task-bar]').getBoundingClientRect().top) - 24);
    return { onScreen: box.bottom > 0 && box.top < window.innerHeight, covered: !el.contains(middle) };
  });
  expect(reached.onScreen).toBe(true);
  expect(reached.covered).toBe(false);
  const panelBox = await panel.boundingBox();
  const questionsBox = await questions.boundingBox();
  expect(questionsBox.y).toBeGreaterThan(panelBox.y);

  await questions.scrollIntoViewIfNeeded();
  await expect(questions.getByRole('heading', { name: questionPositionLabel(0, 10) })).toBeVisible();
  await expect(questions.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '1');
  await expect(questions.getByRole('progressbar')).toHaveAttribute('aria-valuetext', questionPositionLabel(0, 10));

  // Back / Next in the bar, a jump from the question chips, and arrow keys on the tab list.
  await inputTaskBar(reading).getByRole('button', { name: 'Next question' }).click();
  await expect(questions.getByRole('heading', { name: questionPositionLabel(1, 10) })).toBeVisible();
  // One full-width card per answer: a real radio button inside a big label.
  const yes = questions.getByRole('radio', { name: 'True', exact: true });
  const cards = questions.getByRole('tabpanel').locator('[data-option-state] label');
  await expect(cards).toHaveCount(2);
  const [firstCard, secondCard] = [await cards.nth(0).boundingBox(), await cards.nth(1).boundingBox()];
  expect(firstCard.height).toBeGreaterThanOrEqual(44);
  expect(secondCard.width).toBe(firstCard.width);
  expect(secondCard.y).toBeGreaterThanOrEqual(firstCard.y + firstCard.height);
  await yes.check();
  await expect(yes).toBeChecked();
  await inputTaskBar(reading).getByRole('button', { name: 'Back to the previous question' }).click();
  await expect(questions.getByRole('heading', { name: questionPositionLabel(0, 10) })).toBeVisible();
  await questions.getByRole('tab', { name: 'Go to question 3 of 10' }).click();
  await expect(questions.getByRole('heading', { name: questionPositionLabel(2, 10) })).toBeVisible();
  await questions.getByRole('tab', { name: 'Go to question 3 of 10' }).focus();
  await page.keyboard.press('ArrowLeft');
  await expect(questions.getByRole('heading', { name: questionPositionLabel(1, 10) })).toBeVisible();
  await expect(questions.getByRole('tab', { name: 'Go to question 2 of 10' })).toBeFocused();
});

test('at 1280 px: the text stays on the left with the questions on the right', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/week/1/reading');
  const reading = page.locator('#reading-practice');
  await openInputQuestions(reading);
  const panel = reading.getByTestId('reading-text-panel');
  const column = reading.getByTestId('reading-question-column');

  await expect(panel).toBeVisible();
  await expect(panel).toContainText('When I moved from Seville');
  await expect(page.getByTestId('show-reading-text')).toHaveCount(0);
  expect(await panel.evaluate((el) => getComputedStyle(el).position)).toBe('static');
  expect(await panel.locator('div').first().evaluate((el) => getComputedStyle(el).position)).toBe('sticky');
  const textBox = await panel.boundingBox();
  const questionBox = await column.boundingBox();
  expect(textBox.x).toBeLessThan(questionBox.x);
  expect(Math.abs(textBox.y - questionBox.y)).toBeLessThan(2);
  expect(textBox.x + textBox.width).toBeLessThanOrEqual(questionBox.x + 1);
  await expect(column.getByRole('heading', { name: questionPositionLabel(0, 10) })).toBeVisible();
  await expect(column.getByRole('progressbar')).toHaveAttribute('aria-valuetext', questionPositionLabel(0, 10));
});

test('375 px and 1280 px: the docked player and reading text classes really lay out', async ({ page }) => {
  await page.goto('/week/1'); // loads the app's compiled Tailwind stylesheet
  await page.setViewportSize({ width: 375, height: 667 });
  const phoneMini = await measure(page, DOCKED_PLAYER_CLASS);
  // The docked row sits inside the bar, which is what stays on screen, so the
  // player itself can never cover a question or the buttons.
  expect(phoneMini.position).toBe('static');
  // The passage is a plain block on a phone and never an overlay.
  expect((await measure(page, READING_TEXT_PANEL_CLASS)).display).toBe('block');
  expect((await measure(page, READING_TEXT_PANEL_CLASS)).position).toBe('static');
  expect((await measure(page, READING_TEXT_INNER_CLASS)).position).toBe('static');

  await page.setViewportSize({ width: 1280, height: 800 });
  const desktopMini = await measure(page, DOCKED_PLAYER_CLASS);
  expect(desktopMini.position).toBe('static');
  expect((await measure(page, READING_TEXT_PANEL_CLASS)).display).toBe('block');
  expect((await measure(page, READING_TEXT_PANEL_CLASS)).position).toBe('static');
  // The inner card is what sticks in the left column on a computer.
  expect((await measure(page, READING_TEXT_INNER_CLASS)).position).toBe('sticky');
});

for (const observers of [true, false]) {
  test(`the one listening player docks while answering${observers ? '' : ', even without observer APIs'}`, async ({ page }) => {
    if (!observers) {
      await page.addInitScript(() => {
        Object.defineProperty(window, 'IntersectionObserver', { value: undefined, configurable: true });
        Object.defineProperty(window, 'ResizeObserver', { value: undefined, configurable: true });
      });
    }
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto('/week/1/listening');
    await openInputQuestions(page.locator('#listening-practice'));
    const player = page.getByTestId('listening-trial-player');
    if (process.env.E2E_SUPABASE_PROJECT_REF === E2E_LOCAL_PROJECT_REF) {
      await expect(player).toHaveCount(1);
    } else {
      test.skip((await player.count()) === 0, 'The local E2E fixture has no approved trial audio');
    }
    await expect(player).toBeVisible();
    await expect(player).toContainText('AI voice (British)');
    await expect(player.getByText('Listen once for the main idea, then once more for the detail.')).toHaveCount(1);
    // The first listen is at normal speed.
    await expect(player.getByRole('group', { name: 'Speed' })).toHaveCount(0);
    // Let the accordion's requestAnimationFrame focus/scroll finish before
    // starting the deliberate scroll that docks the player.
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const questions = page.locator('#listening-questions');
    for (const [width, height] of [[375, 667], [1280, 800]]) {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
      await expect(player).toHaveAttribute('data-docked', 'false');
      // Below the viewport it must not dock; then jump straight over it.
      await player.evaluate((el) => window.scrollBy({ top: el.getBoundingClientRect().top - window.innerHeight - 32, behavior: 'instant' }));
      await expect(player).toHaveAttribute('data-docked', 'false');
      await questions.evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
      await expect(player).toHaveAttribute('data-docked', 'true');
      // It docks as one row inside the bar at the bottom, above Back and Next.
      const bar = inputTaskBar(page.locator('#listening-practice'));
      await expect(bar.getByTestId('listening-trial-player')).toHaveCount(1);
      await expect(player.getByRole('button', { name: 'Back 5 seconds' })).toBeVisible();
      await expect(player.getByRole('button', { name: /Play|Pause/ })).toBeVisible();
      await expect(player).toContainText(/\d:\d\d \/ \d:\d\d/);
      const box = await player.boundingBox();
      expect(box.height, 'one short row').toBeLessThan(90);
      const next = await bar.getByRole('button', { name: 'Next question' }).boundingBox();
      expect(box.y + box.height).toBeLessThanOrEqual(next.y + 1);
      expect(next.y + next.height).toBeLessThanOrEqual(height);
    }
  });
}

test('Check four words is one word at a time at 375 px and 1280 px', async ({ page }) => {
  test.skip(!canUseReadingGateFixture, 'Needs a service-key test learner');
  test.setTimeout(240_000);
  const { admin, user } = await createReadingLearner(page, 'word-pager');
  try {
    await answerReadingAndFinish(page);
    for (const [width, height] of [[375, 667], [1280, 800]]) {
      await page.setViewportSize({ width, height });
      await page.goto('/week/1/reading');
      // A same-URL goto does not reload, and the <details> state would carry
      // across widths: reload so each width starts from a fresh render.
      await page.reload();
      const reading = page.locator('#reading-practice');
      await openInputAfter(reading);
      const summary = reading.getByText('Go further (2–3 min)', { exact: true });
      // Centre the summary so the click is not near the viewport edge.
      await summary.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
      await summary.click();
      const check = reading.locator('section[aria-labelledby="reading-gloss-check-heading"]');
      await expect(check.getByRole('heading', { name: wordPositionLabel(0, 4) })).toBeVisible();
      for (let index = 0; index < items.length; index += 1) {
        const panel = check.getByRole('tabpanel');
        await panel.getByRole('radio', { name: items[index].options[0], exact: true }).check();
        await panel.getByRole('button', { name: 'Check', exact: true }).click();
        await expect(panel.getByRole('status')).toBeVisible();
        if (index < items.length - 1) {
          await check.getByRole('button', { name: 'Next', exact: true }).click();
          await expect(check.getByRole('heading', { name: wordPositionLabel(index + 1, 4) })).toBeVisible();
        }
      }
      await expect(check.getByText(/You got \d of 4 right\./)).toBeVisible();
      await check.getByRole('tab', { name: 'Go to word 1 of 4' }).click();
      const box = await check.locator('label').filter({ hasText: items[0].options[0] }).boundingBox();
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
  } finally {
    await removeReadingLearner(admin, user);
  }
});
