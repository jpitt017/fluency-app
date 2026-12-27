import { expect } from './isolated-test.mjs';

/**
 * Speaking and writing are one step at a time on every screen (task 49 · 7.46).
 *
 * The step flow owns the step state, and it says which step is open with
 * `data-step-open`, so a test never has to guess from layout.
 */
export function stepFlow(scope) {
  return scope.locator('[data-step-flow]').first();
}

/** The key of the step the learner can see, e.g. "draft1". */
export async function openStepKey(flow) {
  return flow.locator('[data-step-open="true"]').first().getAttribute('data-step-key');
}

/** Press the flow's own Next button until `key` is the open step. */
export async function goToStep(flow, key, max = 12) {
  // A task body only exists once its task is open, and the hash that opens it
  // is honoured on the client, so wait for the flow before pressing anything.
  await expect(flow).toBeVisible();
  for (let attempt = 0; attempt < max; attempt += 1) {
    if ((await openStepKey(flow)) === key) return;
    const next = flow.getByRole('button', { name: /^Next: / });
    if (!(await next.isVisible().catch(() => false))) break;
    await next.click();
  }
  await expect.poll(() => openStepKey(flow)).toBe(key);
}

/** "Step 2 of 4 · Record try 1": the line at the top of the task. */
export function stepHeading(flow) {
  return flow.locator('[data-practice-step-heading]');
}

/** The Back button in the bar at the bottom, on any step but the first. */
export function backButton(flow) {
  return flow.locator('[data-task-bar]').getByRole('button', { name: /^Back to / });
}

/**
 * One step in the step list, by its short label. Below 640 px the list opens
 * from "All steps". A finished step's name ends in ", done".
 */
export async function stepInList(flow, label) {
  const list = flow.getByRole('navigation', { name: / steps$/ });
  const allSteps = flow.getByRole('button', { name: 'All steps', exact: true });
  if (!(await list.isVisible()) && await allSteps.isVisible()) await allSteps.click();
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return list.getByRole('button', { name: new RegExp(`^(?:\\d+\\. )?${escaped}(?: \\(optional\\))?(?:, done)?$`) });
}

/** Open any step from the step list, forwards or back. */
export async function openStep(flow, key) {
  await expect(flow).toBeVisible();
  if ((await openStepKey(flow)) === key) return;
  const keys = await flow.locator('[data-step-key]').evaluateAll((steps) => steps.map((step) => step.dataset.stepKey));
  expect(keys).toContain(key);
  const list = flow.getByRole('navigation', { name: / steps$/ });
  const allSteps = flow.getByRole('button', { name: 'All steps', exact: true });
  if (!(await list.isVisible()) && await allSteps.isVisible()) await allSteps.click();
  // A step that opens later, or was skipped, is in the list but has no content on the page.
  await list.locator('button:not([data-later]):not([data-skipped])').nth(keys.indexOf(key)).click();
  await expect.poll(() => openStepKey(flow)).toBe(key);
}
