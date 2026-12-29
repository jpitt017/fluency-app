import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import YAML from 'yaml';
import { COURSE_AUDIO, weekAudioFolder } from '../../lib/curriculum/course-audio-address.mjs';
import { checkPublicAudio, publicRecordings, reportLines, reportNotice, speakerCues } from '../../scripts/lib/course-audio/public-background.mjs';
import { track } from '../helpers/fake-speech.mjs';

const FOLDER = `${COURSE_AUDIO}${weekAudioFolder(1)}`;
// No test here reaches a real service: fetch is a fake, and a "file" only names its sound.
const steps = YAML.parse(readFileSync(new URL('../../.github/workflows/course-audio.yml', import.meta.url), 'utf8')).jobs.run.steps;
const step = (name) => steps.find((item) => item.name === name);

const sounds = {
  clean: track([{ backgroundDb: -64, sentences: 15 }]),
  noisy: track([{ backgroundDb: -39, sentences: 15 }]),
  between: track([{ backgroundDb: -47, sentences: 15 }]),
  shortClean: track([{ backgroundDb: -64, sentences: 5 }]),
  shortNoisy: track([{ backgroundDb: -39, sentences: 5 }]),
};
const decode = async (file) => sounds[await readFile(file, 'utf8')];
const from = (files) => async (url, { method, headers }) => {
  assert.equal(method, 'GET');
  assert.equal(headers, undefined, 'a public download sends no key');
  const body = files[url.split('/').pop()];
  return body === undefined ? new Response('', { status: 404 }) : new Response(body);
};
const item = (kind, name, speaker = 'Host') => ({ kind, week: 1, speaker, name, url: `${FOLDER}${name}` });

test('the check covers the 4 tracks, 4 talks, 12 phrases and 58 word cards of Weeks 1–4', async () => {
  const recordings = (await publicRecordings()).filter(({ week }) => week <= 4);
  const count = (kind) => recordings.filter((recording) => recording.kind === kind).length;
  assert.deepEqual(['listening', 'talk', 'phrase', 'word'].map(count), [4, 4, 12, 58]);
  assert.equal(new Set(recordings.map((recording) => recording.url)).size, 78);
  for (const { url } of recordings) assert.ok(url.startsWith(FOLDER), url);
});

test('each speaker of a listening track gets a result, and the noisy one is named with times', async () => {
  const half = sounds.clean.length / 48_000;
  sounds.two = Int16Array.from([...sounds.clean, ...sounds.noisy]);
  const at = (value) => `00:00:${value.toFixed(3).padStart(6, '0')}`;
  const vtt = `WEBVTT\n\n1\n${at(0)} --> ${at(half)}\n<v Dan>One.</v>\n\n2\n${at(half)} --> 00:00:${(half * 2).toFixed(3)}\n<v Marta>Two.</v>\n`;
  const recording = { kind: 'listening', week: 3, name: 'week-3-listening.mp3', url: 'x/week-3-listening.mp3', captions: 'x/week-3-listening.vtt' };
  const report = await checkPublicAudio({ recordings: [recording], decode, fetchImpl: from({ 'week-3-listening.mp3': 'two', 'week-3-listening.vtt': vtt }) });
  const [result] = report.results;
  assert.equal(result.speakers.Dan.verdict, 'pass');
  assert.equal(result.speakers.Marta.verdict, 'fail');
  assert.ok(result.speakers.Marta.quietestDb > result.speakers.Dan.quietestDb + 15);
  assert.deepEqual(report.failed, ['week-3-listening.mp3']);
  const text = reportLines(report).join('\n');
  assert.match(text, /\| week-3-listening\.mp3 \| Dan \| [\d.]+ \| pass \|/);
  assert.match(text, /\| week-3-listening\.mp3 \| Marta \| [\d.]+ \| \*\*FAIL\*\* \|.*\d:\d\d\.\d/);
  assert.match(reportNotice(report), /W3 Dan [\d.]+.*Marta [\d.]+/);
});

test('a warning is listed with times and is never offered for cleaning', async () => {
  const report = await checkPublicAudio({ recordings: [item('talk', 'speaking-week-1-model.mp3')], decode, fetchImpl: from({ 'speaking-week-1-model.mp3': 'between' }) });
  assert.equal(report.results[0].outcome, 'warn');
  assert.deepEqual(report.failed, []);
  const text = reportLines(report).join('\n');
  assert.match(text, /warning: listen first\*\* \|.*\d:\d\d\.\d/);
  assert.match(text, /No recording failed, so none is cleaned/);
  assert.match(text, /Do not clean these before listening: `speaking-week-1-model\.mp3`/);
});

test('short clips are judged with the other clips of their voice', async () => {
  const names = (prefix) => [1, 2, 3, 4].map((number) => `${prefix}-${number}.mp3`);
  const files = Object.fromEntries([...names('aisha').map((name) => [name, 'shortClean']), ...names('host').map((name) => [name, 'shortNoisy']), ['alone.mp3', 'shortNoisy']]);
  const report = await checkPublicAudio({
    recordings: [...names('aisha').map((name) => item('word', name, 'Aisha')), ...names('host').map((name) => item('word', name)), item('phrase', 'alone.mp3')],
    decode, fetchImpl: from(files),
  });
  assert.equal(report.groups['word: Aisha'].verdict, 'pass');
  assert.equal(report.groups['word: Host'].verdict, 'fail');
  assert.deepEqual(report.failed, names('host'));
  assert.equal(report.results.at(-1).outcome, 'short', 'one short clip alone is not judged');
});

test('a file that cannot be read is reported, and captions without speakers are refused', async () => {
  const report = await checkPublicAudio({ recordings: [item('talk', 'gone.mp3')], decode, fetchImpl: from({}) });
  assert.equal(report.results[0].outcome, 'unread');
  assert.match(reportLines(report).join('\n'), /gone\.mp3: HTTP 404/);
  assert.throws(() => speakerCues('WEBVTT\n\n00:00.000 --> 00:01.000\nNo name\n'), /do not name one speaker/);
});

test('the workflow gives the check no key at all, and writes nothing online', () => {
  const run = step('Check the public audio for a background sound');
  assert.equal(run.env, undefined);
  assert.equal(run.run, 'node scripts/generate-course-audio.mjs --background-check');
  assert.match(step('Check SUPABASE_SERVICE_ROLE_KEY availability').if, /inputs\.mode != 'background-check'/);
  assert.doesNotMatch(step('Check ELEVENLABS_API_KEY availability').if, /background-check/);
  const code = readFileSync(new URL('../../scripts/lib/course-audio/public-background.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(code, /uploadToBucket|createClient|process\.env|\.upload\(/);
});
