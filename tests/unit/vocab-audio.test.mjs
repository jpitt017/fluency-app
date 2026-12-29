import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import YAML from 'yaml';
import { assertWithinCharacterLimit, recordClips } from '../../scripts/lib/course-audio/say-it-trial.mjs';
import { SPEAKER_VOICES } from '../../scripts/lib/course-audio/tts.mjs';
import { recordingFile } from '../../lib/curriculum/course-audio-address.mjs';
import { VOCAB_CHARACTER_LIMIT, generateVocabClips, planVocabRun, readVocabPlan, vocabPlan } from '../../scripts/lib/course-audio/vocab-trial.mjs';

// No test here reaches a real service: fetch and the MP3 encoder are fakes.
const read = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');
const details = JSON.parse(read('supabase-b1-b2/content/curriculum/weeks-01-04-details.json'));
const steps = YAML.parse(read('.github/workflows/course-audio.yml')).jobs.run.steps;
const step = (name) => steps.find((item) => item.name === name);
const encoder = async (wav, file) => writeFile(file, wav);
const plan = await readVocabPlan();
const sum = (clips) => clips.reduce((total, clip) => total + clip.characters, 0);

/** The approved sample, as run 51683915168 recorded it. */
const SAMPLE = {
  'vocab-w1-get-used-to': ['get used to something.', 'It took me a month to get used to living alone.'],
  'vocab-w1-proud-of': ['proud of something.', "I'm proud of how much my English has improved."],
  'vocab-w2-put-something-off': ['put something off.', "Don't put off booking the course."],
  'vocab-w2-aim-to': ['aim to do something.', 'I aim to finish the course by June. My aim is to work in design.'],
  'vocab-w2-career': ['career.', "She's going to start a career in engineering."],
  'vocab-w3-awkward-situation': ['awkward situation.', 'It was an awkward situation, but we managed to talk it through.'],
  'vocab-w4-accommodation': ['accommodation.', 'The accommodation where we stayed was near the beach.'],
  'vocab-w4-souvenir': ['souvenir.', 'I bought a small souvenir at the castle shop.'],
};

async function folder(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'vocab-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

/** One second of sound for every request, until `failFrom`. */
function fakeVoice(failFrom = Infinity) {
  const requests = [];
  const fetchImpl = async (url, init) => {
    requests.push({ url, body: JSON.parse(init.body) });
    return requests.length < failFrom ? new Response(Buffer.alloc(48_000, 1)) : new Response('bad key', { status: 401 });
  };
  return { requests, fetchImpl };
}

async function earlierRun(t, names = Object.keys(SAMPLE)) {
  const outputDir = await folder(t);
  await recordClips({ apiKey: 'k', plan: plan.filter((clip) => names.includes(clip.name)), manifestFile: 'vocab-review.json', limit: 5_000, outputDir, encoder, fetchImpl: fakeVoice().fetchImpl });
  return outputDir;
}

test('58 clips with the approved spoken texts and voices', () => {
  assert.deepEqual([1, 2, 3, 4].map((week) => plan.filter((clip) => clip.week === week)).map((clips) => [clips.length, sum(clips)]), [[14, 849], [15, 914], [15, 849], [14, 885]]);
  for (const clip of plan) {
    assert.equal(clip.speaker, clip.week % 2 ? 'Aisha' : 'Host', clip.name);
    assert.equal(recordingFile(`${clip.name}.mp3`), `weeks-01-04/ai-trial/${clip.name}.mp3`);
    assert.equal(clip.parts.length, 2, clip.name);
  }
  for (const [name, parts] of Object.entries(SAMPLE)) assert.deepEqual(plan.find((clip) => clip.name === name).parts, parts);
  // Every other word is said as the card shows it, except these.
  const cards = details.weeks.flatMap(({ vocabulary }) => [...vocabulary.core, ...vocabulary.collocations, ...vocabulary.optional]);
  assert.deepEqual(plan.filter((clip) => !SAMPLE[clip.name] && clip.parts[0] !== `${clip.text}.`).map((clip) => clip.parts[0]), [
    'look back on something.', 'look forward to something.', 'plan to do something.', 'get on with someone.', 'catch up.', 'fall out.',
  ]);
  assert.deepEqual(plan.filter((clip) => clip.parts[1] !== cards.find((card) => card.target === clip.text).example).map((clip) => clip.parts[1]), [
    'The deadline for applications is the thirtieth of April.',
    'We have a lot in common. We both love cycling.',
    'The guide explained a local custom. Visitors are asked to take off their shoes before they go inside.',
  ]);
});

test('two cards can never share a file name', () => {
  const card = { target: 'set off', example: 'We set off.' };
  assert.throws(() => vocabPlan({ weeks: [{ number: 4, vocabulary: { core: [card, { ...card, target: 'set-off' }] } }] }, [4]), /share a file name/);
});

test('the approved sample is kept and costs nothing; the other 50 clips are recorded', async (t) => {
  const earlierDir = await earlierRun(t);
  const outputDir = await folder(t);
  const voice = fakeVoice();
  const manifest = await generateVocabClips({ apiKey: 'k', earlierDir, earlierRun: '51683915168', outputDir, encoder, fetchImpl: voice.fetchImpl });
  assert.equal(manifest.charactersUsed, 2_974);
  assert.equal(voice.requests.length, 100);
  assert.deepEqual((await readdir(outputDir)).sort(), [...plan.map((clip) => `${clip.name}.mp3`), 'vocab-review.json'].sort());
  const sent = new Set(voice.requests.map((request) => request.body.text));
  for (const name of Object.keys(SAMPLE)) {
    assert.ok(!sent.has(SAMPLE[name][1]), name);
    assert.deepEqual(await readFile(path.join(outputDir, `${name}.mp3`)), await readFile(path.join(earlierDir, `${name}.mp3`)));
    const { charactersUsed, keptFrom } = manifest.clips.find((clip) => clip.name === name);
    assert.deepEqual([charactersUsed, keptFrom], [0, '51683915168']);
  }
  assert.ok(voice.requests.every((request) => request.body.voice_settings.speed === 0.8));
  assert.ok(voice.requests[0].url.includes(SPEAKER_VOICES.Aisha.voice));
  // The same 0.8 s pause as in the sample.
  const pcm = (await readFile(path.join(outputDir, 'vocab-w1-lonely.mp3'))).subarray(44);
  assert.ok(pcm.subarray(1.5 * 48_000, 2.3 * 48_000).every((byte) => byte === 0));
  assert.equal(pcm.length, 3.8 * 48_000);
});

test('only the named clips, or cards whose text has changed, are recorded again', async (t) => {
  const earlierDir = await earlierRun(t, plan.map((clip) => clip.name));
  const options = { earlierDir, earlierRun: '7' };
  assert.equal((await planVocabRun(options)).record.length, 0);
  const { record, keep } = await planVocabRun({ ...options, only: ['vocab-w4-local', 'vocab-w1-regret.mp3'] });
  assert.deepEqual(record.map((clip) => clip.name), ['vocab-w1-regret', 'vocab-w4-local']);
  assert.equal(keep.length, 56);
  await assert.rejects(planVocabRun({ ...options, only: ['vocab-w9-x'] }), /Unknown word card clip: vocab-w9-x/);

  const file = path.join(earlierDir, 'vocab-review.json');
  const manifest = JSON.parse(await readFile(file, 'utf8'));
  manifest.clips.find((clip) => clip.name === 'vocab-w2-goal').parts[1] = 'An older sentence.';
  await writeFile(file, JSON.stringify(manifest));
  assert.deepEqual((await planVocabRun(options)).record.map((clip) => clip.name), ['vocab-w2-goal']);
});

test('an earlier run is required, and a changed file stops everything', async (t) => {
  await assert.rejects(planVocabRun({ earlierDir: 'x', earlierRun: '' }), /The approved sample is 51683915168/);
  const earlierDir = await earlierRun(t);
  await writeFile(path.join(earlierDir, 'vocab-w2-career.mp3'), 'changed');
  await assert.rejects(planVocabRun({ earlierDir, earlierRun: '1' }), /vocab-w2-career is not the file that run 1 made/);
});

test('the character limit stops a run before any request, and counts retries', async (t) => {
  assert.equal(VOCAB_CHARACTER_LIMIT, 3_500);
  assert.equal(assertWithinCharacterLimit(plan, VOCAB_CHARACTER_LIMIT), 3_497);
  let calls = 0;
  // Every request works except the last one, which the service is too busy for.
  const fetchImpl = async () => { calls += 1; return calls < 100 ? new Response(Buffer.alloc(48_000, 1)) : new Response('busy', { status: 503 }); };
  const earlierDir = await earlierRun(t);
  const run = async (limit) => generateVocabClips({ apiKey: 'k', earlierDir, earlierRun: '1', outputDir: await folder(t), encoder, fetchImpl, limit });
  await assert.rejects(run(2_973), /2974 characters is over the 2973 limit/);
  assert.equal(calls, 0);
  await assert.rejects(run(2_974), /would pass the 2974-character limit/);
  assert.equal(calls, 100);
});

test('a run that stops early keeps what was paid for, and the next run uses it', async (t) => {
  const outputDir = await folder(t);
  const first = fakeVoice(21); // ten clips work, then the service refuses
  await assert.rejects(generateVocabClips({ apiKey: 'k', earlierDir: await earlierRun(t), earlierRun: '1', outputDir, encoder, fetchImpl: first.fetchImpl }), /401/);
  const manifest = JSON.parse(await readFile(path.join(outputDir, 'vocab-review.json'), 'utf8'));
  assert.equal(manifest.clips.length, 18);
  for (const clip of manifest.clips) assert.equal(createHash('sha256').update(await readFile(path.join(outputDir, `${clip.name}.mp3`))).digest('hex'), clip.sha256);
  const { record, keep } = await planVocabRun({ earlierDir: outputDir, earlierRun: '2' });
  assert.deepEqual([record.length, keep.length], [40, 18]);
});

test('the workflow gives the word card steps no Supabase key and no release right', () => {
  const running = steps.filter((item) => item.if?.includes("== 'vocab-generate'"));
  for (const item of running) for (const key of Object.keys(item.env ?? {})) assert.doesNotMatch(key, /SUPABASE|ALLOW_PRODUCTION/, item.name);
  assert.match(step('Check SUPABASE_SERVICE_ROLE_KEY availability').if, /inputs\.mode != 'vocab-generate'/);
  const record = step('Record the word card clips');
  assert.doesNotMatch(record.run, /\$\{\{/);
  assert.ok(steps.indexOf(step('Fetch the reviewed Say it clips')) < steps.indexOf(record));
  assert.match(step('Original word card clips').if, /!cancelled\(\)/, 'saved even after a failure');
  const cli = read('scripts/generate-course-audio.mjs');
  const body = cli.slice(cli.indexOf('async function vocabGenerate('), cli.indexOf('async function sayItLevel('));
  assert.doesNotMatch(body, /requireSupabase|uploadToBucket|createClient/);
});

test('the dry run shows the exact cost without a key', async (t) => {
  const earlierDir = await earlierRun(t);
  const dry = spawnSync(process.execPath, ['scripts/generate-course-audio.mjs', '--vocab-generate', earlierDir, '--earlier-run', '51683915168', '--weeks', '1,2,3,4', '--dry-run'], {
    cwd: new URL('../..', import.meta.url), encoding: 'utf8', env: { PATH: process.env.PATH },
  });
  assert.equal(dry.status, 0, dry.stderr);
  assert.match(dry.stdout, /50 clips to record, 2974 characters \(limit 3500\)\. 8 clips kept from run 51683915168, 0 characters\. No audio generated/);
});
