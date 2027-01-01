import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import YAML from 'yaml';
import { COURSE_AUDIO, weekAudioFolder } from '../../lib/curriculum/course-audio-address.mjs';
import { WEEK_4_TALK, WEEK_4_TALK_FILE, modelTalkUrl } from '../../lib/curriculum/word-clips.mjs';
import { assertReviewKey, assertWeek4TalkKey } from '../../scripts/lib/course-audio/delete-guard.mjs';
import { PRODUCTION_PROJECT_REF } from '../../scripts/lib/course-audio/environment.mjs';
import { readWeek4Talk, speakingClipKey } from '../../scripts/lib/course-audio/speaking-trial.mjs';
import { releaseWeek4Talk } from '../../scripts/lib/course-audio/week-4-talk-release.mjs';

// No test here reaches a real service: Storage and fetch are fakes.
const root = new URL('../..', import.meta.url);
const PREVIEW = 'https://previewprojectref.supabase.co';
const PRODUCTION = `https://${PRODUCTION_PROJECT_REF}.supabase.co`;
const FOLDER = 'weeks-01-04/ai-trial/';
const WORD_CLIP_FOLDER = `${COURSE_AUDIO}${weekAudioFolder(4)}`;
const OLD = [speakingClipKey(4, 'model'), ...[1, 2, 3].map((index) => speakingClipKey(4, 'shadowing', index))];
const steps = YAML.parse(readFileSync(new URL('.github/workflows/course-audio.yml', root), 'utf8')).jobs.run.steps;
const step = (name) => steps.find((item) => item.name === name);

async function approvedTalk(t) {
  const artifactDir = await mkdtemp(path.join(tmpdir(), 'week-4-talk-'));
  t.after(() => rm(artifactDir, { recursive: true, force: true }));
  await writeFile(path.join(artifactDir, 'speaking-week-4-model.mp3'), 'approved talk');
  return artifactDir;
}

/** Storage as it is now: four older public clips, and the new talk in private review. */
function fakeStorage(inReview = 'approved talk') {
  const files = new Map(OLD.map((key) => [`course-audio/${key}`, `old ${key}`]));
  files.set(`course-audio-review/${OLD[0]}`, inReview);
  const client = {
    from: () => { throw new Error('the talk release must not touch the database'); },
    storage: { from: (bucket) => ({
      download: async (key) => ({ data: new Blob([files.get(`${bucket}/${key}`)]), error: null }),
      upload: async (key, body) => { files.set(`${bucket}/${key}`, body.toString()); return { error: null }; },
      getPublicUrl: (key) => ({ data: { publicUrl: `${bucket}/${key}` } }),
    }) },
  };
  return { client, files, fetchImpl: async (url) => (files.has(url) ? new Response(files.get(url)) : new Response('', { status: 404 })) };
}
const options = { url: PREVIEW, allowProductionRelease: false, wait: async () => {} };

test('the release adds the approved talk as one new file and leaves the four older clips as they were', async (t) => {
  const { client, files, fetchImpl } = fakeStorage();
  const before = new Map(files);
  await releaseWeek4Talk({ ...options, client, fetchImpl, artifactDir: await approvedTalk(t) });
  assert.equal(files.get(`course-audio/${FOLDER}${WEEK_4_TALK_FILE}`), 'approved talk');
  assert.equal(files.size, before.size + 1);
  for (const [key, body] of before) assert.equal(files.get(key), body, key);
});

test('a different private file, a changed text or production without the confirmation stops it before any upload', async (t) => {
  const artifactDir = await approvedTalk(t);
  const other = fakeStorage('another recording');
  await assert.rejects(releaseWeek4Talk({ ...options, client: other.client, fetchImpl: other.fetchImpl, artifactDir }), /private review bucket is not the approved file/);
  const { client, files, fetchImpl } = fakeStorage();
  const base = { ...options, client, fetchImpl, artifactDir };
  await assert.rejects(releaseWeek4Talk({ ...base, approved: { ...WEEK_4_TALK, textSha256: '0' } }), /has changed since the clip was recorded/);
  await assert.rejects(releaseWeek4Talk({ ...base, url: PRODUCTION }), /Refusing to change approval state on production/);
  assert.equal(files.size, 5);
  await assert.rejects(releaseWeek4Talk({ ...base, fetchImpl: async () => new Response('old') }), /a different file is online/);
  assert.equal(other.files.size, 5);
});

test('while the switch is on, the page has the text of the approved talk', async () => {
  const { text } = await readWeek4Talk();
  if (WEEK_4_TALK.released) assert.equal(createHash('sha256').update(text).digest('hex'), WEEK_4_TALK.textSha256,
    'The Week 4 talk has changed, so its approved clip is wrong. Record, approve and release it again.');
});

test('only a released Week 4 changes its address, and only when the switch is on', () => {
  const old = `${WORD_CLIP_FOLDER}speaking-week-4-model.mp3`;
  assert.equal(modelTalkUrl(4, old, { released: true }), `${WORD_CLIP_FOLDER}${WEEK_4_TALK_FILE}`);
  assert.equal(modelTalkUrl(4, old, { released: false }), old);
  assert.equal(modelTalkUrl(4, null, { released: true }), null);
  assert.equal(modelTalkUrl(3, old, { released: true }), old);
});

test('the new key is one exact file in the public bucket', () => {
  const key = `${FOLDER}${WEEK_4_TALK_FILE}`;
  assert.equal(assertWeek4TalkKey(key), key);
  assert.throws(() => assertWeek4TalkKey(key, 'course-audio-review'), /Refusing/);
  assert.throws(() => assertReviewKey(key), /Refusing/);
  for (const old of OLD) assert.throws(() => assertWeek4TalkKey(old), /Refusing/);
});

test('the workflow: both confirmations, no voice key, and a dry run with no Supabase key', () => {
  for (const name of ['Refuse an unacknowledged approval write on production', 'Warn that this run writes approval state on production', 'Fetch the approved clips']) {
    assert.match(step(name).if, /inputs\.mode == 'speaking-week-4-release'/);
  }
  const release = step('Release the approved Week 4 talk');
  const { WEEKS, ...words } = step('Release the approved word card clips').env;
  assert.equal(WEEKS, '${{ inputs.weeks }}');
  assert.deepEqual(release.env, words);
  assert.equal(release.env.ELEVENLABS_API_KEY, undefined);
  assert.doesNotMatch(release.run, /\$\{\{/);
});

test('the command line: a dry run needs no key, production is refused, and speaking-release refuses Week 4', async (t) => {
  const artifactDir = await approvedTalk(t);
  const run = (args) => spawnSync(process.execPath, ['scripts/generate-course-audio.mjs', ...args], {
    cwd: root, encoding: 'utf8', env: { PATH: process.env.PATH, NEXT_PUBLIC_SUPABASE_URL: PRODUCTION },
  });
  const dry = run(['--speaking-week-4-release', artifactDir, '--dry-run']);
  assert.equal(dry.status, 0, dry.stderr);
  assert.match(dry.stdout, /this is the approved Week 4 talk\. Nothing was uploaded/);
  const refused = run(['--speaking-week-4-release', artifactDir]);
  assert.equal(refused.status, 1);
  assert.match(refused.stdout + refused.stderr, /Refusing to change approval state on production/);
  const older = run(['--speaking-release', '4']);
  assert.equal(older.status, 1);
  assert.match(older.stdout + older.stderr, /has its own release/);
});
