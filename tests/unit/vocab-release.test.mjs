import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import YAML from 'yaml';
import { COURSE_AUDIO, weekAudioFolder } from '../../lib/curriculum/course-audio-address.mjs';
import { WORD_CLIPS, wordClipName, wordClipUrl, wordClipWeeks } from '../../lib/curriculum/word-clips.mjs';
import { missingWordClips } from '../../scripts/check-word-clips.mjs';
import { assertReviewKey, assertVocabKey } from '../../scripts/lib/course-audio/delete-guard.mjs';
import { PRODUCTION_PROJECT_REF } from '../../scripts/lib/course-audio/environment.mjs';
import { readApprovedVocabClips, releaseVocabClips, spokenTextSha256 } from '../../scripts/lib/course-audio/vocab-release.mjs';
import { readVocabPlan } from '../../scripts/lib/course-audio/vocab-trial.mjs';

// No test here reaches a real service: Storage and fetch are fakes.
const root = new URL('../..', import.meta.url);
const PREVIEW = 'https://previewprojectref.supabase.co';
const PRODUCTION = `https://${PRODUCTION_PROJECT_REF}.supabase.co`;
const FOLDER = 'weeks-01-04/ai-trial/';
const SET = '1,2,3,4';
const WORD_CLIP_FOLDER = `${COURSE_AUDIO}${weekAudioFolder(1)}`;
const on = { [SET]: { released: true } };
const off = { [SET]: { released: false } };
const plan = await readVocabPlan();
const steps = YAML.parse(readFileSync(new URL('.github/workflows/course-audio.yml', root), 'utf8')).jobs.run.steps;
const step = (name) => steps.find((item) => item.name === name);
const sha256 = (value) => createHash('sha256').update(value).digest('hex');

/** A folder like the approved download. */
async function approvedRun(t, change = () => {}) {
  const artifactDir = await mkdtemp(path.join(tmpdir(), 'vocab-release-'));
  t.after(() => rm(artifactDir, { recursive: true, force: true }));
  const clips = plan.map((spec) => ({ ...spec, sha256: sha256(spec.name), source: { run: WORD_CLIPS[SET].run } }));
  for (const { name } of clips) await writeFile(path.join(artifactDir, `${name}.mp3`), name);
  await change(clips, artifactDir);
  await writeFile(path.join(artifactDir, 'vocab-review.json'), JSON.stringify({ clips }));
  return artifactDir;
}

function fakeStorage({ failAt = Infinity } = {}) {
  const files = new Map();
  const client = {
    from: () => { throw new Error('a word card release must not touch the database'); },
    storage: { from: (bucket) => ({
      upload: async (key, body) => {
        if (files.size >= failAt) return { error: { status: 403, message: 'no' } };
        files.set(`${PREVIEW}/${bucket}/${key}`, body);
        return { error: null };
      },
      getPublicUrl: (key) => ({ data: { publicUrl: `${PREVIEW}/${bucket}/${key}` } }),
    }) },
  };
  const fetchImpl = async (url) => (files.has(url) ? new Response(files.get(url)) : new Response('', { status: 404 }));
  return { client, files, fetchImpl };
}
const options = { set: SET, url: PREVIEW, allowProductionRelease: false, wait: async () => {} };

test('the release uploads exactly the 58 approved files, then checks each one online', async (t) => {
  const artifactDir = await approvedRun(t);
  const { client, files, fetchImpl } = fakeStorage();
  const released = await releaseVocabClips({ ...options, client, fetchImpl, artifactDir });
  assert.equal(released.length, 58);
  assert.deepEqual([...files.keys()], plan.map(({ name }) => `${PREVIEW}/course-audio/${FOLDER}${name}.mp3`));
  assert.deepEqual(files.get(released[0].url), await readFile(path.join(artifactDir, `${plan[0].name}.mp3`)));
});

test('one wrong file, text or run stops everything before the first upload', async (t) => {
  const cases = [
    [/is not the file that was approved/, async (clips, dir) => writeFile(path.join(dir, `${clips[40].name}.mp3`), 'changed')],
    [/the card has changed/, (clips) => { clips[57].parts = ['another word.', 'Another sentence.']; }],
    [/the card has changed/, (clips) => { clips[3].speaker = 'Host'; }],
    [/is not a levelled clip of run 51763294791/, (clips) => { clips[5].source.run = '1'; }],
    [/is not a levelled clip/, (clips) => { delete clips[5].source; }],
    [/exactly the 58 word card clips/, async (clips, dir) => rm(path.join(dir, `${clips[9].name}.mp3`))],
    [/exactly the 58 word card clips/, async (clips, dir) => writeFile(path.join(dir, 'vocab-w1-extra.mp3'), 'x')],
  ];
  for (const [message, change] of cases) {
    const { client, files, fetchImpl } = fakeStorage();
    await assert.rejects(releaseVocabClips({ ...options, client, fetchImpl, artifactDir: await approvedRun(t, change) }), message);
    assert.equal(files.size, 0);
  }
});

test('production and unknown projects are refused without the typed confirmation', async (t) => {
  const artifactDir = await approvedRun(t);
  const { client, files, fetchImpl } = fakeStorage();
  await assert.rejects(releaseVocabClips({ ...options, client, fetchImpl, artifactDir, url: PRODUCTION }), /Refusing to change approval state on production/);
  await assert.rejects(releaseVocabClips({ ...options, client, fetchImpl, artifactDir, url: 'nonsense' }), /Refusing/);
  assert.equal(files.size, 0);
});

test('a failed upload, or a different or missing file online, fails the release', async (t) => {
  const artifactDir = await approvedRun(t);
  const stopped = fakeStorage({ failAt: 10 });
  await assert.rejects(releaseVocabClips({ ...options, client: stopped.client, fetchImpl: stopped.fetchImpl, artifactDir }), /Upload of .* failed/);
  const { client } = fakeStorage();
  await assert.rejects(releaseVocabClips({ ...options, client, artifactDir, fetchImpl: async () => new Response('old') }), /a different file is online.*Keep "released" off/);
  await assert.rejects(releaseVocabClips({ ...options, client, artifactDir, fetchImpl: async () => new Response('', { status: 404 }) }), /HTTP 404/);
});

test('the Weeks 1–4 cards say what their approved clips say', () => {
  assert.notEqual(spokenTextSha256(plan.map((item) => ({ ...item, parts: ['x'] }))), WORD_CLIPS[SET].textSha256);
  assert.equal(spokenTextSha256(plan), WORD_CLIPS[SET].textSha256);
});

test('every entry has each week once, and is switched on only with its own approved run and text', async () => {
  const weeks = Object.keys(WORD_CLIPS).flatMap(wordClipWeeks);
  assert.equal(new Set(weeks).size, weeks.length);
  for (const [set, entry] of Object.entries(WORD_CLIPS)) {
    assert.match(set, /^[1-9]\d?(?:,[1-9]\d?)*$/);
    if (!entry.released) continue;
    assert.equal(spokenTextSha256(await readVocabPlan(undefined, wordClipWeeks(set))), entry.textSha256,
      `A word card of weeks ${set} has changed, so its approved clip is wrong. Turn "released" off, or record, approve and release the clips again.`);
    assert.match(entry.artifactSha256, /^[0-9a-f]{64}$/);
    assert.match(entry.run, /^\d+$/);
  }
});

test('switched off, a card has only its older clip; switched on, every card has its new one', () => {
  const old = { target: 'get used to', audioUrl: '/audio/module-1/get-used-to.mp3' };
  assert.equal(wordClipUrl(1, old, off), old.audioUrl);
  assert.equal(wordClipUrl(1, { target: 'lonely' }, off), null);
  assert.equal(wordClipUrl(1, { target: 'lonely' }, { [SET]: { released: 'false' } }), null, 'only true turns it on');
  assert.equal(wordClipUrl(1, old, on), `${WORD_CLIP_FOLDER}vocab-w1-get-used-to.mp3`);
  // The address is the one that the release writes to.
  assert.equal(WORD_CLIP_FOLDER, `${PRODUCTION}/storage/v1/object/public/course-audio/${FOLDER}`);
  for (const { week, text, name } of plan) assert.equal(wordClipName(week, text), name);
});

test('CI refuses the switch while any clip is not online, and asks for nothing while it is off', async () => {
  const wait = async () => {};
  const online = (missing) => async (url, { method }) => {
    assert.equal(method, 'HEAD');
    return url.endsWith(missing) ? new Response('', { status: 400 }) : new Response('', { headers: { 'content-type': 'audio/mpeg' } });
  };
  const never = async () => { throw new Error('no request expected'); };
  assert.deepEqual(await missingWordClips({ config: off, talk: { released: false }, cleaned: {}, fetchImpl: never, wait }), []);
  assert.deepEqual(await missingWordClips({ config: on, talk: { released: true }, cleaned: {}, fetchImpl: online('nothing'), wait }), []);
  assert.deepEqual(await missingWordClips({ config: on, talk: { released: false }, cleaned: {}, fetchImpl: online('vocab-w2-goal.mp3'), wait }), ['vocab-w2-goal: HTTP 400']);
  assert.deepEqual(await missingWordClips({ config: off, talk: { released: true }, cleaned: {}, fetchImpl: online('speaking-week-4-model-2.mp3'), wait }), ['the Week 4 talk: HTTP 400']);
  assert.match(readFileSync(new URL('.github/workflows/ci.yml', root), 'utf8'), /run: node scripts\/check-word-clips\.mjs\n/);
});

test('a word card key is valid in the public bucket only', () => {
  const key = `${FOLDER}vocab-w2-put-something-off.mp3`;
  assert.equal(assertVocabKey(key), key);
  assert.throws(() => assertVocabKey(key, 'course-audio-review'), /Refusing/);
  assert.throws(() => assertReviewKey(key), /Refusing/);
  for (const bad of ['vocab-w1-unknown.mp3', 'vocab-w5-scam.mp3', 'vocab-w1-goal.wav', 'vocab-w1-.mp3', 'week-1-listening.mp3', '../vocab-w1-goal.mp3']) {
    assert.throws(() => assertVocabKey(`${FOLDER}${bad}`), /Refusing/, bad);
  }
  for (const { name } of plan) assert.equal(assertVocabKey(`${FOLDER}${name}.mp3`), `${FOLDER}${name}.mp3`);
});

test('the workflow: exact download, both confirmations, no voice key, and a dry run with no Supabase key', () => {
  for (const name of ['Refuse an unacknowledged approval write on production', 'Warn that this run writes approval state on production']) {
    assert.match(step(name).if, /inputs\.mode == 'vocab-release'/);
  }
  const release = step('Release the approved word card clips');
  assert.equal(release.env.ALLOW_PRODUCTION_RELEASE, step('Release approved Say it clips').env.ALLOW_PRODUCTION_RELEASE);
  assert.equal(release.env.SUPABASE_SERVICE_ROLE_KEY, "${{ !inputs.dry_run && secrets.SUPABASE_SERVICE_ROLE_KEY || '' }}");
  const fetchStep = step('Fetch the approved clips');
  assert.ok(steps.indexOf(fetchStep) < steps.indexOf(release));
  assert.match(fetchStep.run, /sha256sum --check --strict/);
  assert.ok(fetchStep.run.indexOf('sha256sum') < fetchStep.run.indexOf('unzip'));
  for (const item of [release, fetchStep]) {
    assert.doesNotMatch(item.run, /\$\{\{/, item.name);
    assert.equal(item.env.ELEVENLABS_API_KEY, undefined, item.name);
  }
});

test('the command line: a dry run checks all files without a key, and production is refused', async (t) => {
  const artifactDir = await approvedRun(t);
  const run = (args, env = {}) => spawnSync(process.execPath, ['scripts/generate-course-audio.mjs', '--vocab-release', artifactDir, '--weeks', SET, ...args], {
    cwd: root, encoding: 'utf8', env: { PATH: process.env.PATH, ...env },
  });
  const dry = run(['--dry-run'], { NEXT_PUBLIC_SUPABASE_URL: PRODUCTION });
  assert.equal(dry.status, 0, dry.stderr);
  assert.match(dry.stdout, /all 58 files are the approved ones\. Nothing was uploaded/);
  const refused = run([], { NEXT_PUBLIC_SUPABASE_URL: PRODUCTION });
  assert.equal(refused.status, 1);
  assert.match(refused.stdout + refused.stderr, /Refusing to change approval state on production/);
  assert.equal((await readApprovedVocabClips({ artifactDir, set: SET })).length, 58);
});
