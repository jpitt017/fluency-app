import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import YAML from 'yaml';
import { SPEAKER_VOICES } from '../../scripts/lib/course-audio/tts.mjs';
import { generateVocabSample, readVocabSamplePlan, vocabSamplePlan } from '../../scripts/lib/course-audio/vocab-trial.mjs';

// No test here reaches a real service: fetch and ffmpeg are fakes.
const steps = YAML.parse(readFileSync(new URL('../../.github/workflows/course-audio.yml', import.meta.url), 'utf8')).jobs.run.steps;
const step = (name) => steps.find((item) => item.name === name);
const encoder = async (wav, file) => writeFile(file, wav);
const plan = await readVocabSamplePlan();

async function folder(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'vocab-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test('the sample is the eight approved cards, with the approved words and voices', () => {
  assert.deepEqual(plan.map(({ name, speaker, parts }) => [name, speaker, ...parts]), [
    ['vocab-w1-get-used-to', 'Aisha', 'get used to something.', 'It took me a month to get used to living alone.'],
    ['vocab-w1-proud-of', 'Aisha', 'proud of something.', "I'm proud of how much my English has improved."],
    ['vocab-w2-put-something-off', 'Host', 'put something off.', "Don't put off booking the course."],
    ['vocab-w2-aim-to', 'Host', 'aim to do something.', 'I aim to finish the course by June. My aim is to work in design.'],
    ['vocab-w2-career', 'Host', 'career.', "She's going to start a career in engineering."],
    ['vocab-w3-awkward-situation', 'Aisha', 'awkward situation.', 'It was an awkward situation, but we managed to talk it through.'],
    ['vocab-w4-accommodation', 'Host', 'accommodation.', 'The accommodation where we stayed was near the beach.'],
    ['vocab-w4-souvenir', 'Host', 'souvenir.', 'I bought a small souvenir at the castle shop.'],
  ]);
  assert.equal(plan.reduce((sum, clip) => sum + clip.characters, 0), 523);
  assert.throws(() => vocabSamplePlan({ weeks: [] }), /is not a Weeks 1–4 word card/);
});

test('each clip is the word, 0.8 s of silence, then the sentence, written to the folder only', async (t) => {
  const outputDir = await folder(t);
  const requests = [];
  const fetchImpl = async (url, init) => {
    requests.push({ url, body: JSON.parse(init.body) });
    return new Response(Buffer.alloc(48_000, 1)); // one second of sound
  };
  const manifest = await generateVocabSample({ apiKey: 'k', outputDir, encoder, fetchImpl });
  assert.deepEqual((await readdir(outputDir)).sort(), [...plan.map((clip) => `${clip.name}.mp3`), 'vocab-review.json'].sort());
  assert.deepEqual(requests.map((request) => request.body.text), plan.flatMap((clip) => clip.parts));
  assert.ok(requests.every((request) => request.body.voice_settings.speed === 0.8));
  assert.ok(requests[0].url.includes(SPEAKER_VOICES.Aisha.voice));
  assert.equal(manifest.charactersUsed, 523);
  const pcm = (await readFile(path.join(outputDir, 'vocab-w2-career.mp3'))).subarray(44);
  const heard = (from, to) => pcm.subarray(from * 48_000, to * 48_000).some((byte) => byte !== 0);
  assert.deepEqual([heard(0, 0.5), heard(0.5, 1.5), heard(1.5, 2.3), heard(2.3, 3.3), heard(3.3, 3.8)], [false, true, false, true, false]);
  assert.equal(pcm.length, 3.8 * 48_000);
});

test('the character limit stops a run before any request, and counts retries', async (t) => {
  let calls = 0;
  const requests = plan.flatMap((clip) => clip.parts).length;
  // Every request works except the last one, which the service is too busy for.
  const fetchImpl = async () => {
    calls += 1;
    return calls < requests ? new Response(Buffer.alloc(48_000, 1)) : new Response('busy', { status: 503 });
  };
  const run = async (limit) => generateVocabSample({ apiKey: 'k', outputDir: await folder(t), encoder, fetchImpl, limit });
  await assert.rejects(run(522), /523 characters is over the 522 limit/);
  assert.equal(calls, 0);
  // 523 characters are now sent, so there is no room for a second try.
  await assert.rejects(run(523), /would pass the 523-character limit/);
  assert.equal(calls, requests);
});

test('the workflow gives the sample no Supabase key and no release right', () => {
  const running = steps.filter((item) => item.if?.includes("== 'vocab-sample'"));
  assert.ok(running.includes(step('Record the word card sample')));
  for (const item of running) {
    assert.equal(item.env?.SUPABASE_SERVICE_ROLE_KEY, undefined, item.name);
    assert.equal(item.env?.ALLOW_PRODUCTION_RELEASE, undefined, item.name);
  }
  assert.match(step('Check SUPABASE_SERVICE_ROLE_KEY availability').if, /inputs\.mode != 'vocab-sample'/);
  assert.equal(step('Word card sample for a listen (MP3 + report)').with.path, 'vocab-sample/');
  assert.doesNotMatch(step('Record the word card sample').run, /\$\{\{/);
  const cli = readFileSync(new URL('../../scripts/generate-course-audio.mjs', import.meta.url), 'utf8');
  const body = cli.slice(cli.indexOf('async function vocabSample('), cli.indexOf('async function sayItLevel('));
  assert.doesNotMatch(body, /requireSupabase|uploadToBucket|createClient/);
});

test('the command line shows the plan without a key', () => {
  const dry = spawnSync(process.execPath, ['scripts/generate-course-audio.mjs', '--vocab-sample', '--dry-run'], {
    cwd: new URL('../..', import.meta.url), encoding: 'utf8', env: { PATH: process.env.PATH },
  });
  assert.equal(dry.status, 0, dry.stderr);
  assert.match(dry.stdout, /8 clips, 523 characters \(limit 1000\)\. No audio generated/);
});
