import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { expect, test } from './helpers/isolated-test.mjs';
import { acquireTestUser, releaseTestUser } from '../../scripts/lib/e2e-user-pool.mjs';
import { canUseReadingGateFixture, signInExistingLearner } from './helpers/reading-gate.mjs';

/**
 * Task 51: "Recording deleted after 12 months".
 *
 * The suite's own server has no RECORDING_RETENTION_MODE, so it runs as
 * "count". Two more servers from the same build run as "off" and "delete" on
 * loopback ports. Cookies do not depend on the port, so one sign-in is enough.
 * Fake recordings in the isolated local project only.
 */
const url = process.env.E2E_SUPABASE_URL;
const key = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY;
const canUseFixture = Boolean(url && key) && canUseReadingGateFixture;
const PORTS = { off: 3151, delete: 3152 };
const MESSAGE = 'Recording deleted after 12 months';
const BUCKET = 'speaking-recordings';
const daysAgo = (days) => new Date(Date.now() - days * 86_400_000).toISOString();
const OLD = daysAgo(400);
const servers = [];

const must = ({ data, error }) => { if (error) throw new Error(error.message); return data; };

async function startServer(mode) {
  const port = PORTS[mode];
  const child = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', String(port)], {
    env: { ...process.env, RECORDING_RETENTION_MODE: mode }, stdio: 'ignore',
  });
  servers.push(child);
  await expect.poll(async () => {
    if (child.exitCode !== null) throw new Error(`The "${mode}" server stopped`);
    return fetch(`http://127.0.0.1:${port}/login`).then((response) => response.status < 500, () => false);
  }, { timeout: 60_000 }).toBe(true);
}

/** A tap before React has the page is lost, so wait until it owns this control. */
async function waitUntilLive(control) {
  await expect.poll(() => control.evaluate((element) => Object.keys(element).some((name) => name.startsWith('__reactProps$')))).toBe(true);
}

/** A weekly recording made by the real functions, then dated. */
async function weeklyTake(admin, user, week, createdAt, { kind = 'first', checked = true } = {}) {
  const takeId = randomUUID();
  const reserved = must(await admin.rpc('reserve_week_speaking_take', {
    p_user_id: user.id, p_week_number: week, p_take_id: takeId, p_kind: kind, p_extension: 'webm',
    p_notes: [], p_phrases: [], p_source_take_id: null,
  }));
  must(await admin.storage.from(BUCKET).upload(reserved.path, new Blob([`weekly ${week}`], { type: 'audio/webm' }), { contentType: 'audio/webm' }));
  must(await admin.rpc('finish_week_speaking_upload', { p_user_id: user.id, p_take_id: takeId, p_success: true }));
  if (checked) {
    const checkId = randomUUID();
    must(await admin.rpc('reserve_week_speaking_check', { p_user_id: user.id, p_take_id: takeId, p_check_id: checkId }));
    must(await admin.rpc('finish_week_speaking_check', {
      p_user_id: user.id, p_check_id: checkId, p_status: 'succeeded',
      p_transcript: `Weekly transcript ${week}`, p_feedback: { summary: `Weekly feedback ${week}.` },
    }));
  }
  if (createdAt) must(await admin.from('week_speaking_takes').update({ created_at: createdAt }).eq('id', takeId));
  return { id: takeId, href: `/api/week/speaking/take/${takeId}` };
}

/** One Part 3 turn made by the real functions, then dated. */
async function part3Turn(admin, user, week, text, createdAt) {
  const turnId = must(await admin.rpc('allocate_recording_key'));
  const reserved = must(await admin.rpc('reserve_speaking_part3_turn', { p_user_id: user.id, p_week_number: week, p_turn_id: turnId, p_extension: 'webm' }));
  must(await admin.storage.from(BUCKET).upload(reserved.path, new Blob([text], { type: 'audio/webm' }), { contentType: 'audio/webm' }));
  must(await admin.rpc('finish_speaking_part3_upload', { p_user_id: user.id, p_turn_id: turnId, p_success: true, p_transcript: text, p_reply: 'I see.' }));
  if (createdAt) must(await admin.from('speaking_part3_turns').update({ created_at: createdAt }).eq('id', turnId));
  return { id: turnId, path: reserved.path, href: `/api/speaking/part3/recording/${turnId}` };
}

test.describe('recordings older than 12 months', () => {
  test.skip(!canUseFixture, 'Isolated E2E Supabase admin credentials are unavailable.');
  test.afterEach(() => { for (const child of servers.splice(0)) child.kill(); });

  test('old audio shows the message; new audio, transcripts and comments stay', async ({ page }) => {
    test.setTimeout(240_000);
    const admin = createClient(url, key, { auth: { persistSession: false } });
    const users = [];
    try {
      const learner = await acquireTestUser(admin, 'retention-learner'); users.push(learner);
      const teacher = await acquireTestUser(admin, 'retention-teacher'); users.push(teacher);
      must(await admin.from('profiles').update({ role: 'teacher' }).eq('id', teacher.id));

      const old = await weeklyTake(admin, learner, 1, OLD);
      const recent = await weeklyTake(admin, learner, 4, daysAgo(300));
      // Part 3: an old file that is gone, an old file still there, and a newer
      // file that is missing. Only the first one is an expiry.
      const gone = await part3Turn(admin, learner, 2, 'Old turn, file gone', OLD);
      const kept = await part3Turn(admin, learner, 3, 'Old turn, file there', OLD);
      const lost = await part3Turn(admin, learner, 1, 'New turn, file missing', null);
      must(await admin.storage.from(BUCKET).remove([gone.path, lost.path]));
      must(await admin.from('teacher_feedback').insert([
        { owner_id: learner.id, teacher_id: teacher.id, take_id: old.id, week_number: 1, kind: 'speaking', teacher_name: 'E2E Teacher', comment: 'Comment on the weekly talk' },
        { owner_id: learner.id, teacher_id: teacher.id, part3_turn_id: gone.id, week_number: 2, kind: 'speaking', teacher_name: 'E2E Teacher', comment: 'Comment on the discussion' },
      ]));

      await Promise.all([startServer('off'), startServer('delete')]);
      await signInExistingLearner(page, learner);
      const main = new URL(page.url()).origin;
      const origins = { off: `http://127.0.0.1:${PORTS.off}`, count: main, delete: `http://127.0.0.1:${PORTS.delete}` };
      const status = async (origin, href) => (await page.request.get(`${origin}${href}`, { maxRedirects: 0 })).status();

      for (const [mode, origin] of Object.entries(origins)) {
        const deletes = mode === 'delete';
        expect(await status(origin, old.href), `${mode}: old weekly`).toBe(deletes ? 410 : 302);
        expect(await status(origin, recent.href), `${mode}: newer weekly`).toBe(302);
        expect(await status(origin, gone.href), `${mode}: old Part 3, gone`).toBe(410);
        expect(await status(origin, kept.href), `${mode}: old Part 3, there`).toBe(302);
        expect(await status(origin, lost.href), `${mode}: new Part 3, missing`).toBe(404);

        await page.goto(`${origin}/portfolio`);
        const work = page.locator('main');
        // The audio elements exist inside closed folds too.
        await expect(page.locator(`audio[src="${old.href}"]`)).toHaveCount(deletes ? 0 : 1);
        await expect(page.locator(`audio[src="${recent.href}"]`)).toHaveCount(1);
        await expect(page.locator(`audio[src="${gone.href}"]`)).toHaveCount(0);
        await expect(page.locator(`audio[src="${kept.href}"]`)).toHaveCount(1);
        await expect(page.locator(`audio[src="${lost.href}"]`)).toHaveCount(1);
        await expect(page.getByTestId('recording-deleted')).toHaveCount(deletes ? 2 : 1);
        await expect(work).toContainText('Weekly transcript 1');
        await expect(work).toContainText('Old turn, file gone');
        await expect(work).toContainText('Comment on the weekly talk');
        await expect(work).toContainText('Comment on the discussion');

        // Week 4: the link still goes to the first talk, with or without audio.
        const compare = page.getByRole('link', { name: 'Compare with your first recording' });
        await expect(compare).toHaveCount(1);
        const card = page.locator(`[id="${(await compare.getAttribute('href')).slice(1)}"]`);
        await expect(card).toContainText('Weekly transcript 1');
        await expect(card.getByTestId('recording-deleted')).toHaveCount(deletes ? 1 : 0);

        await page.goto(`${origin}/week/1/speaking`);
        await expect(page.locator(`audio[src="${old.href}"]`)).toHaveCount(deletes ? 0 : 1);
        if (deletes) await expect(page.getByTestId('recording-deleted').first()).toHaveText(MESSAGE);
        else await expect(page.getByTestId('recording-deleted')).toHaveCount(0);
      }

      await page.context().clearCookies();
      await signInExistingLearner(page, teacher);
      for (const [mode, origin] of Object.entries(origins)) {
        await page.goto(`${origin}/teacher`);
        // The exact name: beside "0d streak", "e2e-pool-1" also reads as "e2e-pool-10".
        const row = page.locator('aside button').filter({ has: page.getByText(learner.email.split('@')[0], { exact: true }) });
        await waitUntilLive(row);
        await row.click();
        const snapshot = page.getByText('Learner Snapshot', { exact: true }).locator('xpath=../..');
        await expect(snapshot).toContainText(learner.email);
        await expect(page.getByRole('heading', { name: /Weekly speaking recordings/i })).toBeVisible();
        await expect(page.locator(`audio[src="${recent.href}"]`)).toHaveCount(1);
        await expect(page.locator(`audio[src="${old.href}"]`)).toHaveCount(mode === 'delete' ? 0 : 1);
        await expect(page.getByText(MESSAGE)).toHaveCount(mode === 'delete' ? 1 : 0);
        expect(await status(origin, old.href)).toBe(mode === 'delete' ? 410 : 302);
      }

      // An old recording that was never checked must not block the next try.
      const waiting = await acquireTestUser(admin, 'retention-waiting'); users.push(waiting);
      await weeklyTake(admin, waiting, 1, OLD);
      await weeklyTake(admin, waiting, 1, OLD, { kind: 'retry', checked: false });
      await page.context().clearCookies();
      await signInExistingLearner(page, waiting);
      await page.goto(`${origins.delete}/week/1/speaking`);
      const step = page.getByRole('button', { name: 'Record try 3 (optional)' });
      await waitUntilLive(step);
      await step.click();
      await expect(page.getByText(`${MESSAGE}. We cannot check it.`)).toBeVisible();
      await expect(page.getByRole('button', { name: 'Check your saved try' })).toHaveCount(0);
      await page.getByRole('button', { name: 'Go on without this recording' }).click();
      await expect(page.getByRole('button', { name: 'Record try 3', exact: true })).toBeVisible({ timeout: 20_000 });
      await expect(page.getByRole('button', { name: 'Go on without this recording' })).toHaveCount(0);
    } finally {
      for (const user of users) await releaseTestUser(admin, user.id);
    }
  });
});
