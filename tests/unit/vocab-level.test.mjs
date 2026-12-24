import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { decodeClip } from '../../scripts/lib/course-audio/say-it-level.mjs';
import { findSound, finishVocabClips, silenceAround, trimSilence } from '../../scripts/lib/course-audio/vocab-level.mjs';
import { encodeMp3, pcmToWav } from '../../scripts/lib/course-audio/tts.mjs';
import { recordClips } from '../../scripts/lib/course-audio/say-it-trial.mjs';
import { readVocabPlan } from '../../scripts/lib/course-audio/vocab-trial.mjs';

const RATE = 48_000;
const skip = spawnSync('ffmpeg', ['-version']).status !== 0 && 'ffmpeg is not installed';

async function folder(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'vocab-level-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

/** Sound from `[from, to, amplitude]` parts, in seconds, with silence elsewhere. */
function samples(seconds, parts) {
  const out = new Int16Array(seconds * RATE);
  for (const [from, to, amplitude] of parts) {
    for (let i = Math.round(from * RATE); i < Math.round(to * RATE); i += 1) out[i] = Math.round(amplitude * Math.sin(i / 11));
  }
  return out;
}
const wav = (data) => pcmToWav(Buffer.from(data.buffer), RATE);

/**
 * Like a recorded clip: 0.5 s of silence, a soft "f", the word, 0.8 s, the
 * sentence, a soft "s", then 0.9 s of silence. The soft sounds are about 30 dB
 * below the voice.
 */
const CLIP = [[0.5, 0.6, 250], [0.6, 1.1, 8_000], [1.9, 3.9, 8_000], [3.9, 4.1, 250]];

test('the first and last sounds are found, and a clip with no sound is an error', () => {
  const { start, end } = findSound(samples(5, CLIP), -15);
  assert.ok(Math.abs(start / RATE - 0.5) <= 0.01 && Math.abs(end / RATE - 4.1) <= 0.01);
  assert.throws(() => findSound(samples(1, []), -15), /no sound/);
});

test('silence becomes 0.1 s and 0.3 s, soft sounds stay, and the pause does not change', { skip }, async (t) => {
  const dir = await folder(t);
  const input = path.join(dir, 'in.wav');
  const output = path.join(dir, 'out.wav');
  const before = samples(5, CLIP);
  await writeFile(input, wav(before));
  await trimSilence(input, output);
  assert.deepEqual(await silenceAround(output), { lead: 0.1, tail: 0.3 });
  const after = await decodeClip(output);
  assert.ok(Math.abs(after.length / RATE - 4) <= 0.02, `${after.length / RATE}s`);
  // Every sample that is left is the original one, and nothing that was cut had sound.
  const cut = 0.4 * RATE;
  assert.deepEqual(after, before.slice(cut, cut + after.length));
  assert.ok(before.subarray(0, cut).every((s) => s === 0) && before.subarray(cut + after.length).every((s) => s === 0));
});

test('a clip that starts at once is not cut', { skip }, async (t) => {
  const dir = await folder(t);
  const input = path.join(dir, 'in.wav');
  const output = path.join(dir, 'out.wav');
  await writeFile(input, wav(samples(1.2, [[0, 1, 8_000]])));
  await trimSilence(input, output);
  assert.equal((await decodeClip(output)).length, 1.2 * RATE);
});

test('every MP3 ends at the Say it volume with the short silences, and a missing clip stops it', { skip }, async (t) => {
  // Two real cards from each week: the rules are the same for all 58.
  const curriculum = path.join(await folder(t), 'cards.json');
  const { weeks } = JSON.parse(await readFile('supabase-b1-b2/content/curriculum/weeks-01-04-details.json', 'utf8'));
  await writeFile(curriculum, JSON.stringify({ weeks: weeks.map(({ number, vocabulary }) => ({ number, vocabulary: { core: vocabulary.core.slice(0, 2) } })) }));
  const plan = await readVocabPlan(curriculum);
  const sourceDir = await folder(t);
  const outputDir = await folder(t);
  let request = 0;
  // A voice whose volume changes from line to line, with its own silent end.
  const fetchImpl = async () => {
    request += 1;
    const pcm = Buffer.alloc(24_000 * 2 * 1.2);
    for (let i = 0; i < 24_000 * 0.8; i += 1) pcm.writeInt16LE(Math.round((1_500 + (request % 7) * 2_000) * Math.sin(i / 11)), i * 2);
    return new Response(pcm);
  };
  const record = (clips) => recordClips({ apiKey: 'k', plan: clips, limit: 5_000, manifestFile: 'vocab-review.json', outputDir: sourceDir, encoder: encodeMp3, fetchImpl });
  await record(plan.slice(1));
  await assert.rejects(finishVocabClips({ sourceDir, outputDir, sourceRun: '5', curriculum }), /Not recorded yet: vocab-w1-lonely/);
  assert.deepEqual(await readdir(outputDir), []);
  await record(plan);
  const { manifest, silences } = await finishVocabClips({ sourceDir, outputDir, sourceRun: '5', curriculum });
  assert.equal(manifest.clips.length, 8);
  for (const clip of manifest.clips) {
    assert.ok(Math.abs(clip.loudnessLufs + 18) <= 1 && clip.truePeakDbtp <= -1.5, `${clip.name}: ${clip.loudnessLufs} LUFS, ${clip.truePeakDbtp} dBTP`);
    const { lead, tail } = silences[clip.name];
    assert.ok(Math.abs(lead - 0.1) <= 0.02 && Math.abs(tail - 0.3) <= 0.03, `${clip.name}: ${lead} / ${tail}`);
    assert.equal(clip.source.run, '5');
  }
  assert.deepEqual(JSON.parse(await readFile(path.join(outputDir, 'vocab-review.json'), 'utf8')), manifest);
});
