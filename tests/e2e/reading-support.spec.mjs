import { openInputAfter, openInputQuestions } from './helpers/week-tasks.mjs';
import { expect, test } from './helpers/isolated-test.mjs';
import { readFileSync } from 'node:fs';
import { answerReadingAndFinish, canUseReadingGateFixture, createReadingLearner, removeReadingLearner } from './helpers/reading-gate.mjs';

const content = JSON.parse(readFileSync(new URL('../../supabase-b1-b2/content/curriculum/reading-support-weeks-01-04.json', import.meta.url), 'utf8'));
const items = content.weeks.find((week) => week.week === 1).glossCheck;

test('a signed-in learner saves, restores and clears an optional reading reflection', async ({ page }) => {
  test.skip(!canUseReadingGateFixture, 'Cross-device reflection storage needs a service-key test learner');
  test.setTimeout(180_000);
  const { admin, user } = await createReadingLearner(page, 'week-input-reflection');
  const reflection = 'The writer changes their mind after the first paragraph.';
  try {
    await page.goto('/week/1/reading');
    await openInputAfter(page.locator('#reading-practice'));
    let after = page.getByRole('region', { name: 'After you read', exact: true });
    const input = after.getByRole('textbox');
    await input.fill(reflection);
    await expect(after.getByRole('status')).toHaveText('Saved to your account.', { timeout: 30_000 });

    await page.goto('/portfolio');
    const portfolio = page.getByTestId('portfolio-reflections');
    await expect(portfolio).toContainText(reflection);
    await expect(portfolio).toContainText('Week 1 · Reading');

    await page.goto('/week/1/reading');
    await openInputAfter(page.locator('#reading-practice'));
    after = page.getByRole('region', { name: 'After you read', exact: true });
    await expect(after.getByRole('textbox')).toHaveValue(reflection);
    await after.getByRole('textbox').fill('');
    await expect(after.getByRole('status')).toHaveText('Removed from your saved work.', { timeout: 30_000 });

    await page.goto('/portfolio');
    await expect(page.getByTestId('portfolio-reflections')).toContainText('No reflections saved yet.');
  } finally {
    await removeReadingLearner(admin, user);
  }
});

test('reading purpose, words to know and tappable glosses appear before the questions, with no predict line', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const response = await page.goto('/week/1/reading');
  expect(response.ok()).toBeTruthy();
  const reading = page.locator('#reading-practice');
  await expect(reading.getByText(content.weeks[0].before, { exact: true })).toBeVisible();
  await expect(reading.getByRole('heading', { name: 'Words to know' })).toBeVisible();

  // The old "Title: … First line: … ?" predict line is gone from the learner
  // page. It stays in the JSON for teachers (pinned by the unit test).
  const copy = await reading.textContent();
  expect(copy).not.toContain('First line:');
  expect(copy).not.toContain('Was she ready?');
  expect(await response.text()).not.toContain('Was she ready?');

  await openInputQuestions(reading);
  const square = reading.getByRole('button', { name: 'square', exact: true });
  await expect(square).toBeVisible();
  await square.click();
  await expect(reading.getByRole('dialog', { name: 'Meaning of square' })).toBeVisible();
  await expect(reading.getByText('an open public place in a town')).toBeVisible();
  await expect(reading.getByText('la plaza')).toBeVisible();

  // A green card word is highlighted, but is not a control and its meaning is
  // absent from the page until the saved-answer gate opens.
  await expect(reading.getByText('challenge', { exact: true })).toBeVisible();
  await expect(reading.getByRole('button', { name: 'challenge', exact: true })).toHaveCount(0);
  await expect(reading).not.toContainText('something new and difficult that needs effort');
  await expect(reading).not.toContainText('start to feel that something new is normal');
  // Vocabulary has its own page and is never locked by the reading answers.
  await page.goto('/week/1/vocabulary');
  await expect(page.getByRole('region', { name: 'Vocabulary practice' })).toBeVisible();
});

test('card meanings and the one-word-at-a-time gloss check open only after saved reading answers', async ({ page }) => {
  test.skip(!canUseReadingGateFixture, 'Needs a service-key test learner');
  test.setTimeout(180_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1280, height: 800 });
  const { admin, user } = await createReadingLearner(page, 'reading-support-gate');
  try {
    await page.goto('/week/1/reading');
    const readingBeforeAnswer = page.locator('#reading-practice');
    await expect(readingBeforeAnswer).not.toContainText('something new and difficult that needs effort');
    await expect(readingBeforeAnswer.getByRole('button', { name: 'challenge', exact: true })).toHaveCount(0);
    await answerReadingAndFinish(page);
    // Already on this URL: reload to get the server's unlocked card meanings.
    await page.reload();
    const reading = page.locator('#reading-practice');
    await openInputQuestions(reading);
    const card = reading.getByRole('button', { name: 'challenge', exact: true });
    await expect(card).toBeVisible();
    await expect(card).toHaveAttribute('aria-expanded', 'false');
    await card.focus();
    await page.keyboard.press('Enter');
    await expect(card).toHaveAttribute('aria-expanded', 'true');
    await expect(reading.getByRole('dialog', { name: 'Meaning of challenge' })).toBeVisible();
    await expect(reading.getByRole('dialog', { name: 'Meaning of challenge' })).toContainText('something new and difficult that needs effort');
    await page.keyboard.press('Escape');
    await expect(card).toBeFocused();

    await openInputAfter(reading);
    await reading.getByText('Go further (2–3 min)', { exact: true }).click();
    const glossCheck = reading.locator('section[aria-labelledby="reading-gloss-check-heading"]');
    await expect(glossCheck.getByRole('heading', { name: 'Check four words' })).toBeVisible();
    await expect(glossCheck.getByRole('heading', { name: 'Word 1 of 4' })).toBeVisible();

    const before = await admin.from('week_input_submissions').select('week_number', { count: 'exact', head: true }).eq('user_id', user.id).eq('week_number', 1).eq('skill', 'reading');
    if (before.error) throw before.error;
    const answerResponse = page.waitForResponse((entry) => entry.url().endsWith('/api/week/reading/gloss'));
    const firstPanel = glossCheck.getByRole('tabpanel');
    await firstPanel.getByRole('radio', { name: items[0].options[0], exact: true }).check();
    await firstPanel.getByRole('button', { name: 'Check', exact: true }).click();
    const checked = await answerResponse;
    expect(checked.status()).toBe(200);
    const result = await checked.json();
    expect(result).not.toHaveProperty('answerIndex');
    await expect(firstPanel.getByRole('status')).toBeVisible();

    const saved = await admin.from('week_input_answers').select('item_id,skill').eq('user_id', user.id).eq('week_number', 1).eq('skill', 'reading').eq('item_id', 'gloss-1-1').single();
    if (saved.error) throw saved.error;
    expect(saved.data).toEqual({ item_id: 'gloss-1-1', skill: 'reading' });
    const after = await admin.from('week_input_submissions').select('week_number', { count: 'exact', head: true }).eq('user_id', user.id).eq('week_number', 1).eq('skill', 'reading');
    if (after.error) throw after.error;
    expect(after.count).toBe(before.count);

    // Next moves one word at a time, every answer gets its one-line feedback,
    // and a short score ends the check.
    for (let index = 1; index < items.length; index += 1) {
      await glossCheck.getByRole('button', { name: 'Next', exact: true }).click();
      await expect(glossCheck.getByRole('heading', { name: `Word ${index + 1} of 4` })).toBeVisible();
      const panel = glossCheck.getByRole('tabpanel');
      await panel.getByRole('radio', { name: items[index].options[0], exact: true }).check();
      await panel.getByRole('button', { name: 'Check', exact: true }).click();
      await expect(panel.getByRole('status')).toBeVisible();
    }
    await expect(glossCheck.getByText(/You got \d of 4 right\./)).toBeVisible();
  } finally {
    await removeReadingLearner(admin, user);
  }
});

for (const support of content.weeks) {
  test(`Week ${support.week}: reading Before, Words to know, underlines and optional unmarked After`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`/week/${support.week}/reading`);
    const reading = page.locator('#reading-practice');
    await expect(reading.getByRole('heading', { name: 'Before you read', exact: true })).toBeVisible();
    await expect(reading.getByText(support.before, { exact: true })).toBeVisible();
    const words = reading.getByRole('region', { name: 'Words to know', exact: true });
    await expect(words.locator('li')).toHaveCount(support.wordsToKnow.length);
    for (const [index, word] of support.wordsToKnow.entries()) {
      const card = words.locator('li').nth(index);
      await expect(card.locator('p').nth(0)).toHaveText(word.word);
      await expect(card.locator('p').nth(0)).toBeVisible();
      await expect(card.locator('p').nth(1)).toHaveText(word.meaning);
      await expect(card.locator('p').nth(1)).toBeVisible();
      await expect(card.locator('[lang="es"]')).toHaveText(word.es);
      await expect(card.locator('[lang="es"]')).toBeVisible();
    }
    await openInputQuestions(reading);
    for (const word of support.wordsToKnow) {
      await expect(reading.locator('u[data-word-to-know]').filter({ hasText: new RegExp(word.term, 'i') }).first()).toBeVisible();
    }
    await openInputAfter(reading);
    const after = reading.getByRole('region', { name: 'After you read', exact: true });
    await expect(after.getByText(support.after, { exact: true })).toBeVisible();
    await expect(after).toContainText(support.noticeForTask);
    await after.getByRole('textbox').fill('My optional personal answer.');
    await expect(after.getByRole('textbox')).toHaveValue('My optional personal answer.');
    await expect(after.getByRole('button', { name: /Check|Submit|Save/ })).toHaveCount(0);
  });
}
