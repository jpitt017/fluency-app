import { expect } from '@playwright/test';

/**
 * Open one task in the /week/[n] accordion without navigating.
 *
 * The week page keeps one task open at a time. Tests that need a task's body
 * call this first — it clicks the row's toggle button, which opens the task
 * without scrolling or moving focus, so assertions about scroll and focus stay
 * honest. Clicking the toggle of the already-open task is a no-op.
 */
export async function openWeekTask(page, anchor) {
  const toggle = page.locator(`#${anchor}-toggle`);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
}

/**
 * Advance one step inside Grammar or Vocabulary practice:
 * - On paged steps, `Next step →` appears only on the last item, so select the
 *   last item tab first when needed.
 * - If unanswered required items prompt the inline missed-questions note,
 *   click `Continue anyway`.
 */
export async function advanceStep(region) {
  const stepHeading = region.locator('[data-practice-step-heading]');
  // WeekTaskLayout keeps every task body hidden until its mount effect opens
  // the active task; wait for visibility before reading the heading or tabs.
  await expect(stepHeading).toBeVisible();
  const beforeHeading = (await stepHeading.textContent()) ?? '';
  const nextStep = region.getByRole('button', { name: 'Next step →', exact: true });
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
  const nav = region.getByRole('navigation');
  await nav.getByRole('button').nth(stepNumber - 1).click();
}
