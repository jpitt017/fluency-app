import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import YAML from 'yaml';
import { CLEANED_AUDIO } from '../../lib/curriculum/cleaned-audio.mjs';
import { COURSE_AUDIO, weekAudioFolder } from '../../lib/curriculum/course-audio-address.mjs';
import { CLEAN_FILTER, CLEAN_SETTINGS, assertSameTiming, cleanPublicRecording, cleanWithFfmpeg, soundShift } from '../../scripts/lib/course-audio/clean-audio.mjs';
import { decodeClip } from '../../scripts/lib/course-audio/say-it-level.mjs';
import { encodeMp3, pcmToWav } from '../../scripts/lib/course-audio/tts.mjs';
import { track } from '../helpers/fake-speech.mjs';

// No test here reaches a real service: fetch is a fake, and the audio is invented.
const steps = YAML.parse(readFileSync(new URL('../../.github/workflows/course-audio.yml', import.meta.url), 'utf8')).jobs.run.steps;
const step = (name) => steps.find((item) => item.name === name);
const sha = (body) => createHash('sha256').update(body).digest('hex');
const NAME = 'week-4-listening.mp3';
const COURSE_AUDIO_FOLDER = `${COURSE_AUDIO}${weekAudioFolder(1)}`;

async function folder(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'clean-audio-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}
const noisy = track([{ backgroundDb: -39, sentences: 15 }]);
const quiet = track([{ backgroundDb: -62, sentences: 15 }]);
const between = track([{ backgroundDb: -47, sentences: 15 }]);
const later = (samples, by) => Int16Array.from([...new Int16Array(by), ...samples.subarray(0, samples.length - by)]);
/** A "file" only names its sound. */
const sounds = { noisy, quiet, between, cut: quiet.subarray(0, quiet.length - 4_800), moved: later(quiet, 1_200) };
const fakes = (source, cleaned = 'quiet') => ({
  recordings: [{ kind: 'talk', week: 4, speaker: 'Joanne', name: NAME, url: `${COURSE_AUDIO_FOLDER}${NAME}` }],
  config: {},
  fetchImpl: async (url, { method, headers }) => {
    assert.equal(method, 'GET');
    assert.equal(headers, undefined, 'a public download sends no key');
    return new Response(source);
  },
  clean: async (_input, output) => writeFile(output, cleaned),
  decode: async (file) => sounds[await readFile(file, 'utf8')],
});

test('the settings are exactly the ones of the approved sample', () => {
  assert.deepEqual([...CLEAN_SETTINGS], ['highpass=f=75', 'afftdn=nr=12:nf=-30']);
  assert.equal(CLEAN_FILTER, 'highpass=f=75,apad=pad_len=1200,afftdn=nr=12:nf=-30,atrim=start_sample=1200');
});

test('a changed length or a moved sound is refused, because the captions would not match', () => {
  assert.deepEqual(assertSameTiming(noisy, quiet), { seconds: noisy.length / 48_000, shiftSeconds: 0 });
  assert.throws(() => assertSameTiming(noisy, quiet.subarray(0, quiet.length - 4_800)), /length changed.*captions would not match/);
  assert.equal(soundShift(noisy, later(quiet, 1_200)), 0.025);
  assert.throws(() => assertSameTiming(noisy, later(quiet, 1_200)), /sound moved by 0\.025s.*captions would not match/);
});

test('a failed recording gets a cleaned copy under a new name, with the same length', async (t) => {
  const outputDir = await folder(t);
  const result = await cleanPublicRecording({ ...fakes('noisy'), name: NAME, outputDir });
  assert.deepEqual(await readdir(outputDir), ['week-4-listening-cleaned.mp3']);
  assert.equal(result.before.verdict, 'fail');
  assert.equal(result.after.verdict, 'pass');
  assert.equal(result.seconds, noisy.length / 48_000);
  assert.equal(result.sourceSha256, sha('noisy'));
  assert.equal(result.sha256, sha('quiet'));
  for (const [cleaned, reason] of [['cut', /length changed/], ['moved', /sound moved/]]) {
    await assert.rejects(cleanPublicRecording({ ...fakes('noisy', cleaned), name: NAME, outputDir: await folder(t) }), reason);
  }
});

test('a pass or a warning is never cleaned, nor another file or a changed original', async (t) => {
  const outputDir = await folder(t);
  const never = { clean: async () => { throw new Error('nothing may be cleaned'); } };
  await assert.rejects(cleanPublicRecording({ ...fakes('quiet'), ...never, name: NAME, outputDir }), /did not fail .*pass/);
  await assert.rejects(cleanPublicRecording({ ...fakes('between'), ...never, name: NAME, outputDir }), /did not fail .*warn/);
  await assert.rejects(cleanPublicRecording({ ...fakes('noisy'), ...never, name: '../secret.mp3', outputDir }), /is not one of the public/);
  await assert.rejects(cleanPublicRecording({ ...fakes('noisy'), ...never, name: NAME, outputDir, config: { [NAME]: { sourceSha256: '0' } } }), /is not the file named in cleaned-audio\.json/);
  assert.match(CLEANED_AUDIO[NAME].sourceSha256, /^[0-9a-f]{64}$/);
});

const skip = spawnSync('ffmpeg', ['-version']).status !== 0 && 'ffmpeg is not installed';
test('real ffmpeg: the cleaned MP3 has the same length and timing, and less background sound', { skip }, async (t) => {
  const dir = await folder(t);
  const input = path.join(dir, 'in.mp3');
  const output = path.join(dir, 'out.mp3');
  // Hiss at the level of the Week 4 track once its rumble is gone.
  const hiss = track([{ backgroundDb: -45, sentences: 15 }]);
  await encodeMp3(pcmToWav(Buffer.from(hiss.buffer), 48_000), input);
  await cleanWithFfmpeg(input, output);
  const [before, after] = [await decodeClip(input), await decodeClip(output)];
  assert.equal(after.length, before.length, 'the same length, to the sample');
  assertSameTiming(before, after);
  const { measureSamples } = await import('../../scripts/lib/course-audio/background-check.mjs');
  assert.ok(measureSamples(after).gapDb > measureSamples(before).gapDb + 10);
});

test('the workflow gives the cleaning step no Supabase key and no ElevenLabs key', () => {
  const run = step('Clean one public recording');
  assert.deepEqual(run.env, { ONLY: '${{ inputs.only }}' });
  assert.doesNotMatch(run.run, /\$\{\{/);
  assert.match(step('Check SUPABASE_SERVICE_ROLE_KEY availability').if, /inputs\.mode != 'clean-audio'/);
  assert.doesNotMatch(step('Check ELEVENLABS_API_KEY availability').if, /clean-audio/);
  const code = readFileSync(new URL('../../scripts/lib/course-audio/clean-audio.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(code, /uploadToBucket|createClient|process\.env|\.upload\(/);
});
