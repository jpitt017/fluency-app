import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import YAML from 'yaml';
import { CLEANED_AUDIO, cleanedFileName, playedAudioUrl } from '../../lib/curriculum/cleaned-audio.mjs';
import { COURSE_AUDIO, weekAudioFolder } from '../../lib/curriculum/course-audio-address.mjs';
import { missingWordClips } from '../../scripts/check-word-clips.mjs';
import { readApprovedCleaned, releaseCleaned } from '../../scripts/lib/course-audio/clean-release.mjs';
import { assertCleanedKey, assertReviewKey } from '../../scripts/lib/course-audio/delete-guard.mjs';
import { PRODUCTION_PROJECT_REF } from '../../scripts/lib/course-audio/environment.mjs';
import { generateListeningTrial } from '../../scripts/lib/course-audio/listening-trial.mjs';
import { uploadToBucket } from '../../scripts/lib/course-audio/publish.mjs';
import { loadAppModule } from '../helpers/load-app-module.mjs';

// No test here reaches a real service: Storage and fetch are fakes.
const root = new URL('../..', import.meta.url);
const PRODUCTION = `https://${PRODUCTION_PROJECT_REF}.supabase.co`;
const FOLDER = 'weeks-01-04/ai-trial/';
const COURSE_AUDIO_FOLDER = `${COURSE_AUDIO}${weekAudioFolder(1)}`;
const NAME = 'week-4-listening.mp3';
const CLEANED = 'week-4-listening-cleaned.mp3';
const steps = YAML.parse(readFileSync(new URL('.github/workflows/course-audio.yml', root), 'utf8')).jobs.run.steps;
const step = (name) => steps.find((item) => item.name === name);
const sha = (body) => createHash('sha256').update(body).digest('hex');
const approved = { released: false, run: '123', artifactSha256: sha('zip'), sourceSha256: sha('current track'), sha256: sha('cleaned track') };
const config = { [NAME]: approved };

async function folder(t, body = 'cleaned track') {
  const artifactDir = await mkdtemp(path.join(tmpdir(), 'clean-release-'));
  t.after(() => rm(artifactDir, { recursive: true, force: true }));
  await writeFile(path.join(artifactDir, CLEANED), body);
  return artifactDir;
}

function fakeStorage(current = 'current track') {
  const files = new Map([[NAME, current], ['week-4-listening.vtt', 'captions']]);
  const client = {
    from: () => { throw new Error('the release must not touch the database'); },
    storage: { from: (bucket) => ({
      upload: async (key, body) => { assert.equal(bucket, 'course-audio'); files.set(key.replace(FOLDER, ''), body.toString()); return { error: null }; },
      remove: () => { throw new Error('the release must not delete anything'); },
      getPublicUrl: (key) => ({ data: { publicUrl: `${COURSE_AUDIO_FOLDER}${key.replace(FOLDER, '')}` } }),
    }) },
  };
  const fetchImpl = async (url) => { const body = files.get(url.split('/').pop()); return body ? new Response(body) : new Response('', { status: 404 }); };
  return { client, files, fetchImpl };
}
const options = { name: NAME, config, url: 'https://previewprojectref.supabase.co', allowProductionRelease: false, wait: async () => {} };

test('the release adds one new file; the current track and its captions stay as they were', async (t) => {
  const { client, files, fetchImpl } = fakeStorage();
  const clip = await releaseCleaned({ ...options, client, fetchImpl, artifactDir: await folder(t) });
  assert.equal(clip.name, CLEANED);
  assert.deepEqual([...files], [[NAME, 'current track'], ['week-4-listening.vtt', 'captions'], [CLEANED, 'cleaned track']]);
});

test('no approval, another file, a changed original or production without both keys: nothing is uploaded', async (t) => {
  const artifactDir = await folder(t);
  const { client, files, fetchImpl } = fakeStorage();
  const base = { ...options, client, fetchImpl, artifactDir };
  for (const missing of ['run', 'artifactSha256', 'sha256']) {
    await assert.rejects(releaseCleaned({ ...base, config: { [NAME]: { ...approved, [missing]: null } } }), /No cleaned copy .* is approved yet/);
  }
  await assert.rejects(releaseCleaned({ ...base, name: 'week-1-listening.mp3' }), /has no entry/);
  await assert.rejects(releaseCleaned({ ...base, name: 'constructor' }), /has no entry/);
  await assert.rejects(releaseCleaned({ ...base, artifactDir: await folder(t, 'another file') }), /is not the file that was approved/);
  await assert.rejects(releaseCleaned({ ...base, fetchImpl: fakeStorage('a new recording').fetchImpl }), /has changed since the cleaned copy was made/);
  await assert.rejects(releaseCleaned({ ...base, url: PRODUCTION }), /Refusing to change approval state on production/);
  assert.equal(files.size, 2);
});

test('a dry run reads the approved file and uploads nothing', async (t) => {
  const { files, fetchImpl } = fakeStorage();
  assert.equal((await readApprovedCleaned({ name: NAME, config, fetchImpl, artifactDir: await folder(t) })).sha256, approved.sha256);
  assert.equal(files.size, 2);
});

test('the key is the exact cleaned name of a listed recording, in the public bucket only', async () => {
  assert.equal(assertCleanedKey(`${FOLDER}${CLEANED}`), `${FOLDER}${CLEANED}`);
  assert.throws(() => assertCleanedKey(`${FOLDER}${CLEANED}`, 'course-audio-review'), /Refusing/);
  assert.throws(() => assertReviewKey(`${FOLDER}${CLEANED}`), /Refusing/);
  for (const name of [NAME, 'week-1-listening-cleaned.mp3', 'vocab-w1-goal-cleaned.mp3']) {
    assert.throws(() => assertCleanedKey(`${FOLDER}${name}`), /Refusing/);
  }
  // A word card pattern would also match this name; the exact list wins.
  await assert.rejects(uploadToBucket({}, { key: `${FOLDER}vocab-w1-goal-cleaned.mp3` }), /not a cleaned copy/);
});

test('the switch: off keeps the current file, on plays the copy, and an unreleased recording stays silent', () => {
  const url = `${COURSE_AUDIO_FOLDER}${NAME}`;
  const on = { [NAME]: { released: true } };
  assert.equal(playedAudioUrl(url, { [NAME]: { released: false } }), url);
  assert.equal(playedAudioUrl(url, { [NAME]: { released: 'true' } }), url, 'only true turns it on');
  assert.equal(playedAudioUrl(url, on), `${COURSE_AUDIO_FOLDER}${CLEANED}`);
  assert.equal(playedAudioUrl(`${COURSE_AUDIO_FOLDER}week-1-listening.mp3`, on), `${COURSE_AUDIO_FOLDER}week-1-listening.mp3`);
  assert.equal(playedAudioUrl('/audio/week-4-listening.mp3', on), '/audio/week-4-listening.mp3');
  assert.equal(playedAudioUrl(null, on), null);
});

test('the listening page takes the address through the switch, and keeps the captions and the length', async () => {
  const row = { week: 4, audio_url: `${COURSE_AUDIO_FOLDER}${NAME}`, captions_url: `${COURSE_AUDIO_FOLDER}week-4-listening.vtt`, source: 'ai-trial', duration_seconds: 89.9, released: true };
  const load = async (rows, on) => (await loadAppModule('lib/curriculum/load-listening-audio.ts', {
    '@/utils/supabase/server': { createServerSupabase: async () => ({ from: () => ({ select: async () => ({ data: rows, error: null }) }) }) },
    './cleaned-audio.mjs': { playedAudioUrl: (url) => playedAudioUrl(url, { [NAME]: { released: on } }) },
  })).loadPlayableTrialAudio(4);
  const off = await load([row], false);
  const on = await load([row], true);
  assert.equal(off.audioUrl, row.audio_url);
  assert.deepEqual(on, { ...off, audioUrl: `${COURSE_AUDIO_FOLDER}${CLEANED}` });
  assert.equal(await load([{ ...row, released: false }], true), null, 'the switch cannot release a week');
});

test('every entry names an exact source, and an entry is switched on only when it is approved', () => {
  for (const [name, entry] of Object.entries(CLEANED_AUDIO)) {
    assert.match(name, /^(?!.*-cleaned)[a-z0-9-]+\.mp3$/);
    assert.match(entry.sourceSha256, /^[0-9a-f]{64}$/);
    if (!entry.released) continue;
    for (const value of [entry.artifactSha256, entry.sha256]) assert.match(value ?? '', /^[0-9a-f]{64}$/, name);
    assert.match(entry.run ?? '', /^\d+$/, name);
  }
});

test('CI refuses the switch while the copy is not online', async () => {
  const check = (status) => missingWordClips({
    config: {}, talk: { released: false }, cleaned: { [NAME]: { released: true } }, wait: async () => {},
    fetchImpl: async (url) => { assert.ok(url.endsWith(`/${CLEANED}`)); return new Response('', { status, headers: { 'content-type': 'audio/mpeg' } }); },
  });
  assert.deepEqual(await check(200), []);
  assert.deepEqual(await check(404), [`${cleanedFileName(NAME)}: HTTP 404`]);
});

test('a week that plays a cleaned copy cannot be recorded again before the switch is off', async () => {
  await assert.rejects(generateListeningTrial({ weekSpec: { week: 4 }, cleaned: { [NAME]: { released: true } } }), /Turn its switch off/);
});

test('the workflow: both confirmations, no voice key, and a dry run with no Supabase key', () => {
  for (const name of ['Refuse an unacknowledged approval write on production', 'Warn that this run writes approval state on production', 'Fetch the approved clips']) {
    assert.match(step(name).if, /inputs\.mode == 'clean-release'/);
  }
  const release = step('Release the approved cleaned copy');
  const { ONLY, ...env } = release.env;
  assert.equal(ONLY, '${{ inputs.only }}');
  assert.deepEqual(env, step('Release the approved Week 4 talk').env);
  assert.doesNotMatch(release.run, /\$\{\{/);
});

test('the workflow finds the approved run of each kind, and stops when there is none', async (t) => {
  // The lines that read the approval, run for real with the committed files.
  const script = step('Fetch the approved clips').run.split('[ -z "$REVIEW_RUN" ]')[0];
  const run = (env, cwd = root) => spawnSync('bash', ['-e', '-c', `${script}\necho "$run $hash $artifact"`], { cwd, encoding: 'utf8', env: { PATH: process.env.PATH, ONLY: '', WEEKS: '', ...env } });
  if (spawnSync('jq', ['--version']).status !== 0) return t.skip('jq is not installed');
  assert.match(run({ MODE: 'speaking-week-4-release' }).stdout, /^\d+ [0-9a-f]{64} speaking-review\n$/);
  assert.match(run({ MODE: 'vocab-release', WEEKS: '1, 2, 3, 4' }).stdout, /^\d+ [0-9a-f]{64} vocab-levelled\n$/);
  assert.match(run({ MODE: 'vocab-release', WEEKS: '5' }).stdout, /^53211127422 [0-9a-f]{64} vocab-levelled\n$/);
  // Weeks 6–8 have no approved run yet, and a part of a set is not a set.
  for (const WEEKS of ['6,7,8', '1', '1,2,3,4,5', '']) {
    const refused = run({ MODE: 'vocab-release', WEEKS });
    assert.equal(refused.status, 1, WEEKS);
    assert.match(refused.stdout, /::error::No approved run.*For vocab-release, give weeks/, WEEKS);
  }
  const dir = await folder(t);
  await mkdir(path.join(dir, 'lib/curriculum'), { recursive: true });
  await writeFile(path.join(dir, 'lib/curriculum/cleaned-audio.json'), JSON.stringify({ ...config, 'a.mp3': { ...approved, run: null } }));
  assert.equal(run({ MODE: 'clean-release', ONLY: NAME }, dir).stdout, `123 ${approved.artifactSha256} cleaned-audio\n`);
  for (const ONLY of ['', 'a.mp3', 'other.mp3']) {
    const refused = run({ MODE: 'clean-release', ONLY }, dir);
    assert.equal(refused.status, 1);
    assert.match(refused.stdout, /::error::No approved run/);
  }
});

test('the command line: production is refused without the confirmation', async (t) => {
  const refused = spawnSync(process.execPath, ['scripts/generate-course-audio.mjs', '--clean-release', await folder(t), '--only', NAME], {
    cwd: root, encoding: 'utf8', env: { PATH: process.env.PATH, NEXT_PUBLIC_SUPABASE_URL: PRODUCTION },
  });
  assert.equal(refused.status, 1);
  assert.match(refused.stdout + refused.stderr, /Refusing to change approval state on production/);
});
