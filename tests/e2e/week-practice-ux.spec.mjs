import { expect, test } from './helpers/isolated-test.mjs';
import { advanceStep, goToStep, openWeekTask, nextStepButton, openLastItem, itemButton } from './helpers/week-tasks.mjs';
import { canUseReadingGateFixture, createReadingLearner, removeReadingLearner } from './helpers/reading-gate.mjs';

const tab = (region, n, total) => region.getByRole('tab', { name: new RegExp(`^${n}(?:\\s|$)`), exact: false }).or(
  region.getByRole('tab', { name: `${n} of ${total}` }),
);

async function expectNoOverflow(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
}

async function expectMinHeight(locator, minHeight = 44) {
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  expect(box.height).toBeGreaterThanOrEqual(minHeight);
}

async function expectClearOfStickyHeader(page, targetLocator) {
  await expect.poll(async () => {
    const [headerBox, targetBox] = await Promise.all([
      page.locator('header').first().boundingBox(),
      targetLocator.boundingBox(),
    ]);
    return Boolean(headerBox && targetBox && targetBox.y >= headerBox.y + headerBox.height - 2);
  }).toBe(true);
}

test('phone: step menu, missed-question note, touch targets, and sticky-header-clear scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  try {
    await page.goto('/week/1/grammar', { waitUntil: 'domcontentloaded' });
  } catch (error) {
    if (!String(error?.message ?? error).includes('ERR_ABORTED')) throw error;
  }

  const grammar = page.getByTestId('grammar-practice');
  const stepNav = grammar.getByRole('navigation', { name: 'Grammar steps' });
  // On a phone the step list opens from "All steps".
  await expect(stepNav).toBeHidden();
  const allSteps = grammar.getByRole('button', { name: 'All steps', exact: true });
  await expectMinHeight(allSteps);
  await allSteps.click();
  await expect(stepNav).toBeVisible();
  await expectMinHeight(stepNav.getByRole('button', { name: /1\. See it/ }));
  await expectMinHeight(itemButton(grammar, 'Next'));

  // See it -> Practise from the step list.
  await goToStep(grammar, 3);
  await expect(grammar.getByRole('heading', { name: 'Step 3 of 6 · Practise' })).toBeVisible();

  // Paged step hides "Next step" until the last item is reached.
  await expect(nextStepButton(grammar)).toHaveCount(0);
  await tab(grammar, 17, 17).click();
  await expect(nextStepButton(grammar)).toBeVisible();

  // Clicking "Next step" with unanswered required questions opens MissedQuestionsNote.
  await nextStepButton(grammar).click();
  const missedNote = grammar.getByTestId('missed-questions-note');
  await expect(missedNote).toBeVisible();
  await expect(missedNote).toContainText('You missed 17 questions:');
  await expectMinHeight(missedNote.getByRole('button', { name: 'Go to question 1' }));
  await expectMinHeight(missedNote.getByRole('button', { name: 'Continue anyway' }));

  // "Go to question 1" jumps straight back to item 1.
  await missedNote.getByRole('button', { name: 'Go to question 1' }).click();
  await expect(grammar.getByRole('tab', { name: 'Go to item 1 of 17', selected: true })).toBeVisible();

  // "Continue anyway" advances to Fix it.
  await advanceStep(grammar);
  await expect(grammar.getByRole('heading', { name: 'Step 4 of 6 · Fix it' })).toBeVisible();

  // Switching week tasks scrolls the opened task below the sticky header.
  await openWeekTask(page, 'vocabulary-practice');
  await expectClearOfStickyHeader(page, page.locator('#vocabulary-practice'));
  const vocabulary = page.getByRole('region', { name: 'Vocabulary practice', exact: true });
  await expect(vocabulary.getByText(/does not affect week unlocking/i)).toHaveCount(0);
  await goToStep(vocabulary, 6);
  await expect(vocabulary.getByText('Complete the sentence. The first letters are given.', { exact: true })).toHaveCount(1);
  await expect(vocabulary.getByText('Type the word or phrase from its meaning.')).toHaveCount(0);
  await expect(vocabulary.getByText('I want to t___ u_ yoga this year.', { exact: true })).toBeVisible();
  await expect(vocabulary.getByText('(start a new hobby or activity)', { exact: true })).toBeVisible();
  await expectNoOverflow(page);
});

test('phone: Step 6 Word list toggle, Show a letter hint, partial finish missing list, Fix your mistakes, and dashboard gating', async ({ page }) => {
  test.skip(!canUseReadingGateFixture, 'Needs a signed-in test learner and server storage');
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 375, height: 667 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { admin, user } = await createReadingLearner(page, 'week-practice-ux');
  try {
    await page.goto('/week/1/vocabulary');
    const vocabulary = page.getByRole('region', { name: 'Vocabulary practice', exact: true });
    await goToStep(vocabulary, 6);
    await expect(vocabulary.getByRole('heading', { name: 'Step 6 of 7 · Type the word' })).toBeVisible();

    // Word list toggle opens and shows this week's words with >=44px button.
    const wordListBtn = vocabulary.getByRole('button', { name: 'Word list', exact: true });
    await expectMinHeight(wordListBtn);
    await wordListBtn.click();
    await expect(vocabulary.getByTestId('vocabulary-word-list')).toBeVisible();
    await expect(vocabulary.getByTestId('vocabulary-word-list')).toContainText('challenge');

    // Try 1 wrong answer offers "Show a letter" and reveals a progressive hint.
    await vocabulary.getByRole('textbox').fill('wrongguess');
    const firstMark = page.waitForResponse((res) => res.url().includes('/api/week/vocabulary/mark'));
    await vocabulary.getByRole('button', { name: 'Check', exact: true }).click();
    const firstRes = await firstMark;
    expect(firstRes.request().postDataJSON()).toMatchObject({ id: 'V1-R1', usedWordList: true });
    await expect(vocabulary.getByText('Not quite. Try again.')).toBeVisible();
    const hintBtn = vocabulary.getByRole('button', { name: 'Show a letter', exact: true });
    await expectMinHeight(hintBtn);
    await hintBtn.click();
    await expect(vocabulary.getByTestId('letter-hint')).toBeVisible();

    // Try 2 wrong settles V1-R1 as incorrect with help.
    await vocabulary.getByRole('textbox').fill('stillwrong');
    const secondMark = page.waitForResponse((res) => res.url().includes('/api/week/vocabulary/mark'));
    await vocabulary.getByRole('button', { name: 'Check', exact: true }).click();
    await secondMark;
    await expect(vocabulary.getByRole('status').filter({ hasText: 'Not quite.' })).toBeVisible();

    // Complete V1-R2 and V1-R3 correctly via API so Step 6 finishes cleanly, then Finish partially.
    for (const [id, answer] of [['V1-R2', 'regret'], ['V1-R3', 'making progress']]) {
      const res = await page.request.post('/api/week/vocabulary/mark', { data: { week: 1, id, answer } });
      expect(res.ok()).toBe(true);
    }
    await page.reload();
    const reloadedVocab = page.getByRole('region', { name: 'Vocabulary practice', exact: true });
    await goToStep(reloadedVocab, 7);
    await openLastItem(reloadedVocab);
    await reloadedVocab.getByRole('button', { name: 'Finish vocabulary' }).click();

    // Partial finish shows live score + MissingQuestionsList + Fix your mistakes button.
    await expect(reloadedVocab.getByRole('status').filter({ hasText: /You answered 3 of 16/ })).toBeVisible();
    const missingList = reloadedVocab.getByTestId('missing-questions-list');
    await expect(missingList).toBeVisible();
    await expect(missingList).toContainText('Answer the last 13 to finish vocabulary for this week.');

    // Clicking a missing question jumps directly to that step and question.
    await missingList.getByRole('button', { name: /Go to/ }).first().click();
    await expect(reloadedVocab.getByRole('heading', { name: 'Step 2 of 7 · Match' })).toBeVisible();

    // Answer all remaining counted vocabulary items via API, keeping V1-R1 wrong.
    const restAnswers = [
      ['V1-M1', 'unhappy because you are alone'],
      ['V1-M2', 'think about something in the past'],
      ['V1-M3', 'pleased about something you or someone else did'],
      ['V1-T1', 'made a big decision'],
      ['V1-T2', 'challenge'],
      ['V1-T3', 'get used to'],
      ['V1-T4', 'gradually'],
      ['V1-T5', 'keep in touch'],
      ['V1-C1', 'make'],
      ['V1-C2', 'making'],
      ['V1-C3', 'settle'],
      ['V1-F1', 'indecisive'],
      ['V1-F2', 'experienced'],
    ];
    for (const [id, answer] of restAnswers) {
      const res = await page.request.post('/api/week/vocabulary/mark', { data: { week: 1, id, answer } });
      expect(res.ok(), `marking ${id}`).toBe(true);
    }

    // Even with all 16 answered, /dashboard must NOT show ✓ while V1-R1 is unfixed.
    await page.goto('/dashboard');
    const vocabCardBefore = page.getByRole('link', { name: /^Vocabulary\b/ });
    // B (Task 37): progress shows "In progress" / "Done ✓" (not "X items answered").
    await expect(vocabCardBefore).toContainText('In progress');
    await expect(vocabCardBefore).not.toContainText('✓');

    // Return to Week 1 Finish step, open "Fix your mistakes", and answer V1-R1 correctly.
    await page.goto('/week/1/vocabulary');
    const vocabAfter = page.getByRole('region', { name: 'Vocabulary practice', exact: true });
    await goToStep(vocabAfter, 7);
    await openLastItem(vocabAfter);
    await vocabAfter.getByRole('button', { name: 'Finish vocabulary' }).click();
    await expect(vocabAfter.getByRole('status').filter({ hasText: /You answered 16 of 16/ })).toBeVisible();

    const fixBtn = vocabAfter.getByRole('button', { name: 'Fix your mistakes', exact: true });
    await expectMinHeight(fixBtn);
    await fixBtn.click();
    const fixPanel = vocabAfter.getByTestId('fix-mistakes-panel');
    await expect(fixPanel).toBeVisible();
    await expect(fixPanel).toContainText('Mistake 1 of 1');
    await fixPanel.getByRole('textbox', { name: 'Your answer' }).fill('take up');
    await fixPanel.getByRole('button', { name: 'Check', exact: true }).click();
    await expect(fixPanel.getByTestId('fix-mistake-feedback')).toContainText('Correct.');
    await fixPanel.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(vocabAfter.getByText('✓ All 1 mistake checked in Fix your mistakes.')).toBeVisible();
    await expectNoOverflow(page);

    // Now /dashboard shows ✓ for Vocabulary.
    await page.goto('/dashboard');
    await expect(page.getByRole('link', { name: /^Vocabulary\b/ })).toContainText('✓');
  } finally {
    await removeReadingLearner(admin, user);
  }
});
