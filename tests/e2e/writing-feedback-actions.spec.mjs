import { LEARNER_MESSAGES } from '../../lib/curriculum/learner-messages.mjs';
import { expect, test } from './helpers/isolated-test.mjs';

// These tests mock the writing endpoint, never the AI provider or a live DB.
// They exercise the actual Lab component even when no isolated DB is available.
const FIRST = 'I realised the change had helped me. I organised a party and chose the colour blue.';
const SECOND = `${FIRST} Since then, I have felt more confident.`;
const MODEL = 'When things changed, I found a new way to feel at home.';

function response(text, number) {
  return {
    submissionId: number === 1 ? 'first-saved' : 'second-saved', saved: true, savingFailed: false,
    weekRecorded: true, modelAnswer: MODEL,
    corrected: text, corrections: [], b2Upgrades: [], b2Text: text,
    closingNote: 'British spelling: realised, organised, colour.',
    feedback: 'Your story is clear. Watch the wording in the last sentence.',
    notes: ['Add a greeting such as "Hi Sam".', 'Check your grammar.'],
    areas: {
      content: { score: 3, strength: 'Your story is clear.', improvement: 'Watch the wording in the last sentence.' },
      communicative_achievement: { score: 3, strength: 'Your tone is clear.', improvement: 'Add a greeting such as "Hi Sam".' },
      organisation: { score: number === 1 ? 2 : 3, strength: 'Your story is in order.', improvement: 'Use "however" before the last sentence.' },
      language: { score: number === 1 ? 5 : 4, strength: 'Your meaning is clear.', improvement: 'Check your grammar.' },
    },
  };
}

async function chooseTwoNoticingPoints(writing) {
  const noticing = writing.getByRole('region', { name: 'Compare with the model' });
  await noticing.getByRole('button', { name: 'It answers every part of the task.' }).click();
  await noticing.getByRole('button', { name: 'It uses linking words to connect ideas.' }).click();
  await expect(noticing.getByText('2 selected — now improve your draft.')).toBeVisible();
}

async function openFirstDraft(page, { completeNoticing = true } = {}) {
  let count = 0;
  const calls = [];
  await page.route('**/api/writing/correct', async (route) => {
    const payload = route.request().postDataJSON();
    calls.push(payload);
    await route.fulfill({ json: response(payload.text, ++count) });
  });
  await page.goto('/labs/writing?week=1');
  const writing = page.locator('#writing');
  const box = writing.locator('textarea');
  await box.fill(FIRST);
  await expect(writing.getByRole('button', { name: 'Check and save Draft 1', exact: true })).toBeEnabled();
  await writing.getByRole('button', { name: 'Check and save Draft 1', exact: true }).click();
  await expect(writing.getByRole('region', { name: 'Model answer' })).toBeVisible();
  if (completeNoticing) await chooseTwoNoticingPoints(writing);
  return { writing, box, calls };
}

test('Draft 1 teaches exact word pairs once and hides an incomplete Corrected section', async ({ page }) => {
  const text = 'I depend of my mum. Since then, I have enjoyed living here.';
  await page.route('**/api/writing/correct', async (route) => {
    await route.fulfill({ json: {
      submissionId: 'incomplete-feedback', saved: true, savingFailed: false, weekRecorded: true,
      corrected: text, correctedAvailable: false, b2Text: text, b2Upgrades: [], closingNote: null,
      feedback: 'Fix the preposition first.', notes: [],
      developmentPoint: {
        area: 'organisation', label: 'Organisation', advice: 'P3: Add a linker.',
        reason: 'Connect the ideas clearly.',
      },
      corrections: [{
        original: 'depend of', corrected_sentence: 'depend on',
        explanation: 'P3: Use depend on, not depend of.', error_category: 'preposition',
      }],
      areas: {
        content: { score: 4, strength: 'You answer the task.', improvement: '' },
        communicative_achievement: { score: 4, strength: 'The tone fits.', improvement: '' },
        organisation: { score: 3, strength: 'The order is clear.', improvement: 'P3: Add a linker.' },
        language: { score: 3, strength: 'The meaning is clear.', improvement: '' },
      },
    } });
  });
  await page.goto('/labs/writing?week=1');
  const writing = page.locator('#writing');
  await writing.locator('textarea').fill(text);
  await writing.getByRole('button', { name: 'Check and save Draft 1', exact: true }).click();

  const fixes = writing.getByRole('region', { name: 'Fix these first' });
  await expect(fixes).toContainText('Your words:');
  await expect(fixes).toContainText('depend of');
  await expect(fixes).toContainText('→ Better:');
  await expect(fixes).toContainText('depend on');
  await expect(fixes).toContainText('In paragraph 3, use depend on, not depend of.');
  await expect(fixes).not.toContainText('Add a linker.');
  await expect(writing.getByText('P3:', { exact: false })).toHaveCount(0);
  await expect(writing.getByRole('region', { name: 'Corrected' })).toHaveCount(0);
  await expect(writing.getByText('Improve your writing', { exact: true })).toHaveCount(0);
  await expect(writing.getByRole('region', { name: 'Main points' })).toHaveCount(0);
  // A2: scores are under "More feedback" (collapsed by default).
  const moreFeedback = writing.getByRole('button', { name: 'More feedback' });
  await expect(moreFeedback).toBeVisible();
  if ((await moreFeedback.getAttribute('aria-expanded')) !== 'true') await moreFeedback.click();
  const bands = writing.getByRole('region', { name: 'How you did (estimate)' });
  for (const label of ['Did you answer the task?', 'Right style for the reader?', 'Easy to follow?', 'Grammar and words']) {
    await expect(bands.getByText(label, { exact: false })).toBeVisible();
  }
  // F2/F6: per-area "Good:" removed (only top-level verified praise remains).
  await expect(bands.getByText('Good:', { exact: true })).toHaveCount(0);
  await expect(bands.getByText('Next step:', { exact: true })).toHaveCount(0);
  await expect(bands.getByText(/Content is capped at 3/)).toHaveCount(0);
});

test('Task 44: Draft 2 shows progress first, and Better keeps the paragraphs', async ({ page }) => {
  const first = 'Dear Sam,\n\nI find a flat last year.\n\nThanks,\nAlex';
  const better = first.replace('I find', 'I found');
  let count = 0;
  await page.route('**/api/writing/correct', async (route) => {
    const { text } = route.request().postDataJSON();
    count += 1;
    await route.fulfill({ json: {
      ...response(text, count), corrected: better, correctedAvailable: true, closingNote: null,
      corrections: [{ original: 'I find', corrected_sentence: 'I found', explanation: 'Use the past simple.', error_category: 'tense' }],
      draftProgress: count === 2 ? { fixed: 5, total: 6, message: "You fixed 5 of 6. Still check: 'I find' → 'I found'." } : null,
    } });
  });
  await page.goto('/labs/writing?week=1');
  const writing = page.locator('#writing');
  const box = writing.locator('textarea');
  await box.fill(first);
  await writing.getByRole('button', { name: 'Check and save Draft 1', exact: true }).click();
  const changed = writing.getByRole('region', { name: 'Corrected' }).getByTestId('changed-text');
  await expect(changed).toBeVisible();
  expect((await changed.innerText()).replace(/ +\n/g, '\n').trim()).toBe(better);
  await expect(writing.getByTestId('draft-progress')).toHaveCount(0);

  await chooseTwoNoticingPoints(writing);
  await writing.getByRole('button', { name: 'Improve it', exact: true }).click();
  await box.fill(`${first} `.replace('last year', 'two years ago'));
  await writing.getByRole('button', { name: 'Check and save Draft 2', exact: true }).click();
  const progress = writing.getByTestId('draft-progress');
  await expect(progress).toHaveText("You fixed 5 of 6. Still check: 'I find' → 'I found'.");
  const above = await progress.evaluate((node) => node.parentElement?.firstElementChild === node);
  expect(above).toBe(true);
});

test('writing is not editable until the offline backup has been restored', async ({ page }) => {
  let releaseScripts = () => {};
  const scriptsReady = new Promise((resolve) => { releaseScripts = resolve; });
  await page.route(/\/_next\/static\/.*\.js(?:\?.*)?$/, async (route) => {
    await scriptsReady;
    await route.continue();
  });
  try {
    await page.goto('/labs/writing?week=1', { waitUntil: 'commit' });
    const writing = page.locator('#writing');
    await expect(writing.getByRole('status')).toHaveText('Loading your writing…');
    await expect(writing.locator('textarea')).toHaveCount(0);
  } finally {
    releaseScripts();
  }
  const writing = page.locator('#writing');
  const box = writing.locator('textarea');
  await expect(box).toBeVisible();
  await box.fill(FIRST);
  await expect(writing.getByRole('button', { name: 'Check and save Draft 1' })).toBeEnabled();
  await expect(box).toHaveValue(FIRST);
});

test('Draft 1 noticing offers four short choices and requires exactly two before Draft 2', async ({ page }) => {
  const { writing } = await openFirstDraft(page, { completeNoticing: false });
  const noticing = writing.getByRole('region', { name: 'Compare with the model' });
  const choices = noticing.getByRole('button');
  await expect(noticing.getByText("Compare with the model: find 2 things it does that yours doesn't", { exact: true })).toBeVisible();
  await expect(choices).toHaveCount(4);
  await expect(writing.getByRole('button', { name: 'Improve it', exact: true })).toBeDisabled();
  await expect(writing.getByRole('button', { name: 'Write Draft 2', exact: true })).toBeDisabled();

  await choices.nth(0).click();
  await expect(noticing.getByText('1 of 2 selected')).toBeVisible();
  await expect(writing.getByRole('button', { name: 'Improve it', exact: true })).toBeDisabled();
  await choices.nth(2).click();
  await expect(noticing.getByText('2 selected — now improve your draft.')).toBeVisible();
  await expect(writing.getByRole('button', { name: 'Improve it', exact: true })).toBeEnabled();
  await expect(writing.getByRole('button', { name: 'Write Draft 2', exact: true })).toBeEnabled();
  await expect(choices.nth(1)).toBeDisabled();
  await expect(choices.nth(3)).toBeDisabled();
});

test('model Improve it copies Draft 1, scrolls and focuses; completion has truthful labels and no empty editor', async ({ page }) => {
  const { writing, box, calls } = await openFirstDraft(page);
  const feedback = writing.getByTestId('writing-feedback');
  await expect(feedback.getByText('No corrections needed', { exact: true })).toBeVisible();
  await expect(feedback.getByRole('region', { name: 'Corrected' })).toContainText(FIRST);
  await expect(feedback.getByRole('region', { name: 'Corrected' }).locator('mark')).toHaveCount(0);
  await expect(feedback.getByRole('region', { name: 'Your text at B2' })).toHaveCount(0);
  await expect(feedback.getByText('Highlighted words are the changes.')).toHaveCount(0);
  // A2: closing note is under "More feedback" (collapsed by default).
  const moreFeedback = feedback.getByRole('button', { name: 'More feedback' });
  if (await moreFeedback.count() > 0 && (await moreFeedback.getAttribute('aria-expanded')) !== 'true') await moreFeedback.click();
  await expect(feedback.getByTestId('closing-note')).toContainText('realised, organised, colour');
  await expect(writing.getByText(/Watch the wording|Add a greeting|Check your grammar/)).toHaveCount(0);
  // Area notes are evidence for the estimated band, not a second copy of the
  // development point. Only an authored, content-checked next step is shown.
  await expect(writing.getByText('Use "however" before the last sentence.')).toHaveCount(0);

  // An empty editing box must be filled from the learner's saved Draft 1, not the model.
  await box.fill('');
  const model = writing.getByRole('region', { name: 'Model answer' });
  await model.getByRole('button', { name: 'Improve it', exact: true }).click();
  await expect(box).toHaveValue(FIRST);
  await expect(box).toBeFocused();
  await expect(box).toBeInViewport();
  await expect(writing.getByText('Your Draft 1 is in the box. Change it, then press Check improved draft.', { exact: true })).toBeVisible();
  await expect(writing.getByText('The button is called “Check and save Draft 2”.', { exact: true })).toBeVisible();
  await expect(model.getByRole('button', { name: 'Improve it', exact: true })).toHaveCount(0);

  // Draft 2 has exactly three task-derived self-check ticks. Unticked items
  // show one-line reminders but never disable submission.
  const selfCheck = writing.getByRole('region', { name: 'Draft 2 self-check' });
  await expect(selfCheck.getByRole('checkbox')).toHaveCount(3);
  await expect(selfCheck.getByText(/^Reminder:/)).toHaveCount(3);
  await expect(writing.getByRole('button', { name: 'Check and save Draft 2', exact: true })).toBeEnabled();
  await selfCheck.getByRole('checkbox').first().check();
  await expect(selfCheck.getByText(/^Reminder:/)).toHaveCount(2);
  await expect(writing.getByRole('button', { name: 'Check and save Draft 2', exact: true })).toBeEnabled();

  await writing.getByRole('button', { name: 'Check and save Draft 2', exact: true }).click();
  await expect(writing.getByRole('alert')).toContainText('Draft 2 is the same as Draft 1. Change one thing, then check again.');
  expect(calls).toHaveLength(1);

  await box.fill(SECOND);
  await writing.getByRole('button', { name: 'Check and save Draft 2', exact: true }).click();
  await expect.poll(() => calls.length).toBe(2);
  expect(calls[1].revisedFrom).toBe('first-saved');
  const bands = writing.getByTestId('band-changes');
  await expect(bands.getByText('Went up: Easy to follow?: 2 → 3', { exact: true })).toBeVisible();
  await expect(bands.getByText('Went down: Grammar and words: 5 → 4', { exact: true })).toBeVisible();
  await expect(bands.getByText(/Stayed the same: Did you answer the task\?: 3 → 3/)).toBeVisible();
  await expect(bands.locator('p').filter({ hasText: /^Went up:/ })).not.toContainText('Grammar and words: 5 → 4');
  const done = writing.getByTestId('revision-complete');
  await expect(done).toHaveText('Done ✓ Both drafts are saved — see them in My work');
  await expect(done.getByRole('link', { name: 'My work' })).toHaveAttribute('href', '/portfolio');
  await expect(writing.locator('textarea')).toHaveCount(0);
  await expect(writing.getByRole('button', { name: /Check and save Draft/ })).toHaveCount(0);
  await expect(model.getByRole('button', { name: 'Improve it', exact: true })).toHaveCount(0);
  await writing.getByRole('tab', { name: 'Draft 1' }).click();
  await expect(model.getByRole('button', { name: 'Improve it', exact: true })).toHaveCount(0);
});

test('Improve it never silently replaces text typed after Draft 1', async ({ page }) => {
  const { writing, box } = await openFirstDraft(page);
  const newer = `${FIRST} An extra paragraph I want to keep.`;
  await box.fill(newer);
  page.once('dialog', (dialog) => dialog.dismiss());
  await writing.getByRole('region', { name: 'Model answer' }).getByRole('button', { name: 'Improve it' }).click();
  await expect(box).toHaveValue(newer);
  await expect(writing.getByText('Your text is still in the box. Change it, then press Check and save Draft 2.', { exact: true })).toBeVisible();
  await expect(writing.getByRole('button', { name: 'Check and save Draft 2' })).toBeEnabled();
});

test('confirming replacement explicitly restores Draft 1', async ({ page }) => {
  const { writing, box } = await openFirstDraft(page);
  await box.fill(`${FIRST} An unfinished new paragraph.`);
  page.once('dialog', (dialog) => dialog.accept());
  await writing.getByRole('region', { name: 'Model answer' }).getByRole('button', { name: 'Improve it' }).click();
  await expect(box).toHaveValue(FIRST);
  await expect(writing.getByText('Your Draft 1 is in the box. Change it, then press Check improved draft.', { exact: true })).toBeVisible();
});

test('a failed save stays on Draft 1 and does not show the saved completion message', async ({ page }) => {
  await page.route('**/api/writing/correct', async (route) => {
    const { text } = route.request().postDataJSON();
    await route.fulfill({ json: { ...response(text, 1), saved: false, savingFailed: true, submissionId: null } });
  });
  await page.goto('/labs/writing?week=1');
  const writing = page.locator('#writing');
  const box = writing.locator('textarea');
  await box.fill(FIRST);
  await writing.getByRole('button', { name: 'Check and save Draft 1' }).click();
  await expect(writing.getByRole('alert')).toContainText(LEARNER_MESSAGES.saveFailed);
  await expect(box).toHaveValue(FIRST);
  await expect(writing.getByRole('button', { name: 'Check and save Draft 1' })).toBeEnabled();
  await expect(writing.getByTestId('revision-complete')).toHaveCount(0);
  await expect(writing.getByText('This counts for Week 1.', { exact: true })).toHaveCount(0);
  await expect(writing.getByRole('region', { name: 'Model answer' }).getByRole('button', { name: 'Improve it' })).toHaveCount(0);
});

test('an offline draft is restored on reload without a hydration error', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await page.addInitScript((text) => {
    localStorage.setItem('fluency:writing-draft:week:1', JSON.stringify({ text, planNotes: [], updatedAt: new Date().toISOString() }));
  }, FIRST);
  await page.goto('/labs/writing?week=1');
  const writing = page.locator('#writing');
  await expect(writing.locator('textarea')).toHaveValue(FIRST);
  await expect(writing.getByRole('button', { name: 'Check and save Draft 1' })).toBeEnabled();
  expect(errors.filter((message) => /hydrat/i.test(message))).toEqual([]);
});

test('capital-only corrections are shown without inventing B2 upgrades', async ({ page }) => {
  await page.route('**/api/writing/correct', async (route) => {
    const { text } = route.request().postDataJSON();
    await route.fulfill({ json: { ...response(text, 1), corrected: text.toUpperCase(), b2Text: text.toUpperCase() } });
  });
  await page.goto('/labs/writing?week=1');
  const writing = page.locator('#writing');
  await writing.locator('textarea').fill(FIRST);
  await writing.getByRole('button', { name: 'Check and save Draft 1' }).click();
  const feedback = writing.getByTestId('writing-feedback');
  await expect(feedback.getByText('No corrections needed', { exact: true })).toHaveCount(0);
  await expect(feedback.getByRole('region', { name: 'Corrected' })).toBeVisible();
  await expect(feedback.getByRole('region', { name: 'Corrected' }).locator('mark').first()).toBeVisible();
  await expect(feedback.getByRole('region', { name: 'Your text at B2' })).toHaveCount(0);
  await expect(feedback.getByText('Highlighted words are the changes.')).toBeVisible();
});

test('a successful check clears the local backup and cancels the pending autosave', async ({ page }) => {
  await openFirstDraft(page);
  const storedDraft = () => page.evaluate(() => localStorage.getItem('fluency:writing-draft:week:1'));
  expect(await storedDraft()).toBeNull();
  // The draft debounce is 1.2s. It must not write the submitted draft again.
  await page.waitForTimeout(1500);
  expect(await storedDraft()).toBeNull();
});

test('a refused fix that may point at a mistake never says "No corrections needed"', async ({ page }) => {
  await page.route('**/api/writing/correct', async (route) => {
    const { text } = route.request().postDataJSON();
    await route.fulfill({ json: { ...response(text, 1), possibleMistake: true } });
  });
  await page.goto('/labs/writing?week=1');
  const writing = page.locator('#writing');
  await writing.locator('textarea').fill(FIRST);
  await writing.getByRole('button', { name: 'Check and save Draft 1' }).click();
  const feedback = writing.getByTestId('writing-feedback');
  await expect(feedback.getByText("We didn't find anything we're sure about. Read your text once more.", { exact: true })).toBeVisible();
  await expect(feedback.getByText('No corrections needed', { exact: true })).toHaveCount(0);
  await expect(feedback.getByRole('region', { name: 'Corrected' })).toContainText(FIRST);
});
