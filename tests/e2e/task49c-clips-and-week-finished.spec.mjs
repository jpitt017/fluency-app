import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { assertE2ESupabaseTarget, E2E_LOCAL_PROJECT_REF } from '../../scripts/assert-e2e-supabase-target.mjs';
import { canUseReadingGateFixture, createReadingLearner, removeReadingLearner } from './helpers/reading-gate.mjs';
import { expect, test } from './helpers/isolated-test.mjs';
import { openInputQuestions } from './helpers/week-tasks.mjs';

/** The seeded local track is one second long, so both cues fit inside it. */
const CAPTIONS = `WEBVTT

00:00.200 --> 00:00.400
My grandmother had left me a small house near Inverness.

00:00.500 --> 00:00.700
It took me months to get used to the silence.
`;

test('a language question has a short clip, and only its times reach the browser', async ({ page }) => {
  // Local stack only: this adds captions to the seeded fixture track. It never
  // touches a release flag, and no hosted project can be the target.
  test.skip(process.env.E2E_SUPABASE_PROJECT_REF !== E2E_LOCAL_PROJECT_REF || !canUseReadingGateFixture, 'Needs the local listening fixture');
  const target = assertE2ESupabaseTarget(process.env);
  expect(target.projectRef).toBe(E2E_LOCAL_PROJECT_REF);
  const admin = createClient(target.projectUrl, process.env.E2E_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  const bucket = admin.storage.from('course-audio');
  const key = `e2e-fixtures/week-1-captions-${Date.now()}.vtt`;
  const { error: uploadError } = await bucket.upload(key, Buffer.from(CAPTIONS), { contentType: 'text/vtt' });
  expect(uploadError).toBeNull();
  try {
    const { error } = await admin.from('listening_audio_trials')
      .update({ captions_url: bucket.getPublicUrl(key).data.publicUrl }).eq('week', 1);
    expect(error).toBeNull();

    await page.setViewportSize({ width: 375, height: 667 });
    const response = await page.goto('/week/1/listening');
    const html = await response.text();
    // The sentence holds the answer to the gap, so it stays on the server.
    expect(html).not.toContain('get used to the silence');

    const listening = page.locator('#listening-practice');
    await openInputQuestions(listening);
    const questions = listening.locator('#listening-questions');
    const panel = questions.getByRole('tabpanel');
    const clip = panel.getByTestId('listening-clip');
    await expect(clip).toHaveCount(0); // the first question is about the whole track

    await questions.getByRole('tab').last().click();
    await expect(clip).toHaveText('Listen to the clip');
    expect((await clip.boundingBox()).height).toBeGreaterThanOrEqual(44);
    const audio = panel.locator('audio');
    await expect(audio).toHaveAttribute('src', /#t=0\.45,0\.78$/);
    await clip.click();
    // It stops at the end of its sentence, not at the end of the track.
    await expect.poll(() => audio.evaluate((element) => element.paused && element.currentTime > 0.6)).toBe(true);
    expect(await audio.evaluate((element) => element.currentTime)).toBeLessThan(0.95);
    await expect(clip).toHaveText('Listen to the clip');
  } finally {
    await admin.from('listening_audio_trials').update({ captions_url: null }).eq('week', 1);
    await bucket.remove([key]);
  }
});

test('the end of a week says what is open, what is left, and when it is finished', async ({ page }) => {
  test.skip(!canUseReadingGateFixture, 'Needs a signed-in test learner');
  test.setTimeout(120_000);
  const { admin, user } = await createReadingLearner(page, 'week-finished');
  try {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto('/week/1');
    await expect(page.getByTestId('week-can-do')).toHaveCount(0);

    // Reading, Speaking and Writing are what a week needs (docs: the unlock rule).
    const outputs = await admin.from('week_output_submissions').insert(['speaking', 'writing'].map((skill) => ({ user_id: user.id, week_number: 1, skill })));
    expect(outputs.error).toBeNull();
    // The learner's own work: a Part 2 recording and one checked piece of writing.
    const attemptId = randomUUID();
    const attempt = await admin.from('week_speaking_attempts').insert({
      id: attemptId, user_id: user.id, week_number: 1, first_recording_path: `${user.id}/week-speaking/1/${attemptId}/take-1.webm`, first_transcript: 'I moved to a new city.',
    });
    expect(attempt.error).toBeNull();
    const writing = await admin.from('writing_submissions').insert({
      user_id: user.id, week_number: 1, source: 'week', body: 'I moved to a new city.', word_count: 6, status: 'evaluated', feedback: {},
    });
    expect(writing.error).toBeNull();
    const input = await admin.from('week_input_submissions').insert({ user_id: user.id, week_number: 1, skill: 'reading' });
    expect(input.error).toBeNull();

    // One visit is enough: the page updates itself once the server opens Week 2.
    await page.goto('/week/1');
    // Only the needed tasks are done, and Speaking still has its discussion.
    const end = page.getByTestId('end-screen');
    await expect(end.getByRole('heading', { name: 'Week 2 is open' })).toBeVisible();
    await expect(end.getByText('Week 2 is open')).toHaveCount(1);
    await expect(end).not.toContainText('finished');
    await expect(end).toContainText('Your speaking discussion is still to do.');
    await expect(end).toContainText('3 tasks are still here');
    await expect(end.getByRole('link', { name: 'Go to Speaking' })).toHaveAttribute('href', '/week/1/speaking');
    await expect(page.getByTestId('week-can-do')).toContainText('Now I can');
    await expect(page.getByRole('link', { name: 'Next: Week 2 →' })).toHaveAttribute('href', '/week/2');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  } finally {
    await removeReadingLearner(admin, user);
  }
});
