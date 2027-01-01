import * as recordingRetention from '../../lib/b1b2/recording-retention.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import {
  WEEK_SPEAKING_BUCKET,
  WEEK_SPEAKING_SIGNED_URL_SECONDS,
  createWeekSpeakingSignedUrl,
  isOwnedWeekSpeakingRecordingPath,
  parseWeekSpeakingRecordingPath,
  parseWeekSpeakingTakePath,
  weekSpeakingTakeRecording,
  recordingContentTypeFromPath,
  weekSpeakingAttemptRecordings,
  weekSpeakingRecordingHref,
  weekSpeakingRecordingPath,
} from '../../lib/b1b2/week-speaking-recordings.mjs';
import { COURSE_WEEK_PATTERN } from '../../lib/curriculum/course-weeks.mjs';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_USER_ID = '22222222-2222-4222-8222-222222222222';
const ATTEMPT_ID = '33333333-3333-4333-8333-333333333333';

test('weekly takes use one canonical private, owner-prefixed key', () => {
  const path = weekSpeakingRecordingPath({
    userId: USER_ID, weekNumber: 2, attemptId: ATTEMPT_ID, takeNumber: 1, mimeType: 'audio/webm',
  });
  assert.equal(path, `${USER_ID}/week-speaking/2/${ATTEMPT_ID}/take-1.webm`);
  assert.deepEqual(parseWeekSpeakingRecordingPath(path), {
    userId: USER_ID, weekNumber: 2, attemptId: ATTEMPT_ID, takeNumber: 1, extension: 'webm',
  });
  assert.equal(isOwnedWeekSpeakingRecordingPath(path, USER_ID), true);
  assert.equal(isOwnedWeekSpeakingRecordingPath(path, OTHER_USER_ID), false);
  assert.equal(recordingContentTypeFromPath(path), 'audio/webm');
  assert.equal(recordingContentTypeFromPath(weekSpeakingRecordingPath({
    userId: USER_ID, weekNumber: 2, attemptId: ATTEMPT_ID, takeNumber: 2, mimeType: 'audio/mp4',
  })), 'audio/mp4');
  assert.equal(weekSpeakingRecordingHref(ATTEMPT_ID, 2), `/api/week/speaking/recording/${ATTEMPT_ID}/2`);
  assert.equal(WEEK_SPEAKING_BUCKET, 'speaking-recordings');
  assert.equal(WEEK_SPEAKING_SIGNED_URL_SECONDS, 60);
});

test('invalid or foreign recording paths are rejected', () => {
  for (const input of [
    null,
    `not-a-uuid/week-speaking/2/${ATTEMPT_ID}/take-1.webm`,
    `${USER_ID}/other/2/${ATTEMPT_ID}/take-1.webm`,
    `${USER_ID}/week-speaking/33/${ATTEMPT_ID}/take-1.webm`,
    `${USER_ID}/week-speaking/2/${ATTEMPT_ID}/take-3.webm`,
    `${USER_ID}/week-speaking/2/${ATTEMPT_ID}/take-1.exe`,
    `${USER_ID}/week-speaking/2/${ATTEMPT_ID}/../take-1.webm`,
  ]) {
    assert.equal(parseWeekSpeakingRecordingPath(input), null);
  }
  const foreignPath = `${OTHER_USER_ID}/week-speaking/2/${ATTEMPT_ID}/take-1.webm`;
  assert.equal(parseWeekSpeakingRecordingPath(foreignPath)?.userId, OTHER_USER_ID);
  assert.equal(isOwnedWeekSpeakingRecordingPath(foreignPath, USER_ID), false);
  assert.throws(() => weekSpeakingRecordingPath({
    userId: 'not-a-uuid', weekNumber: 1, attemptId: ATTEMPT_ID, takeNumber: 1,
  }), TypeError);
});

test('recording addresses are for Weeks 1-32, the same as the database rule of 0112', () => {
  const migration = readFileSync('supabase-b1-b2/migrations/0112_week_limits_1_32.sql', 'utf8');
  assert.ok(migration.includes(`'/(${COURSE_WEEK_PATTERN})/'`), 'the app and the database have the same pattern');

  const older = (week) => `${USER_ID}/week-speaking/${week}/${ATTEMPT_ID}/take-1.webm`;
  const take = (week) => `${USER_ID}/week-speaking/${week}/${ATTEMPT_ID}/recording-${OTHER_USER_ID}.webm`;
  for (let week = 0; week <= 330; week += 1) {
    const expected = week >= 1 && week <= 32 ? week : undefined;
    assert.equal(parseWeekSpeakingRecordingPath(older(week))?.weekNumber, expected, `Week ${week}`);
    assert.equal(parseWeekSpeakingTakePath(take(week))?.weekNumber, expected, `Week ${week}`);
  }
  for (const week of ['', '05', '01', '5a', '1/2', '-1', '4.0', '032']) {
    assert.equal(parseWeekSpeakingRecordingPath(older(week)), null, week);
    assert.equal(parseWeekSpeakingTakePath(take(week)), null, week);
  }

  const build = (weekNumber) => weekSpeakingRecordingPath({ userId: USER_ID, weekNumber, attemptId: ATTEMPT_ID, takeNumber: 1 });
  for (const week of [1, 4, 5, 32]) assert.equal(build(week), older(week));
  for (const week of [0, 33, -1, 1.5, null, undefined, 'five']) assert.throws(() => build(week), TypeError, String(week));
});

test('a Week 5 or Week 32 recording gets its own playback link, and Week 33 gets none', () => {
  const row = (week) => ({
    id: OTHER_USER_ID, attempt_id: ATTEMPT_ID, user_id: USER_ID, week_number: week, sequence: 1, kind: 'first', status: 'ready',
    recording_path: `${USER_ID}/week-speaking/${week}/${ATTEMPT_ID}/recording-${OTHER_USER_ID}.webm`,
  });
  for (const week of [1, 4, 5, 32]) assert.equal(weekSpeakingTakeRecording(row(week))?.label, `Week ${week} · First recording · version 1`);
  assert.equal(weekSpeakingTakeRecording(row(33)), null);
  assert.equal(weekSpeakingTakeRecording({ ...row(5), week_number: 4 }), null, 'the address and the row must name the same week');
});

test('the page projection has playback links, never Storage keys or signed URLs', () => {
  const attempt = {
    id: ATTEMPT_ID,
    user_id: USER_ID,
    week_number: 1,
    first_recording_path: weekSpeakingRecordingPath({ userId: USER_ID, weekNumber: 1, attemptId: ATTEMPT_ID, takeNumber: 1 }),
    second_recording_path: weekSpeakingRecordingPath({ userId: USER_ID, weekNumber: 1, attemptId: ATTEMPT_ID, takeNumber: 2, mimeType: 'audio/ogg' }),
  };
  const recordings = weekSpeakingAttemptRecordings(attempt);
  assert.equal(recordings.length, 2);
  assert.deepEqual(recordings.map((item) => item.takeNumber), [1, 2]);
  assert.match(recordings[0].href, /^\/api\/week\/speaking\/recording\//);
  assert.equal(JSON.stringify(recordings).includes('week-speaking/'), false);
  assert.equal(JSON.stringify(recordings).includes('token='), false);

  // A row whose path does not match its owner, week or attempt is not exposed.
  assert.deepEqual(weekSpeakingAttemptRecordings({ ...attempt, user_id: OTHER_USER_ID }), []);
  assert.deepEqual(weekSpeakingAttemptRecordings({ ...attempt, week_number: 2 }), []);
  assert.deepEqual(weekSpeakingAttemptRecordings({ ...attempt, second_recording_path: null }), recordings.slice(0, 1));
});

test('signed links are server-created for exactly 60 seconds', async () => {
  const calls = [];
  const client = {
    storage: {
      from(bucket) {
        calls.push(['from', bucket]);
        return {
          async createSignedUrl(path, seconds) {
            calls.push(['createSignedUrl', path, seconds]);
            return { data: { signedUrl: 'https://storage.example.test/signed?token=secret' }, error: null };
          },
        };
      },
    },
  };
  const path = weekSpeakingRecordingPath({ userId: USER_ID, weekNumber: 1, attemptId: ATTEMPT_ID, takeNumber: 1 });
  const result = await createWeekSpeakingSignedUrl(client, path);
  assert.equal(result.signedUrl, 'https://storage.example.test/signed?token=secret');
  assert.deepEqual(calls, [
    ['from', 'speaking-recordings'],
    ['createSignedUrl', path, 60],
  ]);
});

test('the playback route is owner/staff gated, no-store, and does not return a Storage key', () => {
  const route = readFileSync('src/app/api/week/speaking/recording/[attemptId]/[take]/route.ts', 'utf8');
  assert.match(route, /export async function GET/);
  assert.match(route, /supabase\.auth\.getUser\(\)/);
  assert.match(route, /\.eq\('user_id', user\.id\)/);
  assert.match(route, /role === 'teacher' \|\| .*role === 'admin'/s);
  assert.match(route, /parsed\.userId !== attempt\.user_id/);
  assert.match(route, /createWeekSpeakingSignedUrl\(readClient, path\)/);
  assert.match(route, /status: 302/);
  assert.match(route, /'cache-control': 'private, no-store, max-age=0'/);
  assert.doesNotMatch(route, /NextResponse\.json\(\{[^}]*signedUrl/);
});

test('learner and teacher views both use the same playback component', () => {
  const learner = readFileSync('components/b1b2/WeekSpeakingSupport.tsx', 'utf8');
  const weekPage = readFileSync('src/app/week/[n]/[task]/page.tsx', 'utf8');
  const teacher = readFileSync('components/b1b2/TeacherConsoleClient.tsx', 'utf8');
  const roster = readFileSync('lib/b1b2/data.ts', 'utf8');
  assert.match(learner, /<WeekSpeakingRecordings recordings=\{props\.recordings\}/);
  assert.match(weekPage, /recordings=\{speakingSupport\.recordings\}/);
  assert.match(teacher, /Weekly speaking recordings/);
  assert.match(roster, /weekSpeakingAttemptRecordings\(row\)/);
  assert.match(roster, /weekly_recordings:/);
});

test('weekly counting and model unlocking are atomic and use a private recording ledger', () => {
  const source = readFileSync('src/app/api/speaking/evaluate/route.ts', 'utf8');
  const check = readFileSync('src/app/api/week/speaking/check/route.ts', 'utf8');
  const capture = readFileSync('src/app/api/week/speaking/capture/route.ts', 'utf8');
  const migration = readFileSync('supabase-b1-b2/migrations/0080_week_speaking_feedback.sql', 'utf8');
  const learnerProjection = readFileSync('lib/curriculum/week-speaking-support.ts', 'utf8');
  assert.match(source, /Record this weekly task on the Week/);
  assert.match(check, /reserve_week_speaking_check/);
  assert.match(check, /finish_week_speaking_check/);
  assert.match(capture, /parseWeekSpeakingTakePath/);
  assert.match(migration, /insert into public\.week_output_submissions/);
  assert.match(migration, /model_unlocked = true/);
  assert.match(learnerProjection, /weekSpeakingAttemptRecordings\(attempt\)/);
  assert.match(learnerProjection, /weekSpeakingTakeRecording/);
});

test('migration 0062 keeps the bucket private and adds only read-only staff policies', () => {
  const migration = readFileSync('supabase-b1-b2/migrations/0062_week_speaking_recording_access.sql', 'utf8');
  assert.match(migration, /false,\s*26214400/s);
  assert.match(migration, /set public = false/);
  assert.match(migration, /update storage\.buckets set public = false/);
  assert.match(migration, /"week speaking attempts staff read"/);
  assert.match(migration, /"week speaking recordings staff read"/);
  assert.match(migration, /\[2\] = 'week-speaking'/);
  assert.match(migration, /public\.is_staff\(\)/);
  assert.match(migration, /recordings own read/);
  assert.match(migration, /verify_delete_my_learning_data_coverage/);
  assert.doesNotMatch(migration, /for insert to authenticated|for update to authenticated|for delete to authenticated/);
  assert.doesNotMatch(migration, /create or replace function/i);
});

test('Delete my data and fresh-replay coverage include both weekly takes', () => {
  const deletion = readFileSync('supabase-b1-b2/migrations/0060_week_speaking_support.sql', 'utf8');
  const worker = readFileSync('lib/b1b2/retryable-data-deletion.mjs', 'utf8');
  const replay = readFileSync('tests/database/week-speaking-recordings.sql', 'utf8');
  const verify = readFileSync('tests/database/verify-replay-schema.sql', 'utf8');
  const replayAll = readFileSync('tests/database/delete-learning-data.sql', 'utf8');
  assert.match(deletion, /week_speaking_attempts/);
  assert.match(deletion, /first_recording_path/);
  assert.match(deletion, /second_recording_path/);
  assert.match(worker, /list_retryable_deletion_files/);
  assert.match(replay, /result->'audio_paths' \? path1/);
  assert.match(replay, /result->'audio_paths' \? path2/);
  assert.match(replay, /another learner''s recording/);
  assert.match(verify, /\\ir week-speaking-recordings\.sql/);
  assert.match(replayAll, /week_speaking_attempts/);
  assert.match(replayAll, /verify_delete_my_learning_data_coverage/);
});

test('the live rollout helper prints but never executes SQL', () => {
  const source = readFileSync('scripts/prepare-week-speaking-0062-rollout.mjs', 'utf8');
  const before = readFileSync('docs/rollouts/week-speaking-recordings-0062-live-before.md', 'utf8');
  assert.match(source, /process\.stdout\.write/);
  assert.match(source, /on conflict \(version\) do nothing/);
  assert.doesNotMatch(source, /execute_query\(|fetch\(|createClient\(/);
  assert.match(before, /before-state inspection only/);
  assert.match(before, /Post-apply verification \(owner approved\)/);
  assert.match(before, /`course-audio` remains public/);
  assert.match(before, /public\.verify_app_schema\(\)` returned `covered = true`/);
});

test('isolated E2E cleanup clears nested weekly recordings', () => {
  const source = readFileSync('scripts/lib/test-user.mjs', 'utf8');
  // Batched across owners: one known-prefix listing per owner per bucket.
  assert.match(source, /clearUsersStorage\(admin\.storage, bucket, ids\)/);
  assert.match(source, /'speaking-recordings'/);
  assert.match(source, /'week_speaking_attempts'/);
});

test('E2E RLS checks cover foreign weekly files, anon links and staff playback', () => {
  const rls = readFileSync('scripts/test-rls.mjs', 'utf8');
  const e2e = readFileSync('tests/e2e/week-speaking-recordings.spec.mjs', 'utf8');
  assert.match(rls, /could see another learner’s weekly recording files/);
  assert.match(rls, /learner minted a signed URL for another learner’s weekly recording/);
  assert.match(rls, /anonymous viewer minted a signed URL for a weekly recording/);
  assert.match(rls, /teacher could not sign weekly recording/);
  assert.match(rls, /speaking-recordings is a public bucket/);
  assert.match(e2e, /ownerPage\.request\.get\(`\/api\/week\/speaking\/recording/);
  assert.match(e2e, /expect\(foreign\.status\(\)\)\.toBe\(404\)/);
  assert.match(e2e, /Weekly speaking recordings/);
});

test('CI runs the new unit checks and replays migrations only into the local E2E stack', () => {
  const ci = readFileSync('.github/workflows/ci.yml', 'utf8');
  const applyScript = readFileSync('scripts/apply-e2e-migrations.mjs', 'utf8');
  assert.match(ci, /node --test tests\/unit\/week-speaking-recordings\.test\.mjs/);
  // The E2E job replays every migration file from this tree into its own
  // fresh stack; the incremental db-push helper is no longer invoked from CI
  // (its target-guard tests remain).
  assert.match(ci, /for file in supabase-b1-b2\/migrations\/\*\.sql/);
  assert.doesNotMatch(ci, /node scripts\/apply-e2e-migrations\.mjs/);
  // The db push itself lives in the apply script, pinned to the E2E database URL.
  assert.match(applyScript, /'db', 'push', '--db-url', dbUrl, '--include-all', '--yes'/);
  assert.doesNotMatch(applyScript, /SUPABASE_LIVE|ebzmkhrssgnzmixfsuso/);
  assert.doesNotMatch(ci, /db push[^\n]*--include-all[^\n]*SUPABASE_LIVE/);
  // PR #105 is merged into main: the real 0059 file is now in the repo, so
  // the earlier CI-only ledger shim must be gone and no history repair is used.
  assert.doesNotMatch(ci, /CI-only ledger shim/);
  assert.doesNotMatch(ci, /to_regclass\('public\.week_sentence_practice'\) is null/);
  assert.equal(existsSync('supabase-b1-b2/migrations/0059_week_sentence_writing_support.sql'), true);
  assert.doesNotMatch(ci, /migration repair --status reverted 0059/);
});

test('CI replays every migration from this tree onto a fresh local stack before Playwright', () => {
  const ci = readFileSync('.github/workflows/ci.yml', 'utf8');
  // The job starts its own `supabase start` stack: nothing shared to protect,
  // but the replay still only ever touches this job's loopback database.
  assert.doesNotMatch(ci, /drop schema/);
  assert.doesNotMatch(ci, /psql "\$E2E_SUPABASE_DB_URL"/);
  assert.match(ci, /for file in supabase-b1-b2\/migrations\/\*\.sql/);
  // No staging from origin/main: the PR checkout already is main + this PR,
  // so the tree on disk is the exact schema the suite must see.
  assert.doesNotMatch(ci, /git archive origin\/main/);
  assert.doesNotMatch(ci, /shared_project_history/);
  assert.doesNotMatch(ci, /No-op placeholder/);
  // the 0059-specific shim and history repair stay gone (see test above).
  assert.doesNotMatch(ci, /CI-only ledger shim/);
  assert.doesNotMatch(ci, /migration repair/);
  // The replay runs only after the fail-closed target guard and the health
  // preflight, and the pool reset only runs after a successful replay.
  const ciText = ci;
  assert.ok(ciText.indexOf('node scripts/assert-e2e-supabase-target.mjs') >= 0);
  assert.ok(ciText.indexOf('node scripts/check-e2e-project-health.mjs') > ciText.indexOf('node scripts/assert-e2e-supabase-target.mjs'));
  const replayStart = ciText.indexOf('      - name: Replay every migration from this tree into the local stack');
  const seedStart = ciText.indexOf('      - name: Seed isolated E2E learner', replayStart);
  assert.ok(replayStart >= 0 && seedStart > replayStart, 'replay step exists before seed');
  const replayStep = ciText.slice(replayStart, seedStart);
  assert.match(replayStep, /E2E_SUPABASE_DB_URL|db=\$E2E_SUPABASE_DB_URL/);
  assert.match(ciText, /steps\.replay_e2e_migrations\.outcome == 'success'/);
  assert.match(ci, /actions\/upload-artifact@v7/);
  assert.match(ci, /name: e2e-ai-logging-timings/);
  const report = readFileSync('scripts/report-e2e-ai-timings.mjs', 'utf8');
  assert.match(report, /GITHUB_STEP_SUMMARY/);
});

test('immutable new take keys project only owner-validated playback routes', () => {
  const takeId = '44444444-4444-4444-8444-444444444444';
  const path = `${USER_ID}/week-speaking/2/${ATTEMPT_ID}/recording-${takeId}.webm`;
  const take = { id: takeId, user_id: USER_ID, attempt_id: ATTEMPT_ID, week_number: 2,
    kind: 'retry', sequence: 3, status: 'checked', recording_path: path };
  assert.equal(parseWeekSpeakingTakePath(path).takeId, takeId);
  assert.equal(weekSpeakingTakeRecording(take).href, `/api/week/speaking/take/${takeId}`);
  assert.equal(weekSpeakingTakeRecording(take).label, 'Week 2 · Try 3');
  assert.equal(weekSpeakingTakeRecording({ ...take, user_id: OTHER_USER_ID }), null);
  assert.equal(weekSpeakingTakeRecording({ ...take, week_number: 3 }), null);
  assert.equal(weekSpeakingTakeRecording({ ...take, status: 'upload_failed' }), null);
  assert.equal(parseWeekSpeakingTakePath(path.replace('webm', 'exe')), null);
  const route = readFileSync('src/app/api/week/speaking/take/[takeId]/route.ts', 'utf8');
  assert.match(route, /supabase\.auth\.getUser\(\)/);
  assert.match(route, /\.eq\('user_id', user\.id\)/);
  assert.match(route, /parsed\.takeId !== take\.id/);
  assert.match(route, /createWeekSpeakingSignedUrl\(readClient, take\.recording_path\)/);
  assert.match(route, /'cache-control': 'private, no-store/);
});

test('checkpoint recording responses are private and no-store on redirects and every error path', async () => {
  const source = readFileSync('src/app/api/checkpoints/recording/[attemptId]/route.ts', 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  async function run({ signedIn = true, owner = USER_ID, configured = true, signFailure = false, throws = false } = {}) {
    const calls = [];
    const filters = {};
    const client = {
      auth: { getUser: async () => ({ data: { user: signedIn ? { id: USER_ID } : null }, error: null }) },
      from(table) {
        assert.equal(table, 'speaking_attempts');
        const query = {
          select() { return this; },
          eq(key, value) { filters[key] = value; return this; },
          async single() {
            return filters.user_id === owner && filters.id === ATTEMPT_ID
              ? { data: { audio_path: `${owner}/example.webm` }, error: null }
              : { data: null, error: { message: 'not found' } };
          },
        };
        return query;
      },
      storage: { from(bucket) {
        assert.equal(bucket, 'speaking-recordings');
        return { async createSignedUrl(path, seconds) {
          calls.push({ path, seconds });
          return signFailure ? { data: null, error: {} } : { data: { signedUrl: 'https://storage.example.test/signed?token=secret' }, error: null };
        } };
      } },
    };
    const modules = {
      'next/server': { NextResponse: {
        json: (body, init) => ({ body, status: init.status, headers: init.headers }),
        redirect: (url, init) => ({ url, status: 307, headers: init.headers }),
      } },
      'next/headers': { cookies: async () => { if (throws) throw new Error('private failure'); return { getAll: () => [], set() {} }; } },
      '@supabase/ssr': { createServerClient: () => client },
      '@/lib/b1b2/recording-retention.mjs': recordingRetention,
    };
    const exports = {};
    runInNewContext(compiled, {
      exports,
      require: (name) => modules[name] ?? (() => { throw new Error(`Unexpected dependency ${name}`); })(),
      process: { env: configured ? { NEXT_PUBLIC_SUPABASE_URL: 'https://example.test', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'key' } : {} },
    });
    const response = await exports.GET({}, { params: Promise.resolve({ attemptId: ATTEMPT_ID }) });
    return { response, calls };
  }
  for (const [options, status] of [
    [{}, 307], [{ signedIn: false }, 401], [{ owner: OTHER_USER_ID }, 404],
    [{ signFailure: true }, 404], [{ configured: false }, 503], [{ throws: true }, 500],
  ]) {
    const { response, calls } = await run(options);
    assert.equal(response.status, status);
    assert.equal(response.headers['Cache-Control'], 'private, no-store, max-age=0');
    if (status === 307) {
      assert.equal(calls.length, 1);
      assert.equal(calls[0].seconds, 60);
      assert.match(response.url, /token=/);
    } else if (!options.signFailure) assert.equal(calls.length, 0, 'do not sign before authorization');
  }
});
