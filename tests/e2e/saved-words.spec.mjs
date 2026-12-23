import { readFileSync } from 'node:fs';
import { expect, test } from './helpers/isolated-test.mjs';
import { answerReadingAndFinish, canUseReadingGateFixture, createReadingLearner, removeReadingLearner, signInExistingLearner } from './helpers/reading-gate.mjs';
import { acquireTestUser, releaseTestUser } from '../../scripts/lib/e2e-user-pool.mjs';
import { textTokens } from '../../lib/curriculum/word-text.mjs';

/** Task 49 · Phase 6: tap a word to save it for Review. */
const details = JSON.parse(readFileSync('supabase-b1-b2/content/curriculum/weeks-01-04-details.json', 'utf8'));
const reading = details.reading.weeks[0].text;
const script = details.listening.weeks[0].script;
const place = (text, word, before = '') => textTokens(text).find((token) => token.text === word && text.slice(0, token.start).endsWith(before)).index;
const used = place(reading, 'used', 'to get ');
const rained = place(reading, 'rained');

const phone = { width: 375, height: 812 };
const panel = (page) => page.getByTestId('save-word-panel');
const word = (page, index) => page.getByTestId('reading-text-panel').locator(`span[data-word="${index}"]`);
/** The learner's saved words, without the Words to know. */
const rows = async (admin, userId) => {
  const { data, error } = await admin.from('learner_extra_words').select('id,term,sentence,meaning,meaning_source,status,source').eq('user_id', userId).eq('source', 'personal').order('created_at');
  expect(error).toBeNull();
  return data;
};
async function openReading(page) {
  await page.goto('/week/1/reading');
  await page.getByRole('button', { name: /Read and answer/ }).first().click();
  await expect(page.getByTestId('reading-text-panel')).toBeVisible();
}
const save = async (page, index) => {
  await word(page, index).click();
  await panel(page).getByRole('button', { name: 'Save word' }).click();
};

test('a visitor who taps a word is asked to sign in, and sees no hint', async ({ page }) => {
  test.skip(!canUseReadingGateFixture, 'Needs the test database');
  await page.setViewportSize(phone);
  await openReading(page);
  await expect(page.getByTestId('save-word-hint')).toHaveCount(0);
  await word(page, used).click();
  await expect(panel(page).getByRole('link', { name: 'Sign in to save words' })).toHaveAttribute('href', '/login?next=/week/1/reading');
  await expect(panel(page).getByRole('button', { name: 'Save word' })).toHaveCount(0);
  expect((await page.request.post('/api/week/saved-words', { data: { action: 'save', week: 1, skill: 'reading', position: used } })).status()).toBe(401);
});

test.describe('signed in', () => {
  test.skip(!canUseReadingGateFixture, 'Needs a signed-in test learner');

  test('on a phone: tap, save, undo, no names, and no place for a word on its way to Review', async ({ page }) => {
    test.setTimeout(90_000);
    const { admin, user } = await createReadingLearner(page, 'save-word');
    try {
      await page.setViewportSize(phone);
      await openReading(page);
      await expect(page.getByTestId('save-word-hint')).toContainText('Tap a word to save it for Review.');

      // A course word reaches Review through Vocabulary, so nothing is saved.
      await word(page, used).click();
      await expect(panel(page).getByTestId('word-on-the-way')).toHaveText("“get used to” is a course word. It goes into Review when you answer its question in Week 1 Vocabulary. It doesn't use one of your 5 saved words.");
      await expect(panel(page).getByRole('link', { name: 'Week 1 Vocabulary' })).toHaveAttribute('href', '/week/1/vocabulary');
      await expect(panel(page).getByRole('button', { name: 'Save word' })).toHaveCount(0);
      const course = await page.request.post('/api/week/saved-words', { data: { action: 'save', week: 1, skill: 'reading', position: used } });
      expect(await course.json()).toMatchObject({ word: null, refused: 'practice', count: 0 });
      await panel(page).getByRole('button', { name: 'Close' }).click();

      // An ordinary word: its meaning waits for the questions, on the page and
      // in what the server sends.
      await word(page, rained).click();
      await expect(panel(page)).toContainText('it rained nearly every day.');
      await expect(panel(page)).toContainText('You have saved 0 of 5 words this week.');
      const above = async () => { const at = await word(page, rained).boundingBox(); return at.y + at.height <= (await panel(page).boundingBox()).y; };
      await expect.poll(above).toBe(true);
      for (const button of await panel(page).getByRole('button').all()) expect((await button.boundingBox()).height).toBeGreaterThanOrEqual(44);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      const answer = page.waitForResponse('**/api/week/saved-words');
      await panel(page).getByRole('button', { name: 'Save word' }).click();
      expect((await (await answer).json()).word).toMatchObject({ term: 'rained', meaning: null });
      await expect(panel(page)).toContainText("You'll see the meaning when you finish the questions.");
      // The panel is taller now; the tapped word is still above it.
      await expect.poll(above).toBe(true);
      expect(await rows(admin, user.id)).toMatchObject([{ term: 'rained', meaning: null, status: 'active', source: 'personal' }]);

      // The same card opens after a reload, and can be taken out.
      await panel(page).getByRole('button', { name: 'Close' }).click();
      await openReading(page);
      await word(page, rained).click();
      await expect(panel(page)).toContainText('Saved ✓');
      await panel(page).getByRole('button', { name: 'Remove word' }).click();
      await expect(panel(page)).toContainText('You have saved 0 of 5 words this week.');

      // Undo stands next to Close straight after saving, and gives the place back.
      await panel(page).getByRole('button', { name: 'Save word' }).click();
      await panel(page).getByRole('button', { name: 'Undo' }).click();
      await expect(panel(page)).toContainText('You have saved 0 of 5 words this week.');
      expect(await rows(admin, user.id)).toEqual([]);
      await page.keyboard.press('Escape');
      await expect(panel(page)).toHaveCount(0);

      await word(page, place(reading, 'Seville')).click();
      await expect(panel(page)).toContainText("You can't save the names of people and places.");
      await expect(panel(page).getByRole('button', { name: 'Save word' })).toHaveCount(0);
      const forced = await page.request.post('/api/week/saved-words', { data: { action: 'save', week: 1, skill: 'reading', position: place(reading, 'Seville') } });
      expect(await forced.json()).toMatchObject({ word: null, refused: 'name' });
      await panel(page).getByRole('button', { name: 'Close' }).click();

      // An amber word keeps its small meaning box. This one is a Word to know,
      // so it goes into Review with the score, not as a saved word.
      const text = page.getByTestId('reading-text-panel');
      await text.getByRole('button', { name: 'colleague' }).click();
      await page.getByRole('dialog', { name: 'Meaning of colleague' }).getByRole('button', { name: 'Save word' }).click();
      await expect(panel(page).getByTestId('word-on-the-way')).toContainText('It goes into Review when you finish the questions and see your score.');
      await panel(page).getByRole('button', { name: 'Close' }).click();

      // The whole phrase is saved, with the course's own meaning.
      await text.getByRole('button', { name: 'give up' }).click();
      await page.getByRole('dialog', { name: 'Meaning of give up' }).getByRole('button', { name: 'Save word' }).click();
      await panel(page).getByRole('button', { name: 'Save word' }).click();
      await expect(panel(page)).toContainText('Saved ✓');
      expect(await rows(admin, user.id)).toMatchObject([{ term: 'give up', meaning_source: 'course' }]);
      await expect(panel(page).getByText('Made with AI')).toHaveCount(0);

      // Finished: saving the Word to know puts it into Review now, and the five
      // saved places are untouched.
      await answerReadingAndFinish(page, 1);
      const known = await page.request.post('/api/week/saved-words', { data: { action: 'save', week: 1, skill: 'reading', position: place(reading, 'colleague') } });
      expect(await known.json()).toMatchObject({ word: null, refused: 'in_review', count: 1 });
      await openReading(page);
      await text.getByRole('button', { name: 'colleague' }).click();
      await page.getByRole('dialog', { name: 'Meaning of colleague' }).getByRole('button', { name: 'Save word' }).click();
      await expect(panel(page).getByTestId('word-on-the-way')).toHaveText('“colleague” is already in Review.');
    } finally {
      await removeReadingLearner(admin, user);
    }
  });

  test('five saved words a week, with the keyboard too', async ({ page }) => {
    test.setTimeout(90_000);
    const { admin, user } = await createReadingLearner(page, 'save-word-limit');
    try {
      const words = ['ready', 'studied', 'visited', 'living', 'different', 'weather'];
      const saved = await Promise.all(words.map((name) => page.request.post('/api/week/saved-words', { data: { action: 'save', week: 1, skill: 'reading', position: place(reading, name) } })));
      const answers = await Promise.all(saved.map((response) => response.json()));
      expect(answers.filter((answer) => answer.word)).toHaveLength(5);
      expect(answers.filter((answer) => answer.refused === 'limit')).toHaveLength(1);
      expect(await rows(admin, user.id)).toHaveLength(5);

      await openReading(page);
      const first = page.getByTestId('reading-text-panel').locator('span[data-word]').first();
      await first.focus();
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('Enter');
      await expect(panel(page)).toContainText("You've saved 5 words this week, which is the limit.");
      await expect(panel(page).getByRole('button', { name: 'Save word' })).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(page.locator('span[data-word="2"]')).toBeFocused();
    } finally {
      await removeReadingLearner(admin, user);
    }
  });

  test('an AI meaning is labelled and can be reported; if the AI fails the word stays', async ({ page }) => {
    test.setTimeout(90_000);
    const { admin, user } = await createReadingLearner(page, 'save-word-ai');
    try {
      await page.setViewportSize(phone);
      await answerReadingAndFinish(page, 1);
      await openReading(page);
      const position = rained;

      // The provider is not reachable in tests, so this is a real failure.
      await save(page, position);
      await expect(panel(page)).toContainText("We couldn't get the meaning. Your word and its sentence are saved.", { timeout: 30_000 });
      await expect(panel(page).getByRole('button', { name: 'Get the meaning' })).toBeVisible();
      expect(await rows(admin, user.id)).toMatchObject([{ term: 'rained', meaning: null, status: 'active' }]);

      // The learner asks again, and this time an answer is stored.
      await page.route('**/api/week/saved-words', async (route) => {
        if (route.request().postDataJSON().action !== 'meaning') return route.continue();
        const { id } = route.request().postDataJSON();
        expect((await admin.from('learner_extra_words').update({ term: 'rain', word_key: 'rain', meaning: 'fall from the sky as water', meaning_es: 'llover', meaning_source: 'ai' }).eq('id', id)).error).toBeNull();
        return route.fulfill({ json: { supported: true, problem: null, word: { id, term: 'rain', sentence: 'It rained.', start: position, end: position, status: 'active', meaning: 'fall from the sky as water', es: 'llover', ai: true, tried: true } } });
      });
      await panel(page).getByRole('button', { name: 'Get the meaning' }).click();
      await expect(panel(page)).toContainText('fall from the sky as water');
      await expect(panel(page)).toContainText('llover');
      await expect(panel(page).getByText('Made with AI')).toBeVisible();

      // Opening it later reads the stored meaning and never asks the AI again.
      await page.unroute('**/api/week/saved-words');
      const asked = [];
      page.on('request', (request) => { if (request.url().endsWith('/api/week/saved-words')) asked.push(request.postDataJSON().action); });
      await openReading(page);
      await word(page, position).click();
      await expect(panel(page)).toContainText('fall from the sky as water');
      expect(asked).toEqual([]);

      const card = await page.request.get('/review');
      expect(await card.text()).toContain('fall from the sky as water');
      await panel(page).getByRole('button', { name: 'Report this card' }).click();
      await panel(page).getByRole('button', { name: 'The Spanish is wrong' }).click();
      await expect(panel(page)).toContainText('Thank you. A teacher will check this card.');
      expect((await rows(admin, user.id))[0].status).toBe('reported');
      const { data: reports } = await admin.from('issue_reports').select('message').eq('user_id', user.id);
      expect(reports[0].message).toContain('(made with AI)');
    } finally {
      await removeReadingLearner(admin, user);
    }
  });

  test('a closed transcript gives no words; an open one does; My work lists and removes them', async ({ page, browser }) => {
    test.setTimeout(120_000);
    const { admin, user } = await createReadingLearner(page, 'save-word-listening');
    const other = await acquireTestUser(admin, 'save-word-other');
    const position = place(script, 'bank');
    const request = { data: { action: 'save', week: 1, skill: 'listening', position } };
    try {
      const closed = await page.request.post('/api/week/saved-words', request);
      expect(closed.status()).toBe(403);
      expect(await closed.text()).not.toContain('bank');
      expect(await rows(admin, user.id)).toEqual([]);

      for (const question of details.listening.weeks[0].questions) {
        const mark = await page.request.post('/api/week/input/mark', { data: { week: 1, skill: 'listening', id: question.id, answer: question.options?.length ? question.options[0] : 'get used to' } });
        expect(mark.ok()).toBe(true);
        if (!question.options?.length) await page.request.post('/api/week/input/mark', { data: { week: 1, skill: 'listening', id: question.id, answer: 'get used to' } });
      }
      await page.goto('/week/1/listening');
      await page.getByRole('button', { name: /After you listen/ }).first().click();
      await page.getByText('Go further (3–4 min)', { exact: true }).click();
      await expect(page.getByTestId('save-word-hint')).toBeVisible();
      await page.locator(`span[data-word="${position}"]`).click();
      await panel(page).getByRole('button', { name: 'Save word' }).click();
      await expect(panel(page)).toContainText('Saved ✓');
      const [saved] = await rows(admin, user.id);
      expect(saved).toMatchObject({ term: 'bank', sentence: "I used to work in a bank in the city, and I'd leave home at seven every morning." });

      // Another learner can neither see it nor take it out.
      const context = await browser.newContext({ baseURL: new URL(page.url()).origin });
      try {
        const page2 = await context.newPage();
        await signInExistingLearner(page2, other);
        await page2.goto('/portfolio');
        await expect(page2.getByTestId('portfolio-saved-words')).toContainText('No saved words yet.');
        const remove = await page2.request.post('/api/week/saved-words', { data: { action: 'remove', id: saved.id } });
        expect(await remove.json()).toMatchObject({ removed: false });
        expect((await page2.request.post('/api/week/saved-words', { data: { action: 'look', id: saved.id } })).status()).toBe(404);
      } finally {
        await context.close();
      }

      await page.goto('/portfolio');
      const list = page.getByTestId('portfolio-saved-words');
      await expect(list).toContainText('I used to work in a bank');
      await list.getByRole('button', { name: 'Remove bank' }).click();
      await expect(list).toContainText('No saved words yet.');
      expect(await rows(admin, user.id)).toEqual([]);
    } finally {
      await releaseTestUser(admin, other.id);
      await removeReadingLearner(admin, user);
    }
  });
});
