import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import YAML from 'yaml';
import {
  assertWithinCharacterLimit,
  generateSayItClips,
  readSayItPlan,
  releaseSayItClips,
  selectSayItClips,
  spokenParts,
  totalCharacters,
} from '../../scripts/lib/course-audio/say-it-trial.mjs';
import { SPEAKER_VOICES } from '../../scripts/lib/course-audio/tts.mjs';
import { assertReviewKey, assertSayItKey } from '../../scripts/lib/course-audio/delete-guard.mjs';
import { PRODUCTION_PROJECT_REF } from '../../scripts/lib/course-audio/environment.mjs';
import { learnerSayItChecks, learnerSayItLines } from '../../lib/curriculum/say-it.ts';
import { COURSE_AUDIO, courseAudioUrl } from '../../lib/curriculum/course-audio-address.mjs';
import { sayItAudioResponse } from '../../lib/curriculum/say-it-audio.mjs';

// No test here reaches a real service: fetch, ffmpeg and Supabase are all fakes.
const details = JSON.parse(readFileSync(new URL('../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json', import.meta.url), 'utf8'));
const workflow = YAML.parse(readFileSync(new URL('../../.github/workflows/course-audio.yml', import.meta.url), 'utf8'));
const steps = workflow.jobs.run.steps;
const step = (name) => steps.find((item) => item.name === name);
const { clips, checkClips } = await readSayItPlan();
const PREVIEW = 'https://previewprojectref.supabase.co';
const PRODUCTION = `https://${PRODUCTION_PROJECT_REF}.supabase.co`;
const encoder = async (wav, file) => writeFile(file, wav);

/** One second of non-silent PCM16 at 24 kHz for every request. */
function fakeVoice() {
  const requests = [];
  const fetchImpl = async (url, init) => {
    requests.push({ url, body: JSON.parse(init.body) });
    return new Response(Buffer.alloc(48_000, 1));
  };
  return { requests, fetchImpl };
}

function fakeStorage() {
  const uploads = [];
  const client = {
    from: () => { throw new Error('a Say it release must not touch the database'); },
    storage: {
      from: (bucket) => ({
        upload: async (key, body) => { uploads.push({ bucket, key, body }); return { error: null }; },
        getPublicUrl: (key) => ({ data: { publicUrl: `${PREVIEW}/${bucket}/${key}` } }),
      }),
    },
  };
  return { client, uploads };
}

async function folder(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'say-it-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test('28 clips: 24 lines and the 4 quick checks that need their own', () => {
  assert.equal(clips.length, 28);
  assert.equal(clips.filter((clip) => /-s\d$/.test(clip.name)).length, 24);
  assert.deepEqual(clips.filter((clip) => /-c\d$/.test(clip.name)).map((clip) => clip.name), ['say-it-w2-c1', 'say-it-w2-c2', 'say-it-w3-c1', 'say-it-w4-c2']);
  assert.deepEqual(checkClips, {
    'W1-S1': 'say-it-w1-s4',
    'W2-S1': 'say-it-w2-c1',
    'W2-S2': 'say-it-w2-c2',
    'W3-S1': 'say-it-w3-c1',
    'W3-S2': 'say-it-w3-s6',
    'W4-S1': 'say-it-w4-s4',
    'W4-S2': 'say-it-w4-c2',
  });
  // Every check with audio plays exactly its own text.
  for (const week of details.weeks) for (const check of week.grammar.sayItChecks) {
    if (check.audioText) assert.equal(clips.find((clip) => clip.name === checkClips[check.id]).text, check.audioText);
    else assert.equal(checkClips[check.id], undefined);
  }
});

test('Aisha reads Weeks 1 and 3, the Host reads Weeks 2 and 4', () => {
  for (const clip of clips) assert.equal(clip.speaker, clip.week % 2 ? 'Aisha' : 'Host', clip.name);
});

test('a file name says only the week and the position, never an answer', () => {
  assert.equal(new Set(clips.map((clip) => clip.name)).size, clips.length);
  for (const clip of clips) assert.match(clip.key, /^weeks-01-04\/ai-trial\/say-it-w[1-4]-(?:s[1-6]|c[12])\.mp3$/);
});

test('separators become separate parts and no symbol or digit is ever voiced', () => {
  assert.deepEqual(spokenParts("I can swim. / I can't swim."), ['I can swim.', "I can't swim."]);
  assert.deepEqual(spokenParts('moved · worked · started'), ['moved.', 'worked.', 'started.']);
  assert.deepEqual(spokenParts('It was built in 1890.'), ['It was built in eighteen ninety.']);
  for (const clip of clips) for (const part of clip.parts) assert.doesNotMatch(part, /[·/\d*"]/, clip.name);
  assert.throws(() => spokenParts('It costs £5.'), /read aloud/);
  assert.throws(() => spokenParts(' · '), /no text/);
});

test('the whole set is under 1,000 characters, and a longer one stops before any request', async (t) => {
  assert.ok(totalCharacters(clips) <= 1_000);
  assert.equal(assertWithinCharacterLimit([{ characters: 1_000 }]), 1_000);
  assert.throws(() => assertWithinCharacterLimit([{ characters: 1_001 }]), /1001 characters is over the 1000 limit/);
  const voice = fakeVoice();
  await assert.rejects(generateSayItClips({ apiKey: 'k', outputDir: await folder(t), encoder, fetchImpl: voice.fetchImpl, limit: 100 }), /over the 100 limit/);
  assert.equal(voice.requests.length, 0);
});

test('retries count towards the limit', async (t) => {
  let calls = 0;
  const fetchImpl = async () => { calls += 1; return new Response('busy', { status: 503 }); };
  // 23 characters fit once in 30, but not twice.
  await assert.rejects(
    generateSayItClips({ apiKey: 'k', outputDir: await folder(t), encoder, fetchImpl, only: ['say-it-w1-s1'], limit: 30 }),
    /would pass the 30-character limit/,
  );
  assert.equal(calls, 1);
});

test('generation writes MP3s and a report to the folder, at the course pace, with a pause between parts', async (t) => {
  const outputDir = await folder(t);
  const voice = fakeVoice();
  const manifest = await generateSayItClips({ apiKey: 'k', outputDir, encoder, fetchImpl: voice.fetchImpl });
  assert.deepEqual((await readdir(outputDir)).sort(), [...clips.map((clip) => `${clip.name}.mp3`), 'say-it-review.json'].sort());
  assert.deepEqual(voice.requests.map((request) => request.body.text), clips.flatMap((clip) => clip.parts));
  for (const request of voice.requests) {
    assert.equal(request.body.voice_settings.speed, 0.8);
    assert.ok([SPEAKER_VOICES.Aisha.voice, SPEAKER_VOICES.Host.voice].some((id) => request.url.includes(id)));
  }
  assert.equal(manifest.charactersUsed, totalCharacters(clips));
  for (const clip of manifest.clips) {
    assert.equal(clip.charactersUsed, clip.characters);
    // Fake speech is 1 s a part; 0.5 s of silence at each end, 0.8 s between.
    assert.equal(clip.durationSeconds, Number((1 + clip.parts.length + 0.8 * (clip.parts.length - 1)).toFixed(2)));
  }
  const pcm = (await readFile(path.join(outputDir, 'say-it-w3-s4.mp3'))).subarray(44);
  const gap = pcm.subarray(1.5 * 48_000, 2.3 * 48_000);
  assert.ok(gap.length > 0 && gap.every((byte) => byte === 0), 'silence between "I can swim." and "I can\'t swim."');
});

test('named clips can be recorded again, and an unknown name is refused', async (t) => {
  assert.deepEqual(selectSayItClips(clips, ['say-it-w2-c1.mp3', 'say-it-w1-s3']).map((clip) => clip.name), ['say-it-w1-s3', 'say-it-w2-c1']);
  assert.throws(() => selectSayItClips(clips, ['say-it-w9-s1']), /Unknown Say it clip/);
  const voice = fakeVoice();
  await generateSayItClips({ apiKey: 'k', outputDir: await folder(t), encoder, fetchImpl: voice.fetchImpl, only: ['say-it-w4-c2'] });
  assert.deepEqual(voice.requests.map((request) => request.body.text), ['feel.']);
});

async function reviewed(t) {
  const artifactDir = await folder(t);
  await generateSayItClips({ apiKey: 'k', outputDir: artifactDir, encoder, fetchImpl: fakeVoice().fetchImpl });
  return artifactDir;
}

test('release uploads only the approved clips, to the public bucket, with no database write', async (t) => {
  const artifactDir = await reviewed(t);
  const { client, uploads } = fakeStorage();
  const released = await releaseSayItClips({ client, url: PREVIEW, artifactDir, approved: ['say-it-w1-s1', 'say-it-w3-c1'], allowProductionRelease: false });
  assert.deepEqual(uploads.map(({ bucket, key }) => `${bucket}/${key}`), [
    'course-audio/weeks-01-04/ai-trial/say-it-w1-s1.mp3',
    'course-audio/weeks-01-04/ai-trial/say-it-w3-c1.mp3',
  ]);
  assert.deepEqual(uploads[0].body, await readFile(path.join(artifactDir, 'say-it-w1-s1.mp3')));
  assert.equal(released.length, 2);
});

test('release is refused on production, and without names, before any upload', async (t) => {
  const artifactDir = await reviewed(t);
  const { client, uploads } = fakeStorage();
  const base = { client, artifactDir, approved: ['say-it-w1-s1'], allowProductionRelease: false };
  await assert.rejects(releaseSayItClips({ ...base, url: PRODUCTION }), /Refusing to change approval state on production/);
  await assert.rejects(releaseSayItClips({ ...base, url: 'nonsense' }), /Refusing/);
  await assert.rejects(releaseSayItClips({ ...base, url: PREVIEW, approved: [] }), /nothing is released by default/);
  await assert.rejects(releaseSayItClips({ ...base, url: PREVIEW, approved: ['say-it-w1-s1', 'say-it-w1-s9'] }), /Unknown/);
  assert.equal(uploads.length, 0);
});

test('release refuses a changed file, a changed line or a clip from another run, and uploads none of the set', async (t) => {
  const artifactDir = await reviewed(t);
  const manifestPath = path.join(artifactDir, 'say-it-review.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  const { client, uploads } = fakeStorage();
  const release = () => releaseSayItClips({ client, url: PREVIEW, artifactDir, approved: ['say-it-w1-s1', 'say-it-w1-s2'], allowProductionRelease: false });

  await writeFile(path.join(artifactDir, 'say-it-w1-s2.mp3'), 'something else');
  await assert.rejects(release(), /say-it-w1-s2 is not the file that was reviewed/);
  manifest.clips[1].parts = ['I was waiting for the train.'];
  await writeFile(manifestPath, JSON.stringify(manifest));
  await assert.rejects(release(), /recorded from different text/);
  manifest.clips.splice(1, 1);
  await writeFile(manifestPath, JSON.stringify(manifest));
  await assert.rejects(release(), /not in this review run/);
  assert.equal(uploads.length, 0);
});

test('a Say it key is valid in the public bucket only', () => {
  const key = 'weeks-01-04/ai-trial/say-it-w3-s1.mp3';
  assert.equal(assertSayItKey(key), key);
  assert.throws(() => assertSayItKey(key, 'course-audio-review'), /Refusing/);
  assert.throws(() => assertReviewKey(key), /Refusing/);
  for (const bad of ['say-it-w5-s1.mp3', 'say-it-w1-s7.mp3', 'say-it-w1-c3.mp3', 'say-it-w1-share.mp3', '../say-it-w1-s1.mp3']) {
    assert.throws(() => assertSayItKey(`weeks-01-04/ai-trial/${bad}`), /Refusing/, bad);
  }
});

test('the workflow gives say-it-generate no Supabase key and keeps its output as an artifact', () => {
  const running = steps.filter((item) => item.if?.includes("== 'say-it-generate'"));
  assert.ok(step('Record the Say it clips'));
  for (const item of running) {
    assert.equal(item.env?.SUPABASE_SERVICE_ROLE_KEY, undefined, item.name);
    assert.equal(item.env?.ALLOW_PRODUCTION_RELEASE, undefined, item.name);
  }
  assert.match(step('Check SUPABASE_SERVICE_ROLE_KEY availability').if, /inputs\.mode != 'say-it-generate'/);
  assert.equal(step('Record the Say it clips').env.ELEVENLABS_API_KEY, '${{ secrets.ELEVENLABS_API_KEY }}');
  assert.equal(step('Say it clips for a listen (MP3 + report)').with.path, 'say-it-review/');
  const cli = readFileSync(new URL('../../scripts/generate-course-audio.mjs', import.meta.url), 'utf8');
  const body = cli.slice(cli.indexOf('async function sayItGenerate('), cli.indexOf('async function sayItRelease('));
  assert.doesNotMatch(body, /requireSupabase|uploadToBucket|createClient/);
});

test('say-it-release needs the checkbox and the phrase, a reviewed run and named clips', () => {
  for (const name of ['Refuse an unacknowledged approval write on production', 'Warn that this run writes approval state on production']) {
    assert.match(step(name).if, /inputs\.mode == 'say-it-release'/);
  }
  const release = step('Release approved Say it clips');
  const speaking = step('Release approved speaking clips');
  assert.equal(release.env.ALLOW_PRODUCTION_RELEASE, speaking.env.ALLOW_PRODUCTION_RELEASE);
  const fetchStep = step('Fetch the reviewed Say it clips');
  assert.match(fetchStep.run, /course-audio\.yml workflow_dispatch success/);
  assert.deepEqual(workflow.permissions, { contents: 'read', actions: 'read' });
  // Typed inputs reach the shell as variables, never as script text.
  for (const item of [release, fetchStep, step('Record the Say it clips')]) assert.doesNotMatch(item.run, /\$\{\{/, item.name);
});

test('the command line plans without a key, and refuses a production release before reading anything', () => {
  const run = (args, env = {}) => spawnSync(process.execPath, ['scripts/generate-course-audio.mjs', ...args], {
    cwd: new URL('../..', import.meta.url), encoding: 'utf8', env: { PATH: process.env.PATH, ...env },
  });
  const plan = run(['--say-it-generate', '--weeks', '1,2,3,4', '--dry-run']);
  assert.equal(plan.status, 0, plan.stderr);
  assert.match(plan.stdout, /28 clips, \d+ characters \(limit 1000\)\. No audio generated/);
  const refused = run(['--say-it-release', '/nowhere', '--only', 'say-it-w1-s1'], { NEXT_PUBLIC_SUPABASE_URL: PRODUCTION });
  assert.equal(refused.status, 1);
  assert.match(refused.stdout, /Refusing to change approval state on production/);
});

const CLIP = COURSE_AUDIO;

test('all 24 lines and the 7 quick checks that use audio point at their own released clip', () => {
  let lines = 0;
  let checks = 0;
  for (const week of details.weeks) {
    for (const entry of week.grammar.sayIt) {
      const clip = clips.find((item) => item.week === week.number && /-s\d$/.test(item.name) && item.text === entry.written);
      assert.equal(entry.audioUrl, clip.key, entry.written);
      lines += 1;
    }
    for (const check of week.grammar.sayItChecks) {
      if (!check.audioText) { assert.equal(check.audioUrl, undefined, check.id); continue; }
      const clip = clips.find((item) => item.name === checkClips[check.id]);
      assert.equal(clip.text, check.audioText);
      assert.equal(check.audioUrl, clip.key, check.id);
      checks += 1;
    }
  }
  assert.equal(lines, 24);
  assert.equal(checks, 7);
});

test('a learner gets the full address of each clip, and the address is written in one place only', () => {
  // Any project will do: after a move, only the line in course-audio-address.mjs changes.
  const [, project] = /^https:\/\/([a-z0-9]{20})\.supabase\.co\/storage\/v1\/object\/public\/course-audio\/$/.exec(COURSE_AUDIO);
  for (const week of details.weeks) {
    assert.deepEqual(learnerSayItLines(week.grammar.sayIt).map((entry) => entry.audioUrl), week.grammar.sayIt.map((entry) => `${CLIP}${entry.audioUrl}`));
  }
  assert.deepEqual([undefined, null, ' '].map(courseAudioUrl), [null, null, null], 'no clip, so no Listen button');
  assert.deepEqual(learnerSayItLines(undefined), []);
  const repo = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');
  assert.match(repo('lib/curriculum/learner-grammar.ts'), /sayIt: learnerSayItLines\(grammar\.sayIt\)/);
  assert.match(repo('src/app/api/week/grammar/say-it-audio/route.ts'), /courseAudioUrl\(check\.audioUrl\)/);
  const found = spawnSync('git', ['grep', '-lF', project, '--', 'src', 'lib', 'components', 'utils', 'public', 'supabase-b1-b2/content'], { cwd: new URL('../..', import.meta.url), encoding: 'utf8' });
  assert.deepEqual(found.stdout.trim().split('\n'), ['lib/curriculum/course-audio-address.mjs']);
});

test('what the browser gets for a quick check never points to its clip, words or answer', () => {
  for (const week of details.weeks) {
    const sent = learnerSayItChecks(week.grammar.sayItChecks, week.number);
    assert.equal(sent.length, 2, `week ${week.number}`);
    const lineClips = week.grammar.sayIt.map((entry) => entry.audioUrl);
    for (const check of sent) {
      const authored = week.grammar.sayItChecks.find((item) => item.id === check.id);
      assert.deepEqual(Object.keys(check).sort(), ['audioUrl', 'id', 'options', 'question']);
      assert.equal(check.audioUrl, authored.audioText ? `/api/week/grammar/say-it-audio?week=${week.number}&id=${check.id}` : null);
      assert.ok(!lineClips.includes(check.audioUrl));
    }
  }
});

test('the quick-check clip supports the byte ranges iPhones ask for, and a missing clip is a plain failure', async (t) => {
  t.mock.method(console, 'error', () => {});
  const asked = [];
  const file = async (url) => { asked.push(url); return new Response(Buffer.from('0123456789'), { headers: { etag: 'w3-s6' } }); };
  const get = (range) => sayItAudioResponse(`${CLIP}x.mp3`, range, file);
  const whole = await get(null);
  assert.equal(whole.status, 200);
  assert.equal(await whole.text(), '0123456789');
  assert.equal(whole.headers.get('etag'), null, 'nothing from the storage answer is passed on');
  for (const [range, body, contentRange] of [['bytes=0-1', '01', 'bytes 0-1/10'], ['bytes=4-', '456789', 'bytes 4-9/10'], ['bytes=-3', '789', 'bytes 7-9/10'], ['bytes=8-99', '89', 'bytes 8-9/10']]) {
    const part = await get(range);
    assert.equal(part.status, 206, range);
    assert.equal(await part.text(), body);
    assert.equal(part.headers.get('content-range'), contentRange);
  }
  assert.equal((await get('bytes=10-')).status, 416);
  const missing = await sayItAudioResponse(`${CLIP}x.mp3`, null, async () => new Response('', { status: 404 }));
  assert.equal(missing.status, 502);
  assert.equal(await missing.text(), '');
});
