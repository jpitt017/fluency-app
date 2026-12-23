import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import YAML from 'yaml';
import { COMPARISON_FILES, comparisonAdvice, levelClip, levelSayItClips, measureCourseAudio, parseTargetLufs } from '../../scripts/lib/course-audio/say-it-level.mjs';
import { readSayItPlan, releaseSayItClips } from '../../scripts/lib/course-audio/say-it-trial.mjs';
import { encodeMp3, pcmToWav } from '../../scripts/lib/course-audio/tts.mjs';

// No API, Storage or database here: the audio tools are fakes, or local ffmpeg.
const workflow = YAML.parse(readFileSync(new URL('../../.github/workflows/course-audio.yml', import.meta.url), 'utf8'));
const steps = workflow.jobs.run.steps;
const step = (name) => steps.find((item) => item.name === name);
const { clips: plan } = await readSayItPlan();
const PREVIEW = 'https://previewprojectref.supabase.co';
const sha = (body) => createHash('sha256').update(body).digest('hex');

async function folder(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'say-it-level-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

/** A fake clip is a JSON file holding its own loudness, peak and length. */
const fakeTools = {
  measure: async (file) => JSON.parse(await readFile(file, 'utf8')),
  render: async (input, output, gain, ceiling) => {
    const { lufs, peak, seconds } = JSON.parse(await readFile(input, 'utf8'));
    const raised = peak + gain;
    const held = ceiling === null ? raised : Math.min(raised, ceiling);
    // Holding a peak down costs a little loudness, as a real limiter does.
    await writeFile(output, JSON.stringify({ lufs: Number((lufs + gain - (raised - held) * 0.2).toFixed(1)), peak: Number(held.toFixed(1)), seconds }));
  },
};

async function reviewRun(t, change = (clip) => clip) {
  const dir = await folder(t);
  const clips = [];
  for (const [index, spec] of plan.entries()) {
    const body = JSON.stringify({ lufs: -14.7 - (index % 11), peak: -2 - (index % 5), seconds: 2 + index / 10 });
    await writeFile(path.join(dir, `${spec.name}.mp3`), body);
    clips.push(change({ ...spec, durationSeconds: 2, charactersUsed: spec.characters, sha256: sha(body) }));
  }
  await writeFile(path.join(dir, 'say-it-review.json'), JSON.stringify({ clips }));
  return dir;
}

test('every clip ends within 1 LU of -18 with its peak at or below -1.5, and the manifest names its original', async (t) => {
  const sourceDir = await reviewRun(t);
  const outputDir = await folder(t);
  const manifest = await levelSayItClips({ sourceDir, outputDir, sourceRun: '123', tools: fakeTools });
  assert.equal(manifest.clips.length, 28);
  assert.deepEqual((await readdir(outputDir)).sort(), [...plan.map((clip) => `${clip.name}.mp3`), 'say-it-review.json'].sort());
  assert.deepEqual(JSON.parse(await readFile(path.join(outputDir, 'say-it-review.json'), 'utf8')), manifest);
  for (const clip of manifest.clips) {
    const original = await readFile(path.join(sourceDir, `${clip.name}.mp3`));
    const old = JSON.parse(original);
    assert.ok(Math.abs(clip.loudnessLufs + 18) <= 1, `${clip.name}: ${clip.loudnessLufs}`);
    assert.ok(clip.truePeakDbtp <= -1.5, `${clip.name}: ${clip.truePeakDbtp}`);
    assert.equal(clip.durationSeconds, old.seconds);
    assert.equal(clip.charactersUsed, 0);
    assert.deepEqual(clip.source, { run: '123', file: `${clip.name}.mp3`, sha256: sha(original), durationSeconds: old.seconds, loudnessLufs: old.lufs, truePeakDbtp: old.peak });
    assert.equal(clip.sha256, sha(await readFile(path.join(outputDir, `${clip.name}.mp3`))));
  }
  assert.ok(manifest.clips.some((clip) => clip.peakLimited) && manifest.clips.some((clip) => !clip.peakLimited));
});

test('a clip that misses the target, passes the peak or changes length is an error', async (t) => {
  const dir = await folder(t);
  const input = path.join(dir, 'in.mp3');
  await writeFile(input, JSON.stringify({ lufs: -24, peak: -8, seconds: 2 }));
  const giving = (after) => ({ ...fakeTools, render: async (_in, out) => writeFile(out, JSON.stringify(after)) });
  const out = path.join(dir, 'out.mp3');
  await assert.rejects(levelClip(input, out, giving({ lufs: -20, peak: -3, seconds: 2 })), /could not be levelled/);
  await assert.rejects(levelClip(input, out, giving({ lufs: -18, peak: -1, seconds: 2 })), /could not be levelled/);
  await assert.rejects(levelClip(input, out, giving({ lufs: -18, peak: -3, seconds: 2.1 })), /changed length/);
});

test('levelling refuses a changed original, levelled clips, an odd name or no run number', async (t) => {
  const outputDir = await folder(t);
  const level = (sourceDir, sourceRun = '1') => levelSayItClips({ sourceDir, outputDir, sourceRun, tools: fakeTools });
  await assert.rejects(level(await reviewRun(t, (clip) => ({ ...clip, sha256: 'x' }))), /not the file that was reviewed/);
  await assert.rejects(level(await reviewRun(t, (clip) => ({ ...clip, source: {} }))), /already levelled/);
  await assert.rejects(level(await reviewRun(t, (clip) => ({ ...clip, name: '../x' }))), /not a Say it clip/);
  const oneChanged = await reviewRun(t);
  await writeFile(path.join(oneChanged, 'say-it-w4-c2.mp3'), 'changed');
  await assert.rejects(level(oneChanged), /say-it-w4-c2 is not the file that was reviewed/);
  const oneExtra = await reviewRun(t);
  await writeFile(path.join(oneExtra, 'say-it-w4-c1.mp3'), 'extra');
  await assert.rejects(level(oneExtra), /Not in the reviewed manifest: say-it-w4-c1/);
  const oneMissing = await reviewRun(t);
  await rm(path.join(oneMissing, 'say-it-w4-c2.mp3'));
  await assert.rejects(level(oneMissing), /ENOENT/);
  await assert.rejects(level(await reviewRun(t), null), /number of the reviewed run/);
  assert.deepEqual(await readdir(outputDir), []);
});

test('release accepts a levelled run with the same checks: exact file, same text, named clips, no production', async (t) => {
  const artifactDir = await folder(t);
  const { clips } = await levelSayItClips({ sourceDir: await reviewRun(t), outputDir: artifactDir, sourceRun: '1', tools: fakeTools });
  const uploads = [];
  const client = { storage: { from: (bucket) => ({
    upload: async (key, body) => { uploads.push({ bucket, key, body }); return { error: null }; },
    getPublicUrl: (key) => ({ data: { publicUrl: `${PREVIEW}/${key}` } }),
  }) } };
  const base = { client, url: PREVIEW, artifactDir, approved: ['say-it-w2-s4'], allowProductionRelease: false };
  await releaseSayItClips(base);
  assert.deepEqual(uploads.map(({ bucket, key }) => `${bucket}/${key}`), ['course-audio/weeks-01-04/ai-trial/say-it-w2-s4.mp3']);
  assert.equal(sha(uploads[0].body), clips.find((clip) => clip.name === 'say-it-w2-s4').sha256);
  await assert.rejects(releaseSayItClips({ ...base, url: 'https://ebzmkhrssgnzmixfsuso.supabase.co' }), /production/);
  await assert.rejects(releaseSayItClips({ ...base, approved: [] }), /nothing is released by default/);
  await writeFile(path.join(artifactDir, 'say-it-w2-s4.mp3'), 'changed');
  await assert.rejects(releaseSayItClips(base), /not the file that was reviewed/);
  assert.equal(uploads.length, 1);
});

test('the workflow levels from the originals, with no API or Supabase key, as an artifact', () => {
  const level = step('Level the Say it clips');
  assert.deepEqual(Object.keys(level.env), ['REVIEW_RUN', 'TARGET_LUFS']);
  assert.equal(workflow.on.workflow_dispatch.inputs.target_lufs.default, '-18');
  assert.doesNotMatch(level.run, /\$\{\{/);
  const allowedKeys = steps.filter((item) => item.if?.includes("== 'say-it-level'")).flatMap((item) => Object.keys(item.env ?? {}));
  assert.ok(!allowedKeys.some((key) => /SUPABASE|ELEVENLABS|ALLOW_PRODUCTION/.test(key)), allowedKeys.join());
  assert.match(step('Check SUPABASE_SERVICE_ROLE_KEY availability').if, /inputs\.mode != 'say-it-level'/);
  assert.equal(step('Levelled Say it clips for a listen (MP3 + report)').with.name, 'say-it-levelled');
  const { run } = step('Fetch the reviewed Say it clips');
  assert.match(run, /allowed='say-it-\(levelled\|review\)'/);
  assert.match(run, /"\$MODE" = "say-it-level" \]; then allowed='say-it-review'/);
});

test('the target can be changed, and a slip is refused', async (t) => {
  assert.equal(parseTargetLufs(''), -18);
  assert.equal(parseTargetLufs(' -16.5 '), -16.5);
  for (const bad of ['18', '-1.8', '-180', 'loud', '-18; ls', '-1e1']) assert.throws(() => parseTargetLufs(bad), /not a target loudness/, bad);
  const manifest = await levelSayItClips({ sourceDir: await reviewRun(t), outputDir: await folder(t), sourceRun: '1', target: -16, tools: fakeTools });
  assert.equal(manifest.targetLufs, -16);
  for (const clip of manifest.clips) assert.ok(Math.abs(clip.loudnessLufs + 16) <= 1 && clip.truePeakDbtp <= -1.5, clip.name);
});

test('the comparison is eight plain GETs of public files, deleted afterwards; a failure is named, not fatal', async () => {
  const calls = [];
  const seen = [];
  const results = await measureCourseAudio({
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      if (url.endsWith('/week-3-listening.mp3')) return new Response('', { status: 404 });
      if (url.endsWith('/speaking-week-2-model.mp3')) throw new Error('network down');
      return new Response('audio');
    },
    measure: async (file) => { seen.push(file); assert.equal(await readFile(file, 'utf8'), 'audio'); return { lufs: -16, peak: -1.5, seconds: 1 }; },
  });
  assert.deepEqual(results.map((item) => item.file), COMPARISON_FILES);
  assert.equal(calls.length, 8);
  for (const { url, init } of calls) {
    assert.match(url, /^https:\/\/ebzmkhrssgnzmixfsuso\.supabase\.co\/storage\/v1\/object\/public\/course-audio\/weeks-01-04\/ai-trial\/(?:week-[1-4]-listening|speaking-week-[1-4]-model)\.mp3$/);
    assert.equal(init.method, 'GET');
    assert.equal(init.headers, undefined);
    assert.equal(init.body, undefined);
  }
  assert.deepEqual(results.filter((item) => item.error).map(({ file, error }) => [file, error]), [['week-3-listening.mp3', 'HTTP 404'], ['speaking-week-2-model.mp3', 'network down']]);
  assert.equal(seen.length, 6);
  for (const file of seen) await assert.rejects(readdir(path.dirname(file)), /ENOENT/);
});

test('the report says whether the target fits the other audio', () => {
  assert.match(comparisonAdvice([{ lufs: -17.6 }, { lufs: -18 }], -18), /fits it/);
  assert.match(comparisonAdvice([{ lufs: -16 }, { lufs: -15.8 }, { file: 'x', error: 'HTTP 404' }], -18), /2\.1 LU louder .* A closer target is -16\./);
  assert.match(comparisonAdvice([{ file: 'x', error: 'HTTP 404' }], -18), /could not be compared/);
});

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
test('real audio: quiet, loud and spiky clips are levelled, and every sound stays where it was', { skip: !hasFfmpeg && 'ffmpeg is not installed' }, async (t) => {
  const dir = await folder(t);
  /** Two speech-like bursts with a pause; `spike` adds short peaks. */
  const tone = (amplitude, spike) => {
    const pcm = Buffer.alloc(2 * 24_000 * 3);
    for (let i = 0; i < 24_000 * 3; i += 1) {
      const s = i / 24_000;
      if (!((s > 0.5 && s < 1.2) || (s > 2 && s < 2.5))) continue;
      const level = spike && i % 4_800 < 200 ? amplitude * spike : amplitude;
      pcm.writeInt16LE(Math.round(Math.max(-32_000, Math.min(32_000, level * (Math.sin(i / 11) + 0.4 * Math.sin(i / 3.7))))), i * 2);
    }
    return pcm;
  };
  const decode = (file) => {
    const raw = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 's16le', '-ac', '1', '-ar', '48000', 'pipe:1'], { maxBuffer: 1e8 }).stdout;
    return new Int16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
  };
  for (const [name, amplitude, spike] of [['quiet', 1_500, 0], ['loud', 16_000, 0], ['spiky', 1_400, 7]]) {
    const input = path.join(dir, `${name}.mp3`);
    const output = path.join(dir, `${name}-out.mp3`);
    // A plain encoder: the pipeline's own loudness step would hide the difference.
    await encodeMp3(pcmToWav(tone(amplitude, spike)), input, async (wav, file) => {
      assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'wav', '-i', 'pipe:0', '-b:a', '128k', '-ar', '48000', file], { input: wav }).status, 0);
    });
    const result = await levelClip(input, output);
    assert.ok(Math.abs(result.after.lufs + 18) <= 1, `${name}: ${result.after.lufs} LUFS`);
    assert.ok(result.after.peak <= -1.5, `${name}: ${result.after.peak} dBTP`);
    assert.equal(result.peakLimited, name === 'spiky');
    const [a, b] = [decode(input), decode(output)];
    assert.equal(a.length, b.length, `${name}: same number of samples`);
    // Best match at zero shift, so nothing moved, stretched or changed pitch.
    const match = (shift) => { let sum = 0; for (let i = 1_000; i < a.length - 1_000; i += 1) sum += a[i] * b[i + shift]; return sum; };
    const shifts = Array.from({ length: 41 }, (_, i) => i - 20);
    assert.equal(shifts.reduce((best, shift) => (match(shift) > match(best) ? shift : best)), 0, `${name}: not shifted`);
    assert.ok(b.subarray(1.3 * 48_000, 1.9 * 48_000).every((sample) => Math.abs(sample) < 20), `${name}: the pause is still silent`);
  }
});
