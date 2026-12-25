import { expect, test } from './helpers/isolated-test.mjs';
import { grammarPositionKey } from '../../lib/curriculum/grammar-practice-position.mjs';
import { goToStep, goBackOneStep, itemButton, openLastItem } from './helpers/week-tasks.mjs';
import { canUseReadingGateFixture, createReadingLearner, removeReadingLearner } from './helpers/reading-gate.mjs';

const item = itemButton;
// A checked item's name ends in \", right\" or \", not right\".
const tab = (region, n, total) => region.getByRole('tab', { name: new RegExp(`^Go to item ${n} of ${total}(?:, (?:not )?right)?$`) });

async function position(region, stepTitle, n, total) {
  await expect(region.getByRole('heading', { name: new RegExp(`Step [1-6] of 6 · ${stepTitle}`) })).toBeVisible();
  await expect(region.getByRole('heading', { name: `Item ${n} of ${total}` })).toBeVisible();
  await expect(region.getByRole('tabpanel')).toHaveCount(1);
  await expect(tab(region, n, total)).toHaveAttribute('aria-selected', 'true');
}

async function fits(page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

async function submit(page, button, path) {
  const [response] = await Promise.all([
    page.waitForResponse((result) => new URL(result.url()).pathname === path && result.request().method() === 'POST', { timeout: 30_000 }),
    button.click(),
  ]);
  expect(response.ok(), `${path} returned HTTP ${response.status()}`).toBe(true);
}

for (const width of [375, 1280]) {
  test(`${width}px: grammar navigation restores the chosen step and item`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 375 ? 667 : 800 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const hydrationErrors = [];
    page.on('console', (message) => {
      if (message.type() === 'error' && /hydration|did not match/i.test(message.text())) hydrationErrors.push(message.text());
    });
    await page.goto('/week/1/grammar');
    const grammar = page.getByTestId('grammar-practice');

    // See it and Use it also show one question at a time, under the examples.
    await expect(grammar.getByRole('heading', { name: 'Step 1 of 6 · See it' })).toBeVisible();
    await expect(grammar.locator('p.whitespace-pre-line')).toBeVisible();
    await expect(grammar.getByRole('radio')).toHaveCount(2);
    await expect(tab(grammar, 1, 3)).toHaveAttribute('aria-selected', 'true');
    await goToStep(grammar, 3);
    await position(grammar, 'Practise', 1, 17);
    await expect(item(grammar, 'Previous')).toHaveCount(0);
    // Task 49: the first choice (W1-C1) is item 4, after the Verb forms boxes.
    await tab(grammar, 4, 17).click();
    const choice = grammar.getByRole('radio', { name: 'moved', exact: true });
    expect((await choice.locator('..').boundingBox()).height).toBeGreaterThanOrEqual(44);
    await fits(page);

    await tab(grammar, 8, 17).click();
    await position(grammar, 'Practise', 8, 17);
    await page.reload();
    await position(grammar, 'Practise', 8, 17);
    await item(grammar, 'Next').click();
    await position(grammar, 'Practise', 9, 17);
    await item(grammar, 'Previous').click();
    await position(grammar, 'Practise', 8, 17);

    await goToStep(grammar, 4);
    await position(grammar, 'Fix it', 1, 6);
    await tab(grammar, 5, 6).click();
    await page.reload();
    await position(grammar, 'Fix it', 5, 6);
    await expect(grammar.getByRole('textbox')).toHaveCount(1);
    await fits(page);
    await goBackOneStep(grammar);
    await position(grammar, 'Practise', 8, 17);
    await goToStep(grammar, 4);
    await position(grammar, 'Fix it', 5, 6);
    await goToStep(grammar, 5);
    await expect(grammar.getByRole('heading', { name: 'Step 5 of 6 · Use it' })).toBeVisible();
    await expect(grammar.getByRole('textbox')).toHaveCount(1);
    await expect(tab(grammar, 1, 2)).toHaveAttribute('aria-selected', 'true');
    await page.reload();
    await expect(grammar.getByRole('heading', { name: 'Step 5 of 6 · Use it' })).toBeVisible();
    await goBackOneStep(grammar);
    await position(grammar, 'Fix it', 5, 6);
    await goBackOneStep(grammar);
    await position(grammar, 'Practise', 8, 17);

    // Separate weeks never overwrite one another's position.
    await page.goto('/week/2/grammar');
    await expect(grammar.getByRole('heading', { name: 'Step 1 of 6 · See it' })).toBeVisible();
    await goToStep(grammar, 3);
    await tab(grammar, 3, 17).click();
    await page.goto('/week/1/grammar');
    await position(grammar, 'Practise', 8, 17);
    expect(hydrationErrors).toEqual([]);
  });

  test(`${width}px: checked marks, reasons, selected items and Finish survive reload`, async ({ page }) => {
    test.skip(!canUseReadingGateFixture, 'Needs a service-key test learner and server storage');
    test.setTimeout(240_000);
    await page.setViewportSize({ width, height: width === 375 ? 667 : 800 });
    await page.emulateMedia({ reducedMotion: 'reduce' });

    // A signed-out position cannot become a different learner's position.
    await page.goto('/week/1/grammar');
    let grammar = page.getByTestId('grammar-practice');
    await goToStep(grammar, 3);
    await tab(grammar, 6, 17).click();
    const { admin, user } = await createReadingLearner(page, `grammar-position-${width}`);
    try {
      await page.goto('/week/1/grammar');
      grammar = page.getByTestId('grammar-practice');
      await expect(grammar.getByRole('heading', { name: 'Step 1 of 6 · See it' })).toBeVisible();
      // No local position yet: the server's saved answers open Practise. Its
      // initially selected question must stay selected after it is checked.
      // The three Verb forms items (Task 49) come first in Practise; mark them
      // too, so the first unanswered item is the W1-C1 choice (item 4).
      for (const [id, answer] of [
        ['W1-M1', 'No'], ['W1-M2', 'waiting'], ['W1-M3', 'Yes'],
        ['W1-VF1', 'left'], ['W1-VF2', 'met'], ['W1-VF3', 'has gone'],
      ]) {
        const response = await page.request.post('/api/week/grammar/mark', { data: { week: 1, id, answer } });
        expect(response.ok(), `marking ${id}: HTTP ${response.status()}`).toBe(true);
      }
      await page.reload();
      await position(grammar, 'Practise', 4, 17);

      await grammar.getByRole('radio', { name: 'moved', exact: true }).check();
      await submit(page, grammar.getByRole('button', { name: 'Check', exact: true }), '/api/week/grammar/mark');
      await expect(grammar.getByRole('status').filter({ hasText: 'Correct' })).toContainText('You used the past simple: moved');
      await expect(grammar.getByRole('status').filter({ hasText: 'Saved ✓' })).toBeVisible();
      await page.reload();
      await position(grammar, 'Practise', 4, 17);
      await expect(grammar.getByRole('radio', { name: 'moved', exact: true })).toBeChecked();
      await item(grammar, 'Next').click();
      await grammar.getByRole('radio', { name: 'made', exact: true }).check();
      await submit(page, grammar.getByRole('button', { name: 'Check', exact: true }), '/api/week/grammar/mark');
      await expect(grammar.getByRole('status').filter({ hasText: 'Not quite.' })).toContainText('"Since then" means up to now.');
      await expect(grammar.getByRole('status').filter({ hasText: 'Saved ✓' })).toBeVisible();

      // This remains item 5 even though the first unanswered item is now 6.
      await page.reload();
      await position(grammar, 'Practise', 5, 17);
      await expect(grammar.getByRole('radio', { name: 'made', exact: true })).toBeChecked();
      await expect(grammar.getByRole('status').filter({ hasText: 'Not quite.' })).toContainText('"Since then" means up to now.');
      // Choice items are final on the first check: after the wrong mark, the
      // other option can no longer be picked and there is nothing to submit.
      await expect(grammar.getByRole('radio', { name: 'have made', exact: true })).toBeDisabled();
      await expect(grammar.getByRole('radio', { name: 'made', exact: true })).toBeDisabled();
      await expect(grammar.getByRole('button', { name: 'Check', exact: true })).toBeDisabled();

      await goToStep(grammar, 4);
      await position(grammar, 'Fix it', 1, 6);
      await grammar.getByRole('textbox', { name: 'Your answer' }).fill('I moved to Leeds in 2023.');
      await submit(page, grammar.getByRole('button', { name: 'Check', exact: true }), '/api/week/grammar/mark');
      await expect(grammar.getByRole('status').filter({ hasText: 'Correct' })).toContainText('You used the past simple: moved');
      await expect(grammar.getByRole('status').filter({ hasText: 'Saved ✓' })).toBeVisible();
      await page.reload();
      await position(grammar, 'Fix it', 1, 6);
      await expect(grammar.getByRole('textbox', { name: 'Your answer' })).toHaveValue('I moved to Leeds in 2023.');
      await expect(grammar.getByRole('status').filter({ hasText: 'Correct' })).toContainText('You used the past simple: moved');

      await tab(grammar, 4, 6).click();
      await page.reload();
      await position(grammar, 'Fix it', 4, 6);
      await tab(grammar, 1, 6).click();
      await goToStep(grammar, 6);
      await openLastItem(grammar);
      await submit(page, grammar.getByRole('button', { name: 'Finish grammar' }), '/api/week/practice/finish');
      const summary = grammar.getByRole('status').filter({ hasText: 'You answered' });
      // The wrong 'made' mark is final, so 8 of 9 answered questions are right
      // and the one mistake goes to Review.
      const afterWrongChoice = "You answered 9 of 25. 8 were right. Great work! You know this grammar well. You can come back and finish the other questions. Your 1 mistake is now in Review. You'll see it again in a few days.";
      await expect(summary).toHaveText(afterWrongChoice);
      await page.reload();
      await expect(grammar.getByRole('heading', { name: 'Step 6 of 6 · Remember' })).toBeVisible();
      await expect(summary).toHaveText(afterWrongChoice);
      await goBackOneStep(grammar);
      await goBackOneStep(grammar);
      await position(grammar, 'Fix it', 1, 6);
      await expect(grammar.getByRole('textbox', { name: 'Your answer' })).toHaveValue('I moved to Leeds in 2023.');
      await fits(page);
    } finally {
      await removeReadingLearner(admin, user);
    }
  });
}

test('invalid stored positions fall back safely, and blocked storage still allows navigation', async ({ page }) => {
  const key = grammarPositionKey(1, null);
  await page.goto('/week/1/grammar');
  const grammar = page.getByTestId('grammar-practice');
  await page.evaluate((storageKey) => localStorage.setItem(storageKey, '{not json'), key);
  await page.reload();
  await expect(grammar.getByRole('heading', { name: 'Step 1 of 6 · See it' })).toBeVisible();
  await page.evaluate((storageKey) => localStorage.setItem(storageKey, JSON.stringify({
    step: 'Fix it', items: { 'Fix it': 'removed-item' },
  })), key);
  await page.reload();
  await position(grammar, 'Fix it', 1, 6);
  await item(grammar, 'Next').click();
  await position(grammar, 'Fix it', 2, 6);

  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { configurable: true, get() { throw new DOMException('Blocked', 'SecurityError'); } });
  });
  await page.reload();
  await expect(grammar.getByRole('heading', { name: 'Step 1 of 6 · See it' })).toBeVisible();
  await goToStep(grammar, 3);
  await item(grammar, 'Next').click();
  await position(grammar, 'Practise', 2, 17);
});

test('an adaptive hidden rewrite stays remembered while its branch is closed', async ({ page }) => {
  test.skip(!canUseReadingGateFixture, 'Needs a service-key test learner and server storage');
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 375, height: 667 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { admin, user } = await createReadingLearner(page, 'grammar-position-adaptive');
  try {
    await page.goto('/week/1/grammar');
    const grammar = page.getByTestId('grammar-practice');
    await expect(grammar.getByRole('heading', { name: 'Step 1 of 6 · See it' })).toBeVisible();
    await goToStep(grammar, 3);
    await position(grammar, 'Practise', 1, 17);
    await goToStep(grammar, 4);
    await position(grammar, 'Fix it', 1, 6);
    await tab(grammar, 5, 6).click(); // W1-R2, an optional rewrite.
    await position(grammar, 'Fix it', 5, 6);
    await goBackOneStep(grammar);
    await position(grammar, 'Practise', 1, 17);
    // Sixteen right and one wrong is ≥90% of the core items, so the rewrites
    // stay hidden. A checked choice is final, so the branch cannot reopen
    // by re-marking; the remembered rewrite is kept for a future reopen.
    const answers = [
      ['W1-VF1', 'left'], ['W1-VF2', 'met'], ['W1-VF3', 'has gone'],
      ['W1-C1', 'have moved'], ['W1-C2', 'have made'], ['W1-C7', 'had ... left'],
      ['W1-C4', 'was cooking'], ['W1-C5', 'Have ... lived'], ['W1-C6', 'left'],
      ['W1-G1', 'were driving'], ['W1-G2', 'had gone'], ['W1-G3', 'have known'],
      ['W1-G4', 'spent'], ['W1-G5', "hadn't slept"],
      ['W1-L1', 'used to live'], ['W1-L4', 'would take'], ['W1-L5', "'ve been going"],
    ];
    for (const [id, answer] of answers) {
      const response = await page.request.post('/api/week/grammar/mark', { data: { week: 1, id, answer } });
      expect(response.ok(), `marking ${id}: HTTP ${response.status()}`).toBe(true);
      expect((await response.json()).correct, id).toBe(id !== 'W1-C1');
    }
    await page.reload();
    // Everything counted is answered, so a reload resumes at the last step;
    // navigate back to Fix it. The remembered rewrite is not shown; the pager
    // falls back to the first visible page and the remember store keeps the
    // hidden item for later.
    await goToStep(grammar, 4);
    await position(grammar, 'Fix it', 1, 3);
    await expect(grammar.getByRole('textbox')).toHaveCount(1);
    const key = grammarPositionKey(1, user.id);
    const stored = await page.evaluate((storageKey) => localStorage.getItem(storageKey), key);
    expect(stored).toContain('W1-R2');
  } finally {
    await removeReadingLearner(admin, user);
  }
});

test('successful data deletion clears only this learner’s browser positions', async ({ page }) => {
  test.skip(!canUseReadingGateFixture, 'Needs a signed-in learner');
  test.setTimeout(180_000);
  const { admin, user } = await createReadingLearner(page, 'grammar-position-delete');
  try {
    await page.goto('/week/1/grammar');
    const grammar = page.getByTestId('grammar-practice');
    await goToStep(grammar, 3);
    await tab(grammar, 3, 17).click();
    const own = grammarPositionKey(1, user.id);
    const other = grammarPositionKey(1, 'different-learner');
    await page.evaluate(({ otherKey }) => localStorage.setItem(otherKey, 'keep'), { otherKey: other });
    await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), own)).not.toBeNull();

    // Intercept the delete route: this checks the browser cleanup without
    // deleting any real data other than the disposable test account in finally.
    await page.route('**/api/account/delete-data', (route) => {
      const body = route.request().postDataJSON();
      return route.fulfill({ status: 200, json: body.phase === 'begin'
        ? { pending: true, receipt: 'fixture-receipt' }
        : { deleted: true, removedAudioFiles: 0 } });
    });
    await page.goto('/privacy');
    await page.getByRole('button', { name: 'Delete my learning data & recordings' }).click();
    await page.getByLabel('Type DELETE to confirm').fill('DELETE');
    await page.getByRole('button', { name: 'Delete my data', exact: true }).click();
    await expect(page.getByText('Your data has been deleted.')).toBeVisible();
    expect(await page.evaluate((key) => localStorage.getItem(key), own)).toBeNull();
    expect(await page.evaluate((key) => localStorage.getItem(key), other)).toBe('keep');
  } finally {
    await removeReadingLearner(admin, user);
  }
});

test('blocked browser storage stops deletion before files are removed and can recover', async ({ page }) => {
  test.skip(!canUseReadingGateFixture, 'Needs a signed-in learner');
  test.setTimeout(180_000);
  const { admin, user } = await createReadingLearner(page, 'data-deletion-storage-blocked');
  const phases = [];
  try {
    await page.route('**/api/account/delete-data', (route) => {
      const body = route.request().postDataJSON();
      phases.push(body.phase);
      return route.fulfill({ status: 200, json: body.phase === 'begin'
        ? { pending: true, receipt: 'same-pending-fixture' }
        : { deleted: true } });
    });
    await page.goto('/privacy');
    await page.evaluate(() => {
      const original = Storage.prototype.setItem;
      window.__restoreFixtureStorage = () => { Storage.prototype.setItem = original; };
      Storage.prototype.setItem = function (key, value) {
        if (String(key).startsWith('learning-data-deletion:')) throw new Error('Synthetic blocked storage');
        return original.call(this, key, value);
      };
    });
    await page.getByRole('button', { name: 'Delete my learning data & recordings' }).click();
    await page.getByLabel('Type DELETE to confirm').fill('DELETE');
    await page.getByRole('button', { name: 'Delete my data', exact: true }).click();
    await expect(page.getByText('Deletion could not finish. Some files may already be gone. Please try again.')).toBeVisible();
    expect(phases).toEqual(['begin']);
    await page.evaluate(() => window.__restoreFixtureStorage());
    await page.getByRole('button', { name: 'Delete my data', exact: true }).click();
    await expect(page.getByText('Your data has been deleted.')).toBeVisible();
    expect(phases).toEqual(['begin', 'begin', 'finish']);
  } finally {
    await removeReadingLearner(admin, user);
  }
});

test('deletion retry keeps its receipt across reload and never starts a second job', async ({ page }) => {
  test.skip(!canUseReadingGateFixture, 'Needs a signed-in learner');
  test.setTimeout(180_000);
  const { admin, user } = await createReadingLearner(page, 'data-deletion-retry');
  const phases = [];
  try {
    await page.route('**/api/account/delete-data', (route) => {
      const body = route.request().postDataJSON();
      phases.push(body);
      if (body.phase === 'begin') return route.fulfill({ status: 200, json: { pending: true, receipt: 'signed-fixture-receipt' } });
      if (phases.filter((part) => part.phase === 'finish').length === 1) {
        return route.fulfill({ status: 503, json: { error: 'Some files may already be removed. Your deletion is pending; please retry.' } });
      }
      return route.fulfill({ status: 200, json: { deleted: true, alreadyCompleted: true } });
    });
    const confirm = async () => {
      await page.getByRole('button', { name: 'Delete my learning data & recordings' }).click();
      await page.getByLabel('Type DELETE to confirm').fill('DELETE');
      await page.getByRole('button', { name: 'Delete my data', exact: true }).click();
    };
    await page.goto('/privacy');
    await confirm();
    await expect(page.getByText('Some files may already be removed. Your deletion is pending; please retry.')).toBeVisible();
    const key = `learning-data-deletion:${user.id}`;
    expect(await page.evaluate((item) => localStorage.getItem(item), key)).toBe('signed-fixture-receipt');
    await page.reload();
    await confirm();
    await expect(page.getByText('Your earlier deletion is complete. Data created afterwards was not deleted; start a new request if you want to erase it.')).toBeVisible();
    expect(phases.filter((part) => part.phase === 'begin')).toHaveLength(1);
    expect(phases.filter((part) => part.phase === 'finish').map((part) => part.receipt)).toEqual(['signed-fixture-receipt', 'signed-fixture-receipt']);
    expect(await page.evaluate((item) => localStorage.getItem(item), key)).toBeNull();
  } finally {
    await removeReadingLearner(admin, user);
  }
});

test('a stale deletion receipt requires a new explicit confirmation', async ({ page }) => {
  test.skip(!canUseReadingGateFixture, 'Needs a signed-in learner');
  test.setTimeout(180_000);
  const { admin, user } = await createReadingLearner(page, 'data-deletion-stale');
  const phases = [];
  try {
    await page.route('**/api/account/delete-data', (route) => {
      const body = route.request().postDataJSON();
      phases.push(body.phase);
      if (body.receipt === 'old-fixture-receipt') {
        return route.fulfill({ status: 409, json: { code: 'stale_receipt', error: 'Saved request no longer matches.' } });
      }
      return route.fulfill({ status: 200, json: body.phase === 'begin'
        ? { pending: true, receipt: 'new-fixture-receipt' }
        : { deleted: true } });
    });
    await page.goto('/privacy');
    const key = `learning-data-deletion:${user.id}`;
    await page.evaluate((item) => localStorage.setItem(item, 'old-fixture-receipt'), key);
    await page.getByRole('button', { name: 'Delete my learning data & recordings' }).click();
    await page.getByLabel('Type DELETE to confirm').fill('DELETE');
    await page.getByRole('button', { name: 'Delete my data', exact: true }).click();
    await expect(page.getByText("We can't check your earlier request. It may already be finished, so look at your work first. If you confirm again, we'll delete everything you have now.")).toBeVisible();
    expect(phases).toEqual(['finish']);
    expect(await page.evaluate((item) => localStorage.getItem(item), key)).toBeNull();
    // One more tap must not delete anything: the learner types DELETE again.
    await expect(page.getByRole('button', { name: 'Delete my data', exact: true })).toBeDisabled();
    await page.getByLabel('Type DELETE to confirm').fill('DELETE');
    await page.getByRole('button', { name: 'Delete my data', exact: true }).click();
    await expect(page.getByText('Your data has been deleted.')).toBeVisible();
    expect(phases).toEqual(['finish', 'begin', 'finish']);
  } finally {
    await removeReadingLearner(admin, user);
  }
});
