import { LEARNER_MESSAGES } from '../../lib/curriculum/learner-messages.mjs';
import { goToStep, openWeekTask, openLastItem } from './helpers/week-tasks.mjs';
import { expect, test } from './helpers/isolated-test.mjs';
import { canUseReadingGateFixture, createReadingLearner, removeReadingLearner } from './helpers/reading-gate.mjs';

/**
 * Exercise the real mark/finish routes and the saved snapshots. The test learners
 * are disposable, as in the other signed-in week tests; locally this can use a
 * fake Supabase. The exact boundary arithmetic is also covered by unit tests.
 *
 * Choice items are final on the first check, so each band uses its own learner
 * instead of re-marking the same item. The banner that reacts to a stale score
 * is covered in the grammar test by marking one more, previously unanswered
 * question after a Finish.
 */

/** Restoring the server-saved step and re-rendering the summary after a
 *  navigation has no network event to wait on; bounded by CI volatility. */
const RESTORE_TIMEOUT = 15_000;

async function mark(page, skill, id, answer, correct) {
  const response = await page.request.post(`/api/week/${skill}/mark`, {
    data: { week: 1, id, answer },
  });
  const result = await response.json().catch(() => null);
  const safeErrors = new Set([
    'Sign in to check your answer.', 'Please check your answer.',
    'This activity is not available.', 'This question is not available.',
    'Could not check your progress.', 'This week is not open yet.',
    LEARNER_MESSAGES.saveFailed,
    'Something went wrong. Please try again, or message your teacher.',
  ]);
  const detail = safeErrors.has(result?.error) ? result.error : 'other or non-JSON error (redacted)';
  expect(response.ok(), `marking ${skill} ${id}: HTTP ${response.status()} (${detail})`).toBe(true);
  expect(result?.correct, `marking ${skill} ${id}`).toBe(correct);
  return result;
}

async function finish(page, region, skill) {
  const button = region.getByRole('button', { name: `Finish ${skill}`, exact: true });
  // A saved place can already be the last step, and it is restored just after
  // the page opens, so ask for the last step until it is the open one.
  const lastStep = region.getByRole('heading', { name: /Step (\d) of \1 ·/ });
  await expect(async () => {
    if (!(await lastStep.isVisible())) await goToStep(region, skill === 'grammar' ? 6 : 7);
    await expect(lastStep).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: RESTORE_TIMEOUT });
  await openLastItem(region);
  // After the last step renders, the button enables itself; the default
  // 5s raced hydration of the restored step on loaded CI runners.
  await expect(button).toBeEnabled({ timeout: RESTORE_TIMEOUT });
  await button.focus();
  const [response] = await Promise.all([
    page.waitForResponse((res) => new URL(res.url()).pathname === '/api/week/practice/finish'
      && res.request().method() === 'POST', { timeout: 30_000 }),
    page.keyboard.press('Enter'),
  ]);
  expect(response.ok(), `finishing ${skill}: HTTP ${response.status()}`).toBe(true);
}

async function expectAdvice(region, skill, band, sentence) {
  const title = skill === 'grammar' ? 'Grammar practice finished' : 'Vocabulary practice finished';
  const revisitName = skill === 'grammar' ? 'Read the examples again' : 'Look at the words again';
  const reviewName = skill === 'grammar' ? 'Practise my mistakes' : 'Practise my words';
  const nextName = skill === 'grammar' ? 'Next: Vocabulary →' : 'Next: Reading →';
  const panel = region.getByRole('region', { name: title, exact: true });
  // finish() has already waited for the Finish POST; this covers only React
  // committing the summary it returned.
  await expect(panel.getByRole('status')).toHaveText(sentence, { timeout: RESTORE_TIMEOUT });
  await expect(panel.getByRole('button', { name: revisitName })).toHaveCount(band === 'low' ? 1 : 0);
  const review = panel.getByRole('link', { name: reviewName });
  await expect(review).toHaveCount(band === 'high' ? 0 : 1);
  if (band !== 'high') await expect(review).toHaveAttribute('href', '/review');
  await expect(panel.getByRole('link', { name: nextName })).toHaveCount(band === 'low' ? 0 : 1);
  return panel;
}

async function activateWithKeyboard(page, button) {
  await button.focus();
  await page.keyboard.press('Enter');
}

async function expectFocusedAndScrolled(page, target, id, behavior) {
  await expect(target).toBeFocused();
  await expect.poll(() => page.evaluate((targetId) => window.adviceScrolls.filter((call) => call.id === targetId).at(-1), id))
    .toEqual({ id, behavior, block: 'start' });
  // The target must remain visible below the sticky header. A browser may not
  // align it to the exact same y position when it is near the document end.
  // The explicit block:start call above still pins the requested scroll mode.
  await expect.poll(async () => {
    const [targetBox, headerBox, viewportHeight] = await Promise.all([
      target.boundingBox(),
      page.locator('header').first().boundingBox(),
      page.evaluate(() => window.innerHeight),
    ]);
    if (!targetBox || !headerBox) return false;
    const headerBottom = headerBox.y + headerBox.height;
    return targetBox.y >= headerBottom - 2 && targetBox.y < viewportHeight;
  }, { timeout: 10_000 }).toBe(true);
}

const grammarLow = "You answered 1 of 25. 0 were right. This grammar is new for you. That's OK! Read the examples again, then practise the questions you got wrong. You can come back and finish the other questions. Your 1 mistake is now in Review. You'll see it again in a few days.";
const grammarMiddle = "You answered 2 of 25. 1 was right. Good effort! You can come back and finish the other questions. Your 1 mistake is now in Review. You'll see it again in a few days.";
const grammarMiddleAgain = "You answered 3 of 25. 2 were right. Good effort! You can come back and finish the other questions. Your 1 mistake is now in Review. You'll see it again in a few days.";
const grammarHigh = "You answered 5 of 25. 4 were right. Great work! You know this grammar well. You can come back and finish the other questions. Your 1 mistake is now in Review. You'll see it again in a few days.";
const vocabularyLow = "You answered 1 of 16. 0 were right. These words are new for you. That's OK! Look at the words again, then practise them. You can come back and finish the other questions. Your 1 mistake is now in Review. You'll see it again in a few days.";
const vocabularyMiddle = "You answered 2 of 16. 1 was right. Good effort! You can come back and finish the other questions. Your 1 mistake is now in Review. You'll see it again in a few days.";
const vocabularyHigh = "You answered 5 of 16. 4 were right. Great work! You know these words well. You can come back and finish the other questions. Your 1 mistake is now in Review. You'll see it again in a few days.";

for (const { label, width, height, motion, behavior } of [
  { label: 'phone', width: 375, height: 667, motion: 'reduce', behavior: 'instant' },
  { label: 'desktop', width: 1280, height: 800, motion: 'no-preference', behavior: 'smooth' },
]) {
  test(`${label}: grammar score-specific Finish advice, actions, Review and reload`, async ({ page }) => {
    test.skip(!canUseReadingGateFixture, 'Needs a service-key test learner');
    test.setTimeout(240_000);
    page.setDefaultTimeout(20_000);
    page.setDefaultNavigationTimeout(45_000);
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: motion });
    await page.addInitScript(() => {
      window.adviceScrolls = [];
      const original = Element.prototype.scrollIntoView;
      Element.prototype.scrollIntoView = function (options) {
        if (['grammar-examples', 'vocabulary-words', 'vocabulary-practice', 'reading-practice'].includes(this.id)) {
          window.adviceScrolls.push({ id: this.id, behavior: options?.behavior, block: options?.block });
        }
        return original.call(this, options);
      };
    });

    // Below 50%: a checked wrong answer is a valid partial finish. Each band
    // gets a fresh learner because a checked choice can never change mark.
    const low = await createReadingLearner(page, `finish-advice-grammar-low-${label}`);
    try {
      await mark(page, 'grammar', 'W1-C1', 'have moved', false);
      await page.goto('/week/1/grammar');
      const grammar = page.getByTestId('grammar-practice');
      await finish(page, grammar, 'grammar');
      let panel = await expectAdvice(grammar, 'grammar', 'low', grammarLow);
      await activateWithKeyboard(page, panel.getByRole('button', { name: 'Read the examples again' }));
      await expect(grammar.getByRole('heading', { name: 'Step 1 of 6 · See it' })).toBeVisible({ timeout: RESTORE_TIMEOUT });
      const examples = grammar.locator('#grammar-examples');
      await expect(examples).toContainText('Three years ago, I moved to Bristol');
      await expectFocusedAndScrolled(page, examples, 'grammar-examples', behavior);
      // Repeating the action while already on step 1 must still focus the text.
      await activateWithKeyboard(page, panel.getByRole('button', { name: 'Read the examples again' }));
      await expectFocusedAndScrolled(page, examples, 'grammar-examples', behavior);
      await panel.getByRole('link', { name: 'Practise my mistakes' }).focus();
      await Promise.all([page.waitForURL('**/review'), page.keyboard.press('Enter')]);
      await expect(page.getByRole('heading', { name: 'Practise your mistakes' })).toBeVisible();
      await expect(page.getByText(/I ___ to Bristol three years ago\./)).toBeVisible();
      await page.goto('/week/1/grammar');
      await expect(grammar.getByRole('heading', { name: 'Step 1 of 6 · See it' })).toBeVisible({ timeout: RESTORE_TIMEOUT });
      await expectAdvice(grammar, 'grammar', 'low', grammarLow);
    } finally {
      await removeReadingLearner(low.admin, low.user);
    }

    // 1 of 2 is exactly 50%: Review and Next, but no revisit button.
    const middle = await createReadingLearner(page, `finish-advice-grammar-mid-${label}`);
    try {
      await mark(page, 'grammar', 'W1-C1', 'moved', true);
      await mark(page, 'grammar', 'W1-C2', 'made', false);
      await page.goto('/week/1/grammar');
      const grammar = page.getByTestId('grammar-practice');
      await finish(page, grammar, 'grammar');
      let panel = await expectAdvice(grammar, 'grammar', 'middle', grammarMiddle);
      await page.reload();
      panel = await expectAdvice(grammar, 'grammar', 'middle', grammarMiddle);
      // Check one more, previously unanswered question: the saved score becomes
      // stale and the finish loop must offer Finish again to update it.
      await mark(page, 'grammar', 'W1-M1', 'No', true);
      await page.reload();
      await expect(grammar.getByText('Your latest answers may not match this score. Press Finish again to update it.')).toBeVisible({ timeout: RESTORE_TIMEOUT });
      await expect(grammar.getByText('New mistakes may not be in Review yet.')).toBeVisible({ timeout: RESTORE_TIMEOUT });
      await finish(page, grammar, 'grammar');
      panel = await expectAdvice(grammar, 'grammar', 'middle', grammarMiddleAgain);
      await page.reload();
      panel = await expectAdvice(grammar, 'grammar', 'middle', grammarMiddleAgain);
      await activateWithKeyboard(page, panel.getByRole('link', { name: 'Next: Vocabulary →' }));
      const vocabulary = page.getByRole('region', { name: 'Vocabulary practice', exact: true });
      await expect(page.locator('#vocabulary-practice h1')).toBeFocused({ timeout: RESTORE_TIMEOUT });
      await expect(vocabulary.getByRole('heading', { name: 'Step 1 of 7 · Words' })).toBeVisible();
    } finally {
      await removeReadingLearner(middle.admin, middle.user);
    }

    // 4 of 5 is exactly 80%: only Next remains, including after reload.
    const high = await createReadingLearner(page, `finish-advice-grammar-high-${label}`);
    try {
      await mark(page, 'grammar', 'W1-M1', 'No', true);
      await mark(page, 'grammar', 'W1-M2', 'waiting', true);
      await mark(page, 'grammar', 'W1-C7', 'had ... left', true);
      await mark(page, 'grammar', 'W1-C1', 'moved', true);
      await mark(page, 'grammar', 'W1-C2', 'made', false);
      await page.goto('/week/1/grammar');
      const grammar = page.getByTestId('grammar-practice');
      await finish(page, grammar, 'grammar');
      await expectAdvice(grammar, 'grammar', 'high', grammarHigh);
      await page.reload();
      const panel = await expectAdvice(grammar, 'grammar', 'high', grammarHigh);
      await activateWithKeyboard(page, panel.getByRole('link', { name: 'Next: Vocabulary →' }));
      const vocabulary = page.getByRole('region', { name: 'Vocabulary practice', exact: true });
      await expect(page.locator('#vocabulary-practice h1')).toBeFocused({ timeout: RESTORE_TIMEOUT });
      await expect(vocabulary.getByRole('heading', { name: 'Step 1 of 7 · Words' })).toBeVisible();
    } finally {
      await removeReadingLearner(high.admin, high.user);
    }
  });

  test(`${label}: vocabulary score-specific Finish advice, actions, Review and reload`, async ({ page }) => {
    test.skip(!canUseReadingGateFixture, 'Needs a service-key test learner');
    test.setTimeout(240_000);
    page.setDefaultTimeout(20_000);
    page.setDefaultNavigationTimeout(45_000);
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: motion });
    await page.addInitScript(() => {
      window.adviceScrolls = [];
      const original = Element.prototype.scrollIntoView;
      Element.prototype.scrollIntoView = function (options) {
        if (['grammar-examples', 'vocabulary-words', 'vocabulary-practice', 'reading-practice'].includes(this.id)) {
          window.adviceScrolls.push({ id: this.id, behavior: options?.behavior, block: options?.block });
        }
        return original.call(this, options);
      };
    });

    // Vocabulary follows the same bands, with its own labels and words page.
    const low = await createReadingLearner(page, `finish-advice-vocab-low-${label}`);
    try {
      await mark(page, 'vocabulary', 'V1-C1', 'do', false);
      await page.goto('/week/1/vocabulary');
      const vocabulary = page.getByRole('region', { name: 'Vocabulary practice', exact: true });
      await finish(page, vocabulary, 'vocabulary');
      let panel = await expectAdvice(vocabulary, 'vocabulary', 'low', vocabularyLow);
      await activateWithKeyboard(page, panel.getByRole('button', { name: 'Look at the words again' }));
      await expect(vocabulary.getByRole('heading', { name: 'Step 1 of 7 · Words' })).toBeVisible({ timeout: RESTORE_TIMEOUT });
      const words = vocabulary.getByRole('group', { name: 'Words for this week' });
      await expect(vocabulary.getByText('Page 1 of', { exact: false })).toBeVisible();
      await expectFocusedAndScrolled(page, words, 'vocabulary-words', behavior);
      // The existing word-card pages still work after returning to them.
      await activateWithKeyboard(page, vocabulary.getByRole('button', { name: 'Next words' }));
      await expect(vocabulary.getByText('Page 2 of', { exact: false })).toBeVisible();
      await panel.getByRole('link', { name: 'Practise my words' }).focus();
      await Promise.all([page.waitForURL('**/review'), page.keyboard.press('Enter')]);
      await expect(page.getByRole('heading', { name: 'Practise your mistakes' })).toBeVisible();
      const cards = await low.admin.from('error_review_cards').select('category, corrected_sentence').eq('user_id', low.user.id);
      if (cards.error) throw cards.error;
      expect(cards.data).toEqual(expect.arrayContaining([
        { category: 'collocation', corrected_sentence: 'I joined a running club to make friends.' },
      ]));
      await page.goto('/week/1');
      await openWeekTask(page, 'vocabulary-practice');
      await expectAdvice(vocabulary, 'vocabulary', 'low', vocabularyLow);
    } finally {
      await removeReadingLearner(low.admin, low.user);
    }

    // 50%: Review and Next, no revisit button, persists after reload.
    const middle = await createReadingLearner(page, `finish-advice-vocab-mid-${label}`);
    try {
      await mark(page, 'vocabulary', 'V1-C1', 'make', true);
      await mark(page, 'vocabulary', 'V1-F1', 'decisive', false);
      await page.goto('/week/1/vocabulary');
      const vocabulary = page.getByRole('region', { name: 'Vocabulary practice', exact: true });
      await finish(page, vocabulary, 'vocabulary');
      let panel = await expectAdvice(vocabulary, 'vocabulary', 'middle', vocabularyMiddle);
      await page.reload();
      panel = await expectAdvice(vocabulary, 'vocabulary', 'middle', vocabularyMiddle);
      await activateWithKeyboard(page, panel.getByRole('link', { name: 'Next: Reading →' }));
      await expect(page.locator('#reading-practice h1')).toBeFocused({ timeout: RESTORE_TIMEOUT });
    } finally {
      await removeReadingLearner(middle.admin, middle.user);
    }

    // 80%: only Next remains, including after reload.
    const high = await createReadingLearner(page, `finish-advice-vocab-high-${label}`);
    try {
      await mark(page, 'vocabulary', 'V1-F2', 'experienced', true);
      await mark(page, 'vocabulary', 'V1-C2', 'making', true);
      await mark(page, 'vocabulary', 'V1-C3', 'settle', true);
      await mark(page, 'vocabulary', 'V1-C1', 'make', true);
      await mark(page, 'vocabulary', 'V1-F1', 'decisive', false);
      await page.goto('/week/1/vocabulary');
      const vocabulary = page.getByRole('region', { name: 'Vocabulary practice', exact: true });
      await finish(page, vocabulary, 'vocabulary');
      await expectAdvice(vocabulary, 'vocabulary', 'high', vocabularyHigh);
      await page.reload();
      const panel = await expectAdvice(vocabulary, 'vocabulary', 'high', vocabularyHigh);
      await activateWithKeyboard(page, panel.getByRole('link', { name: 'Next: Reading →' }));
      await expect(page.locator('#reading-practice h1')).toBeFocused({ timeout: RESTORE_TIMEOUT });
    } finally {
      await removeReadingLearner(high.admin, high.user);
    }
  });
}
