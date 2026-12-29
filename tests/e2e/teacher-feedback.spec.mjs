import { expect, test } from './helpers/isolated-test.mjs';
import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';
import { releaseTestUser } from '../../scripts/lib/e2e-user-pool.mjs';

/**
 * 0101 · teacher feedback on one piece of learner work.
 *
 * The learner half runs through the real pages: "Teacher feedback from …" on the
 * piece of work, the dashboard badge while it is unseen, and the badge clearing
 * once the learner has actually been shown the comment.
 *
 * The teacher half runs through the real write route (`POST
 * /api/teacher/feedback` → `teacher_add_feedback()`), with the browser signed in
 * as the learner and the teacher's own session passed as the `sb-…-auth-token`
 * cookie, so the route authenticates as that teacher. No service-role client
 * writes feedback: that would bypass the staff gate this feature depends on.
 *
 * Seeded rows are written with the service key because a test cannot complete a
 * real speaking take or an AI-evaluated writing task; everything the assertions
 * look at is produced by the app itself.
 */

const url = process.env.E2E_SUPABASE_URL;
const key = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY;

test.setTimeout(120_000);

const LEARNER_EMAIL = 'teacher-feedback-e2e-learner@example.test';
const TEACHER_EMAIL = 'teacher-feedback-e2e-teacher@example.test';
// The teacher's pages list every learner, and other specs' learners have the same
// kind of work. So each row is found by this learner's name and its title.
const LEARNER_NAME = 'E2E Learner';
const PASSWORD = 'teacher-feedback-e2e-password';
const CHUNK = 'comment waiting for the learner';
// 500 characters exactly: the longest comment the database will store.
const LONG_COMMENT = `Week 4 writing: ${'clear, well organised sentences with a good range of linkers. '.repeat(9)}`.slice(0, 500);

async function signIn(page, email) {
  await page.goto('/login');
  await page.getByLabel(/Email/i).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: /Sign in/i }).click();
  await page.waitForURL(/\/dashboard|\/labs/);
}

/** The raw access-token cookie value the app (and @supabase/ssr) reads back. */
async function tokenCookie(page) {
  const cookies = await page.context().cookies();
  const cookie = cookies.find((item) => /^sb-.*-auth-token$/.test(item.name));
  expect(cookie, 'the signed-in session cookie').toBeTruthy();
  return cookie.value;
}

/**
 * Make sure the two accounts exist, without sending any auth email: a real
 * sign-up queues a confirmation message and this job must never mail anyone.
 * A test user from a previous run is reused rather than duplicated.
 */
async function ensureUser(admin, email, metadata) {
  const { data: created, error } = await admin.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
    // Task 47: adult accounts (18+), so the confirmation banner stays away.
    user_metadata: { ...metadata, adult_confirmed_at: '2026-01-01T00:00:00.000Z', adult_confirmation_version: 1 },
  });
  if (!error) return created.user;
  const { data: list, error: listError } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (listError) throw listError;
  const existing = list.users.find((user) => user.email === email);
  if (!existing) throw error;
  return existing;
}

test('teacher comments on writing and a Part 3 turn, and the learner sees them', async ({ page }) => {
  test.skip(!url || !key, 'the isolated E2E project is required');
  const admin = createClient(url, key, { auth: { persistSession: false } });

  const learner = await ensureUser(admin, LEARNER_EMAIL, { full_name: LEARNER_NAME });
  const teacher = await ensureUser(admin, TEACHER_EMAIL, { full_name: 'E2E Teacher' });
  await admin.from('profiles').update({ role: 'teacher', full_name: 'E2E Teacher' }).eq('id', teacher.id);
  // A reused account must start with no marker and no stale work, or the
  // badge assertions below would depend on a previous run.
  await admin.from('profiles').update({ full_name: LEARNER_NAME, teacher_feedback_seen_at: null }).eq('id', learner.id);
  await admin.from('teacher_feedback').delete().eq('owner_id', learner.id);
  await admin.from('error_review_cards').delete().eq('user_id', learner.id);
  await admin.from('learner_errors').delete().eq('user_id', learner.id);
  await admin.from('writing_submissions').delete().eq('user_id', learner.id);
  await admin.from('speaking_part3_turns').delete().eq('user_id', learner.id);
  await admin.from('speaking_attempts').delete().eq('user_id', learner.id);

  // 0101 pieces: one evaluated writing, one saved Part 3 turn. Both are rows
  // the page loads through the learner's own RLS.
  const writing = await admin
    .from('writing_submissions')
    .insert({
      user_id: learner.id,
      body: 'I have 25 years and I go to work by bike every day.',
      word_count: 12,
      week_number: 4,
      source: 'week',
      status: 'evaluated',
      evaluated_at: new Date().toISOString(),
      feedback: {
        corrections: [{
          original: 'I have 25 years',
          corrected_sentence: 'I am 25 years old',
          error_category: 'word_choice',
          explanation: 'Age uses be, not have.',
          severity: 'moderate',
        }],
      },
    })
    .select('id')
    .single();
  if (writing.error) throw writing.error;

  // Week 4, not 7: a learner can only open a published week, and 7 is still
  // draft (the page 404s), so the learner's view could not be asserted there.
  const turnId = crypto.randomUUID();
  const reserved = await admin.rpc('reserve_speaking_part3_turn', {
    p_user_id: learner.id,
    p_week_number: 4,
    p_turn_id: turnId,
    p_extension: 'webm',
  });
  if (reserved.error) throw reserved.error;
  const finished = await admin
    .from('speaking_part3_turns')
    .update({ status: 'ready', transcript: 'I think we should go by train.' })
    .eq('id', turnId)
    .select('id')
    .single();
  if (finished.error) throw finished.error;
  const turnPath = `${learner.id}/part3/4/${turnId}.webm`;
  // A playable file, so the player is tested with real sound.
  const uploaded = await admin.storage.from('speaking-recordings')
    .upload(turnPath, readFileSync(new URL('./fixtures/one-second.webm', import.meta.url)), { contentType: 'audio/webm', upsert: true });
  if (uploaded.error) throw uploaded.error;
  const discussion = await admin.from('speaking_attempts').insert({
    user_id: learner.id, week_number: 4, source: 'labs', status: 'evaluated', audio_path: turnPath, mime_type: 'audio/webm',
    transcript: 'I think we should go by train.', feedback: { partType: 'discuss_and_decide' },
  }).select('id').single();
  if (discussion.error) throw discussion.error;

  let teacherCookie;
  try {
    // ---- The teacher comments, in the real console, through the real route ----
    await signIn(page, TEACHER_EMAIL);
    teacherCookie = await tokenCookie(page);
    const recordId = (await page.context().cookies())
      .find((item) => /^sb-.*-auth-token$/.test(item.name)).name;
    // Part 3 on the learner's card: the week number and a player.
    await page.goto('/teacher');
    await page.locator('aside button').filter({ hasText: LEARNER_NAME }).click();
    await expect(page.getByText('Week 4 · Part 3 discussion', { exact: true })).toBeVisible();
    await expect(page.getByTestId(`part3-recording-${turnId}`)).toBeVisible();

    await page.goto('/teacher?tab=feedback');
    // …and on the turn in the queue. The page holds no Storage key and no
    // signed link: the 60-second link is made when the teacher presses Play.
    const turnRow = page.getByTestId('teacher-feedback-item').filter({ hasText: `${LEARNER_NAME} · Week 4 · Part 3 turn 1` });
    const player = turnRow.getByTestId(`part3-recording-${turnId}`);
    // British dates, Madrid time.
    await expect(turnRow).toContainText(/\d{1,2} [A-Z][a-z]+ 20\d\d, \d\d:\d\d/);
    await expect(player).toHaveAttribute('src', `/api/speaking/part3/recording/${turnId}`);
    const html = await page.content();
    expect(html).not.toContain(turnPath);
    expect(html).not.toContain('token=');
    const playback = await page.request.get(`/api/speaking/part3/recording/${turnId}`, { maxRedirects: 0 });
    expect(playback.status()).toBe(302);
    expect(playback.headers()['cache-control']).toContain('no-store');
    const played = await player.evaluate(async (audio) => { audio.muted = true; await audio.play(); audio.pause(); return audio.error === null; });
    expect(played).toBe(true);
    await expect(page.getByTestId('teacher-feedback-queue')).toBeVisible();
    const writingRow = page.getByTestId('teacher-feedback-item').filter({ hasText: `${LEARNER_NAME} · Week 4 writing` });
    await expect(writingRow).toContainText('Not reviewed');
    // The teacher reads the learner's own words before commenting.
    await expect(writingRow).toContainText('I go to work by bike');

    await writingRow.getByLabel('Comment').fill(CHUNK);
    // The AI's stored correction is offered as a Review-worthy tick — the card
    // must come from the work, never from free text typed at review time.
    await writingRow.getByRole('checkbox').first().check();
    await writingRow.getByRole('button', { name: 'Send comment' }).click();
    await expect(writingRow.getByText('Saved. Your learner can see this now.')).toBeVisible({ timeout: 30_000 });
    // The default filter is "Not reviewed", so the row it just reviewed moves to
    // the Reviewed tab; that tab is where its state is asserted.
    await writingRow.waitFor({ state: 'detached', timeout: 30_000 });
    await page.getByRole('button', { name: /^Reviewed \(/ }).click();
    const reviewedRow = page.getByTestId('teacher-feedback-item').filter({ hasText: `${LEARNER_NAME} · Week 4 writing` });
    await expect(reviewedRow).toContainText('Reviewed');
    await expect(reviewedRow).toContainText(CHUNK);

    const stored = await admin
      .from('teacher_feedback')
      .select('id,owner_id,teacher_id,writing_id,kind,comment,teacher_name')
      .eq('writing_id', writing.data.id)
      .single();
    if (stored.error) throw stored.error;
    expect(stored.data.owner_id).toBe(learner.id);
    expect(stored.data.teacher_id).toBe(teacher.id);
    expect(stored.data.kind).toBe('writing');
    expect(stored.data.teacher_name).toBe('E2E Teacher');
    expect(stored.data.comment).toBe(CHUNK);

    // The tick became a due fix-the-sentence Review card for that learner.
    const card = await admin
      .from('error_review_cards')
      .select('prompt_sentence,corrected_sentence,card_format,normalized_key,suspended,mastered')
      .eq('user_id', learner.id)
      .eq('prompt_sentence', 'I have 25 years')
      .single();
    if (card.error) throw card.error;
    expect(card.data.card_format).toBe('fix_sentence');
    expect(card.data.corrected_sentence).toBe('I am 25 years old');
    expect(card.data.suspended).toBe(false);
    expect(card.data.mastered).toBe(false);

    const asTeacher = (data) => page.request.post('/api/teacher/feedback', {
      headers: { 'content-type': 'application/json', cookie: `${recordId}=${teacherCookie}` },
      data,
    });

    // The longest comment the cap allows is accepted, so the limit is a real
    // boundary rather than an off-by-one.
    const long = await asTeacher({ targetType: 'part3', targetId: turnId, comment: LONG_COMMENT });
    expect(long.status(), await long.text()).toBe(200);
    // …and one character more is refused, by the route and not only the browser.
    const tooLong = await asTeacher({ targetType: 'part3', targetId: turnId, comment: `${LONG_COMMENT}x` });
    expect(tooLong.status()).toBe(400);
    expect((await tooLong.json()).error).toMatch(/500/);

    // ---- The learner sees it on the work, and the badge until they look ----
    await page.context().clearCookies();
    await signIn(page, LEARNER_EMAIL);
    const learnerCookie = await tokenCookie(page);
    const learnerRecordId = (await page.context().cookies())
      .find((item) => /^sb-.*-auth-token$/.test(item.name)).name;

    // Unseen: the dashboard badge counts the writing comment and the Part 3 one.
    await page.goto('/dashboard');
    const badge = page.getByTestId('teacher-feedback-badge');
    await expect(badge).toBeVisible();
    await expect(badge).toContainText('2');

    // Week 4 has a comment on the writing and on the Part 3 turn, so the card
    // appears once on each task's page: assert each one where it belongs.
    await page.goto('/week/4/speaking');
    const speakingFeedback = page.getByRole('region', { name: 'Speaking practice' }).getByTestId('teacher-feedback');
    await expect(speakingFeedback).toContainText('Teacher feedback from E2E Teacher');
    await expect(speakingFeedback).toContainText(LONG_COMMENT);
    await page.goto('/week/4/writing');
    const writingFeedback = page.getByRole('region', { name: 'Writing practice' }).getByTestId('teacher-feedback');
    await expect(writingFeedback).toContainText('Teacher feedback from E2E Teacher');
    await expect(writingFeedback).toContainText(CHUNK);

    // Same shape on the portfolio: a comment on the writing and on the Part 3
    // turn, each under its own section.
    await page.goto('/portfolio');
    const portfolioSpeaking = page
      .getByTestId('portfolio-speaking')
      .getByTestId('portfolio-teacher-feedback');
    await expect(portfolioSpeaking).toContainText('Teacher feedback from E2E Teacher');
    await expect(portfolioSpeaking).toContainText(LONG_COMMENT);
    const portfolioWriting = page
      .getByTestId('portfolio-writing-pair')
      .getByTestId('portfolio-teacher-feedback');
    await expect(portfolioWriting).toContainText('Teacher feedback from E2E Teacher');
    await expect(portfolioWriting).toContainText(CHUNK);

    // Reading it moves the learner's single marker, and the badge goes away.
    await expect
      .poll(async () => {
        const { data } = await admin.from('profiles').select('teacher_feedback_seen_at').eq('id', learner.id).single();
        return data?.teacher_feedback_seen_at;
      }, { timeout: 30_000 })
      .toBeTruthy();
    await page.goto('/dashboard');
    await expect(page.getByTestId('teacher-feedback-badge')).toHaveCount(0);

    // A learner still cannot write feedback of their own.
    const mine = await page.request.post('/api/teacher/feedback', {
      headers: { 'content-type': 'application/json', cookie: `${learnerRecordId}=${learnerCookie}` },
      data: { targetType: 'writing', targetId: writing.data.id, comment: 'Self praise.' },
    });
    expect(mine.status()).toBe(403);
  } finally {
    await admin.from('teacher_feedback').delete().eq('owner_id', learner.id);
    await admin.from('teacher_feedback').delete().eq('owner_id', teacher.id);
    await admin.from('error_review_cards').delete().eq('user_id', learner.id);
    await admin.from('learner_errors').delete().eq('user_id', learner.id);
    await admin.storage.from('speaking-recordings').remove([turnPath]);
    await releaseTestUser(admin, learner.id);
    await releaseTestUser(admin, teacher.id);
  }
});
