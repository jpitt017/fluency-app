import { expect, test } from './helpers/isolated-test.mjs';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { weekSpeakingRecordingPath } from '../../lib/b1b2/week-speaking-recordings.mjs';
import { acquireTestUser, releaseTestUser } from '../../scripts/lib/e2e-user-pool.mjs';
import { canUseReadingGateFixture, signInExistingLearner } from './helpers/reading-gate.mjs';

const url = process.env.E2E_SUPABASE_URL;
const key = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY;
const canUseFixture = Boolean(url && key) && canUseReadingGateFixture;

/** Seed two learners' weekly takes with the admin client. No auth email is sent. */
async function fixture({ withTeacher = false } = {}) {
  const admin = createClient(url, key, { auth: { persistSession: false } });
  let learner = null;
  let other = null;
  let teacher = null;
  try {
    learner = await acquireTestUser(admin, 'week-rec-owner');
    other = await acquireTestUser(admin, 'week-rec-other');
    teacher = withTeacher ? await acquireTestUser(admin, 'week-rec-teacher') : null;
    const ownerAttemptId = randomUUID();
    const otherAttemptId = randomUUID();
    const ownerTakeId = randomUUID();
    const otherTakeId = randomUUID();
    const ownerPath = weekSpeakingRecordingPath({
      userId: learner.id, weekNumber: 1, attemptId: ownerAttemptId, takeNumber: 1, mimeType: 'audio/webm',
    });
    const otherPath = weekSpeakingRecordingPath({
      userId: other.id, weekNumber: 1, attemptId: otherAttemptId, takeNumber: 1, mimeType: 'audio/webm',
    });
    const ownerTakePath = `${learner.id}/week-speaking/1/${ownerAttemptId}/recording-${ownerTakeId}.webm`;
    const otherTakePath = `${other.id}/week-speaking/1/${otherAttemptId}/recording-${otherTakeId}.webm`;
    const audio = new Blob(['weekly speaking playback fixture'], { type: 'audio/webm' });

    if (teacher) {
      const teacherRole = await admin.from('profiles').update({ role: 'teacher' }).eq('id', teacher.id).select('id').single();
      if (teacherRole.error || !teacherRole.data) throw new Error(`Could not make teacher fixture staff: ${teacherRole.error?.message}`);
    }
    for (const path of [ownerPath, otherPath]) {
      const upload = await admin.storage.from('speaking-recordings')
        .upload(path, audio, { contentType: 'audio/webm', upsert: true });
      if (upload.error) throw upload.error;
    }
    const saved = await admin.from('week_speaking_attempts').insert([
      {
        id: ownerAttemptId,
        user_id: learner.id,
        week_number: 1,
        notes: [],
        first_recording_path: ownerPath,
        first_transcript: 'A saved first take',
        first_feedback: { summary: 'Good work' },
      },
      {
        id: otherAttemptId,
        user_id: other.id,
        week_number: 1,
        notes: [],
        first_recording_path: otherPath,
        first_transcript: 'Another learner’s take',
        first_feedback: { summary: 'Private' },
      },
    ]);
    if (saved.error) throw saved.error;
    // New keys must have an active database reservation before Storage can
    // create them; this exercises the same guard as the real capture route.
    for (const [user, takeId, path] of [[learner, ownerTakeId, ownerTakePath], [other, otherTakeId, otherTakePath]]) {
      const reserved = await admin.rpc('reserve_week_speaking_take', {
        p_user_id: user.id, p_week_number: 1, p_take_id: takeId, p_kind: 'retry', p_extension: 'webm',
        p_notes: [], p_phrases: [], p_source_take_id: null,
      });
      if (reserved.error || reserved.data?.path !== path) throw reserved.error || new Error('Wrong reserved recording key');
      const uploaded = await admin.storage.from('speaking-recordings').upload(path, audio, { contentType: 'audio/webm', upsert: false });
      if (uploaded.error) throw uploaded.error;
      const finished = await admin.rpc('finish_week_speaking_upload', { p_user_id: user.id, p_take_id: takeId, p_success: true });
      if (finished.error || finished.data !== true) throw finished.error || new Error('Could not finish recording fixture');
    }
    return { admin, learner, other, teacher, ownerAttemptId, otherAttemptId, ownerPath, otherPath, ownerTakeId, otherTakeId, ownerTakePath, otherTakePath };
  } catch (error) {
    const failures = [error];
    for (const user of [teacher, learner, other]) {
      if (!user) continue;
      try { await releaseTestUser(admin, user.id); } catch (cleanupError) { failures.push(cleanupError); }
    }
    if (failures.length > 1) throw new AggregateError(failures, 'Recording fixture setup and cleanup failed');
    throw error;
  }
}

async function cleanup(data) {
  if (!data) return;
  const failures = [];
  for (const user of [data.teacher, data.learner, data.other]) {
    if (!user) continue;
    try { await releaseTestUser(data.admin, user.id); } catch (error) { failures.push(error); }
  }
  if (failures.length) throw new AggregateError(failures, 'Could not clean every recording fixture');
}

test('a learner gets a 60-second server link for their own recording, not another learner’s', async ({ page }) => {
  test.skip(!canUseFixture, 'Isolated E2E Supabase admin credentials are unavailable.');
  test.setTimeout(180_000);
  let data;
  let ownerPage;
  try {
    data = await fixture();
    ownerPage = await page.context().newPage();
    await signInExistingLearner(ownerPage, data.learner);

    const playback = await ownerPage.request.get(`/api/week/speaking/recording/${data.ownerAttemptId}/1`, { maxRedirects: 0 });
    expect(playback.status()).toBe(302);
    expect(playback.headers().location).toMatch(/^https?:\/\//);
    expect(playback.headers().location).toMatch(/token=/);
    expect(playback.headers()['cache-control']).toContain('no-store');

    const foreign = await ownerPage.request.get(`/api/week/speaking/recording/${data.otherAttemptId}/1`, { maxRedirects: 0 });
    expect(foreign.status()).toBe(404);
    const newPlayback = await ownerPage.request.get(`/api/week/speaking/take/${data.ownerTakeId}`, { maxRedirects: 0 });
    expect(newPlayback.status()).toBe(302);
    expect(newPlayback.headers()['cache-control']).toContain('no-store');
    const newForeign = await ownerPage.request.get(`/api/week/speaking/take/${data.otherTakeId}`, { maxRedirects: 0 });
    expect(newForeign.status()).toBe(404);

    const week = await ownerPage.goto('/week/1/speaking');
    expect(week?.status()).toBe(200);
    await expect(ownerPage.locator('[data-testid^="week-speaking-recording-"]')).toHaveCount(2);
    const html = await ownerPage.content();
    expect(html).not.toContain(data.ownerPath);
    expect(html).not.toContain(data.otherPath);
    expect(html).not.toContain(data.ownerTakePath);
    expect(html).not.toContain(data.otherTakePath);
    expect(html).not.toContain('token=');
  } finally {
    if (ownerPage) await ownerPage.close();
    await cleanup(data);
  }
});

test('staff can play back another learner’s weekly recording from the teacher view', async ({ page }) => {
  test.skip(!canUseFixture, 'Isolated E2E Supabase admin credentials are unavailable.');
  test.setTimeout(180_000);
  let data;
  try {
    data = await fixture({ withTeacher: true });
    await signInExistingLearner(page, data.teacher);

    const response = await page.goto('/teacher');
    expect(response?.status()).toBe(200);
    // The exact name: beside "0d streak", "e2e-pool-1" also reads as "e2e-pool-10".
    const learnerButton = page.locator('aside button').filter({ has: page.getByText(data.learner.email.split('@')[0], { exact: true }) });
    await expect(learnerButton).toBeVisible();
    await learnerButton.click();
    await expect(page.getByRole('heading', { name: /Weekly speaking recordings/i })).toBeVisible();

    const playback = await page.request.get(`/api/week/speaking/recording/${data.ownerAttemptId}/1`, { maxRedirects: 0 });
    expect(playback.status()).toBe(302);
    expect(playback.headers().location).toMatch(/token=/);
    const newPlayback = await page.request.get(`/api/week/speaking/take/${data.ownerTakeId}`, { maxRedirects: 0 });
    expect(newPlayback.status()).toBe(302);
    expect(newPlayback.headers().location).toMatch(/token=/);
    const html = await page.content();
    expect(html).not.toContain(data.ownerPath);
    expect(html).not.toContain('token=');
  } finally {
    await cleanup(data);
  }
});

/**
 * Task 18b, bug 1: a checked first take is mirrored into
 * `week_speaking_attempts.first_recording_path` by `finish_week_speaking_check`,
 * as a `recording-<uuid>` key, not a legacy `take-<n>` key. My work used to
 * list the take *and* the mirrored attempt, and the attempt entry built
 * `/api/week/speaking/recording/<attempt>/first`, which the playback route
 * rejects (it takes '1' or '2') — one duplicate card whose audio 404ed.
 *
 * Both learners here get exactly that shape: a real take, a real check through
 * the RPC, and therefore a real mirror. The test then asserts one entry per
 * recording, every listed link plays for its owner, and the other learner's
 * link answers 403/404 rather than signing anything.
 */
async function checkedTakeFixture(admin, user, weekNumber) {
  const takeId = randomUUID();
  // The reserve RPC owns the attempt row and returns the exact key it minted,
  // so the fixture is the real flow rather than a hand-built one.
  const reserved = await admin.rpc('reserve_week_speaking_take', {
    p_user_id: user.id, p_week_number: weekNumber, p_take_id: takeId, p_kind: 'first', p_extension: 'webm',
    p_notes: [], p_phrases: [], p_source_take_id: null,
  });
  if (reserved.error) throw reserved.error;
  const attemptId = reserved.data?.attemptId;
  const path = reserved.data?.path;
  if (typeof attemptId !== 'string' || typeof path !== 'string') throw new Error('The reserve RPC did not return an attempt and key');
  const uploaded = await admin.storage.from('speaking-recordings')
    .upload(path, new Blob(['checked take playback fixture'], { type: 'audio/webm' }), { contentType: 'audio/webm' });
  if (uploaded.error) throw uploaded.error;
  const finishedUpload = await admin.rpc('finish_week_speaking_upload', { p_user_id: user.id, p_take_id: takeId, p_success: true });
  if (finishedUpload.error || finishedUpload.data !== true) throw finishedUpload.error || new Error('Could not finish recording fixture');
  const checkId = randomUUID();
  const reservedCheck = await admin.rpc('reserve_week_speaking_check', { p_user_id: user.id, p_take_id: takeId, p_check_id: checkId });
  if (reservedCheck.error) throw reservedCheck.error;
  const finishedCheck = await admin.rpc('finish_week_speaking_check', {
    p_user_id: user.id, p_check_id: checkId, p_status: 'succeeded',
    p_transcript: 'A checked first take', p_feedback: { summary: 'Clear answer.' },
  });
  if (finishedCheck.error || finishedCheck.data !== true) throw finishedCheck.error || new Error('Could not finish check fixture');
  // The mirror the bug depended on must really be there, or this test proves
  // nothing about duplicates.
  const mirrored = await admin.from('week_speaking_attempts')
    .select('first_recording_path, first_transcript').eq('id', attemptId).single();
  if (mirrored.error) throw mirrored.error;
  if (mirrored.data.first_recording_path !== path) throw new Error('Expected finish_week_speaking_check to mirror the take into the attempt');
  return { attemptId, takeId, path };
}

test('My work lists a mirrored weekly take once and plays it only for its owner', async ({ page }) => {
  test.skip(!canUseFixture, 'Isolated E2E Supabase admin credentials are unavailable.');
  test.setTimeout(180_000);
  const admin = createClient(url, key, { auth: { persistSession: false } });
  let learner = null;
  let other = null;
  let ownerPage = null;
  try {
    learner = await acquireTestUser(admin, 'my-work-owner');
    other = await acquireTestUser(admin, 'my-work-other');
    const mine = await checkedTakeFixture(admin, learner, 1);
    const theirs = await checkedTakeFixture(admin, other, 1);

    ownerPage = await page.context().newPage();
    await signInExistingLearner(ownerPage, learner);
    const portfolio = await ownerPage.goto('/portfolio');
    expect(portfolio?.status()).toBe(200);

    const take = `/api/week/speaking/take/${mine.takeId}`;
    // Exactly one entry for the checked take. The mirrored attempt row must not
    // add a second card, and the rejected `/first|/second` form must never
    // appear at all.
    await expect(ownerPage.locator(`audio[src="${take}"]`)).toHaveCount(1);
    const audioSources = await ownerPage.locator('audio[src]').evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute('src')).filter((src) => Boolean(src)));
    expect(audioSources.filter((src) => src === take)).toHaveLength(1);
    expect(audioSources.filter((src) => src.includes(mine.attemptId))).toHaveLength(0);
    for (const src of audioSources) {
      expect(src, `My work must not link a rejected playback form: ${src}`).not.toMatch(/\/(first|second)$/);
    }
    expect(new Set(audioSources).size, `duplicate recording in My work: ${audioSources.join(', ')}`).toBe(audioSources.length);

    // Plays for its owner: a private 60-second redirect, never a Storage URL in
    // the page. Following the redirect is what an <audio> element does, so the
    // audio really is served (200) rather than merely redirected.
    const playback = await ownerPage.request.get(take, { maxRedirects: 0 });
    expect(playback.status()).toBe(302);
    expect(playback.headers().location).toMatch(/token=/);
    expect(playback.headers()['cache-control']).toContain('no-store');
    const audio = await ownerPage.request.get(playback.headers().location);
    expect(audio.status(), 'the signed link must serve the recording').toBe(200);
    expect(Number((audio.headers()['content-length'] ?? '0'))).toBeGreaterThan(0);

    // Another learner's recording is not reachable from this session: the
    // request answers 404 and leaks neither audio nor a signed link.
    const foreign = await ownerPage.request.get(`/api/week/speaking/take/${theirs.takeId}`, { maxRedirects: 0 });
    expect([403, 404]).toContain(foreign.status());
    expect(foreign.headers().location ?? '').toBe('');
    await expect(ownerPage.locator(`audio[src="/api/week/speaking/take/${theirs.takeId}"]`)).toHaveCount(0);
    const html = await ownerPage.content();
    expect(html).not.toContain(theirs.path);
    expect(html).not.toContain('token=');

    // The teacher's comment on that take still lands on the one card it belongs to.
    const teacher = await acquireTestUser(admin, 'my-work-teacher');
    try {
      await admin.from('profiles').update({ role: 'teacher', full_name: 'My Work Teacher' }).eq('id', teacher.id);
      const comment = await admin.from('teacher_feedback').insert({
        owner_id: learner.id, take_id: mine.takeId, week_number: 1, kind: 'speaking',
        comment: 'Your past tense is clear here.', teacher_id: teacher.id, teacher_name: 'My Work Teacher',
      });
      if (comment.error) throw comment.error;
      await ownerPage.reload();
      await expect(ownerPage.getByTestId('portfolio-speaking').getByTestId('portfolio-teacher-feedback'))
        .toContainText('Your past tense is clear here.');
      await expect(ownerPage.locator(`audio[src="${take}"]`)).toHaveCount(1);
    } finally {
      await releaseTestUser(admin, teacher.id);
    }
  } finally {
    if (ownerPage) await ownerPage.close();
    for (const user of [learner, other]) {
      if (user) await releaseTestUser(admin, user.id);
    }
  }
});
