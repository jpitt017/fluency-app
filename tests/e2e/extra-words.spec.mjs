import { expect, test } from './helpers/isolated-test.mjs';
import { answerReadingAndFinish, canUseReadingGateFixture, createReadingLearner, removeReadingLearner, signInExistingLearner } from './helpers/reading-gate.mjs';
import { acquireTestUser, releaseTestUser } from '../../scripts/lib/e2e-user-pool.mjs';

/** Task 49 · Phase 5: Words to know go into Review, 15 a week. */
test.skip(!canUseReadingGateFixture, 'Needs a signed-in test learner');

const fillers = (count) => Array.from({ length: count }, (_, n) => ({ word_key: `filler ${n}`, term: `filler ${n}`, sentence: 'A sentence.', meaning: 'a meaning', meaning_es: 'es' }));
const add = async (admin, userId, words) => {
  const { data, error } = await admin.rpc('add_extra_words', { p_user_id: userId, p_source: 'words_to_know', p_week: 1, p_skill: 'reading', p_words: words });
  expect(error).toBeNull();
  return data;
};
const rows = async (admin, userId) => {
  const { data, error } = await admin.from('learner_extra_words').select('id,word_key,status,skill,reps').eq('user_id', userId).order('created_at');
  expect(error).toBeNull();
  return data;
};

test('the word box is under the score, saves a tick at once, and stays put', async ({ page }) => {
  test.setTimeout(90_000);
  const { admin, user } = await createReadingLearner(page, 'review-words');
  try {
    await page.setViewportSize({ width: 375, height: 812 });
    await answerReadingAndFinish(page, 1);
    await page.goto('/week/1/reading');
    const box = page.getByTestId('review-words-box');
    const score = page.getByTestId('end-screen');
    await expect(box.getByRole('heading', { name: 'These words go into Review' })).toBeVisible();
    await expect(box.getByRole('checkbox')).toHaveCount(4);
    for (const tick of await box.getByRole('checkbox').all()) await expect(tick).toBeChecked();
    await expect(score).toBeVisible();
    expect((await box.boundingBox()).y).toBeGreaterThanOrEqual((await score.boundingBox()).y + (await score.boundingBox()).height);
    await expect(page.locator('[data-task-bar]').getByRole('link')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect((await rows(admin, user.id)).map((row) => row.status)).toEqual(Array(4).fill('active'));

    const first = box.getByRole('checkbox').first();
    await first.scrollIntoViewIfNeeded();
    const before = await page.evaluate(() => window.scrollY);
    expect((await box.locator('label').first().boundingBox()).height).toBeGreaterThanOrEqual(44);
    await first.click();
    await expect(box.getByRole('status')).toHaveText('Saved ✓');
    await expect(first).not.toBeChecked();
    expect(Math.abs(await page.evaluate(() => window.scrollY) - before)).toBeLessThan(4);
    await expect(page).toHaveURL(/\/week\/1\/reading$/);

    // The choice is still there later, and opening the box again adds nothing.
    await page.reload();
    await expect(box.getByRole('checkbox')).toHaveCount(4);
    await expect(box.getByRole('checkbox').first()).not.toBeChecked();
    expect((await rows(admin, user.id)).map((row) => row.status).sort()).toEqual(['active', 'active', 'active', 'unticked']);
  } finally {
    await removeReadingLearner(admin, user);
  }
});

test('with 15 words this week the rest wait, and unticking one lets the next in', async ({ page }) => {
  test.setTimeout(90_000);
  const { admin, user } = await createReadingLearner(page, 'review-words-limit');
  try {
    await page.setViewportSize({ width: 375, height: 812 });
    await add(admin, user.id, fillers(13));
    await answerReadingAndFinish(page, 1);
    await page.goto('/week/1/reading');
    const box = page.getByTestId('review-words-box');
    await expect(box.getByTestId('words-waiting')).toHaveText("You've added 15 extra words this week, which is the limit. These 2 words will go into Review next week.");
    await expect(box.getByText('Next week', { exact: true })).toHaveCount(2);
    await box.getByRole('checkbox').first().click();
    await expect(box.getByTestId('words-waiting')).toContainText('This word will go into Review next week.');
    await expect(box.getByText('Next week', { exact: true })).toHaveCount(1);
  } finally {
    await removeReadingLearner(admin, user);
  }
});

test('the box needs finished questions, and one learner never sees another learner’s words', async ({ page }) => {
  test.setTimeout(90_000);
  const { admin, user } = await createReadingLearner(page, 'review-words-gate');
  const other = await acquireTestUser(admin, 'review-words-other');
  try {
    const early = await page.request.post('/api/week/words', { data: { week: 1, skill: 'reading' } });
    expect(early.status()).toBe(400);
    expect(await rows(admin, user.id)).toEqual([]);

    const [theirs] = await add(admin, other.id, fillers(1));
    await answerReadingAndFinish(page, 1);
    const change = await page.request.post('/api/week/words', { data: { week: 1, skill: 'reading', id: theirs.id, kept: false } });
    expect(change.status()).toBe(404);
    expect((await rows(admin, other.id))[0].status).toBe('active');
    const mine = await (await page.request.post('/api/week/words', { data: { week: 1, skill: 'reading' } })).json();
    expect(JSON.stringify(mine)).not.toContain('filler');
    // Everything due in Review: this learner's mistakes first, then their words.
    const { cards } = await (await page.request.post('/api/review/more', { data: {} })).json();
    expect(cards.filter((card) => card.type === 'extra')).toHaveLength(4);
    expect(cards.slice(-4).every((card) => card.type === 'extra')).toBe(true);
    expect(JSON.stringify(cards)).not.toContain('filler');
  } finally {
    await releaseTestUser(admin, other.id);
    await removeReadingLearner(admin, user);
  }
});

test('an extra word is reviewed like any word card, and can be reported', async ({ page }) => {
  test.setTimeout(90_000);
  const { admin, user } = await createReadingLearner(page, 'review-words-card');
  try {
    await page.setViewportSize({ width: 375, height: 812 });
    await add(admin, user.id, [
      { word_key: 'rota', term: 'a rota', sentence: 'Check the rota on the wall.', meaning: 'a list of who works when', meaning_es: 'un cuadro de turnos' },
    ]);
    // Added after it, so it is always the second card.
    await add(admin, user.id, [
      { word_key: 'shift', term: 'a shift', sentence: 'My shift ends at six.', meaning: 'a period of work', meaning_es: 'un turno' },
    ]);
    await page.goto('/review');
    await expect(page.getByText('a rota', { exact: true })).toBeVisible();
    await expect(page.getByText('a list of who works when')).toHaveCount(0);
    await page.getByRole('button', { name: 'Show the meaning' }).click();
    await expect(page.getByText('a list of who works when')).toBeVisible();
    // The sentence on the front is not repeated under the meaning.
    await expect(page.getByText('Check the rota on the wall.')).toHaveCount(1);
    await expect(page.getByText('Example', { exact: true })).toHaveCount(0);
    const [graded] = await Promise.all([
      page.waitForResponse((response) => response.url().endsWith('/api/srs/review')),
      page.getByRole('button', { name: /^Good/ }).click(),
    ]);
    expect(graded.status()).toBe(200);
    expect((await rows(admin, user.id)).find((row) => row.word_key === 'rota').reps).toBe(1);
    const time = await admin.from('review_time_daily').select('cards').eq('user_id', user.id).single();
    expect(time.data.cards).toBe(1);

    await expect(page.getByText('a shift', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Report this card' }).click();
    await page.getByRole('textbox').last().fill('The meaning is not clear.');
    await Promise.all([
      page.waitForResponse((response) => response.url().endsWith('/api/review/report') && response.status() === 201),
      page.getByRole('button', { name: /^(Send|Report)/ }).last().click(),
    ]);
    expect((await rows(admin, user.id)).find((row) => row.word_key === 'shift').status).toBe('reported');
  } finally {
    await removeReadingLearner(admin, user);
  }
});

test('extra listening and reading: the learner adds and removes minutes; a teacher sees only numbers', async ({ page, browser }) => {
  test.setTimeout(120_000);
  const { admin, user } = await createReadingLearner(page, 'extra-minutes');
  const teacher = await acquireTestUser(admin, 'extra-minutes-teacher');
  const note = 'A private podcast about my city';
  try {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/dashboard');
    const card = page.getByTestId('extra-input');
    await expect(card.getByTestId('extra-input-total')).toHaveText('0 minutes this week · Goal: 40–60');
    await expect(card).toContainText("This is optional. You don't need it to open the next week.");
    await card.getByLabel('Minutes').fill('20');
    await card.getByLabel(/What was it about/).fill(note);
    await card.getByRole('button', { name: 'Add minutes' }).click();
    await expect(card.getByTestId('extra-input-total')).toHaveText('20 minutes this week · Goal: 40–60');
    const { data: log } = await admin.from('extra_input_log').select('skill').eq('user_id', user.id).single();
    expect(log.skill).toBe('listening');
    await expect(card.getByText('Listening or watching · 20 min')).toBeVisible();
    await expect(card.getByText(note)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    // From 40 minutes the goal is reached; the bar is full at 60.
    const more = await page.request.post('/api/extra-input', { data: { id: crypto.randomUUID(), skill: 'reading', minutes: 40 } });
    expect(more.status()).toBe(201);
    await page.reload();
    await expect(card.getByTestId('extra-input-total')).toHaveText('60 minutes this week · Goal: 40–60');
    await expect(card.getByTestId('extra-input-goal')).toHaveText('Goal reached ✓');
    await expect(card.getByTestId('extra-input-bar')).toHaveAttribute('style', /width:\s*100%/);
    await card.getByRole('button', { name: 'Remove 40 minutes: Reading' }).click();
    await expect(card.getByTestId('extra-input-total')).toHaveText('20 minutes this week · Goal: 40–60');
    await expect(card.getByTestId('extra-input-goal')).toHaveCount(0);
    const tooLong = await page.request.post('/api/extra-input', { data: { id: crypto.randomUUID(), skill: 'reading', minutes: 181 } });
    expect(tooLong.status()).toBe(400);
    await add(admin, user.id, fillers(2));
    const name = `Extra Minutes ${user.id.slice(0, 8)}`;
    expect((await admin.from('profiles').update({ full_name: name }).eq('id', user.id)).error).toBeNull();

    expect((await admin.from('profiles').update({ role: 'teacher' }).eq('id', teacher.id)).error).toBeNull();
    const context = await browser.newContext({ baseURL: new URL(page.url()).origin });
    try {
      const staff = await context.newPage();
      await signInExistingLearner(staff, teacher);
      await staff.goto('/teacher');
      await staff.getByRole('button').filter({ hasText: name }).first().click({ timeout: 10_000 });
      const numbers = staff.getByTestId('teacher-extra-practice');
      await expect(numbers).toContainText('20 min');
      await expect(numbers).toContainText('2 of 15');
      expect(await staff.content()).not.toContain(note);
      expect(await staff.content()).not.toContain('filler 0');
    } finally {
      await context.close();
    }

    // Ten entries a day: the 11th is refused with a clear message, and what the
    // learner typed is still in the form.
    for (let n = 0; n < 9; n += 1) {
      expect((await page.request.post('/api/extra-input', { data: { id: crypto.randomUUID(), skill: 'reading', minutes: 1 } })).status()).toBe(201);
    }
    await card.getByLabel('Minutes', { exact: true }).fill('15');
    await card.getByRole('button', { name: 'Add minutes' }).click();
    await expect(card.getByRole('alert')).toHaveText("You've added 10 entries today, which is the limit. You can add more tomorrow.");
    await expect(card.getByLabel('Minutes', { exact: true })).toHaveValue('15');
    expect((await admin.from('extra_input_log').delete().eq('user_id', user.id).eq('minutes', 1)).error).toBeNull();
    await page.reload();

    await card.getByRole('button', { name: 'Remove 20 minutes: Listening or watching' }).click();
    await expect(card.getByTestId('extra-input-total')).toHaveText('0 minutes this week · Goal: 40–60');
  } finally {
    await admin.from('profiles').update({ role: 'learner' }).eq('id', teacher.id);
    await admin.from('profiles').update({ full_name: null }).eq('id', user.id);
    await releaseTestUser(admin, teacher.id);
    await removeReadingLearner(admin, user);
  }
});
