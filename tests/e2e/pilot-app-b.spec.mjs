import { expect as baseExpect, test } from './helpers/isolated-test.mjs';
import { createClient } from '@supabase/supabase-js';
import { wordClipsReleased } from '../../lib/curriculum/word-clips.mjs';
import { assertE2ESupabaseApiTarget } from '../../scripts/assert-e2e-supabase-target.mjs';
import { acquireTestUser, releaseTestUser } from '../../scripts/lib/e2e-user-pool.mjs';
import { canUseReadingGateFixture, signInExistingLearnerForE2E } from './helpers/reading-gate.mjs';
import { goToStep, openInputQuestions } from './helpers/week-tasks.mjs';

/** Findings 4, 6, 7, 18 and 30 of the pilot check, as a signed-in learner on a phone. */
const expect = baseExpect.configure({ timeout: 20_000 });
const canUseFixture = Boolean(
  process.env.E2E_SUPABASE_URL && process.env.E2E_SUPABASE_SERVICE_ROLE_KEY && canUseReadingGateFixture,
);

test.describe('pilot check fixes, group B', () => {
  let admin;
  let learner;

  test.beforeEach(async ({ page }) => {
    test.skip(!canUseFixture, 'needs the job-local Supabase stack and its user pool');
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 390, height: 844 });
    const target = assertE2ESupabaseApiTarget();
    admin = createClient(target.projectUrl, target.serviceRoleKey, { auth: { persistSession: false } });
    learner = await acquireTestUser(admin, 'pilot-app-b');
    await signInExistingLearnerForE2E(page, learner);
  });

  test.afterEach(async () => {
    if (learner) await releaseTestUser(admin, learner);
    learner = null;
  });

  const checkGrammar = async (page, region) => {
    const [response] = await Promise.all([
      page.waitForResponse((candidate) => new URL(candidate.url()).pathname === '/api/week/grammar/mark'),
      region.getByRole('button', { name: 'Check', exact: true }).click(),
    ]);
    return response.text();
  };

  test('4: a typed item in Remember gets a second try, and the first wrong one sends no answer', async ({ page }) => {
    await page.goto('/week/1/grammar');
    const grammar = page.getByTestId('grammar-practice');
    await goToStep(grammar, 6);
    const box = grammar.getByRole('textbox', { name: 'Your answer' });
    await expect(box).toHaveAccessibleDescription(/snow until I moved to Scotland/);
    await box.fill('have never seen');
    const first = await checkGrammar(page, grammar);
    expect(first).not.toMatch(/had never seen/i);
    const panel = grammar.getByRole('status').filter({ hasText: /Try again/ });
    await expect(panel).toContainText('Which tense shows that something had not happened before a moment in the past?');
    await expect(box).toBeEnabled();
    await expect(grammar.getByText(/had never seen/)).toHaveCount(0);

    // Reloading keeps the second try open and still shows no answer.
    await page.reload();
    expect(await page.content()).not.toMatch(/had never seen snow/i);
    await goToStep(grammar, 6);
    await expect(grammar.getByRole('heading', { name: 'Item 1 of 2' })).toBeVisible();
    await expect(grammar.getByText(/Try again/).first()).toBeVisible();
    await box.fill('have never seen');
    await checkGrammar(page, grammar);
    await expect(grammar.getByText('I had never seen snow until I moved to Scotland.').first()).toBeVisible();
    await expect(box).toBeDisabled();
  });

  test('6: the words step promises Listen only when every word has a recording', async ({ page }) => {
    await page.goto('/week/1/vocabulary');
    const vocabulary = page.getByRole('region', { name: 'Vocabulary practice', exact: true });
    // Week 1 has a few older recordings, and all of them once the switch is on.
    const line = wordClipsReleased(1) ? 'Read the new words for this week. Tap Listen to hear each one.' : 'Read the new words for this week.';
    await expect(vocabulary.getByText(line, { exact: true })).toBeVisible();
    if (wordClipsReleased(1)) {
      const words = vocabulary.getByRole('article');
      expect(await words.count()).toBeGreaterThan(0);
      await expect(words.getByRole('button', { name: 'Listen', exact: true })).toHaveCount(await words.count());
    } else {
      await expect(vocabulary.getByText(/Tap Listen/)).toHaveCount(0);
    }
  });

  test('7: a gap card in Review shows the full sentence and no changes line', async ({ page }) => {
    const { error } = await admin.from('error_review_cards').insert({
      user_id: learner.id, category: 'tense',
      prompt_sentence: "I promise I ___ (not / tell) anyone your secret.",
      corrected_sentence: "I promise I won't tell anyone your secret.",
      context_sentence: null, explanation: 'A promise is a decision made now, so use will.',
      due_at: new Date(Date.now() - 300_000).toISOString(), reps: 1, lapses: 0, interval_days: 0, stability: 1, difficulty: 5, fsrs_state: 2,
    });
    expect(error).toBeNull();
    await page.goto('/review');
    await expect(page.getByText('Complete the sentence without hints:')).toBeVisible();
    await page.getByRole('textbox').first().fill("won't tell");
    await page.getByRole('button', { name: /Check my answer/i }).click();
    await expect(page.getByText("Full sentence: I promise I won't tell anyone your secret.")).toBeVisible();
    await expect(page.getByText(/The changes/)).toHaveCount(0);
    await expect(page.locator('del')).toHaveCount(0);
  });

  test('18: a correct sentence keeps its capital letter and its contraction', async ({ page }) => {
    // The work of Week 1, so the visit itself opens Week 2.
    const outputs = await admin.from('week_output_submissions').insert(['speaking', 'writing'].map((skill) => ({ user_id: learner.id, week_number: 1, skill })));
    expect(outputs.error).toBeNull();
    const inputs = await admin.from('week_input_submissions').insert({ user_id: learner.id, week_number: 1, skill: 'reading' });
    expect(inputs.error).toBeNull();
    const refreshed = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/week/refresh');
    await page.goto('/week/2/grammar');
    expect((await refreshed).ok()).toBe(true);
    const grammar = page.getByTestId('grammar-practice');
    await goToStep(grammar, 3);
    await grammar.getByRole('tab', { name: /^Go to item 2 of/ }).click();
    const box = grammar.getByRole('textbox', { name: 'Your answer' });
    await expect(box).toHaveAccessibleDescription(/the landlord at ten tomorrow/);
    await box.fill('met');
    await checkGrammar(page, grammar);
    await expect(grammar.getByText(/Try again/).first()).toBeVisible();
    await box.fill('met');
    await checkGrammar(page, grammar);
    await expect(grammar.getByRole('status').filter({ hasText: "We're meeting the landlord at ten tomorrow. It's all arranged." })).toBeVisible();
    await expect(grammar.locator('mark').first()).toHaveText("We're");
  });

  test('30: a True/False reason is a sentence with the quotation on its own line', async ({ page }) => {
    await page.goto('/week/1/reading');
    const area = page.locator('#reading-practice');
    await openInputQuestions(area);
    await area.getByRole('tab', { name: /^Go to question 2 of/ }).click();
    const item = area.locator('[data-answer-item]:visible').first();
    await item.getByRole('radio', { name: 'True', exact: true }).check();
    await item.getByRole('button', { name: 'Check', exact: true }).click();
    const lines = item.getByTestId('input-choice-feedback').locator('p');
    await expect(lines.getByText('She had been there twice before, on holiday.', { exact: true })).toBeVisible();
    await expect(lines.getByText('“I had visited the UK twice on holiday.”', { exact: true })).toBeVisible();
  });
});
