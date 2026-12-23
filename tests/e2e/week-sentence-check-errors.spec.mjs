import { goToStep } from './helpers/week-tasks.mjs';
import { test, expect } from './helpers/isolated-test.mjs';
import { canUseReadingGateFixture, createReadingLearner, removeReadingLearner } from './helpers/reading-gate.mjs';

// A stuck action must fail with its locator call log instead of eating the
// whole test budget.
test.use({ actionTimeout: 30_000 });

/**
 * "Use it" must answer with what the learner can act on.
 *
 * A rejected check is not a failed save. The route knows the sentence count the
 * task asks for and says so; the box used to replace every one of those
 * explanations with "Sorry, we couldn't save", which reads as a broken app.
 */

/** One authored answer per week, in the task's own count, that is not the example. */
const authored = [
  {
    week: 1,
    id: 'W1-U1',
    sentences: '2 sentences',
    prompt: 'Write 2 sentences about something you used to do as a child and what you do now.',
    answer: 'I used to walk to school with my sister. Now I take the bus.',
  },
  {
    week: 2,
    id: 'W2-U1',
    sentences: '2 sentences',
    prompt: 'Write 2 sentences about one plan for next month and one thing you have already arranged.',
    answer: "I'm going to start a photography course in September. I'm meeting the teacher on Friday.",
  },
  {
    week: 3,
    id: 'W3-U1',
    sentences: '3 sentences',
    prompt: "Write 3 sentences telling a new flatmate one thing they have to do, one thing they mustn't do, and one thing they don't have to do.",
    answer: "You have to wash your dishes after dinner. You mustn't leave the front door open. You don't have to cook for everyone.",
  },
  {
    week: 4,
    id: 'W4-U1',
    sentences: '2 sentences',
    prompt: 'Write 2 sentences about a famous building or place in your town: when it was built and what happens there now.',
    answer: 'The old cinema in my town was built in 1950. Today, it is used for art classes.',
  },
];

async function openUseIt(page) {
  const grammar = page.getByTestId('grammar-practice');
  await expect(grammar.getByText(/Step \d of 6 ·/)).toBeVisible();
  await goToStep(grammar, 5);
  await expect(grammar.getByText('Step 5 of 6 · Use it')).toBeVisible();
  return grammar;
}

test('a wrong sentence count explains the count instead of reporting a failed save, and the right count saves', async ({ page }) => {
  test.skip(!canUseReadingGateFixture, 'Signed-in writing needs an isolated service-key test user');
  test.setTimeout(300_000);
  const { admin, user } = await createReadingLearner(page, 'sentence-count');
  try {
    // Open Weeks 1–4 through the real visit refresh: the route refuses a week
    // that is not open, so the box cannot be exercised without this.
    const outputs = await admin.from('week_output_submissions').insert([1, 2, 3].flatMap((week_number) => [
      { user_id: user.id, week_number, skill: 'speaking' },
      { user_id: user.id, week_number, skill: 'writing' },
    ]));
    if (outputs.error) throw outputs.error;
    const inputs = await admin.from('week_input_submissions').insert(
      [1, 2, 3].map((week_number) => ({ user_id: user.id, week_number, skill: 'reading' })),
    );
    if (inputs.error) throw inputs.error;
    const refreshed = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/week/refresh'
      && response.request().method() === 'POST', { timeout: 30_000 });
    await page.goto('/week/4');
    expect((await refreshed).ok()).toBe(true);
    const profile = await admin.from('profiles').select('current_week').eq('id', user.id).single();
    if (profile.error) throw profile.error;
    expect(profile.data.current_week).toBe(4);

    for (const entry of authored) {
      await page.goto(`/week/${entry.week}/grammar`);
      const grammar = await openUseIt(page);
      const item = grammar.getByText(entry.prompt, { exact: true }).locator('..');
      const box = item.getByRole('textbox');

      // One sentence on a two- or three-sentence task: a message that names
      // the count and what they wrote, never "Sorry, we couldn't save".
      const wrongAnswer = 'One sentence only.';
      await box.fill(wrongAnswer);
      const rejected = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/week/sentence'
        && response.request().method() === 'POST', { timeout: 30_000 });
      await item.getByRole('button', { name: 'Check', exact: true }).click();
      const rejection = await rejected;
      const rejectionBody = await rejection.json();
      expect(rejection.status(), `${entry.id}: ${JSON.stringify(rejectionBody)}`).toBe(400);
      expect(rejectionBody.error).toBe(`Write ${entry.sentences}. You wrote 1.`);
      await expect(item.getByRole('alert')).toHaveText(rejectionBody.error);
      await expect(item.getByText("Sorry, we couldn't save — please try again.")).toHaveCount(0);
      // Their text stays in the box, and the box is still editable to fix it.
      await expect(box).toHaveValue(wrongAnswer);
      await expect(box).toBeEditable();
      // A rejected count does not spend the item's check.
      const untouched = await admin.from('week_sentence_practice')
        .select('item_id').eq('user_id', user.id).eq('item_id', entry.id);
      if (untouched.error) throw untouched.error;
      expect(untouched.data, `${entry.id} spent a check on a rejected count`).toHaveLength(0);

      // The authored answer, in the task's own count, is checked and saved.
      await box.fill(entry.answer);
      const accepted = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/week/sentence'
        && response.request().method() === 'POST', { timeout: 60_000 });
      await item.getByRole('button', { name: 'Check', exact: true }).click();
      const acceptance = await accepted;
      const acceptanceBody = await acceptance.json();
      expect([200, 503], `${entry.id}: ${JSON.stringify(acceptanceBody)}`).toContain(acceptance.status());
      if (acceptance.status() === 503) {
        // CI replaces the AI provider with a refusing stub. A refusal keeps the
        // work saved and says so; it must still not claim the save failed.
        await expect(item.getByText("Sorry, we couldn't save — please try again.")).toHaveCount(0);
        await expect(item.getByRole('alert')).toHaveText(acceptanceBody.error);
        continue;
      }
      await expect(item.getByRole('region', { name: 'Your first version' })).toContainText(entry.answer);
      await expect(item.getByRole('alert')).toHaveCount(0);
      const stored = await admin.from('week_sentence_practice')
        .select('item_id').eq('user_id', user.id).eq('item_id', entry.id);
      if (stored.error) throw stored.error;
      expect(stored.data, `${entry.id} was checked but not saved`).toHaveLength(1);
      // The rejected count spent nothing: this is still the first of two
      // checks, so "Improve it" is offered and a second check is available.
      await expect(item.getByRole('button', { name: 'Improve it' })).toBeVisible();
      await expect(item.getByText('You have checked this item twice.')).toHaveCount(0);
    }
  } finally {
    await removeReadingLearner(admin, user);
  }
});

test('a copied example is a suggestion, not a failed save', async ({ page }) => {
  test.skip(!canUseReadingGateFixture, 'Signed-in writing needs an isolated service-key test user');
  test.setTimeout(180_000);
  const { admin, user } = await createReadingLearner(page, 'sentence-copied-example');
  try {
    const refreshed = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/week/refresh'
      && response.request().method() === 'POST', { timeout: 30_000 });
    await page.goto('/week/1/grammar');
    expect((await refreshed).ok()).toBe(true);

    const grammar = await openUseIt(page);
    const item = grammar.getByText(authored[0].prompt, { exact: true }).locator('..');
    await item.getByRole('button', { name: 'Show an example' }).click();
    await expect(item.getByText('I used to ride my bike to school. I walk to work now.')).toBeVisible();
    // The deployed example text verbatim: rejected as a copy, with no verdict
    // and no `first`, which is what used to read as a failed save.
    await item.getByRole('textbox').fill('I used to ride my bike to school. I walk to work now.');
    const copied = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/week/sentence'
      && response.request().method() === 'POST', { timeout: 30_000 });
    await item.getByRole('button', { name: 'Check', exact: true }).click();
    const response = await copied;
    expect(response.status()).toBe(200);
    expect(await response.json()).toEqual({
      copiedExample: true,
      message: 'Try to use your own ideas for this task.',
    });
    await expect(item.getByRole('status')).toHaveText('Try to use your own ideas for this task.');
    await expect(item.getByRole('alert')).toHaveCount(0);
    await expect(item.getByText("Sorry, we couldn't save — please try again.")).toHaveCount(0);
    const untouched = await admin.from('week_sentence_practice').select('item_id').eq('user_id', user.id);
    if (untouched.error) throw untouched.error;
    expect(untouched.data).toHaveLength(0);
  } finally {
    await removeReadingLearner(admin, user);
  }
});

test('a route failure with no explanation keeps the neutral save message', async ({ page }) => {
  test.skip(!canUseReadingGateFixture, 'Signed-in writing needs an isolated service-key test user');
  test.setTimeout(180_000);
  const { admin, user } = await createReadingLearner(page, 'sentence-neutral-fallback');
  try {
    const refreshed = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/week/refresh'
      && response.request().method() === 'POST', { timeout: 30_000 });
    await page.goto('/week/1/grammar');
    expect((await refreshed).ok()).toBe(true);

    const grammar = await openUseIt(page);
    const item = grammar.getByText(authored[0].prompt, { exact: true }).locator('..');
    // A body with no explanation of its own: the only case that keeps the
    // generic message, so the box never shows a blank alert.
    await page.route('**/api/week/sentence', async (route) => {
      await route.fulfill({ status: 503, contentType: 'application/json', body: '{}' });
    });
    await item.getByRole('textbox').fill(authored[0].answer);
    await item.getByRole('button', { name: 'Check', exact: true }).click();
    await expect(item.getByRole('alert')).toHaveText("Sorry, we couldn't save — please try again.");
  } finally {
    await removeReadingLearner(admin, user);
  }
});
