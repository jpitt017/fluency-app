import { advanceStep, goToStep, openWeekTask } from './helpers/week-tasks.mjs';
import { expect, test } from './helpers/isolated-test.mjs';
import { canUseReadingGateFixture, createReadingLearner, removeReadingLearner } from './helpers/reading-gate.mjs';

/**
 * The first check of a choice item is final — and it is what the server saves
 * and scores, not only what the UI locks. The typed exercises keep their two
 * quiet tries. These tests exercise the real routes with disposable learners.
 */

const phone = { width: 375, height: 667 };
const tab = (region, position, total) => region.getByRole('tab', { name: `Go to item ${position} of ${total}`, exact: true });

test('a checked choice is final on the server: a crafted re-check cannot replace it', async ({ page }) => {
  test.skip(!canUseReadingGateFixture, 'Needs a service-key test learner');
  test.setTimeout(180_000);
  const { admin, user } = await createReadingLearner(page, 'choice-finality-server');
  try {
    // A first wrong check, then a replayed second request with the right answer.
    const wrong = await page.request.post('/api/week/grammar/mark', { data: { week: 1, id: 'W1-C1', answer: 'have moved' } });
    expect((await wrong.json()).correct).toBe(false);
    expect(wrong.ok()).toBe(true);
    const again = await page.request.post('/api/week/grammar/mark', { data: { week: 1, id: 'W1-C1', answer: 'moved' } });
    expect(again.ok()).toBe(true);
    const replayed = await again.json();
    expect(replayed.correct, `re-check of a locked choice answered: ${JSON.stringify(replayed)}`).toBe(false);
    // The saved mark is the first one, so scoring never moves the answer.
    const finish = await page.request.post('/api/week/practice/finish', { data: { week: 1, skill: 'grammar' } });
    const grammarFinish = await finish.json();
    expect(grammarFinish.summary?.answered, JSON.stringify(grammarFinish)).toBe(1);
    expect(grammarFinish.summary?.correct).toBe(0);

    // Same rule for the vocabulary bank.
    const vocabWrong = await page.request.post('/api/week/vocabulary/mark', { data: { week: 1, id: 'V1-C1', answer: 'do', usedWordList: false } });
    expect((await vocabWrong.json()).correct).toBe(false);
    const vocabAgain = await page.request.post('/api/week/vocabulary/mark', { data: { week: 1, id: 'V1-C1', answer: 'make', usedWordList: false } });
    const vocabReplayed = await vocabAgain.json();
    expect(vocabReplayed.correct, `re-check of a locked choice answered: ${JSON.stringify(vocabReplayed)}`).toBe(false);
    const vocabFinish = await page.request.post('/api/week/practice/finish', { data: { week: 1, skill: 'vocabulary' } });
    const vocabSummary = await vocabFinish.json();
    expect(vocabSummary.summary?.answered).toBe(1);
    expect(vocabSummary.summary?.correct).toBe(0);
  } finally {
    await removeReadingLearner(admin, user);
  }
});

test('after a reload a checked choice shows its saved verdict and stays locked', async ({ page }) => {
  test.skip(!canUseReadingGateFixture, 'Needs a service-key test learner');
  test.setTimeout(180_000);
  await page.setViewportSize(phone);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { admin, user } = await createReadingLearner(page, 'choice-finality-reload');
  try {
    await page.goto('/week/1');
    const grammar = page.getByTestId('grammar-practice');
    await advanceStep(grammar);
    await tab(grammar, 5, 17).click(); // W1-C2, after the three Verb forms items
    await grammar.getByRole('radio', { name: 'made', exact: true }).check();
    const [response] = await Promise.all([
      page.waitForResponse((res) => new URL(res.url()).pathname === '/api/week/grammar/mark'
        && res.request().method() === 'POST', { timeout: 30_000 }),
      grammar.getByRole('button', { name: 'Check', exact: true }).click(),
    ]);
    expect(response.ok()).toBe(true);
    await expect(grammar.getByRole('status').filter({ hasText: 'Not quite.' })).toBeVisible();

    await page.reload();
    await expect(grammar.getByRole('heading', { name: 'Item 5 of 17' })).toBeVisible();
    await expect(grammar.getByRole('radio', { name: 'made', exact: true })).toBeChecked();
    await expect(grammar.getByRole('radio', { name: 'have made', exact: true })).toBeDisabled();
    await expect(grammar.getByRole('radio', { name: 'made', exact: true })).toBeDisabled();
    await expect(grammar.getByRole('button', { name: 'Check', exact: true })).toBeDisabled();
    await expect(grammar.getByRole('status').filter({ hasText: 'Not quite.' })).toBeVisible();

    // Vocabulary choices follow the same rule.
    await page.goto('/week/1#vocabulary-practice');
    const vocabulary = page.getByRole('region', { name: 'Vocabulary practice', exact: true });
    for (let step = 0; step < 3; step += 1) await advanceStep(vocabulary);
    await vocabulary.getByRole('radio', { name: 'do', exact: true }).check();
    const [vocabResponse] = await Promise.all([
      page.waitForResponse((res) => new URL(res.url()).pathname === '/api/week/vocabulary/mark'
        && res.request().method() === 'POST', { timeout: 30_000 }),
      vocabulary.getByRole('button', { name: 'Check', exact: true }).click(),
    ]);
    expect(vocabResponse.ok()).toBe(true);
    await expect(vocabulary.getByRole('status').filter({ hasText: 'Not quite.' })).toBeVisible();

    await page.reload();
    // A reload resumes at the first step with a question still to answer, so
    // reopen the task and navigate back to the checked choice to see it locked.
    await openWeekTask(page, 'vocabulary-practice');
    const reloadedVocabulary = page.getByRole('region', { name: 'Vocabulary practice', exact: true });
    // Wait for the server-saved restore to settle before navigating, the same
    // way the reload spec does; otherwise the click is overwritten by it.
    await expect(reloadedVocabulary.locator('[data-practice-step-heading]')).toHaveText(/Match/);
    await goToStep(reloadedVocabulary, 4);
    await expect(reloadedVocabulary.locator('[data-practice-step-heading]')).toHaveText(/Choose the verb/);
    // The pager opens on the first unanswered question, so V1-C2 shows first;
    // the checked V1-C1 is item 1 of 3.
    await expect(reloadedVocabulary.getByRole('heading', { name: 'Item 2 of 3' })).toBeVisible();
    await reloadedVocabulary.getByRole('tab', { name: 'Go to item 1 of 3' }).click();
    await expect(reloadedVocabulary.getByRole('heading', { name: 'Item 1 of 3' })).toBeVisible();
    await expect(reloadedVocabulary.getByRole('radio', { name: 'do', exact: true })).toBeChecked();
    await expect(reloadedVocabulary.getByRole('radio', { name: 'do', exact: true })).toBeDisabled();
    await expect(reloadedVocabulary.getByRole('button', { name: 'Check', exact: true })).toBeDisabled();
    await expect(reloadedVocabulary.getByRole('status').filter({ hasText: 'Not quite.' })).toBeVisible();
  } finally {
    await removeReadingLearner(admin, user);
  }
});

test('typed items still get two tries: grammar gap fill and vocabulary recall', async ({ page }) => {
  test.skip(!canUseReadingGateFixture, 'Needs a service-key test learner');
  test.setTimeout(180_000);
  await page.setViewportSize(phone);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { admin, user } = await createReadingLearner(page, 'choice-finality-typed');
  try {
    // Grammar gap fill: a wrong first try waits, a right second try is final.
    await page.goto('/week/1');
    const grammar = page.getByTestId('grammar-practice');
    await advanceStep(grammar);
    await tab(grammar, 11, 17).click(); // W1-G2
    await grammar.getByRole('textbox', { name: 'Your answer' }).fill('went');
    const [first] = await Promise.all([
      page.waitForResponse((res) => new URL(res.url()).pathname === '/api/week/grammar/mark'
        && res.request().method() === 'POST', { timeout: 30_000 }),
      grammar.getByRole('button', { name: 'Check', exact: true }).click(),
    ]);
    const firstBody = await first.json();
    expect(firstBody.retry, `first try should stay open: ${JSON.stringify(firstBody)}`).toBe(true);
    await expect(grammar.getByRole('status').filter({ hasText: 'Not quite. Try again.' })).toBeVisible();
    await expect(grammar.getByRole('textbox', { name: 'Your answer' })).toBeEnabled();
    await grammar.getByRole('textbox', { name: 'Your answer' }).fill('had gone');
    const [second] = await Promise.all([
      page.waitForResponse((res) => new URL(res.url()).pathname === '/api/week/grammar/mark'
        && res.request().method() === 'POST', { timeout: 30_000 }),
      grammar.getByRole('button', { name: 'Check', exact: true }).click(),
    ]);
    const secondBody = await second.json();
    expect(secondBody.correct, `second try should be accepted: ${JSON.stringify(secondBody)}`).toBe(true);
    await expect(grammar.getByRole('status').filter({ hasText: 'Correct' })).toBeVisible();

    // Vocabulary typed recall: same two-try shape.
    await page.goto('/week/1#vocabulary-practice');
    const vocabulary = page.getByRole('region', { name: 'Vocabulary practice', exact: true });
    await goToStep(vocabulary, 6);
    await tab(vocabulary, 2, 3).click(); // V1-R2: regret
    await vocabulary.getByRole('textbox').fill('library');
    const [vocabFirst] = await Promise.all([
      page.waitForResponse((res) => new URL(res.url()).pathname === '/api/week/vocabulary/mark'
        && res.request().method() === 'POST', { timeout: 30_000 }),
      vocabulary.getByRole('button', { name: 'Check', exact: true }).click(),
    ]);
    const vocabFirstBody = await vocabFirst.json();
    expect(vocabFirstBody.retry, `first typed try should stay open: ${JSON.stringify(vocabFirstBody)}`).toBe(true);
    await expect(vocabulary.getByRole('status').filter({ hasText: 'Not quite. Try again.' })).toBeVisible();
    await expect(vocabulary.getByRole('textbox')).toBeEnabled();
    await vocabulary.getByRole('textbox').fill('regret');
    const [vocabSecond] = await Promise.all([
      page.waitForResponse((res) => new URL(res.url()).pathname === '/api/week/vocabulary/mark'
        && res.request().method() === 'POST', { timeout: 30_000 }),
      vocabulary.getByRole('button', { name: 'Check', exact: true }).click(),
    ]);
    const vocabSecondBody = await vocabSecond.json();
    expect(vocabSecondBody.correct, `second typed try should be accepted: ${JSON.stringify(vocabSecondBody)}`).toBe(true);
    await expect(vocabulary.getByRole('status').filter({ hasText: 'Correct with help' })).toBeVisible();
  } finally {
    await removeReadingLearner(admin, user);
  }
});
