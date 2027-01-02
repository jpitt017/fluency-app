import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { cleanedFileName, playedAudioUrl } from '../../lib/curriculum/cleaned-audio.mjs';
import { weekDetails } from '../../lib/curriculum/content/week-details.mjs';
import { COURSE_AUDIO, recordingFile, weekAudioFolder } from '../../lib/curriculum/course-audio-address.mjs';
import { WORD_CLIPS, wordClipUrl, wordClipWeeks } from '../../lib/curriculum/word-clips.mjs';
import { missingWordClips } from '../../scripts/check-word-clips.mjs';
import { releaseCleaned } from '../../scripts/lib/course-audio/clean-release.mjs';
import { cleanPublicRecording } from '../../scripts/lib/course-audio/clean-audio.mjs';
import { COURSE_WEEKS, assertCleanedSwitchOff, cleanedObjectKeys, writtenFiles } from '../../scripts/lib/course-audio/delete-guard.mjs';
import { PRODUCTION_PROJECT_REF } from '../../scripts/lib/course-audio/environment.mjs';
import { checkPublicAudio, publicRecordings, reportLines } from '../../scripts/lib/course-audio/public-background.mjs';
import { levelSayItClips } from '../../scripts/lib/course-audio/say-it-level.mjs';
import { readSayItPlan } from '../../scripts/lib/course-audio/say-it-trial.mjs';
import { readSpeakingClipSpecs } from '../../scripts/lib/course-audio/speaking-trial.mjs';
import { readApprovedVocabClips, releaseVocabClips, spokenTextSha256 } from '../../scripts/lib/course-audio/vocab-release.mjs';
import { readVocabPlan } from '../../scripts/lib/course-audio/vocab-trial.mjs';
import { releaseFingerprints, reviewedFolder, runRelease } from '../helpers/course-audio-release-fingerprint.mjs';
import { track } from '../helpers/fake-speech.mjs';

// No test here reaches a real service: every request goes to a fake.
const FOLDER = 'weeks-05-08/ai-trial/';
const PRODUCTION = `https://${PRODUCTION_PROJECT_REF}.supabase.co`;
const PREVIEW = 'https://previewprojectref.supabase.co';
const PUBLIC = `/storage/v1/object/public/course-audio/${FOLDER}`;
const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const writes = (requests) => requests.filter(({ method }) => method !== 'GET');
const cards5 = await readVocabPlan(undefined, [5]);
const { clips: lines5 } = await readSayItPlan(undefined, [5]);

async function folder(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'release-weeks-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

/** Storage in memory. The database must not be touched. */
function fakeStorage() {
  const files = new Map();
  return {
    files,
    client: { storage: { from: (bucket) => ({
      upload: async (key, body) => { files.set(`${COURSE_AUDIO}${key}`, body.toString()); assert.equal(bucket, 'course-audio'); return { error: null }; },
      getPublicUrl: (key) => ({ data: { publicUrl: `${COURSE_AUDIO}${key}` } }),
    }) } },
    fetchImpl: async (url) => (files.has(url) ? new Response(files.get(url)) : new Response('', { status: 400 })),
  };
}

// ------------------------------------------------------------- Weeks 1–4

test('Weeks 1–4: every release and revoke makes the same files, addresses, hashes and rows as before', async () => {
  const before = JSON.parse(readFileSync(new URL('../fixtures/course-audio-release-weeks-01-04.json', import.meta.url), 'utf8'));
  // The one difference: speaking-release now also reads the week's row before it copies anything.
  const isRowRead = ({ method, path: address }) => method === 'GET' && address.startsWith('/rest/v1/syllabus_week_details');
  const withoutRowReads = (runs) => Object.fromEntries(Object.entries(runs).map(([name, run]) => [name, run.requests ? { ...run, requests: run.requests.filter((item) => !isRowRead(item)) } : run]));
  assert.equal(Object.keys(before).length, 21);
  assert.deepEqual(withoutRowReads(JSON.parse(JSON.stringify(await releaseFingerprints()))), withoutRowReads(before));
});

test('the approved Weeks 1–4 word cards keep their run, their hashes and their switch', () => {
  assert.deepEqual(WORD_CLIPS['1,2,3,4'], {
    released: true,
    run: '51763294791',
    artifactSha256: '38ec012c6501fa4f3cf8c69271ebdab1a29c81f5b55708a1286841b62b81d784',
    textSha256: 'a21bcef4823956190e9a86d78b36e8c00ca84883e5ef89e0a8d854c9f888391a',
  });
});

test('the guard knows exactly the files that the recording modes make, for every week', async () => {
  for (const week of COURSE_WEEKS) {
    const files = writtenFiles(week);
    for (const [kind, plan] of [
      ['speaking', async () => (await readSpeakingClipSpecs(undefined, [week])).map(({ key }) => key)],
      ['sayIt', async () => (await readSayItPlan(undefined, [week])).clips.map(({ key }) => key)],
      ['vocab', async () => (await readVocabPlan(undefined, [week])).map(({ name }) => `${weekAudioFolder(week)}${name}.mp3`)],
    ]) {
      if (files[kind].length) assert.deepEqual(files[kind], await plan(), `Week ${week} ${kind}`);
      else await assert.rejects(plan(), /yet/, `Week ${week} ${kind}`);
    }
    const written = weekDetails.listening.weeks.some((item) => item.week === week && item.script);
    assert.equal(files.listening.length, written ? 2 : 0, `Week ${week} listening`);
    for (const key of [...files.listening, ...files.speaking, ...files.vocab]) assert.equal(recordingFile(key.split('/').pop()), key);
  }
});

// ------------------------------------------------------------- listening and speaking

test('release and revoke of the Week 5 listening use its own folder and its own row', async () => {
  const released = await runRelease(['--release', '5']);
  assert.equal(released.status, 0, released.output);
  const files = ['mp3', 'vtt'].map((type) => `week-5-listening.${type}`);
  assert.deepEqual(writes(released.requests).map(({ method, path: address }) => `${method} ${address}`), [
    ...files.map((name) => `POST /storage/v1/object/course-audio/${FOLDER}${name}`),
    'PATCH /rest/v1/listening_audio_trials?week=eq.5',
  ]);
  const row = writes(released.requests).at(-1).body;
  assert.deepEqual([row.released, row.audio_url, row.captions_url], [true, ...files.map((name) => `http://127.0.0.1:1${PUBLIC}${name}`)]);

  const revoked = await runRelease(['--revoke', '5']);
  assert.deepEqual(writes(revoked.requests).map(({ path: address, body }) => [address, body]), [
    ['/rest/v1/listening_audio_trials?week=eq.5', { released: false, audio_url: null, released_at: null }],
    ['/storage/v1/object/course-audio', { prefixes: [...files, 'week-5-listening-cleaned.mp3'].map((name) => `${FOLDER}${name}`) }],
  ]);
});

test('speaking release and revoke of Week 5 use its own folder, also in the saved addresses', async () => {
  const clips = ['model', 'shadowing-1', 'shadowing-2', 'shadowing-3'].map((clip) => `speaking-week-5-${clip}.mp3`);
  const released = await runRelease(['--speaking-release', '5']);
  assert.equal(released.status, 0, released.output);
  const changed = writes(released.requests);
  assert.deepEqual(changed.slice(0, 4).map(({ path: address }) => address), clips.map((name) => `/storage/v1/object/course-audio/${FOLDER}${name}`));
  assert.equal(changed.length, 5);
  assert.equal(changed[4].path, '/rest/v1/syllabus_week_details?week_number=eq.5');
  const { payload } = changed[4].body;
  assert.deepEqual([payload.speaking.audioUrl, ...payload.speaking.shadowingChunks.map(({ audioUrl }) => audioUrl)], clips.map((name) => `http://127.0.0.1:1${PUBLIC}${name}`));
  assert.deepEqual([payload.title, payload.speaking.prompt, payload.speaking.shadowingChunks[0].chunk], ['kept', 'kept', weekDetails.weeks.find(({ number }) => number === 5).speaking.shadowingChunks[0].chunk]);

  const revoked = writes((await runRelease(['--speaking-revoke', '5'])).requests);
  assert.deepEqual(revoked.map(({ method }) => method), ['PATCH', 'DELETE'], 'the addresses go first');
  assert.deepEqual(revoked[1].body.prefixes, [...clips, ...clips.map(cleanedFileName)].map((name) => `${FOLDER}${name}`));
});

test('revoke takes a cleaned copy away after Week 4 only, and a switch left on stops the next release', async () => {
  for (const week of [1, 2, 3, 4]) for (const kind of ['listening', 'speaking']) assert.deepEqual(cleanedObjectKeys(week, kind), []);
  assert.deepEqual(cleanedObjectKeys(5, 'listening'), [`${FOLDER}week-5-listening-cleaned.mp3`]);
  assert.deepEqual(cleanedObjectKeys(6, 'listening'), [], 'a week with no text has no files');
  const { requests } = await runRelease(['--revoke', '4']);
  assert.ok(!JSON.stringify(requests).includes('-cleaned'), 'the Week 4 copy stays');

  const on = { 'week-5-listening.mp3': { released: true }, 'week-4-listening.mp3': { released: true } };
  assert.throws(() => assertCleanedSwitchOff(5, 'listening', on), /the cleaned copy of week-5-listening\.mp3 is switched on.*Nothing was copied/);
  assert.equal(assertCleanedSwitchOff(5, 'speaking', on), 5);
  assert.equal(assertCleanedSwitchOff(5, 'listening', { 'week-5-listening.mp3': { released: false } }), 5);
  assert.equal(assertCleanedSwitchOff(4, 'listening', on), 4, 'Weeks 1–4 as before');
});

test('speaking release stops before any copy when the week has no complete row', async () => {
  const chunks = [{ chunk: 'One' }, { chunk: 'Two' }];
  for (const [FAKE_ROW, message] of [
    ['none', /Week 5 has no row in syllabus_week_details yet/],
    [JSON.stringify({ title: 'x' }), /Week 5 syllabus has no speaking section/],
    [JSON.stringify({ speaking: {} }), /needs its three pieces to repeat, and it has 0\. Nothing was copied/],
    [JSON.stringify({ speaking: { shadowingChunks: chunks } }), /and it has 2\. Nothing was copied/],
  ]) {
    const { status, output, requests } = await runRelease(['--speaking-release', '5'], { env: { FAKE_ROW } });
    assert.equal(status, 1);
    assert.match(output, message);
    assert.equal(requests.length, 1, 'only the row was read');
    assert.equal(requests[0].method, 'GET');
  }
});

test('a week with no text is refused before any request, and one such week stops the whole list', async () => {
  for (const args of [['--release', '5,6'], ['--revoke', '6'], ['--speaking-release', '6'], ['--speaking-revoke', '32'], ['--release', '33']]) {
    const { status, output, requests } = await runRelease(args);
    assert.equal(status, 1, args.join(' '));
    assert.match(output, /Refusing week \d+: (?:it has no (?:listening|speaking) text yet|the course has Weeks 1 to 32)/);
    assert.deepEqual(requests, [], args.join(' '));
  }
});

test('production is refused for Week 5 in every mode, and nothing is asked of it', async (t) => {
  const dir = await folder(t);
  for (const args of [['--release', '5'], ['--revoke', '5'], ['--speaking-release', '5'], ['--speaking-revoke', '5'], ['--say-it-release', dir, '--only', 'say-it-w5-s1'], ['--vocab-release', dir, '--weeks', '5'], ['--clean-release', dir, '--only', 'week-5-listening.mp3']]) {
    const { status, output, requests } = await runRelease(args, { env: { NEXT_PUBLIC_SUPABASE_URL: PRODUCTION } });
    assert.equal(status, 1, args[0]);
    assert.match(output, /Refusing to change approval state on production/, args[0]);
    assert.deepEqual(requests, [], args[0]);
  }
});

// ------------------------------------------------------------- Say it

test('Say it clips are levelled and released by the week in their name', async (t) => {
  const source = await folder(t);
  const levelled = await folder(t);
  const sound = JSON.stringify({ lufs: -20, peak: -5, seconds: 2 });
  for (const { name } of lines5) await writeFile(path.join(source, `${name}.mp3`), sound);
  await writeFile(path.join(source, 'say-it-review.json'), JSON.stringify({ clips: lines5.map((clip) => ({ ...clip, sha256: sha256(sound) })) }));
  const tools = {
    measure: async (file) => JSON.parse(await readFile(file, 'utf8')),
    render: async (_input, output, gain) => writeFile(output, JSON.stringify({ lufs: -20 + gain, peak: -5 + gain, seconds: 2 })),
  };
  const { clips } = await levelSayItClips({ sourceDir: source, outputDir: levelled, sourceRun: '1', tools });
  assert.deepEqual(clips.map(({ name }) => name), lines5.map(({ name }) => name));

  const names = lines5.map(({ name }) => name);
  const { status, output, requests } = await runRelease(['--say-it-release', levelled, '--only', names.join(',')]);
  assert.equal(status, 0, output);
  assert.deepEqual(requests.map(({ path: address }) => address), names.map((name) => `/storage/v1/object/course-audio/${FOLDER}${name}.mp3`));
  for (const name of ['say-it-w5-c1', 'say-it-w6-s1', 'say-it-w99-s1', 'week-5-listening']) {
    const refused = await runRelease(['--say-it-release', levelled, '--only', name]);
    assert.equal(refused.status, 1, name);
    assert.match(refused.output, /Unknown Say it clip|Week 6 has no Say it lines yet/, name);
    assert.deepEqual(refused.requests, []);
  }
});

test('each Week 5 Say it line has the address of its own clip, and none is missing', () => {
  const { grammar } = weekDetails.weeks.find(({ number }) => number === 5);
  assert.deepEqual(
    grammar.sayIt.map(({ written, audioUrl }) => [written, audioUrl]),
    [1, 2, 3, 4, 5, 6].map((line) => [lines5.find(({ name }) => name === `say-it-w5-s${line}`).text, `${FOLDER}say-it-w5-s${line}.mp3`]),
  );
});

test('each Week 5 quick check has the address of the clip that says its words, and every clip is used', () => {
  const { grammar } = weekDetails.weeks.find(({ number }) => number === 5);
  assert.deepEqual(grammar.sayItChecks.map(({ id, audioUrl }) => [id, audioUrl]), [
    ['W5-S1', `${FOLDER}say-it-w5-s3.mp3`],
    ['W5-S2', `${FOLDER}say-it-w5-c2.mp3`],
  ]);
  for (const { id, audioText, audioUrl } of grammar.sayItChecks) assert.equal(lines5.find(({ key }) => key === audioUrl).text, audioText, id);
  const used = new Set([...grammar.sayIt, ...grammar.sayItChecks].map(({ audioUrl }) => audioUrl));
  assert.deepEqual([...used].sort(), lines5.map(({ key }) => key).sort());
});

// ------------------------------------------------------------- word cards

test('Week 5 word cards: approved and released, and the switch of another group changes nothing here', () => {
  assert.deepEqual(WORD_CLIPS['5'], {
    released: true,
    run: '53211127422',
    artifactSha256: '11496541d6506c4e407987cd3e8630d568a20ecdd6964b04417a3e4479947620',
    // A card that changes after the approval needs a new recording.
    textSha256: spokenTextSha256(cards5),
  });
  const { vocabulary } = weekDetails.weeks.find(({ number }) => number === 5);
  for (const card of [...vocabulary.core, ...vocabulary.collocations, ...vocabulary.optional]) {
    assert.equal(wordClipUrl(5, card, { '1,2,3,4': { released: true }, 5: { released: false } }), null, card.target);
  }
  // A week that is in no group yet has none either, and switching Week 5 on uses its own folder only.
  const on = { '1,2,3,4': { released: false }, 5: { released: true } };
  assert.equal(wordClipUrl(6, { target: 'scam' }, on), null);
  assert.equal(wordClipUrl(1, { target: 'regret' }, on), null);
  assert.equal(wordClipUrl(5, { target: 'log in' }, on), `${COURSE_AUDIO}${FOLDER}vocab-w5-log-in.mp3`);
});

test('each of the 15 Week 5 cards has the address of its own clip', () => {
  const { vocabulary } = weekDetails.weeks.find(({ number }) => number === 5);
  const cards = [...vocabulary.core, ...vocabulary.collocations, ...vocabulary.optional];
  const names = ['password', 'virus', 'install', 'attach', 'delete', 'log-in', 'click-on-a-link', 'scam', 'trick', 'convince', 'warn', 'switch-off', 'run-out-of', 'turn-out', 'get-rid-of'];
  assert.equal(cards.length, 15);
  for (const card of cards) {
    const { name } = cards5.find(({ text }) => text === card.target);
    assert.equal(wordClipUrl(5, card), `${COURSE_AUDIO}${FOLDER}${name}.mp3`, card.target);
  }
  // The 15 files that the release put online, each used once.
  assert.deepEqual(cards.map((card) => wordClipUrl(5, card)).sort(), names.map((name) => `${COURSE_AUDIO}${FOLDER}vocab-w5-${name}.mp3`).sort());
});

test('Week 5 is approved alone, and a later group does not change its approval', async (t) => {
  const artifactDir = await reviewedFolder(path.join(await folder(t), 'clips'), 'vocab-review.json', cards5, '777');
  const entry = { released: false, run: '777', artifactSha256: sha256('zip'), textSha256: spokenTextSha256(cards5) };
  const approvals = { ...WORD_CLIPS, 5: entry, '6,7,8': { released: false, run: null, artifactSha256: null, textSha256: null } };
  const { client, files, fetchImpl } = fakeStorage();
  const options = { client, fetchImpl, artifactDir, url: PREVIEW, allowProductionRelease: false, wait: async () => {}, approvals };
  // The clips of any other run are refused.
  await assert.rejects(releaseVocabClips({ ...options, set: '5', approvals: WORD_CLIPS }), /is not a levelled clip of run 53211127422/);
  await assert.rejects(releaseVocabClips({ ...options, set: '6,7,8' }), /are not approved yet/);
  // A part of a group, two groups together, or no week at all.
  for (const set of ['1', '1,2,3,4,5', '', undefined, 'constructor']) await assert.rejects(releaseVocabClips({ ...options, set }), /Give the weeks of one entry/, String(set));
  await assert.rejects(readApprovedVocabClips({ artifactDir, set: '1,2,3,4' }), /exactly the 58 word card clips/);
  assert.equal(files.size, 0);
  const released = await releaseVocabClips({ ...options, set: '5' });
  assert.deepEqual([...files.keys()], cards5.map(({ name }) => `${COURSE_AUDIO}${FOLDER}${name}.mp3`));
  assert.equal(released.length, 15);
  // The address on the card is the one that was uploaded.
  const on = { 5: { ...entry, released: true } };
  for (const { text } of cards5) assert.ok(files.has(wordClipUrl(5, { target: text }, on)), text);
  assert.deepEqual(wordClipWeeks('6,7,8'), [6, 7, 8]);
});

test('CI checks the clips of each group that is switched on, at its own address', async () => {
  const asked = [];
  const fetchImpl = async (url) => { asked.push(url); return new Response('', { headers: { 'content-type': 'audio/mpeg' } }); };
  const config = { '1,2,3,4': { released: false }, 5: { released: true } };
  assert.deepEqual(await missingWordClips({ config, talk: { released: false }, cleaned: {}, fetchImpl }), []);
  assert.deepEqual(asked, cards5.map(({ name }) => `${COURSE_AUDIO}${FOLDER}${name}.mp3`));
});

// ------------------------------------------------------------- background sound and cleaned copies

test('the background check leaves out a later week that is not online, but never a missing file of a released part', async () => {
  const quiet = track([{ backgroundDb: -64, sentences: 15 }]);
  const seconds = (quiet.length / 48_000).toFixed(3).padStart(6, '0');
  const recordings = (await publicRecordings()).filter(({ week, kind }) => kind !== 'word' && (week === 1 || week === 5));
  const captions = `WEBVTT\n\n1\n00:00:00.000 --> 00:00:${seconds}\n<v Ellie>One.</v>\n`;
  const check = (isOnline) => checkPublicAudio({ recordings, decode: async () => quiet, fetchImpl: async (url) => (isOnline(url) ? new Response(url.endsWith('.vtt') ? captions : 'sound') : new Response('', { status: 400 })) });

  const now = await check((url) => !url.includes('week-5-'));
  assert.deepEqual(now.notPublic, ['Week 5 listening', 'Week 5 speaking']);
  assert.deepEqual([...new Set(now.results.map(({ week }) => week))], [1]);
  assert.ok(now.results.every(({ error }) => !error));
  assert.match(reportLines(now).join('\n'), /Not online, so not checked: Week 5 listening, Week 5 speaking\./);

  const partly = await check((url) => !url.endsWith('speaking-week-5-shadowing-2.mp3'));
  assert.deepEqual(partly.notPublic, []);
  assert.deepEqual(partly.results.filter(({ outcome }) => outcome === 'unread').map(({ name }) => name), ['speaking-week-5-shadowing-2.mp3']);
  assert.match(reportLines(partly)[0], /Weeks 1, 5$/);

  const first = await check(() => false);
  assert.deepEqual([...new Set(first.results.map(({ week }) => week))], [1], 'Weeks 1–4 must always be online');
});

test('the check asks for Week 5 word cards only when their switch is on', async () => {
  const words = async (approvals) => (await publicRecordings(approvals)).filter(({ kind, week }) => kind === 'word' && week === 5).map(({ url }) => url);
  assert.deepEqual(await words({ 5: { released: false } }), []);
  assert.deepEqual(await words(), cards5.map(({ name }) => `${COURSE_AUDIO}${FOLDER}${name}.mp3`));
});

test('a cleaned copy of a Week 5 recording is made, released and played in the Week 5 folder', async (t) => {
  const NAME = 'week-5-listening.mp3';
  const noisy = track([{ backgroundDb: -39, sentences: 15 }]);
  const quiet = track([{ backgroundDb: -62, sentences: 15 }]);
  const captions = `WEBVTT\n\n1\n00:00:00.000 --> 00:00:${(quiet.length / 48_000).toFixed(3)}\n<v Kirsty>One.</v>\n`;
  const outputDir = await folder(t);
  const options = { name: NAME, outputDir, config: {}, clean: async (_input, output) => writeFile(output, 'quiet'), decode: async (file) => ({ noisy, quiet })[await readFile(file, 'utf8')] };
  await assert.rejects(cleanPublicRecording({ ...options, fetchImpl: async () => new Response('', { status: 400 }) }), /week-5-listening\.mp3 is not online/);
  const asked = [];
  const made = await cleanPublicRecording({ ...options, fetchImpl: async (url) => { asked.push(url); return new Response(url.endsWith('.vtt') ? captions : 'noisy'); } });
  assert.equal(made.file, 'week-5-listening-cleaned.mp3');
  for (const url of asked) assert.ok(url.startsWith(`${COURSE_AUDIO}${FOLDER}week-5-listening.`), url);

  const config = { [NAME]: { released: false, run: '1', artifactSha256: sha256('zip'), sourceSha256: made.sourceSha256, sha256: made.sha256 } };
  const { client, files, fetchImpl } = fakeStorage();
  const current = `${COURSE_AUDIO}${FOLDER}${NAME}`;
  files.set(current, 'noisy');
  await releaseCleaned({ client, fetchImpl, name: NAME, config, artifactDir: outputDir, url: PREVIEW, allowProductionRelease: false, wait: async () => {} });
  const cleaned = `${COURSE_AUDIO}${FOLDER}${cleanedFileName(NAME)}`;
  assert.deepEqual([...files], [[current, 'noisy'], [cleaned, 'quiet']]);

  const on = { [NAME]: { released: true } };
  assert.equal(playedAudioUrl(current, config), current);
  assert.equal(playedAudioUrl(current, on), cleaned);
  const wrongFolder = `${COURSE_AUDIO}weeks-01-04/ai-trial/${NAME}`;
  assert.equal(playedAudioUrl(wrongFolder, on), wrongFolder);
});
