import { expect, test } from './helpers/isolated-test.mjs';
import { readFileSync } from 'node:fs';
import {
  MINI_PLAYER_WRAPPER_CLASS,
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
  await page.goto('/week/1#reading-practice');
  const reading = page.locator('#reading-practice');
  const questions = reading.locator('#reading-questions');
  const panel = reading.getByTestId('reading-text-panel');

  // The passage is an ordinary card in the reading task on a phone: no tap, no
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
    const middle = document.elementFromPoint(box.x + box.width / 2, Math.min(box.bottom, window.innerHeight) - 24);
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

  // Previous / Next, a jump from the bar, and arrow keys on the tab list.
  await questions.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(questions.getByRole('heading', { name: questionPositionLabel(1, 10) })).toBeVisible();
  const yes = questions.getByRole('button', { name: 'True', exact: true });
  const no = questions.getByRole('button', { name: 'False', exact: true });
  const yesBox = await yes.boundingBox();
  const noBox = await no.boundingBox();
  expect(yesBox.height).toBeGreaterThanOrEqual(44);
  // Authored option order is shuffled, but both buttons stay in the same row.
  expect(Math.abs(noBox.x - yesBox.x)).toBeGreaterThan(100);
  expect(Math.abs(noBox.y - yesBox.y)).toBeLessThan(2);
  await yes.click();
  await expect(yes).toHaveAttribute('aria-pressed', 'true');
  await questions.getByRole('button', { name: 'Previous', exact: true }).click();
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
  await page.goto('/week/1#reading-practice');
  const reading = page.locator('#reading-practice');
  await reading.scrollIntoViewIfNeeded();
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

test('375 px and 1280 px: the replay player and reading text classes really switch layout', async ({ page }) => {
  await page.goto('/week/1'); // loads the app's compiled Tailwind stylesheet
  await page.setViewportSize({ width: 375, height: 667 });
  const phoneMini = await measure(page, MINI_PLAYER_WRAPPER_CLASS);
  expect(phoneMini.position).toBe('fixed');
  expect(phoneMini.bottom).toBe('0px');
  // The passage is a plain block on a phone and never an overlay.
  expect((await measure(page, READING_TEXT_PANEL_CLASS)).display).toBe('block');
  expect((await measure(page, READING_TEXT_PANEL_CLASS)).position).toBe('static');
  expect((await measure(page, READING_TEXT_INNER_CLASS)).position).toBe('static');

  await page.setViewportSize({ width: 1280, height: 800 });
  const desktopMini = await measure(page, MINI_PLAYER_WRAPPER_CLASS);
  expect(desktopMini.position).toBe('static');
  expect((await measure(page, READING_TEXT_PANEL_CLASS)).display).toBe('block');
  expect((await measure(page, READING_TEXT_PANEL_CLASS)).position).toBe('static');
  // The inner card is what sticks in the left column on a computer.
  expect((await measure(page, READING_TEXT_INNER_CLASS)).position).toBe('sticky');
});

test('the real replay player keeps its controls when approved audio is present', async ({ page }) => {
  await page.goto('/week/1#listening-practice');
  const full = page.getByTestId('listening-trial-player');
  if (process.env.E2E_SUPABASE_PROJECT_REF === E2E_LOCAL_PROJECT_REF) {
    await expect(full).toHaveCount(1);
  } else {
    test.skip((await full.count()) === 0, 'The hosted E2E project has no approved trial audio');
  }
  // The week accordion starts closed until its hash-opening effect runs. A
  // scroll against a still-hidden question panel does nothing, so wait for
  // the actual player before testing its intersection-driven mini player.
  await expect(full).toBeVisible();
  // Let the accordion's requestAnimationFrame focus/scroll finish before
  // starting the deliberate scroll that drives the mini player.
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const mini = page.getByTestId('listening-mini-player');
  for (const [width, height, expected] of [[375, 667, 'fixed'], [1280, 800, 'static']]) {
    await page.setViewportSize({ width, height });
    const questions = page.locator('#listening-questions');
    await expect(questions).toBeVisible();
    if (width === 375) {
      // Put the full player below the viewport, then jump straight over it.
      // An IntersectionObserver alone sees two non-intersecting positions and
      // may never notify about that jump.
      await full.evaluate((el) => window.scrollBy({
        top: el.getBoundingClientRect().top - window.innerHeight - 32,
        behavior: 'instant',
      }));
      await expect.poll(() => full.evaluate((el) => el.getBoundingClientRect().top)).toBeGreaterThan(height);
      await expect(mini).toBeHidden();
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    }
    // Scroll the questions to the top so the full player is above the viewport:
    // that is when the small player takes over on a phone.
    await questions.evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
    if (width === 375) {
      await expect.poll(() => full.evaluate((el) => el.getBoundingClientRect().bottom)).toBeLessThanOrEqual(0);
    }
    await expect(mini).toBeVisible();
    await expect(mini.getByRole('button', { name: 'Back 5 seconds' })).toBeVisible();
    await expect(mini.getByRole('button', { name: /Play|Pause/ })).toBeVisible();
    expect(await mini.locator('p').first().textContent()).toMatch(/\d:\d\d \/ \d:\d\d/);
    const wrapper = page.getByTestId('listening-mini-player-wrapper');
    expect(await wrapper.evaluate((el) => getComputedStyle(el).position)).toBe(expected);
    if (width === 375) {
      await full.scrollIntoViewIfNeeded();
      await expect(mini).toBeHidden();
      await questions.evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
      await expect(mini).toBeVisible();
    } else {
      const questionsBox = await questions.boundingBox();
      const miniBox = await wrapper.boundingBox();
      expect(miniBox.x).toBeGreaterThan(questionsBox.x);
    }
  }
});

test('phone replay visibility follows scrolling even without observer APIs', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'IntersectionObserver', { value: undefined, configurable: true });
    Object.defineProperty(window, 'ResizeObserver', { value: undefined, configurable: true });
  });
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto('/week/1#listening-practice');
  const full = page.getByTestId('listening-trial-player');
  if (process.env.E2E_SUPABASE_PROJECT_REF === E2E_LOCAL_PROJECT_REF) {
    await expect(full).toHaveCount(1);
  } else {
    test.skip((await full.count()) === 0, 'The hosted E2E project has no approved trial audio');
  }
  await expect(full).toBeVisible();
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const mini = page.getByTestId('listening-mini-player');
  await full.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await expect(mini).toBeHidden();
  await page.locator('#listening-questions').evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
  await expect(mini).toBeVisible();
  await full.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await expect(mini).toBeHidden();
});

test('Check four words is one word at a time at 375 px and 1280 px', async ({ page }) => {
  test.skip(!canUseReadingGateFixture, 'Needs a service-key test learner');
  test.setTimeout(240_000);
  const { admin, user } = await createReadingLearner(page, 'word-pager');
  try {
    await answerReadingAndFinish(page);
    for (const [width, height] of [[375, 667], [1280, 800]]) {
      await page.setViewportSize({ width, height });
      await page.goto('/week/1#reading-practice');
      // A same-URL goto does not reload, and the <details> state would carry
      // across widths: reload so each width starts from a fresh render.
      await page.reload();
      const reading = page.locator('#reading-practice');
      const summary = reading.getByText('Go further (2–3 min)', { exact: true });
      // Centre the summary so the click is not near the viewport edge.
      await summary.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
      await summary.click();
      const check = reading.locator('section[aria-labelledby="reading-gloss-check-heading"]');
      await expect(check.getByRole('heading', { name: wordPositionLabel(0, 4) })).toBeVisible();
      for (let index = 0; index < items.length; index += 1) {
        const panel = check.getByRole('tabpanel');
        await panel.getByRole('button', { name: items[index].options[0], exact: true }).click();
        await panel.getByRole('button', { name: 'Check', exact: true }).click();
        await expect(panel.getByRole('status')).toBeVisible();
        if (index < items.length - 1) {
          await check.getByRole('button', { name: 'Next', exact: true }).click();
          await expect(check.getByRole('heading', { name: wordPositionLabel(index + 1, 4) })).toBeVisible();
        }
      }
      await expect(check.getByText(/You got \d of 4 right\./)).toBeVisible();
      await check.getByRole('tab', { name: 'Go to word 1 of 4' }).click();
      const box = await check.getByRole('button', { name: items[0].options[0], exact: true }).boundingBox();
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
  } finally {
    await removeReadingLearner(admin, user);
  }
});
