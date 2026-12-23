import { advanceStep, goToStep, openWeekTask, goBackOneStep, openLastItem } from './helpers/week-tasks.mjs';
import { test, expect } from './helpers/isolated-test.mjs';
import { canUseReadingGateFixture, createReadingLearner, removeReadingLearner } from './helpers/reading-gate.mjs';


test('phone: counted grammar and gap checks finish after leaving their steps', async ({ page }) => {
  test.skip(!canUseReadingGateFixture, 'Needs a signed-in test learner');
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 375, height: 667 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { admin, user } = await createReadingLearner(page, 'item-pending');
  let releaseGrammar;
  let releaseGaps;
  const heldGrammar = new Promise((resolve) => { releaseGrammar = resolve; });
  const heldGaps = new Promise((resolve) => { releaseGaps = resolve; });
  try {
    await page.route('**/api/week/grammar/mark', async (route) => {
      await heldGrammar;
      await route.fulfill({ status: 200, json: { correct: true, reason: 'Practice feedback.' } });
    });
    await page.route('**/api/week/vocabulary/mark', async (route) => {
      if (route.request().postDataJSON().id.startsWith('V1-T')) await heldGaps;
      await route.fulfill({ status: 200, json: { correct: true, feedback: 'That is right.' } });
    });
    await page.goto('/week/1/grammar');
    const grammar = page.getByTestId('grammar-practice');
    await goToStep(grammar, 3);
    await grammar.getByRole('tab', { name: 'Go to item 4 of 17' }).click();
    await grammar.getByRole('radio', { name: 'moved', exact: true }).check();
    await grammar.getByRole('button', { name: 'Check', exact: true }).click();
    await expect(grammar.getByRole('button', { name: 'Checking…' })).toBeDisabled();
    await goToStep(grammar, 6);
    await openLastItem(grammar);
    const finishGrammar = grammar.getByRole('button', { name: 'Finish grammar' });
    await expect(finishGrammar).toBeDisabled();
    await expect(grammar.getByRole('status').filter({ hasText: 'Please wait to finish' })).toBeVisible();
    releaseGrammar();
    await expect(finishGrammar).toBeEnabled();
    await goToStep(grammar, 3);
    await expect(grammar.getByRole('radio', { name: 'moved', exact: true })).toBeChecked();
    await expect(grammar.getByRole('status').filter({ hasText: 'Correct' })).toBeVisible();

    await openWeekTask(page, 'vocabulary-practice');
    const vocabulary = page.getByRole('region', { name: 'Vocabulary practice', exact: true });
    for (let n = 0; n < 3; n += 1) await advanceStep(vocabulary);
    await vocabulary.getByRole('radio', { name: 'make', exact: true }).check();
    await vocabulary.getByRole('button', { name: 'Check', exact: true }).click();
    await expect(vocabulary.getByRole('status').filter({ hasText: 'Correct' })).toBeVisible();
    await goBackOneStep(vocabulary);
    for (let n = 1; n <= 5; n += 1) {
      await vocabulary.getByTestId(`gap-button-${n}`).click();
      await vocabulary.getByTestId('gap-word-box').locator('button[data-word]:not(:disabled)').first().click();
    }
    await vocabulary.getByTestId('gap-check').click();
    await expect(vocabulary.getByTestId('gap-check')).toHaveText('Checking…');
    await goToStep(vocabulary, 7);
    await openLastItem(vocabulary);
    const finishVocabulary = vocabulary.getByRole('button', { name: 'Finish vocabulary' });
    await expect(finishVocabulary).toBeDisabled();
    await expect(vocabulary.getByRole('status').filter({ hasText: 'Please wait to finish' })).toBeVisible();
    releaseGaps();
    await expect(finishVocabulary).toBeEnabled();
    await goToStep(vocabulary, 3);
    await expect(vocabulary.getByTestId('gap-summary')).toHaveText('You got 5 of 5 right.');
  } finally {
    releaseGrammar();
    releaseGaps();
    await removeReadingLearner(admin, user);
  }
});
