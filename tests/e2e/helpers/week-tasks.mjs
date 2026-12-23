import { expect } from '@playwright/test';

/** 'speaking-practice' (a section id) → 'speaking' (the last part of the page address). */
const taskKey = (anchor) => anchor.replace(/-practice$/, '');

/**
 * Open one task of the current week. Each task has its own page, so this goes to
 * /week/N/<task> unless the task is already open.
 */
export async function openWeekTask(page, anchor) {
  const week = new URL(page.url()).pathname.match(/^\/week\/(\d+)/)?.[1] ?? '1';
  const path = `/week/${week}/${taskKey(anchor)}`;
  if (new URL(page.url()).pathname !== path) await page.goto(path);
  await expect(page.locator(`#${anchor}-body`)).toBeVisible();
}

/** The card for one task on the week page or the dashboard. */
export function weekTaskCard(page, anchor) {
  return page.locator(`[data-task-card="${taskKey(anchor)}"]`);
}

/** "Next step →" in vocabulary; the bar's "Next" on the last grammar item. */
export function nextStepButton(region) {
  return region.getByRole('button', { name: /^Next step(?: →|: .+)$/ });
}

/**
 * Advance one step inside Grammar or Vocabulary practice:
 * - The way to the next step appears only on the last item, so select the last
 *   item tab first when needed.
 * - If unanswered required items prompt the inline missed-questions note,
 *   click `Continue anyway`.
 */
export async function advanceStep(region) {
  const stepHeading = region.locator('[data-practice-step-heading]');
  await expect(stepHeading).toBeVisible();
  const beforeHeading = (await stepHeading.textContent()) ?? '';
  const nextStep = nextStepButton(region);
  const visibleTablists = region.locator('[role="tablist"]:visible');
  const tablistCount = await visibleTablists.count();
  const tabs = tablistCount > 0
    ? visibleTablists.last().getByRole('tab')
    : region.getByRole('tab');
  const count = await tabs.count();
  if (count > 0) {
    const lastTab = tabs.nth(count - 1);
    if ((await lastTab.getAttribute('aria-selected')) !== 'true') {
      await lastTab.click();
      await expect(lastTab).toHaveAttribute('aria-selected', 'true');
    }
  }
  await expect(nextStep).toBeVisible();
  await nextStep.click();
  const continueAnyway = region.getByRole('button', { name: 'Continue anyway', exact: true });
  await expect.poll(async () => {
    if (await continueAnyway.isVisible().catch(() => false)) return 'missed';
    const afterHeading = await stepHeading.textContent().catch(() => '');
    return afterHeading && afterHeading !== beforeHeading ? 'advanced' : 'pending';
  }, { timeout: 10_000 }).not.toBe('pending');
  if (await continueAnyway.isVisible().catch(() => false)) {
    await continueAnyway.click();
    await expect(stepHeading).not.toHaveText(beforeHeading);
  }
}

export async function goToStep(region, stepNumber) {
  const nav = region.locator('nav');
  // On a phone the grammar steps are in a list behind "All steps".
  const allSteps = region.getByRole('button', { name: 'All steps', exact: true });
  if (!(await nav.isVisible()) && await allSteps.isVisible()) await allSteps.click();
  await nav.getByRole('button').nth(stepNumber - 1).click();
}

/** Open the step before this one: "Previous step", or the step list in grammar. */
export async function goBackOneStep(region) {
  const previous = region.getByRole('button', { name: 'Previous step', exact: true });
  if (await previous.count()) return previous.click();
  const heading = (await region.locator('[data-practice-step-heading]').textContent()) ?? '';
  return goToStep(region, Number(heading.match(/Step (\d+)/)[1]) - 1);
}
