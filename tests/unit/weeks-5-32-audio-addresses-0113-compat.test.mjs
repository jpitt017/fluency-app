// 0113 adds an empty row for the audio addresses of each of Weeks 5-32. Both
// rolling-deployment directions, without a database, and what the audio tool
// does with a row. The database itself is tested in
// tests/database/weeks-5-32-audio-addresses-0113.mjs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cp, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { weekDetails } from '../../lib/curriculum/content/week-details.mjs';
import { canViewWeek, lastLearnerVisibleWeek } from '../../lib/curriculum/week-content-status.mjs';
import { releasedSentences } from '../../scripts/lib/course-audio/speaking-trial.mjs';
import { runRelease } from '../helpers/course-audio-release-fingerprint.mjs';
import { loadAppModule } from '../helpers/load-app-module.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const read = (file) => readFileSync(path.join(ROOT, file), 'utf8');
const code = (sql) => sql.replace(/^\s*--.*$/gm, '');
const migration = code(read('supabase-b1-b2/migrations/0113_weeks_5_32_audio_addresses.sql'));
const undo = code(read('docs/rollouts/weeks-5-32-audio-addresses-0113-undo.sql'));
const select = code(read('docs/rollouts/weeks-5-32-audio-addresses-0113.select.sql'));
const rowIn = (sql) => JSON.parse(sql.match(/'(\{"speaking"[^']*)'/)[1]);
const ROW = rowIn(migration);
/** The same row through syllabus_week_details_safe: the view gives null for an empty piece. */
const SEEN = { speaking: { shadowingChunks: [null, null, null] } };
const LATER = Array.from({ length: 28 }, (_, index) => index + 5);
const SENTENCES = weekDetails.weeks.find((week) => week.number === 5).speaking.shadowingChunks.map(({ chunk }) => chunk);

const NO_AUDIO = { modelAudioUrl: null, sentenceAudio: {} };
const plain = (value) => JSON.parse(JSON.stringify(value));
/** The learner's week with this answer from the database. */
function app(answer, { serviceKey = true } = {}) {
  const query = { select: () => query, eq: () => query, abortSignal: () => query, maybeSingle: async () => answer };
  const client = { from: () => query };
  return loadAppModule('lib/curriculum/learner-week.ts', {
    'next/cache': { unstable_cache: (fn) => fn },
    '@/utils/supabase/admin': { createAdminSupabase: () => (serviceKey ? client : null) },
    '@/utils/supabase/server': { createServerSupabase: async () => client },
  });
}
const { projectWeekAudio } = await loadAppModule('lib/curriculum/syllabus-cache.ts', {
  'next/cache': { unstable_cache: (fn) => fn },
  '@/utils/supabase/admin': { createAdminSupabase: () => null },
});
const release = (mode, row, { week = '5', root } = {}) => runRelease([mode, week], { root, env: { FAKE_ROW: row ? JSON.stringify(row) : 'none' } });
const savedRows = ({ requests }) => requests.filter(({ method }) => method === 'PATCH').map(({ body }) => body.payload);

test('the row is a speaking section with three empty pieces: no course text and no address', () => {
  assert.deepEqual(ROW, { speaking: { shadowingChunks: [{}, {}, {}] } });
  assert.deepEqual(rowIn(undo), ROW);
  assert.deepEqual(rowIn(select), ROW);
  for (const sentence of SENTENCES) assert.ok(!migration.replaceAll("''", "'").includes(sentence));
  assert.doesNotMatch(migration, /https?:/);
});

test('the files touch only Weeks 5-32 of one table, and never change a row', () => {
  for (const sql of [migration, undo]) {
    assert.deepEqual([...new Set(sql.match(/\bpublic\.\w+/g))], ['public.syllabus_week_details']);
    assert.doesNotMatch(sql, /\b(?:update|alter|create|drop|truncate|grant|revoke|commit|rollback)\b/i);
  }
  assert.match(migration, /generate_series\(5, 32\) as week\s+on conflict \(week_number\) do nothing/);
  assert.equal(migration.match(/\binsert\b/g).length, 1);
  assert.doesNotMatch(migration, /\bdelete\b/i);
  assert.match(undo, /delete from public\.syllabus_week_details where week_number between 5 and 32 and payload = v_empty/);
  assert.doesNotMatch(select, /\b(?:insert|update|delete|alter|create|drop|grant|revoke|set)\b/i);
  assert.match(select, /generate_series\(5, 32\)/);
});

test('old app, new database: an empty row is the same as no row, in every later week', async () => {
  const errors = [];
  const original = console.error;
  console.error = (...args) => errors.push(args);
  try {
    for (const payload of [ROW, SEEN]) {
      assert.deepEqual(projectWeekAudio(payload), NO_AUDIO);
      for (const serviceKey of [true, false]) {
        const empty = await app({ data: { payload }, error: null }, { serviceKey });
        const none = await app({ data: null, error: null }, { serviceKey });
        for (const week of LATER) {
          const shown = plain(await empty.loadLearnerWeek(week));
          assert.deepEqual(shown, plain(await none.loadLearnerWeek(week)), `Week ${week}`);
          // A week with no course text still has nothing to show.
          if (!weekDetails.weeks.find(({ number }) => number === week)?.speaking) assert.equal(shown, null, `Week ${week}`);
          else assert.ok(shown.shadowingChunks.every(({ audioUrl }) => audioUrl === null), `Week ${week}`);
        }
      }
    }
  } finally { console.error = original; }
  assert.deepEqual(errors, []);
});

test('no later week opens: the status file decides, and it reads no database', () => {
  assert.equal(lastLearnerVisibleWeek(), 4);
  for (const week of LATER) assert.equal(canViewWeek('learner', week), false, `Week ${week}`);
  assert.doesNotMatch(read('lib/curriculum/week-content-status.mjs'), /supabase(?!-b1-b2\/content)|syllabus_week_details/);
});

test('new app, old database: no row gives no clips, and speaking-release copies nothing', async () => {
  assert.deepEqual(projectWeekAudio(undefined), NO_AUDIO);
  const { status, output, requests } = await release('--speaking-release', null);
  assert.equal(status, 1);
  assert.match(output, /Week 5 has no row in syllabus_week_details yet/);
  assert.deepEqual(requests.map(({ method }) => method), ['GET']);
});

test('release saves the sentences and addresses in one update, the app plays them, and revoke empties the row', async () => {
  const released = await release('--speaking-release', ROW);
  assert.equal(released.status, 0, released.output);
  assert.equal(savedRows(released).length, 1);
  const [row] = savedRows(released);
  assert.deepEqual(row.speaking.shadowingChunks.map((piece) => Object.keys(piece).sort()), Array(3).fill(['audioUrl', 'chunk']));
  assert.deepEqual(Object.keys(row.speaking).sort(), ['audioUrl', 'shadowingChunks']);
  const week = await (await app({ data: { payload: row }, error: null })).loadLearnerWeek(5);
  assert.deepEqual(week.shadowingChunks.map(({ text }) => text), SENTENCES);
  week.shadowingChunks.forEach(({ audioUrl }, index) => assert.ok(audioUrl.endsWith(`/weeks-05-08/ai-trial/speaking-week-5-shadowing-${index + 1}.mp3`), audioUrl));
  assert.match(projectWeekAudio(row).modelAudioUrl, /\/speaking-week-5-model\.mp3$/);

  const revoked = await release('--speaking-revoke', row);
  assert.equal(revoked.status, 0, revoked.output);
  assert.deepEqual(savedRows(revoked), [ROW], 'exactly the row of 0113 again');
});

test('a second release puts the newest sentence in the place of an older one', async () => {
  const old = { speaking: { shadowingChunks: [{ chunk: 'Old' }, {}, {}] } };
  const [row] = savedRows(await release('--speaking-release', old));
  assert.deepEqual(row.speaking.shadowingChunks.map(({ chunk }) => chunk), SENTENCES);
});

test('Weeks 1-4 keep the sentences of the database, in a release and in a revoke', async () => {
  const pieces = [1, 2, 3].map((index) => ({ chunk: `In the database ${index}`, listenFor: 'kept' }));
  for (const week of [1, 2, 3, 4]) assert.equal(releasedSentences(week, { weeks: [] }), null);
  const [row] = savedRows(await release('--speaking-release', { speaking: { shadowingChunks: pieces } }, { week: '1' }));
  assert.deepEqual(row.speaking.shadowingChunks.map(({ audioUrl, ...piece }) => { assert.ok(audioUrl); return piece; }), pieces);
  assert.deepEqual(savedRows(await release('--speaking-revoke', row, { week: '1' })), [{ speaking: { shadowingChunks: pieces } }]);
});

test('without exactly three sentences in the course file, the release stops before any request', async (t) => {
  const course = (...chunks) => ({ weeks: [{ number: 12, speaking: { shadowingChunks: chunks.map((chunk) => ({ chunk })) } }] });
  assert.deepEqual(releasedSentences(12, course('a', 'b', 'c')), ['a', 'b', 'c']);
  for (const wrong of [{ weeks: [] }, { weeks: [{ number: 12 }] }, course('a', 'b'), course('a', 'b', 'c', 'd'), course('a', ' ', 'c'), course('a', undefined, 'c')]) {
    assert.throws(() => releasedSentences(12, wrong), /Week 12: the course file needs exactly three sentences to repeat\. Nothing was copied or changed/);
  }
  // The real command, with a copy of the course in which one sentence is empty.
  const root = await mkdtemp(path.join(tmpdir(), 'release-0113-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const part of ['scripts', 'lib', 'supabase-b1-b2/content', 'package.json']) await cp(path.join(ROOT, part), path.join(root, part), { recursive: true });
  await symlink(path.join(ROOT, 'node_modules'), path.join(root, 'node_modules'));
  const file = path.join(root, 'supabase-b1-b2/content/curriculum/weeks-05-08-details.json');
  const details = JSON.parse(await readFile(file, 'utf8'));
  assert.equal((await release('--speaking-release', ROW, { root })).status, 0, 'the copy works before the change');
  details.weeks.find(({ number }) => number === 5).speaking.shadowingChunks[1].chunk = '';
  await writeFile(file, JSON.stringify(details));
  const { status, output, requests } = await release('--speaking-release', ROW, { root });
  assert.equal(status, 1);
  assert.match(output, /Week 5: the course file needs exactly three sentences to repeat/);
  assert.deepEqual(requests, []);
});
