import { expect } from './isolated-test.mjs';

/**
 * Task 27: speaking and writing are one step at a time below 640 px.
 *
 * The step flow owns the step state, and it says which step is open with
 * `data-step-open` on the step row, so a test never has to guess from layout.
 * On a desktop every step is stacked and the first unfinished one is "open",
 * which these helpers read the same way.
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
