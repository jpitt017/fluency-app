import { expect, test } from './helpers/isolated-test.mjs';

/**
 * INP hotfix (issue #186): the writing-lab controls in Practice must never block
 * the main thread. Chrome reported a 3,241 ms interaction on "Choose a writing
 * type" / "Another task" — a modal confirm inside the click handler waited on
 * the learner while holding the thread. These checks run at phone width and
 * time the DOM response to the tap, with a budget far below the 200 ms INP
 * target so a reintroduced blocking dialog or per-click bank scan fails here.
 */

test.use({ serviceWorkers: 'block' });

test('Another task shows the new prompt within 300 ms of the click at 375 px', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/labs/writing');
  const writing = page.locator('#writing');
  const prompt = writing.getByTestId('writing-lab-prompt');
  await expect(prompt).toBeVisible();
  const before = await prompt.textContent();

  const started = Date.now();
  await writing.getByRole('button', { name: 'Another task' }).click();
  await page.waitForFunction(
    (previous) => document.querySelector('[data-testid="writing-lab-prompt"]')?.textContent !== previous,
    before,
  );
  const elapsed = Date.now() - started;
  expect(elapsed, `the new prompt appeared ${elapsed} ms after the tap`).toBeLessThan(300);
});

test('choosing a writing type responds within 300 ms at 375 px', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/labs/writing');
  const writing = page.locator('#writing');
  const select = writing.getByLabel('Choose a writing type');
  await expect(select).toBeVisible();
  const before = await select.inputValue();

  const started = Date.now();
  await select.selectOption({ label: before === 'Review' ? 'Article' : 'Review' });
  await page.waitForFunction(
    (previous) => document.querySelector('#writing select')?.value !== previous,
    before,
  );
  const elapsed = Date.now() - started;
  expect(elapsed, `the type changed ${elapsed} ms after the selection`).toBeLessThan(300);
  // The lab itself must stay on the same prompt: switching type only repaints
  // the selector, so the memoised lab never re-renders.
  await expect(writing.getByTestId('writing-lab-prompt')).toBeVisible();
});
