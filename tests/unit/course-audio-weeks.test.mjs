import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { chmodSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import { weekDetails } from '../../lib/curriculum/content/week-details.mjs';
import { assertRecordingWeeks } from '../../scripts/lib/course-audio/course-text.mjs';
import { LISTENING_CHARACTER_LIMIT, assertCanRecord, generateListeningTrial, planListeningWeek, readListeningWeeks } from '../../scripts/lib/course-audio/listening-trial.mjs';
import { readSayItPlan } from '../../scripts/lib/course-audio/say-it-trial.mjs';
import { SPEAKING_CHARACTER_LIMIT, generateSpeakingWeeks, planSpeakingWeeks } from '../../scripts/lib/course-audio/speaking-trial.mjs';
import { splitSentences } from '../../scripts/lib/course-audio/tts.mjs';
import { RECORDED_VOCAB_FILE, planVocabRun, readVocabPlan } from '../../scripts/lib/course-audio/vocab-trial.mjs';
import { recordingFingerprints } from '../helpers/course-audio-fingerprint.mjs';

// No test here reaches a real service: every request goes to a fake.
const root = fileURLToPath(new URL('../../', import.meta.url));
const workflow = YAML.parse(readFileSync(path.join(root, '.github/workflows/course-audio.yml'), 'utf8'));
const { steps } = workflow.jobs.run;
const step = (name) => steps.find((item) => item.name === name);
const encoder = async (wav, file) => writeFile(file, wav);
const listening = await readListeningWeeks();
const week5 = listening.find(({ week }) => week === 5);
const details5 = weekDetails.weeks.find(({ number }) => number === 5);

async function folder(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'audio-weeks-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

/** The real command line with fake services and a fake MP3 encoder. */
async function commandLine(t, env = {}) {
  const cwd = await folder(t);
  const bin = path.join(cwd, 'bin');
  await mkdir(bin);
  await writeFile(path.join(bin, 'ffmpeg'), '#!/bin/sh\nfor last; do :; done\ncat > "$last"\n');
  chmodSync(path.join(bin, 'ffmpeg'), 0o755);
  const log = path.join(cwd, 'requests.jsonl');
  return async (...args) => {
    await writeFile(log, '');
    const { status, output } = await new Promise((resolve) => {
      execFile(process.execPath, ['--import', path.join(root, 'tests/helpers/fake-audio-services.mjs'), path.join(root, 'scripts/generate-course-audio.mjs'), ...args], {
        cwd,
        env: { PATH: `${bin}:${process.env.PATH}`, FAKE_REQUESTS: log, ELEVENLABS_API_KEY: 'fake', NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:1', SUPABASE_SERVICE_ROLE_KEY: 'fake', ...env },
      }, (error, stdout, stderr) => resolve({ status: error ? error.code : 0, output: stdout + stderr }));
    });
    const requests = (await readFile(log, 'utf8')).split('\n').filter(Boolean).map((line) => JSON.parse(line));
    return { status, output, cwd, texts: requests.filter(({ text }) => text !== null).map(({ text }) => text), others: requests.filter(({ text }) => text === null).map(({ url }) => url) };
  };
}

// ------------------------------------------------------------- Weeks 1–4

test('Weeks 1–4: every text, voice, speed, pause, caption, file name and address is the same as before', async () => {
  const before = JSON.parse(readFileSync(path.join(root, 'tests/fixtures/course-audio-weeks-01-04.json'), 'utf8'));
  assert.equal(Object.keys(before).length, 107, '4 tracks, 16 speaking clips, 28 Say it clips, 58 word cards and one hash of all the short requests');
  assert.deepEqual(await recordingFingerprints([1, 2, 3, 4]), before);
});

// ------------------------------------------------------------- Week 5

test('Week 5 comes from the course text: 1 track, 4 speaking clips, 7 Say it clips and 15 word cards', async () => {
  const plan = planListeningWeek(week5);
  assert.deepEqual(plan.speakers, ['Kirsty', 'Gareth', 'Denise']);
  assert.deepEqual(plan.missing, [], 'every speaker has a voice');
  assertCanRecord(plan);
  // No name is read aloud, and no word of the script is lost.
  const spoken = plan.utterances.map(({ text }) => text).join(' ');
  assert.equal(spoken, week5.script.replace(/^(?:Kirsty|Gareth|Denise): /gm, '').replace(/\s+/g, ' ').trim());
  assert.equal(plan.characters, plan.utterances.reduce((sum, { text }) => sum + text.length, 0));

  const { specs } = await planSpeakingWeeks({ weeks: [5] });
  assert.deepEqual(specs.map(({ key }) => key), ['model', 'shadowing-1', 'shadowing-2', 'shadowing-3'].map((clip) => `weeks-05-08/ai-trial/speaking-week-5-${clip}.mp3`));
  assert.deepEqual(specs.map(({ text }) => text), [details5.speaking.model, ...details5.speaking.shadowingChunks.map(({ chunk }) => chunk)]);

  const { clips, checkClips } = await readSayItPlan(undefined, [5]);
  assert.deepEqual(clips.map(({ key }) => key), ['s1', 's2', 's3', 's4', 's5', 's6', 'c2'].map((clip) => `weeks-05-08/ai-trial/say-it-w5-${clip}.mp3`));
  assert.deepEqual(checkClips, { 'W5-S1': 'say-it-w5-s3', 'W5-S2': 'say-it-w5-c2' });

  const cards = await readVocabPlan(undefined, [5]);
  assert.deepEqual(cards.map(({ text }) => text), [...details5.vocabulary.core, ...details5.vocabulary.collocations].map(({ target }) => target));
  assert.deepEqual([...new Set([...specs, ...clips, ...cards].map(({ speaker }) => speaker))], ['Aisha'], 'Aisha reads everything except the listening');
  for (const { name, parts } of cards) {
    assert.match(`${name}.mp3`, RECORDED_VOCAB_FILE);
    assert.doesNotMatch(parts[0], /\b(?:to|of)\.$/, 'no clip ends on a strong "to" or "of"');
  }
});

test('a Week 5 track goes to the private bucket, unreleased, in its own folder', async (t) => {
  const uploads = [];
  const rows = [];
  const client = {
    storage: { from: (bucket) => ({ upload: async (key) => { uploads.push(`${bucket}/${key}`); return { error: null }; } }) },
    from: (table) => ({ upsert: async (row) => { rows.push([table, row]); return { error: null }; } }),
  };
  const fetchImpl = async () => new Response(Buffer.alloc(4_800, 1));
  const made = await generateListeningTrial({ weekSpec: week5, outputDir: await folder(t), apiKey: 'fake', client, upload: true, encoder, fetchImpl, checkBackground: async () => ({}) });
  assert.deepEqual(uploads, ['mp3', 'vtt'].map((type) => `course-audio-review/weeks-05-08/ai-trial/week-5-listening.${type}`));
  assert.equal(rows.length, 1);
  const [[table, row]] = rows;
  assert.deepEqual([table, row.week, row.released, row.audio_url, row.captions_url], ['listening_audio_trials', 5, false, null, null]);
  assert.equal(made.charactersUsed, planListeningWeek(week5).characters);
});

test('generate stops before the first recording when learners can hear one of the weeks, or nobody can tell', async (t) => {
  const row = (week, released) => ({ week, released });
  for (const [trials, message] of [
    [[row(1, false), row(5, true)], /Week 5: learners can hear this listening track now.*Revoke it first/],
    [[row(5, null)], /Revoke it first/],
    ['error', /Could not read listening_audio_trials for Weeks 1, 5: no permission/],
  ]) {
    const FAKE_TRIALS = typeof trials === 'string' ? trials : JSON.stringify(trials);
    const { status, output, texts, others } = await (await commandLine(t, { FAKE_TRIALS }))('--weeks', '1,5');
    assert.equal(status, 1);
    assert.match(output, message);
    assert.match(output, /Nothing was recorded or changed/);
    assert.deepEqual(texts, [], 'no text was sent to ElevenLabs');
    assert.equal(others.length, 1, 'one read of all the weeks, and no upload or row');
    assert.match(others[0], /listening_audio_trials\?select=week%2Creleased&week=in\.%281%2C5%29$/);
  }
  // A week that was never recorded has no row, and an unreleased one may be recorded again.
  for (const FAKE_TRIALS of ['[]', JSON.stringify([row(5, false)])]) {
    const { texts, others } = await (await commandLine(t, { FAKE_TRIALS }))('--weeks', '5');
    assert.match(others[0], /listening_audio_trials/, 'the read comes first');
    assert.ok(texts.length > 0, 'then it records');
  }
  // The dry run reads nothing and needs no key.
  const dry = await (await commandLine(t, { FAKE_TRIALS: 'error', ELEVENLABS_API_KEY: '', SUPABASE_SERVICE_ROLE_KEY: '' }))('--weeks', '5', '--dry-run');
  assert.deepEqual([dry.status, dry.texts, dry.others], [0, [], []]);
});

test('a workflow run with a forgotten box only lists the tracks', () => {
  const { mode } = workflow.on.workflow_dispatch.inputs;
  assert.equal(mode.default, 'list');
  assert.ok(mode.options.includes('list'));
  // Steps that run a paid mode name that mode, so the default starts none of them.
  for (const { name, if: when, run = '' } of steps) if (run.includes('generate-course-audio.mjs') && !run.includes('--list')) assert.doesNotMatch(when, /'list'/, name);
});

test('a speaker without a voice, or a name that is not understood, stops before any request', async (t) => {
  let calls = 0;
  const fetchImpl = async () => { calls += 1; return new Response(Buffer.alloc(4_800, 1)); };
  const record = async (weekSpec, more) => generateListeningTrial({ weekSpec, outputDir: await folder(t), apiKey: 'fake', encoder, fetchImpl, checkBackground: async () => ({}), ...more });
  await assert.rejects(record({ ...week5, script: week5.script.replaceAll('Denise: ', 'Sheila: ') }), /no voice is chosen for Sheila\./);
  await assert.rejects(record({ ...week5, script: `Dr Smith: Hello.\n\n${week5.script}` }), /name of one word, not "Dr Smith"/);
  await assert.rejects(record({ ...week5, script: `${week5.script}\n\nAnd that is all.` }), /no speaker is named for "And that is all/);
  await assert.rejects(record({ ...week5, script: ' ' }), /Week 5 has no listening script yet/);
  const { characters } = planListeningWeek(week5);
  await assert.rejects(record(week5, { limit: characters - 1 }), new RegExp(`has ${characters} characters, over the ${characters - 1} limit`));
  assert.equal(calls, 0);
  // Retries count: the last request may not be sent a second time.
  const busy = async (url, init) => { calls += 1; return calls < 50 ? fetchImplOk() : new Response('busy', { status: 503 }, init); };
  const fetchImplOk = () => new Response(Buffer.alloc(4_800, 1));
  await assert.rejects(record(week5, { limit: characters, fetchImpl: busy }), /would pass the \d+-character limit/);
  assert.equal(calls, 50);
});

test('every mode has a limit, and every written week fits in it', async (t) => {
  assert.deepEqual([LISTENING_CHARACTER_LIMIT, SPEAKING_CHARACTER_LIMIT], [2_500, 2_000]);
  for (const spec of listening) assertCanRecord(planListeningWeek(spec), { cleaned: {} });
  for (const { number } of weekDetails.weeks) await planSpeakingWeeks({ weeks: [number] });
  let calls = 0;
  const fetchImpl = async () => { calls += 1; return new Response('busy', { status: 503 }); };
  const options = { apiKey: 'fake', client: {}, outputDir: await folder(t), encoder, fetchImpl, weeks: [5] };
  await assert.rejects(generateSpeakingWeeks({ ...options, limit: 817 }), /818 characters is over the 817 limit/);
  assert.equal(calls, 0);
  // 13 sentences of the talk and 3 pieces: the last one fails, and there is no room to send it again.
  const lastFails = async () => { calls += 1; return calls < 16 ? new Response(Buffer.alloc(4_800, 1)) : new Response('busy', { status: 503 }); };
  await assert.rejects(generateSpeakingWeeks({ ...options, fetchImpl: lastFails, limit: 818 }), /would pass the 818-character limit/);
  assert.equal(calls, 16);
});

test('the first word card run of a later week needs no earlier run; Weeks 1–4 always do', async () => {
  const { record, keep } = await planVocabRun({ weeks: [5], earlierRun: '' });
  assert.deepEqual([record.length, keep.length], [15, 0]);
  for (const weeks of [[1], [4, 5]]) await assert.rejects(planVocabRun({ weeks, earlierRun: '' }), /Give review_run/);
  await assert.rejects(planVocabRun({ weeks: [5], earlierRun: 'x' }), /Give review_run/);
});

// ------------------------------------------------------------- the owner chooses the week

test('there is no default week, and only Weeks 1–32 exist', () => {
  for (const none of [undefined, null, []]) assert.throws(() => assertRecordingWeeks(none), /Give the week to record/);
  for (const bad of [0, 33, 1.5, '5']) assert.throws(() => assertRecordingWeeks([bad]), /Refusing week/);
  assert.deepEqual(assertRecordingWeeks([5, 5, 6]), [5, 6]);
  assert.equal(workflow.on.workflow_dispatch.inputs.weeks.default, '');
});

test('recording Week 5 sends Week 5 texts only, to private storage or to files', async (t) => {
  const run = await commandLine(t);
  const expected = {
    '--speaking-generate': (await planSpeakingWeeks({ weeks: [5] })).specs.flatMap(({ text }) => splitSentences(text)),
    '--say-it-generate': (await readSayItPlan(undefined, [5])).clips.flatMap(({ parts }) => parts),
    '--vocab-generate': (await readVocabPlan(undefined, [5])).flatMap(({ parts }) => parts),
  };
  for (const [mode, texts] of Object.entries(expected)) {
    const result = await run(mode, ...(mode === '--vocab-generate' ? ['earlier', '--earlier-run', ''] : []), '--weeks', '5');
    assert.equal(result.status, 0, result.output);
    assert.deepEqual(result.texts, texts, mode);
    if (mode !== '--speaking-generate') assert.deepEqual(result.others, [], `${mode} makes files only`);
    else for (const url of result.others) assert.match(url, /\/storage\/v1\/object\/course-audio-review\/weeks-05-08\/ai-trial\/speaking-week-5-/);
    const made = { '--speaking-generate': 'audio-out/speaking', '--say-it-generate': 'say-it-review', '--vocab-generate': 'vocab-review' }[mode];
    for (const file of (await readdir(path.join(result.cwd, made))).filter((name) => name.endsWith('.mp3'))) assert.match(file, /-w5-|-week-5-/);
  }
});

test('no week, or an unwritten week, stops every mode with a clear message and no request', async (t) => {
  const run = await commandLine(t);
  const vocab = ['--vocab-generate', 'earlier', '--earlier-run', '7'];
  const cases = [
    [['--weeks', ''], /fill in "weeks"/],
    // The first week is not recorded either when a later one cannot be.
    [['--weeks', '5,6'], /Week 6 has no listening script yet/],
    [['--weeks', '6'], /Week 6 has no listening script yet/],
    [['--weeks', '33'], /Refusing week 33: the course has Weeks 1 to 32/],
    [['--speaking-generate'], /Give the week to record/],
    [['--speaking-generate', '--weeks', ''], /Give the week to record/],
    [['--speaking-generate', '--weeks', '6'], /Week 6 has no speaking text yet/],
    [['--say-it-generate'], /Give the week to record/],
    [['--say-it-generate', '--weeks', '5,6'], /Week 6 has no Say it lines yet/],
    [vocab, /Give the week to record/],
    [[...vocab, '--weeks', '32'], /Week 32 has no word cards yet/],
  ];
  const results = [];
  for (const [args] of cases) results.push(await run(...args));
  cases.forEach(([args, message], index) => {
    const { status, output, texts, others } = results[index];
    assert.equal(status, 1, args.join(' '));
    assert.match(output, message, args.join(' '));
    assert.deepEqual([texts, others], [[], []], args.join(' '));
  });
});

test('the dry run shows the exact number of characters for every mode, and asks nothing of any service', async (t) => {
  const run = await commandLine(t);
  const total = (clips) => clips.reduce((sum, clip) => sum + (clip.characters ?? clip.text.length), 0);
  for (const [args, characters] of [
    [['--weeks', '5'], planListeningWeek(week5).characters],
    [['--speaking-generate', '--weeks', '5'], total((await planSpeakingWeeks({ weeks: [5] })).specs)],
    [['--say-it-generate', '--weeks', '5'], total((await readSayItPlan(undefined, [5])).clips)],
    [['--vocab-generate', 'earlier', '--earlier-run', '', '--weeks', '5'], total(await readVocabPlan(undefined, [5]))],
  ]) {
    const { status, output, texts, others } = await run(...args, '--dry-run');
    assert.equal(status, 0, output);
    assert.match(output, new RegExp(`Dry run: Week 5, .*\\b${characters} characters.*No audio generated`));
    assert.deepEqual([texts, others], [[], []]);
  }
});

test('the workflow gives the typed weeks to every recording step, and a dry run gets no key', () => {
  for (const name of ['Show the planned speaking clips', 'Generate the speaking clips, unreleased in private review storage', 'Record the Say it clips', 'Record the word card clips', 'Shorten the silence and even out the volume of the word card clips']) {
    assert.equal(step(name).env.WEEKS, '${{ inputs.weeks }}', name);
    assert.match(step(name).run, /--weeks "\$WEEKS"/, name);
    assert.doesNotMatch(step(name).run, /\$\{\{/, name);
  }
  assert.deepEqual(Object.keys(step('Show the planned speaking clips').env), ['WEEKS']);
  assert.match(step('Generate the speaking clips, unreleased in private review storage').if, /&& !inputs\.dry_run/);
  assert.match(step('Show the planned tracks').run, /--weeks "\$\{\{ inputs\.weeks \}\}" --dry-run/);
  assert.match(step('Fetch the reviewed Say it clips').if, /inputs\.mode == 'vocab-generate' && inputs\.review_run != ''/);
});
