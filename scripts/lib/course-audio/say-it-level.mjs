/**
 * Evens out the volume of reviewed Say it clips, without recording again.
 *
 * Each clip gets one fixed gain. Only where that gain would push a peak past the
 * ceiling does a limiter hold the peak down as well. Speed, pitch and pauses are
 * never touched, and every finished MP3 is measured again before it is accepted.
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { SAY_IT_FILE } from './delete-guard.mjs';
import { SAY_IT_MANIFEST } from './say-it-trial.mjs';

export const SAY_IT_TARGET_LUFS = -18;
export const SAY_IT_TOLERANCE_LU = 1;
export const SAY_IT_PEAK_DBTP = -1.5;
/** Longest difference in length that MP3 encoding alone may cause. */
const LENGTH_TOLERANCE_SECONDS = 0.02;
const ATTEMPTS = 6;

function runFfmpeg(args) {
  return new Promise((resolve, reject) => {
    const child = spawn('ffmpeg', ['-hide_banner', '-nostats', '-y', ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    const out = [];
    let log = '';
    child.stdout.on('data', (chunk) => out.push(chunk));
    child.stderr.on('data', (chunk) => { log += chunk; });
    child.once('error', (error) => reject(error.code === 'ENOENT' ? new Error('ffmpeg is not installed; install it to level the clips') : error));
    child.once('close', (code) => (code === 0 ? resolve({ log, out: Buffer.concat(out) }) : reject(new Error(`ffmpeg exited with ${code}: ${log.trim().slice(-400)}`))));
  });
}

/** Integrated loudness (EBU R128), true peak and decoded length of a file. */
export async function measureClip(file) {
  const { log, out } = await runFfmpeg(['-i', file, '-af', 'ebur128=peak=true', '-f', 's16le', '-ac', '1', '-ar', '48000', 'pipe:1']);
  const summary = log.slice(log.lastIndexOf('Summary:'));
  const lufs = Number(/\bI:\s*(-?[\d.]+) LUFS/.exec(summary)?.[1]);
  const peak = Number(/Peak:\s*(-?[\d.]+) dBFS/.exec(summary)?.[1]);
  if (!Number.isFinite(lufs) || !Number.isFinite(peak) || lufs <= -70) throw new Error(`Could not measure ${path.basename(file)}`);
  return { lufs, peak, seconds: Number((out.length / 2 / 48_000).toFixed(3)) };
}

/**
 * Writes `input` to `output` with a gain in dB. `ceiling` (dBTP, or null) adds
 * the limiter; it works at 192 kHz so it sees peaks between samples.
 */
export async function renderClip(input, output, gain, ceiling) {
  const filters = [`volume=${gain.toFixed(2)}dB`];
  if (ceiling !== null) {
    filters.push('aresample=192000', `alimiter=limit=${(10 ** (ceiling / 20)).toFixed(4)}:attack=5:release=50:level=0:latency=1`, 'aresample=48000');
  }
  await runFfmpeg(['-i', input, '-af', filters.join(','), '-codec:a', 'libmp3lame', '-b:a', '128k', '-ac', '1', '-ar', '48000', output]);
}

/** Levels one file, measuring the finished MP3 each time until it fits. */
export async function levelClip(input, output, tools = {}) {
  const { measure = measureClip, render = renderClip } = tools;
  const before = await measure(input);
  let gain = SAY_IT_TARGET_LUFS - before.lufs;
  // Encoding can lift a peak slightly, so leave a little room below the ceiling.
  let ceiling = before.peak + gain > SAY_IT_PEAK_DBTP - 0.3 ? SAY_IT_PEAK_DBTP - 0.5 : null;
  let after;
  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    await render(input, output, gain, ceiling);
    after = await measure(output);
    const miss = SAY_IT_TARGET_LUFS - after.lufs;
    const over = after.peak - SAY_IT_PEAK_DBTP;
    if (Math.abs(miss) <= 0.3 && over <= 0) break;
    if (attempt === ATTEMPTS) break;
    if (over > 0) ceiling = (ceiling ?? SAY_IT_PEAK_DBTP) - over - 0.2;
    gain += miss;
  }
  const name = path.basename(input);
  if (Math.abs(after.lufs - SAY_IT_TARGET_LUFS) > SAY_IT_TOLERANCE_LU || after.peak > SAY_IT_PEAK_DBTP) {
    throw new Error(`${name} could not be levelled: ${after.lufs} LUFS, peak ${after.peak} dBTP`);
  }
  if (Math.abs(after.seconds - before.seconds) > LENGTH_TOLERANCE_SECONDS) {
    throw new Error(`${name} changed length: ${before.seconds}s to ${after.seconds}s`);
  }
  return { before, after, gainDb: Number(gain.toFixed(2)), peakLimited: ceiling !== null };
}

/**
 * Levels every clip of a downloaded review artifact into `outputDir`, with a
 * manifest that say-it-release reads like any other. Files only: takes no
 * Supabase client and no API key.
 */
export async function levelSayItClips({ sourceDir, outputDir, sourceRun, tools, log = () => {} }) {
  if (!/^\d+$/.test(String(sourceRun ?? ''))) throw new Error('Give the number of the reviewed run the clips come from');
  const reviewed = JSON.parse(await readFile(path.join(sourceDir, SAY_IT_MANIFEST), 'utf8'));
  if (!reviewed.clips?.length) throw new Error('The reviewed run has no Say it clips');
  if (reviewed.clips.some((clip) => clip.source)) throw new Error('These clips are already levelled; use the original say-it-generate run');
  const sha256 = async (file) => createHash('sha256').update(await readFile(file)).digest('hex');
  // Check every original before the first one is processed.
  for (const clip of reviewed.clips) {
    if (!SAY_IT_FILE.test(`${clip.name}.mp3`)) throw new Error(`Refusing "${clip.name}": it is not a Say it clip`);
    if (await sha256(path.join(sourceDir, `${clip.name}.mp3`)) !== clip.sha256) throw new Error(`${clip.name} is not the file that was reviewed`);
  }
  await mkdir(outputDir, { recursive: true });
  const clips = [];
  for (const clip of reviewed.clips) {
    const file = `${clip.name}.mp3`;
    const output = path.join(outputDir, file);
    const { before, after, gainDb, peakLimited } = await levelClip(path.join(sourceDir, file), output, tools);
    log(`  ${file}: ${before.lufs} -> ${after.lufs} LUFS, peak ${after.peak} dBTP`);
    clips.push({
      ...clip,
      charactersUsed: 0,
      durationSeconds: after.seconds,
      loudnessLufs: after.lufs,
      truePeakDbtp: after.peak,
      gainDb,
      peakLimited,
      sha256: await sha256(output),
      source: { run: String(sourceRun), file, sha256: clip.sha256, durationSeconds: before.seconds, loudnessLufs: before.lufs, truePeakDbtp: before.peak },
    });
  }
  const manifest = { sourceRun: String(sourceRun), targetLufs: SAY_IT_TARGET_LUFS, charactersUsed: 0, clips };
  await writeFile(path.join(outputDir, SAY_IT_MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  return manifest;
}
