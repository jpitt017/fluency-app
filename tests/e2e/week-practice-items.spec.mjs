import { LEARNER_MESSAGES } from '../../lib/curriculum/learner-messages.mjs';
import { advanceStep, goToStep, openWeekTask, goBackOneStep, itemButton, openLastItem } from './helpers/week-tasks.mjs';
import { test, expect } from './helpers/isolated-test.mjs';
import { canUseReadingGateFixture, createReadingLearner, removeReadingLearner } from './helpers/reading-gate.mjs';

const phone = { width: 375, height: 667 };
const item = itemButton;
// A checked item's name ends in \", right\" or \", not right\".
const tab = (region, position, total) => region.getByRole('tab', { name: new RegExp(`^Go to item ${position} of ${total}(?:, (?:not )?right)?$`) });

async function assertPosition(region, label, position, total) {
  await expect(region.getByRole('heading', { name: `Item ${position} of ${total}` })).toBeVisible();
  await expect(region.getByRole('progressbar', { name: `${label} item position` })).toHaveAttribute('aria-valuenow', String(position));
  await expect(region.getByRole('progressbar', { name: `${label} item position` })).toHaveAttribute('aria-valuemax', String(total));
  const selected = region.getByRole('tab', { selected: true });
  const panel = region.getByRole('tabpanel');
  await expect(selected).toHaveAccessibleName(new RegExp(`^Go to item ${position} of ${total}(?:, (?:not )?right)?$`));
  await expect(panel).toHaveCount(1);
  await expect(panel).toHaveAttribute('id', await selected.getAttribute('aria-controls'));
  await expect(panel).toHaveAttribute('aria-labelledby', await selected.getAttribute('id'));
}

async function noHorizontalOverflow(page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

async function checkGrammarItem(page, grammar, id) {
  const [response] = await Promise.all([
    page.waitForResponse((candidate) => {
      const request = candidate.request();
      return new URL(candidate.url()).pathname === '/api/week/grammar/mark'
        && request.method() === 'POST'
        && request.postDataJSON()?.id === id;
    }, { timeout: 30_000 }),
    grammar.getByRole('button', { name: 'Check', exact: true }).click(),
  ]);
  const body = await response.json().catch(() => null);
  expect(response.ok(), `Grammar Check ${id} returned HTTP ${response.status()}: ${JSON.stringify(body)}`).toBe(true);
  return body;
}

test('phone: grammar items, keyboard progress and one question at a time in See it and Use it', async ({ page }) => {
  await page.setViewportSize(phone);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/week/1/grammar');
  const grammar = page.getByTestId('grammar-practice');

  // See it: the examples stay on screen and the meaning questions come one at a time.
  await expect(grammar.locator('p.whitespace-pre-line')).toBeVisible();
  await assertPosition(grammar, 'Grammar See it', 1, 3);
  await expect(grammar.getByRole('radio')).toHaveCount(2);
  await goToStep(grammar, 3);

  await assertPosition(grammar, 'Grammar Practise', 1, 17);
  await expect(item(grammar, 'Previous')).toHaveCount(0);
  // Task 49: Practise opens on the three Verb forms boxes; the first choice is item 4.
  await expect(grammar.getByRole('textbox', { name: 'Your answer' })).toHaveAccessibleDescription('Yesterday I ___ (leave) work at six and went straight home.');
  await tab(grammar, 4, 17).click();
  await expect(grammar.getByRole('radio')).toHaveCount(2);
  const option = grammar.getByRole('radio', { name: 'moved', exact: true });
  const optionBox = await option.locator('..').boundingBox();
  expect(optionBox.height).toBeGreaterThanOrEqual(44);
  await option.check(); // an unchecked draft, not a server mark

  // One tab stop in the progress bar, followed by the labelled panel and the
  // answer. End and arrow keys move directly around the progress bar.
  await tab(grammar, 4, 17).focus();
  await page.keyboard.press('Tab');
  await expect(grammar.getByRole('tabpanel')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(option).toBeFocused();
  await tab(grammar, 4, 17).focus();
  await page.keyboard.press('End');
  await expect(tab(grammar, 17, 17)).toBeFocused();
  await assertPosition(grammar, 'Grammar Practise', 17, 17);
  await expect(item(grammar, 'Next')).toHaveCount(0);
  await expect(grammar.getByRole('textbox', { name: 'Your answer' })).toHaveAccessibleDescription('I ___ (go) to the same gym for two years now, and I still love it.');
  await grammar.getByRole('textbox', { name: 'Your answer' }).fill('a draft');
  await tab(grammar, 17, 17).focus();
  await page.keyboard.press('ArrowLeft');
  await expect(tab(grammar, 16, 17)).toBeFocused();
  await item(grammar, 'Next').click();
  await expect(grammar.getByRole('heading', { name: 'Item 17 of 17' })).toBeFocused();
  await expect(grammar.getByRole('textbox', { name: 'Your answer' })).toHaveValue('a draft');

  await advanceStep(grammar);
  await assertPosition(grammar, 'Grammar Fix it', 1, 6);
  await grammar.getByRole('textbox', { name: 'Your answer' }).fill('repair draft');
  await tab(grammar, 4, 6).click();
  await grammar.getByRole('textbox').fill('rewrite draft');
  await goToStep(grammar, 5);
  // Use it: two writing questions, one at a time.
  await expect(grammar.getByRole('heading', { name: 'Step 5 of 6 · Use it' })).toBeVisible();
  await assertPosition(grammar, 'Grammar Use it', 1, 2);
  await expect(grammar.getByRole('textbox')).toHaveCount(1);
  await goBackOneStep(grammar);
  await assertPosition(grammar, 'Grammar Fix it', 4, 6);
  await expect(grammar.getByRole('textbox')).toHaveValue('rewrite draft');
  await tab(grammar, 1, 6).click();
  await expect(grammar.getByRole('textbox', { name: 'Your answer' })).toHaveValue('repair draft');
  await goBackOneStep(grammar);
  await assertPosition(grammar, 'Grammar Practise', 17, 17);
  await expect(grammar.getByRole('textbox', { name: 'Your answer' })).toHaveValue('a draft');
  await tab(grammar, 4, 17).click();
  await expect(option).toBeChecked();

  await goToStep(grammar, 4);
  await advanceStep(grammar);
  await advanceStep(grammar);
  // Remember now holds the two reviews of this week; Extra items stay hidden.
  await assertPosition(grammar, 'Grammar Remember', 1, 2);
  await tab(grammar, 2, 2).click();
  await assertPosition(grammar, 'Grammar Remember', 2, 2);
  await expect(item(grammar, 'Next')).toHaveCount(0);
  await expect(grammar.getByRole('button', { name: 'Finish grammar' })).toBeDisabled();
  await noHorizontalOverflow(page);
});

test('phone: vocabulary pages its words and shows one question at a time, except the text with gaps', async ({ page }) => {
  await page.setViewportSize(phone);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/week/1/vocabulary');
  const vocabulary = page.getByRole('region', { name: 'Vocabulary practice', exact: true });

  await expect(vocabulary.getByText('Page 1 of 4')).toBeVisible();
  await expect(vocabulary.locator('article:visible')).toHaveCount(4);
  await vocabulary.getByRole('button', { name: 'Next words' }).click();
  await expect(vocabulary.getByText('Page 2 of 4')).toBeVisible();
  await advanceStep(vocabulary);
  await expect(vocabulary.getByRole('heading', { name: 'Step 2 of 7 · Match' })).toBeVisible();
  // One word at a time, with the meanings as answer cards.
  await assertPosition(vocabulary, 'Vocabulary Match', 1, 3);
  await expect(vocabulary.getByRole('combobox')).toHaveCount(0);
  expect((await vocabulary.getByRole('radio').first().locator('..').boundingBox()).height).toBeGreaterThanOrEqual(44);
  await advanceStep(vocabulary);
  await expect(vocabulary.getByRole('heading', { name: 'Step 3 of 7 · Complete the text' })).toBeVisible();
  await expect(vocabulary.getByTestId('gap-text-body').getByRole('button')).toHaveCount(5);
  await expect(vocabulary.getByRole('tablist')).toHaveCount(0);

  await advanceStep(vocabulary);
  await assertPosition(vocabulary, 'Vocabulary Choose the verb', 1, 3);
  await expect(vocabulary.getByRole('radio')).toHaveCount(4);
  const took = vocabulary.getByRole('radio', { name: 'make', exact: true });
  const target = await took.locator('..').boundingBox();
  expect(target.height).toBeGreaterThanOrEqual(44);
  await took.check();
  await item(vocabulary, 'Next').click();
  await assertPosition(vocabulary, 'Vocabulary Choose the verb', 2, 3);
  await item(vocabulary, 'Previous').click();
  await expect(took).toBeChecked();
  await tab(vocabulary, 3, 3).click();
  await expect(item(vocabulary, 'Next')).toHaveCount(0);

  await advanceStep(vocabulary);
  await assertPosition(vocabulary, 'Vocabulary Word forms', 1, 2);
  await expect(vocabulary.getByRole('radio')).toHaveCount(4);
  await vocabulary.getByRole('radio', { name: 'indecisive', exact: true }).check();
  await goToStep(vocabulary, 6);
  await assertPosition(vocabulary, 'Vocabulary Type the word', 1, 3);
  await vocabulary.getByRole('textbox').fill('unfinished word');
  await item(vocabulary, 'Next').click();
  await vocabulary.getByRole('textbox').fill('second draft');
  await goToStep(vocabulary, 7);
  await assertPosition(vocabulary, 'Vocabulary Your sentences', 1, 2);
  await vocabulary.getByRole('textbox').fill('My first sentence.');
  await item(vocabulary, 'Next').click();
  await vocabulary.getByRole('textbox').fill('My second sentence.');
  await item(vocabulary, 'Previous').click();
  await expect(vocabulary.getByRole('textbox')).toHaveValue('My first sentence.');
  await goBackOneStep(vocabulary);
  await assertPosition(vocabulary, 'Vocabulary Type the word', 2, 3);
  await expect(vocabulary.getByRole('textbox')).toHaveValue('second draft');
  await tab(vocabulary, 1, 3).click();
  await expect(vocabulary.getByRole('textbox')).toHaveValue('unfinished word');
  await goBackOneStep(vocabulary);
  await expect(vocabulary.getByRole('radio', { name: 'indecisive', exact: true })).toBeChecked();
  await goBackOneStep(vocabulary);
  await assertPosition(vocabulary, 'Vocabulary Choose the verb', 3, 3);
  await tab(vocabulary, 1, 3).click();
  await expect(took).toBeChecked();
  await noHorizontalOverflow(page);
});

for (const week of [2, 3, 4]) {
  test(`phone: the item navigation covers published Week ${week}`, async ({ page }) => {
    await page.setViewportSize(phone);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`/week/${week}/grammar`);
    const grammar = page.getByTestId('grammar-practice');
    await goToStep(grammar, 3);
    await assertPosition(grammar, 'Grammar Practise', 1, 17);
    await advanceStep(grammar);
    await assertPosition(grammar, 'Grammar Fix it', 1, 6);
    await advanceStep(grammar);
    await assertPosition(grammar, 'Grammar Use it', 1, 2);
    await advanceStep(grammar);
    await assertPosition(grammar, 'Grammar Remember', 1, 2);

    await openWeekTask(page, 'vocabulary-practice');
    const vocabulary = page.getByRole('region', { name: 'Vocabulary practice', exact: true });
    for (let n = 0; n < 3; n += 1) await advanceStep(vocabulary);
    await assertPosition(vocabulary, 'Vocabulary Choose the verb', 1, 3);
    await advanceStep(vocabulary);
    await assertPosition(vocabulary, 'Vocabulary Word forms', 1, 2);
    await advanceStep(vocabulary);
    await assertPosition(vocabulary, 'Vocabulary Type the word', 1, 3);
    await advanceStep(vocabulary);
    await assertPosition(vocabulary, 'Vocabulary Your sentences', 1, 2);
    await noHorizontalOverflow(page);
  });
}

test('phone: an in-flight vocabulary check survives navigation and Finish waits', async ({ page }) => {
  test.skip(!canUseReadingGateFixture, 'Needs a signed-in test learner');
  test.setTimeout(180_000);
  await page.setViewportSize(phone);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { admin, user } = await createReadingLearner(page, 'item-vocabulary');
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  let releaseFinish;
  const heldFinish = new Promise((resolve) => { releaseFinish = resolve; });
  let formAttempts = 0;
  const posted = [];
  try {
    // Deterministically delay one request; existing finish tests exercise the
    // real server route and database separately.
    await page.route('**/api/week/vocabulary/mark', async (route) => {
      const body = route.request().postDataJSON();
      posted.push(body);
      if (body.id === 'V1-C1') await held;
      if (body.id === 'V1-F1' && formAttempts++ === 0) {
        await route.fulfill({ status: 503, json: { error: 'We could not check your answer. Please try again.' } });
      } else {
        await route.fulfill({ status: 200, json: { correct: true, feedback: 'That is right.' } });
      }
    });
    await page.route('**/api/week/practice/finish', async (route) => {
      await heldFinish;
      await route.fulfill({ status: 200, json: { saved: true, summary: { answered: 3, correct: 3, wrong: 0, total: 16, reviewMistakes: 0, sentence: 'You answered 3 of 16. 3 were right. Great work! You know these words well. You can come back and finish the other questions.', next: 'reading' } } });
    });
    await page.goto('/week/1/vocabulary');
    const vocabulary = page.getByRole('region', { name: 'Vocabulary practice', exact: true });
    for (let n = 0; n < 3; n += 1) await advanceStep(vocabulary);
    await vocabulary.getByRole('radio', { name: 'make', exact: true }).check();
    await vocabulary.getByRole('button', { name: 'Check', exact: true }).click();
    await expect(vocabulary.getByRole('button', { name: 'Checking…' })).toBeDisabled();
    await expect(vocabulary.getByRole('radio', { name: 'make', exact: true })).toBeDisabled();
    await item(vocabulary, 'Next').click();
    await vocabulary.getByRole('radio', { name: 'making', exact: true }).check();
    await vocabulary.getByRole('button', { name: 'Check', exact: true }).click();
    await expect(vocabulary.getByRole('status').filter({ hasText: 'Correct' })).toBeVisible();

    await goToStep(vocabulary, 5);
    await vocabulary.getByRole('radio', { name: 'indecisive', exact: true }).check();
    await vocabulary.getByRole('button', { name: 'Check', exact: true }).click();
    await expect(vocabulary.getByText('We could not check your answer. Please try again.', { exact: true })).toBeVisible();
    await goToStep(vocabulary, 7);
    await openLastItem(vocabulary);
    const finish = vocabulary.getByRole('button', { name: 'Finish vocabulary' });
    await expect(finish).toBeDisabled();
    await expect(vocabulary.getByRole('status').filter({ hasText: 'Please wait to finish' })).toBeVisible();
    const markResponse = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/week/vocabulary/mark'
      && response.request().method() === 'POST'
      && response.request().postDataJSON()?.id === 'V1-C1', { timeout: 30_000 });
    release();
    expect((await markResponse).ok()).toBe(true);
    await expect(finish).toBeEnabled();

    await goBackOneStep(vocabulary);
    await goBackOneStep(vocabulary);
    await expect(vocabulary.getByText('We could not check your answer. Please try again.', { exact: true })).toBeVisible();
    await expect(vocabulary.getByRole('radio', { name: 'indecisive', exact: true })).toBeChecked();
    await vocabulary.getByRole('button', { name: 'Check', exact: true }).click();
    await expect(vocabulary.getByRole('status').filter({ hasText: 'Correct' })).toBeVisible();
    await goBackOneStep(vocabulary);
    await tab(vocabulary, 1, 3).click();
    await expect(vocabulary.getByRole('radio', { name: 'make', exact: true })).toBeChecked();
    await expect(vocabulary.getByRole('status').filter({ hasText: /^Correct\.?/ })).toBeVisible();
    expect(posted).toEqual(expect.arrayContaining([
      { week: 1, id: 'V1-C1', answer: 'make', usedWordList: false },
      { week: 1, id: 'V1-C2', answer: 'making', usedWordList: false },
      { week: 1, id: 'V1-F1', answer: 'indecisive', usedWordList: false },
    ]));

    // The reverse race is blocked too: no counted check can start while a
    // Finish snapshot is being saved, even after navigating to another step.
    await goToStep(vocabulary, 7);
    await finish.click();
    await expect(vocabulary.getByRole('button', { name: 'Saving…' })).toBeDisabled();
    await goBackOneStep(vocabulary);
    await goBackOneStep(vocabulary);
    await expect(vocabulary.getByRole('button', { name: 'Check', exact: true })).toBeDisabled();
    const finishResponse = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/week/practice/finish'
      && response.request().method() === 'POST', { timeout: 30_000 });
    releaseFinish();
    expect((await finishResponse).ok()).toBe(true);
    // The visible item stays resolved after Finish saves; the summary proves
    // the save completed.
    await expect(vocabulary.getByRole('status').filter({ hasText: 'You answered 3 of 16' })).toBeVisible();
  } finally {
    release();
    releaseFinish();
    await removeReadingLearner(admin, user);
  }
});

test('Week 4 two-blank grammar answer is checked and saved', async ({ page }) => {
  test.skip(!canUseReadingGateFixture, 'Needs a signed-in test learner');
  test.setTimeout(180_000);
  const { admin, user } = await createReadingLearner(page, 'grammar-two-blank');
  try {
    // Seed the authoritative progress markers for Weeks 1–3 so the real visit
    // refresh computes Week 4 as open; don't override the derived profile field.
    const outputs = await admin.from('week_output_submissions').insert([1, 2, 3].flatMap((week_number) => [
      { user_id: user.id, week_number, skill: 'speaking' },
      { user_id: user.id, week_number, skill: 'writing' },
    ]));
    if (outputs.error) throw outputs.error;
    const inputs = await admin.from('week_input_submissions').insert([1, 2, 3].map((week_number) => ({
      user_id: user.id, week_number, skill: 'reading',
    })));
    if (inputs.error) throw inputs.error;

    const progressRefresh = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/week/refresh'
      && response.request().method() === 'POST', { timeout: 30_000 });
    await page.goto('/week/4/grammar');
    const refreshResponse = await progressRefresh;
    expect(refreshResponse.ok(), `progress refresh returned HTTP ${refreshResponse.status()}`).toBe(true);
    const profile = await admin.from('profiles').select('current_week').eq('id', user.id).single();
    if (profile.error) throw profile.error;
    expect(profile.data.current_week).toBe(4);

    const grammar = page.getByTestId('grammar-practice');
    await goToStep(grammar, 3);
    await tab(grammar, 14, 17).click();
    await expect(grammar.getByText('Where ___ your car ___ (make)?')).toBeVisible();
    const firstBlank = grammar.getByRole('textbox', { name: 'Blank 1' });
    const secondBlank = grammar.getByRole('textbox', { name: 'Blank 2' });
    await firstBlank.fill('is');
    await secondBlank.fill('make');
    const firstCheck = await checkGrammarItem(page, grammar, 'W4-G5');
    expect(firstCheck.retry, `first wrong check response: ${JSON.stringify(firstCheck)}`).toBe(true);
    await expect(grammar.getByRole('status').filter({ hasText: 'Not quite. Try again.' })).toBeVisible();
    await expect(grammar.getByText('Someone made the car in the past. Ask a past passive question with where.')).toBeVisible();
    await expect(grammar.getByText('Where was your car made?')).toHaveCount(0);

    await firstBlank.fill('was');
    await secondBlank.fill('made');
    const secondCheck = await checkGrammarItem(page, grammar, 'W4-G5');
    expect(secondCheck.correct, `second correct check response: ${JSON.stringify(secondCheck)}`).toBe(true);
    await expect(grammar.getByRole('status').filter({ hasText: 'Saved ✓' })).toBeVisible();
    await expect(grammar.getByRole('alert')).toHaveCount(0);

    // The successful mark survives a reload from the saved attempt record.
    await page.reload();
    const reloaded = page.getByTestId('grammar-practice');
    await expect(reloaded.locator('[data-practice-step-heading]')).toContainText('Practise');
    await tab(reloaded, 14, 17).click();
    await expect(reloaded.getByRole('textbox', { name: 'Blank 1' })).toHaveValue('was');
    await expect(reloaded.getByRole('textbox', { name: 'Blank 2' })).toHaveValue('made');
    await expect(reloaded.getByRole('status').filter({ hasText: 'Correct with help' })).toBeVisible();
  } finally {
    await removeReadingLearner(admin, user);
  }
});

test('grammar save failures show one neutral retry message for app, 400, 500 and network errors', async ({ page }) => {
  test.skip(!canUseReadingGateFixture, 'Needs a signed-in test learner');
  test.setTimeout(180_000);
  const { admin, user } = await createReadingLearner(page, 'grammar-save-error');
  try {
    const unlocked = await admin.from('profiles').update({ current_week: 4 }).eq('id', user.id).select('id').single();
    if (unlocked.error) throw unlocked.error;
    let requestNumber = 0;
    await page.route('**/api/week/grammar/mark', async (route) => {
      requestNumber += 1;
      if (requestNumber === 3) return route.abort();
      return route.fulfill({
        status: requestNumber === 1 ? 400 : 500,
        contentType: 'application/json',
        body: JSON.stringify({ error: requestNumber === 1 ? 'Please check your answer.' : LEARNER_MESSAGES.saveFailed }),
      });
    });
    await page.goto('/week/4/grammar');
    const grammar = page.getByTestId('grammar-practice');
    await goToStep(grammar, 3);
    await tab(grammar, 14, 17).click();
    await grammar.getByRole('textbox', { name: 'Blank 1' }).fill('was');
    await grammar.getByRole('textbox', { name: 'Blank 2' }).fill('made');

    const retryMessage = LEARNER_MESSAGES.saveFailed;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await grammar.getByRole('button', { name: 'Check', exact: true }).click();
      const alert = grammar.getByRole('alert');
      await expect(alert).toHaveCount(1);
      await expect(alert).toHaveText(retryMessage);
    }
  } finally {
    await removeReadingLearner(admin, user);
  }
});

test('phone: at 90% or better core marks the rewrites stay hidden', async ({ page }) => {
  test.skip(!canUseReadingGateFixture, 'Needs a signed-in test learner');
  test.setTimeout(180_000);
  await page.setViewportSize(phone);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { admin, user } = await createReadingLearner(page, 'item-grammar-adaptive');
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  try {
    await page.route('**/api/week/grammar/mark', async (route) => {
      await route.fulfill({ status: 200, json: { correct: true, reason: 'Practice feedback.' } });
    });
    await page.route('**/api/week/sentence', async (route) => {
      await held;
      await route.fulfill({ status: 200, json: { onTarget: true, good: 'Nice work.', corrected: 'A saved sentence.', tip: 'Keep going.', addedToReview: false } });
    });
    await page.goto('/week/1/grammar');
    const grammar = page.getByTestId('grammar-practice');
    await goToStep(grammar, 3);
    await advanceStep(grammar);
    await tab(grammar, 4, 6).click();
    await grammar.getByRole('textbox').fill('A sentence while the check is pending.');
    await grammar.getByRole('button', { name: 'Check', exact: true }).click();
    await expect(grammar.getByRole('button', { name: 'Checking…' })).toBeDisabled();

    // Complete all fourteen core items (3 Verb forms, 6 choices, 5 completions):
    // at >=90%, rewrites are hidden. A checked choice is final, so the branch
    // can only open from unanswered to answered.
    await goBackOneStep(grammar);
    for (let n = 1; n <= 14; n += 1) {
      await tab(grammar, n, 17).click();
      if (n >= 4 && n <= 9) await grammar.getByRole('radio').first().check();
      else await grammar.getByRole('textbox', { name: 'Your answer' }).fill('test');
      await grammar.getByRole('button', { name: 'Check', exact: true }).click();
      await expect(grammar.getByRole('status').filter({ hasText: 'Correct' })).toBeVisible();
    }
    await advanceStep(grammar);
    await assertPosition(grammar, 'Grammar Fix it', 1, 3);
    await expect(grammar.getByRole('tab')).toHaveCount(3);
    await goToStep(grammar, 6);
    await openLastItem(grammar);
    await assertPosition(grammar, 'Grammar Remember', 2, 2);
    const finish = grammar.getByRole('button', { name: 'Finish grammar' });
    // An optional rewrite never blocks finishing the counted questions.
    await expect(finish).toBeEnabled();
    // The hidden rewrite's pending check still completes silently.
    const sentenceResponse = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/week/sentence'
      && response.request().method() === 'POST', { timeout: 30_000 });
    release();
    expect((await sentenceResponse).ok()).toBe(true);
  } finally {
    release();
    await removeReadingLearner(admin, user);
  }
});

test('phone: below 60% core marks the Extra items join Remember and rewrites stay', async ({ page }) => {
  test.skip(!canUseReadingGateFixture, 'Needs a signed-in test learner');
  test.setTimeout(180_000);
  await page.setViewportSize(phone);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { admin, user } = await createReadingLearner(page, 'item-grammar-adaptive-extra');
  const wrong = new Set(['W1-C1', 'W1-C2', 'W1-C7', 'W1-C4', 'W1-C5', 'W1-C6']);
  try {
    await page.route('**/api/week/grammar/mark', async (route) => {
      const { id } = route.request().postDataJSON();
      await route.fulfill({ status: 200, json: { correct: !wrong.has(id), reason: 'Practice feedback.' } });
    });
    await page.goto('/week/1/grammar');
    const grammar = page.getByTestId('grammar-practice');
    await goToStep(grammar, 3);
    // Answer all fourteen core items with the six choices wrong: 8 of 14 is
    // below 60%, so Remember gains the three Extra items.
    for (let n = 1; n <= 14; n += 1) {
      const choice = n >= 4 && n <= 9;
      await tab(grammar, n, 17).click();
      if (choice) await grammar.getByRole('radio').first().check();
      else await grammar.getByRole('textbox', { name: 'Your answer' }).fill('test');
      await grammar.getByRole('button', { name: 'Check', exact: true }).click();
      await expect(grammar.getByRole('status').filter({ hasText: choice ? 'Not quite.' : 'Correct' })).toBeVisible();
    }
    await advanceStep(grammar);
    // Below 90%, the three rewrites stay in Fix it.
    await assertPosition(grammar, 'Grammar Fix it', 1, 6);
    await expect(grammar.getByRole('tab')).toHaveCount(6);
    await goToStep(grammar, 6);
    await assertPosition(grammar, 'Grammar Remember', 1, 5);
    await tab(grammar, 3, 5).click();
    await expect(grammar.getByText('It ___ (snow) when we left the house this morning.')).toBeVisible();
    await grammar.getByRole('textbox', { name: 'Your answer' }).fill('extra draft');
    await item(grammar, 'Next').click();
    await item(grammar, 'Previous').click();
    await expect(grammar.getByRole('textbox', { name: 'Your answer' })).toHaveValue('extra draft');
    await noHorizontalOverflow(page);
  } finally {
    await removeReadingLearner(admin, user);
  }
});
