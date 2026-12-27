import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect as baseExpect } from './helpers/isolated-test.mjs';
import { canUseReadingGateFixture, createReadingLearner, removeReadingLearner } from './helpers/reading-gate.mjs';
import { goToStep, itemButton } from './helpers/week-tasks.mjs';

/**
 * A correct answer is never marked wrong only because it is not our model
 * answer: weekly Fix and Rewrite, participle Fix, and Review's extra practice.
 * The routes, the database and the pages are real. This server has no working
 * AI, so an answer that needs it ends as "We couldn't check your answer".
 */
const expect = baseExpect.configure({ timeout: 20_000 });
test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, actionTimeout: 30_000 });
test.beforeEach(() => { test.setTimeout(150_000); });

async function shot(page, name) {
  if (!process.env.REVIEW_SHOTS) return;
  mkdirSync(process.env.REVIEW_SHOTS, { recursive: true });
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(process.env.REVIEW_SHOTS, `${name}.png`) });
}

async function check(page, scope, path, name = 'Check') {
  const [response] = await Promise.all([
    page.waitForResponse((res) => new URL(res.url()).pathname === path && res.request().method() === 'POST'),
    scope.getByRole('button', { name, exact: true }).click(),
  ]);
  return response.json();
}

const notice = (scope) => scope.getByTestId('open-answer-notice');

async function withLearner(page, name, body) {
  test.skip(!canUseReadingGateFixture, 'Needs a signed-in test learner');
  const { admin, user } = await createReadingLearner(page, name);
  try { await body(admin, user); } finally { await removeReadingLearner(admin, user); }
}

async function openWeek(admin, user, week) {
  const moved = await admin.from('profiles').update({ current_week: week }).eq('id', user.id).select('current_week').single();
  expect(moved.data?.current_week).toBe(week);
}

async function openFixIt(page) {
  await page.goto('/week/1/grammar');
  const grammar = page.getByTestId('grammar-practice');
  await goToStep(grammar, 4);
  await expect(grammar.getByText('Step 4 of 6 · Fix it')).toBeVisible();
  return grammar;
}

test('an unchecked weekly Fix is not a mistake, survives a reload and lets the learner go on', async ({ page }) => {
  await withLearner(page, 'fair-weekly-fix', async (admin, user) => {
    let grammar = await openFixIt(page);
    await grammar.getByRole('textbox').fill('I went to live in Leeds in 2023.');
    const body = await check(page, grammar, '/api/week/grammar/mark');
    expect('correct' in body).toBe(false);
    await expect(notice(grammar)).toContainText("We couldn't check your answer.");
    await expect(notice(grammar)).toContainText('One correct answer: I moved to Leeds in 2023.');
    await expect(grammar.getByText(/Not quite|Not yet/)).toHaveCount(0);
    await expect(itemButton(grammar, 'Next')).toBeEnabled();
    await shot(page, '1-weekly-fix-not-checked');

    const saved = await admin.from('week_grammar_attempts').select('item_id,correct').eq('user_id', user.id);
    expect(saved.data).toEqual([{ item_id: 'unchecked:W1-F1', correct: true }]);
    const cards = await admin.from('error_review_cards').select('id').eq('user_id', user.id);
    expect(cards.data).toEqual([]);

    await page.reload();
    grammar = page.getByTestId('grammar-practice');
    await goToStep(grammar, 4);
    await expect(notice(grammar)).toContainText('You wrote: I went to live in Leeds in 2023.');
    await expect(grammar.getByText(/Not quite|Not yet/)).toHaveCount(0);

    // The learner can still change it, and a proven mistake still has two tries.
    await grammar.getByRole('textbox').fill('I have moved to Leeds in 2023.');
    expect((await check(page, grammar, '/api/week/grammar/mark')).retry).toBe(true);
    await grammar.getByRole('textbox').fill('In 2023 I moved to Leeds.');
    expect((await check(page, grammar, '/api/week/grammar/mark')).correct).toBe(true);
  });
});

test('good English without the words in brackets gets another try, never "wrong"', async ({ page }) => {
  await withLearner(page, 'fair-weekly-rewrite', async () => {
    const grammar = await openFixIt(page);
    await grammar.getByRole('tab').nth(3).click();
    await expect(grammar.getByText(/still learning it\. \(since\)/)).toBeVisible();

    // The real route, with no AI: the question typed again.
    await grammar.getByRole('textbox').fill("I started learning English in 2020. I'm still learning it.");
    await check(page, grammar, '/api/week/sentence');
    await expect(notice(grammar)).toContainText('This is the same as the question. Use the words in brackets.');
    await expect(notice(grammar)).not.toContainText('One correct answer');

    // The AI has to say that a sentence is good English, so its answer is given here.
    await page.route('**/api/week/sentence', (route) => route.fulfill({ status: 200, json: { notice: {
      verdict: 'other', done: false, answer: 'I have learnt English for a few years.', correctSentence: null,
      message: 'This is correct English, but use the words in brackets.', hint: null,
    } } }));
    await grammar.getByRole('textbox').fill('I have learnt English for a few years.');
    await check(page, grammar, '/api/week/sentence');
    await expect(notice(grammar)).toContainText('This is correct English, but use the words in brackets.');
    await expect(notice(grammar)).toContainText('This did not use a try.');
    await expect(grammar.getByText(/Not quite|Not yet/)).toHaveCount(0);
    await shot(page, '2-correct-english-use-the-brackets');
  });
});

test('the other modal in a two-gap question is correct English and uses no try', async ({ page }) => {
  await withLearner(page, 'fair-weekly-modal', async (admin, user) => {
    const open = async () => {
      await page.goto('/week/3/grammar');
      const grammar = page.getByTestId('grammar-practice');
      await goToStep(grammar, 3);
      const question = grammar.getByText('___ I ___ (can / borrow) your charger?');
      for (const tab of await grammar.getByRole('tab').all()) {
        await tab.click();
        await expect(tab).toHaveAttribute('aria-selected', 'true');
        if (await question.isVisible()) break;
      }
      await expect(question).toBeVisible();
      // Opening a page works out the week again, so Week 3 is opened after it.
      await openWeek(admin, user, 3);
      return grammar.locator('#practice-item-W3-G5');
    };
    let item = await open();
    await item.getByLabel('Blank 1').fill('Could');
    await item.getByLabel('Blank 2').fill('borrow');
    await check(page, item, '/api/week/grammar/mark');
    await expect(notice(item)).toContainText('This is correct English, but use the words in brackets.');
    await expect(notice(item)).toContainText('This did not use a try.');
    await expect(notice(item)).not.toContainText('One correct answer');
    await expect(item.getByText(/Not quite|Not yet/)).toHaveCount(0);
    await shot(page, '6-other-modal');

    // A reload keeps both gaps and the message.
    item = await open();
    await expect(item.getByLabel('Blank 1')).toHaveValue('Could');
    await expect(item.getByLabel('Blank 2')).toHaveValue('borrow');
    await expect(notice(item)).toContainText('use the words in brackets');
    await item.getByLabel('Blank 1').fill('Can');
    expect((await check(page, item, '/api/week/grammar/mark')).correct).toBe(true);
    await expect(item.getByText('Full sentence: Can I borrow your charger?')).toBeVisible();
  });
});

test('signed out, a participle Fix nobody can check is not a mistake', async ({ page }) => {
  await page.goto('/labs#verb-forms');
  const section = page.locator('section#verb-forms');
  await section.getByRole('radio', { name: 'go – went – gone', exact: true }).click();
  await section.getByRole('button', { name: 'Start verb practice', exact: true }).click();
  const card = section.locator('article[data-participle-item="pp-go-f-2"]');
  await card.getByLabel('Your answer', { exact: true }).fill("He's gone shopping. He'll be back soon.");
  await check(page, card, '/api/participle/mark');
  await expect(notice(card)).toContainText("One correct answer: He's gone to the shops. He'll be back soon.");
  await expect(card.getByText(/Not quite/)).toHaveCount(0);
  await expect(section).toContainText('1 of 10 done');
  await card.scrollIntoViewIfNeeded();
  await shot(page, '3-participle-fix-not-checked');
});

test('Review extra practice: a sentence nobody can check is not a mistake', async ({ page }) => {
  await withLearner(page, 'fair-extra-practice', async (admin, user) => {
    const seeded = await admin.from('error_review_cards').insert({
      user_id: user.id, category: 'tense', prompt_sentence: "I'll tell you when I will know the results.",
      corrected_sentence: "I'll tell you when I know the results.", explanation: 'After when, use the present for the future.',
      due_at: new Date(Date.now() - 300_000).toISOString(), reps: 1, lapses: 0, interval_days: 0, stability: 1, difficulty: 5, fsrs_state: 2,
    });
    if (seeded.error) throw seeded.error;
    await page.goto('/review');
    // The practice opens with the answer, after two wrong tries.
    for (const wrong of ["I'll tell you when I will know the results.", "I tell you when I will know the results."]) {
      await page.getByLabel('Your corrected sentence').fill(wrong);
      await check(page, page, '/api/review/check-rewrite', 'Check my answer');
    }
    await page.getByRole('button', { name: /^Practise this rule/ }).click();
    const item = page.getByText(/Finish work, then phone you\. \(as soon as\)/).locator('..');
    await item.getByRole('textbox').fill("As soon as I leave the office, I'll give you a call.");
    // The same card, but its week is closed again: no answer comes back.
    await openWeek(admin, user, 1);
    expect(await check(page, item, '/api/review/practice-check')).toEqual({ error: 'This week is not open yet.' });
    await expect(item).toContainText('This week is not open yet.');
    await shot(page, '7-week-not-open');
    await openWeek(admin, user, 2);
    await check(page, item, '/api/review/practice-check');
    await expect(notice(item)).toContainText("One correct answer: I'll phone you as soon as I finish work.");
    await expect(item.getByText(/Not quite/)).toHaveCount(0);
    await item.scrollIntoViewIfNeeded();
    await shot(page, '4-extra-practice-not-checked');
  });
});

test('Review extra practice: a one-word gap names the word it practises, without "Not quite"', async ({ page }) => {
  await withLearner(page, 'fair-one-word-gap', async (admin, user) => {
    const word = await admin.from('vocab_items').select('id').eq('term', 'goal').limit(1).single();
    if (word.error) throw word.error;
    const seeded = await admin.from('vocab_cards').insert({
      user_id: user.id, vocab_item_id: word.data.id, due_at: new Date(Date.now() - 3 * 86_400_000).toISOString(),
      reps: 2, interval_days: 3, stability: 3, difficulty: 5, fsrs_state: 2, last_review_at: new Date(Date.now() - 6 * 86_400_000).toISOString(),
    });
    if (seeded.error) throw seeded.error;
    await page.goto('/review');
    await page.getByRole('button', { name: 'Show the meaning', exact: true }).click();
    await page.getByRole('button', { name: /^Practise this/ }).click();
    const item = page.getByText(/Write down one realistic ___ \(1 word\)/).locator('..');
    await item.getByRole('textbox').fill('plan');
    // "goal" is a Week 2 word. Opening a page works out the week again, so this comes after it.
    await openWeek(admin, user, 2);
    await check(page, item, '/api/review/practice-check');
    await expect(item.getByRole('status')).toContainText('The word we practise here is: goal.');
    await expect(item.getByText(/Not quite/)).toHaveCount(0);
    await item.scrollIntoViewIfNeeded();
    await shot(page, '5-one-word-gap');
  });
});
