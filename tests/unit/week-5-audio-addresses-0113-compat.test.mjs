// 0113 adds the Week 5 row for the audio addresses. Both rolling-deployment
// directions, without a database. The database itself is tested in
// tests/database/week-5-audio-addresses-0113.mjs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { weekDetails } from '../../lib/curriculum/content/week-details.mjs';
import { getWeekContentStatus } from '../../lib/curriculum/week-content-status.mjs';
import { runRelease } from '../helpers/course-audio-release-fingerprint.mjs';
import { loadAppModule } from '../helpers/load-app-module.mjs';

const read = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');
const code = (sql) => sql.replace(/^\s*--.*$/gm, '');
const migration = code(read('supabase-b1-b2/migrations/0113_week_5_audio_addresses.sql'));
const undo = code(read('docs/rollouts/week-5-audio-addresses-0113-undo.sql'));
const select = code(read('docs/rollouts/week-5-audio-addresses-0113.select.sql'));
const rowIn = (sql) => JSON.parse(sql.match(/'(\{"speaking"[\s\S]*?\]\}\})'/)[1].replaceAll("''", "'"));
const ROW = rowIn(migration);
const week5 = weekDetails.weeks.find((week) => week.number === 5);
const SENTENCES = week5.speaking.shadowingChunks.map(({ chunk }) => chunk);

const NO_AUDIO = { modelAudioUrl: null, sentenceAudio: {} };
const { projectWeekAudio } = await loadAppModule('lib/curriculum/syllabus-cache.ts', {
  'next/cache': { unstable_cache: (fn) => fn },
  '@/utils/supabase/admin': { createAdminSupabase: () => null },
});
const release = (mode, row) => runRelease([mode, '5'], { env: { FAKE_ROW: row ? JSON.stringify(row) : 'none' } });
const savedRow = ({ requests }) => requests.find(({ method }) => method === 'PATCH').body.payload;

test('the row holds the three sentences to repeat and nothing else', () => {
  assert.equal(SENTENCES.length, 3);
  assert.deepEqual(ROW, { speaking: { shadowingChunks: SENTENCES.map((chunk) => ({ chunk })) } },
    'The app plays a clip only beside the exact sentence. If a sentence changed, its clip and the database row must change too.');
  assert.doesNotMatch(JSON.stringify(ROW), /https?:|audioUrl|listenFor|key|accepted|reason|whyNot|model|script|prompt/);
});

test('the undo and the select use the same row, and the files touch only Week 5 of one table', () => {
  assert.deepEqual(rowIn(undo), ROW);
  assert.deepEqual(rowIn(select), ROW);
  for (const sql of [migration, undo]) {
    assert.deepEqual([...new Set(sql.match(/\bpublic\.\w+/g))], ['public.syllabus_week_details']);
    assert.doesNotMatch(sql, /\b(?:update|alter|create|drop|truncate|grant|revoke|commit|rollback|released)\b/i);
  }
  assert.match(migration, /on conflict \(week_number\) do nothing/);
  assert.doesNotMatch(migration, /\bdelete\b/i);
  assert.equal(migration.match(/\binsert\b/g).length, 1);
  assert.match(undo, /delete from public\.syllabus_week_details where week_number = 5 and payload = v_added/);
  assert.doesNotMatch(select, /\b(?:insert|update|delete|alter|create|drop|grant|revoke|set)\b/i);
});

test('Week 5 stays a draft', () => {
  assert.equal(getWeekContentStatus(5), 'draft');
});

test('old app, new database: the row without addresses gives no clips', () => {
  assert.deepEqual(projectWeekAudio(ROW), NO_AUDIO);
});

test('speaking-release saves four addresses in this row, the app finds them, and speaking-revoke takes them out', async () => {
  const released = await release('--speaking-release', ROW);
  assert.equal(released.status, 0, released.output);
  const row = savedRow(released);
  const audio = projectWeekAudio(row);
  assert.match(audio.modelAudioUrl, /\/course-audio\/weeks-05-08\/ai-trial\/speaking-week-5-model\.mp3$/);
  assert.deepEqual(Object.keys(audio.sentenceAudio), SENTENCES);
  Object.values(audio.sentenceAudio).forEach((url, index) => assert.ok(url.endsWith(`/speaking-week-5-shadowing-${index + 1}.mp3`), url));

  const revoked = await release('--speaking-revoke', row);
  assert.equal(revoked.status, 0, revoked.output);
  assert.deepEqual(savedRow(revoked), ROW, 'exactly the row of 0113 again');
});

test('new app, old database: no row gives no clips, and speaking-release copies nothing', async () => {
  assert.deepEqual(projectWeekAudio(undefined), NO_AUDIO);
  const { status, output, requests } = await release('--speaking-release', null);
  assert.equal(status, 1);
  assert.match(output, /Week 5 has no row in syllabus_week_details yet/);
  assert.deepEqual(requests.map(({ method }) => method), ['GET']);
});
