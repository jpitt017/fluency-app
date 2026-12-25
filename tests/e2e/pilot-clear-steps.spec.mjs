import { readFileSync } from 'node:fs';
import { test, expect } from './helpers/isolated-test.mjs';
import { canUseReadingGateFixture, createReadingLearner, removeReadingLearner } from './helpers/reading-gate.mjs';
import { goToStep, openStep } from './helpers/phone-steps.mjs';
import { weekTaskCard } from './helpers/week-tasks.mjs';
import { weekSpeakingRecordingPath } from '../../lib/b1b2/week-speaking-recordings.mjs';

/** What each page says is left to do, at 390 px. */
const details = JSON.parse(readFileSync(new URL('../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json', import.meta.url), 'utf8'));
const grammarItems = (week) => details.weeks.find((entry) => entry.number === week).grammar.practice.items;
const words = (count) => Array.from({ length: count }, (_, index) => (index % 9 === 8 ? 'home.' : 'walking')).join(' ');

test.use({ viewport: { width: 390, height: 844 } });
test.skip(!canUseReadingGateFixture, 'Needs a signed-in test learner');

/** Screenshots for the report, only when a folder is given. */
async function shot(target, name) {
  if (process.env.PILOT_SHOTS) await target.screenshot({ path: `${process.env.PILOT_SHOTS}/${name}.png` });
}

async function withLearner(page, prefix, run) {
  const { admin, user } = await createReadingLearner(page, prefix);
  const save = async (table, rows) => {
    const { error } = await admin.from(table).insert(rows);
    if (error) throw error;
  };
  try {
    await run({ admin, user, save });
  } finally {
    await removeReadingLearner(admin, user);
  }
}

test('the dashboard links to the level test until it is done, then the menu shows its result', async ({ page }) => {
  await withLearner(page, 'clear-level-test', async ({ admin, user }) => {
    const clear = await admin.from('profiles').update({ placement_result: null }).eq('id', user.id);
    expect(clear.error).toBeNull();
    await page.goto('/dashboard');
    const link = page.getByRole('link', { name: 'Do the level test →' });
    await expect(link).toHaveAttribute('href', '/onboarding/placement');
    await shot(page, '03-level-test');
    // No level before the test. The menu then says what the test said.
    const openMenu = () => page.getByRole('button', { name: /^(?:Open navigation menu|Account)$/ }).first().click();
    const menu = page.locator('#account-menu');
    await openMenu();
    await expect(menu).toContainText('Account');
    await expect(page.locator('header')).not.toContainText(/level:|B1 Low/i);
    const done = await admin.from('profiles').update({
      placement_result: { score: 12, total: 24, writing_score: null, band: 'Stage 1', completed_at: new Date().toISOString() },
    }).eq('id', user.id);
    expect(done.error).toBeNull();
    await page.goto('/dashboard');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(link).toHaveCount(0);
    await openMenu();
    await expect(menu).toContainText('Account · Your level: B1');
    await admin.from('profiles').update({ placement_result: { score: 5, total: 24, writing_score: null, band: 'Foundation' } }).eq('id', user.id);
    await page.reload();
    await openMenu();
    await expect(menu).toContainText('Account · Your level: Below B1');
    await shot(page, '03-level-in-menu');
  });
});

test('every grammar question answered: the cards say how many mistakes to fix', async ({ page }) => {
  await withLearner(page, 'clear-mistakes', async ({ user, save }) => {
    const items = grammarItems(1);
    const wrong = new Set(items.filter((item) => item.options?.some((option) => option !== item.key)).slice(0, 5).map((item) => item.id));
    expect(wrong.size).toBe(5);
    await save('week_grammar_attempts', items.map((item) => ({
      user_id: user.id, week_number: 1, item_id: item.id, correct: !wrong.has(item.id),
      answer: wrong.has(item.id) ? item.options.find((option) => option !== item.key) : item.key,
    })));
    for (const path of ['/week/1', '/dashboard']) {
      await page.goto(path);
      const card = weekTaskCard(page, 'grammar');
      await expect(card).toContainText(/In progress.*Fix 5 mistakes to finish/);
      await expect(card).not.toContainText('of 25 done');
      if (path === '/week/1') await shot(card, '01-fix-mistakes');
    }
  });
});

test('a short weekly text says how many more words it needs, and is done from 60', async ({ page }) => {
  test.setTimeout(120_000);
  await withLearner(page, 'clear-writing', async ({ admin, user, save }) => {
    // Only the paid check is replaced. The saved row is what the real route leaves.
    await page.route('**/api/writing/correct', async (route) => {
      const { text } = route.request().postDataJSON();
      const area = { score: 3, strength: 'Clear.', improvement: 'Add a detail.' };
      const areas = { content: area, communicative_achievement: area, organisation: area, language: area };
      await save('writing_submissions', {
        user_id: user.id, week_number: 1, source: 'week', body: text, word_count: text.split(/\s+/).length, status: 'evaluated',
        feedback: { summary: 'Clear.', areas }, evaluated_at: new Date().toISOString(),
      });
      await admin.from('writing_drafts').delete().eq('user_id', user.id);
      await route.fulfill({ json: {
        submissionId: null, saved: true, savingFailed: false, weekRecorded: false, modelAnswer: null, corrected: text,
        correctedAvailable: true, corrections: [], areas, notes: [], b2Upgrades: [], b2Text: text, feedback: 'Clear.', wordCountTip: null,
      } });
    });
    const flow = page.locator('#writing-practice-body [data-step-flow]');
    const box = flow.getByTestId('writing-box');
    await page.goto('/week/1/writing');
    await goToStep(flow, 'draft1');
    await expect(box).toBeVisible();
    await box.fill('I like my city.');
    await expect(page.getByText('Write 56 more words to finish this task.')).toBeVisible();
    await shot(page, '08-writing-words-needed');
    await flow.getByRole('button', { name: 'Check and save Draft 1' }).click();
    const tooShort = 'This does not count for Week 1 yet. Write 56 more words, then check it again.';
    await expect(page.getByText('Your feedback is ready, but this does not count for Week 1 yet.')).toBeVisible();
    await shot(page, '08-writing-after-check');
    await goToStep(flow, 'feedback');
    await expect(page.getByText(tooShort, { exact: true })).toBeVisible();
    await expect(page.getByText('This counts for Week 1.')).toHaveCount(0);

    await page.goto('/week/1');
    const card = weekTaskCard(page, 'writing');
    await expect(card).toContainText(/In progress.*Write 56 more words to finish/);
    await shot(card, '08-writing-card');

    // The text is back in the box, so the learner only adds to it.
    await page.goto('/week/1/writing');
    await openStep(flow, 'draft1');
    await expect(box).toHaveValue('I like my city.');

    await save('writing_submissions', { user_id: user.id, week_number: 1, source: 'week', body: words(60), word_count: 60, status: 'evaluated', feedback: {} });
    await page.goto('/week/1');
    await expect(card).toContainText('Done ✓');
  });
});

test('weekly writing that was done before stays done', async ({ page }) => {
  await withLearner(page, 'clear-writing-old', async ({ user, save }) => {
    await save('writing_submissions', { user_id: user.id, week_number: 1, source: 'week', body: 'I like my city.', word_count: 4, status: 'evaluated', feedback: {} });
    await save('week_output_submissions', { user_id: user.id, week_number: 1, skill: 'writing' });
    await page.goto('/week/1');
    await expect(weekTaskCard(page, 'writing')).toContainText('Done ✓');
  });
});

test('the end of Week 4 does not also ask the learner to finish Week 4', async ({ page }) => {
  await withLearner(page, 'clear-week-4', async ({ user, save }) => {
    const attemptId = crypto.randomUUID();
    await save('week_speaking_attempts', {
      id: attemptId, user_id: user.id, week_number: 4, first_transcript: 'A long turn.', first_feedback: { summary: 'Saved.' },
      first_recording_path: weekSpeakingRecordingPath({ userId: user.id, weekNumber: 4, attemptId, takeNumber: 1 }),
    });
    // The discussion: its last turn, and the feedback for that turn.
    const turnId = crypto.randomUUID();
    const turnPath = `${user.id}/part3/4/${turnId}.webm`;
    await save('speaking_part3_turns', {
      id: turnId, user_id: user.id, week_number: 4, turn_index: 1, status: 'ready', extension: 'webm',
      recording_path: turnPath, transcript: 'A discussion answer.', reply: 'What do you think?',
    });
    await save('speaking_attempts', {
      user_id: user.id, week_number: 4, source: 'week', audio_path: turnPath, mime_type: 'audio/webm', transcript: 'A discussion answer.',
      feedback: { partType: 'discuss_and_decide' }, status: 'evaluated',
    });
    await save('writing_submissions', { user_id: user.id, week_number: 4, source: 'week', body: words(130), word_count: 130, status: 'evaluated', feedback: {} });
    // Weeks 1 to 3 are done too, so the learner is really in Week 4.
    await save('week_output_submissions', [1, 2, 3, 4].flatMap((week) => ['speaking', 'writing'].map((skill) => ({ user_id: user.id, week_number: week, skill }))));
    await save('week_input_submissions', [1, 2, 3, 4].map((week) => ({ user_id: user.id, week_number: week, skill: 'reading' })));
    await page.goto('/dashboard');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Week 4', { timeout: 15_000 });
    await expect(page.getByText('To finish Week 4,')).toHaveCount(0);
    await page.goto('/week/4');
    await expect(page.getByRole('heading', { name: "You've done what you need for Week 4" })).toBeVisible();
    await expect(page.getByText('To finish Week 4,')).toHaveCount(0);
    if (process.env.PILOT_SHOTS) await page.screenshot({ path: `${process.env.PILOT_SHOTS}/09-week-4-end.png`, fullPage: true });
  });
});

test('rewrite items say what to do, and another correct form costs no try', async ({ page }) => {
  test.setTimeout(90_000);
  await withLearner(page, 'clear-grammar', async ({ user, save }) => {
    const practice = page.getByTestId('grammar-practice');
    const openStep = async (name) => {
      await practice.getByRole('button', { name: 'All steps', exact: true }).click();
      await practice.getByRole('navigation', { name: 'Grammar steps' }).getByRole('button', { name }).click();
    };
    const openItem = (index, total) => practice.getByRole('tab', { name: new RegExp(`^Go to item ${index + 1} of ${total}(?:, |$)`) }).click();

    await page.goto('/week/1/grammar');
    await openStep(/Fix it/);
    const fix = grammarItems(1).filter((item) => /^(Fix|Rewrite)$/.test(item.step));
    await openItem(0, fix.length);
    await expect(practice.getByText('Find the mistake, then write the sentence again correctly.')).toBeVisible();
    await openItem(fix.findIndex((item) => item.id === 'W1-R1'), fix.length);
    await expect(practice.getByText('Rewrite the sentence. Use the words in brackets.')).toBeVisible();
    await expect(practice.getByText(/Find the mistake/)).toHaveCount(0);
    await shot(page, '04-rewrite');

    // W2-G2: "would enjoy" is correct English, but this week practises "will".
    await save('week_output_submissions', ['speaking', 'writing'].map((skill) => ({ user_id: user.id, week_number: 1, skill })));
    await save('week_input_submissions', { user_id: user.id, week_number: 1, skill: 'reading' });
    const refreshed = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/week/refresh');
    await page.goto('/week/2/grammar');
    expect((await refreshed).ok()).toBe(true);
    await openStep(/Practise/);
    const gaps = grammarItems(2).filter((item) => /^(Choose|Complete|Light)$/.test(item.step));
    await openItem(gaps.findIndex((item) => item.id === 'W2-G2'), gaps.length);
    await practice.getByRole('textbox').first().fill('would enjoy');
    await practice.getByRole('button', { name: 'Check', exact: true }).click();
    await expect(practice.getByText('This is correct English, but we practise another form here.')).toBeVisible();
    await expect(practice.getByRole('button', { name: /^Check/ })).toBeVisible();
    await shot(page, '02-other-form');
  });
});

test('a Review card with a statement asks "True or false?"', async ({ page }) => {
  await withLearner(page, 'clear-true-false', async ({ user, save }) => {
    await save('error_review_cards', {
      user_id: user.id, category: 'word_choice', prompt_sentence: 'Answer this question: Marta moved to the city for a new job.',
      corrected_sentence: 'False', explanation: 'She moved to be near her family.', context_sentence: null,
      card_format: 'fix_sentence', normalized_key: 'input reading 1 clear-steps', due_at: new Date().toISOString(),
    });
    await page.goto('/review');
    await expect(page.getByText('True or false?', { exact: true })).toBeVisible();
    await expect(page.getByText('Marta moved to the city for a new job.')).toBeVisible();
    await shot(page, '11-true-or-false');
  });
});

test('offline: the page and the banner promise only what works', async ({ page, context }) => {
  await page.goto('/offline');
  await expect(page.getByRole('heading', { name: 'You are offline' })).toBeVisible();
  await expect(page.getByRole('main')).toContainText('Lessons and AI feedback need a connection.');
  await context.setOffline(true);
  await expect(page.getByRole('status').filter({ hasText: 'You are offline.' })).toBeVisible();
  await expect(page.locator('body')).not.toContainText(/already opened|previously opened|remain available/);
  await shot(page, '05-offline');
  await context.setOffline(false);
});
