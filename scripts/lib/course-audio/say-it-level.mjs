/**
 * Evens out the volume of reviewed Say it clips, without recording again.
 *
 * Each clip gets one fixed gain. Only where that gain would push a peak past the
 * ceiling does a limiter hold the peak down as well. Speed, pitch and pauses are
 * never touched, and every finished MP3 is measured again before it is accepted.
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { AUDIO_BUCKET, SAY_IT_FILE, TRIAL_PREFIX } from './delete-guard.mjs';
import { PRODUCTION_PROJECT_REF } from './environment.mjs';
import { SAY_IT_MANIFEST } from './say-it-trial.mjs';

export const SAY_IT_TARGET_LUFS = -18;
export const SAY_IT_TOLERANCE_LU = 1;
export const SAY_IT_PEAK_DBTP = -1.5;
/** A typed target, as a number. Outside this range it is almost certainly a typing slip. */
export function parseTargetLufs(value) {
  const text = String(value ?? '').trim();
  if (!text) return SAY_IT_TARGET_LUFS;
  const target = Number(text);
  if (!/^-\d+(\.\d+)?$/.test(text) || target < -24 || target > -14) {
    throw new Error(`"${text}" is not a target loudness: give a number from -24 to -14, such as -18`);
  }
  return target;
}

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

/** The sound itself: 16-bit mono samples at 48 kHz. */
export async function decodeClip(file) {
  const { out } = await runFfmpeg(['-i', file, '-f', 's16le', '-ac', '1', '-ar', '48000', 'pipe:1']);
  return new Int16Array(out.buffer.slice(out.byteOffset, out.byteOffset + out.length - (out.length % 2)));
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
export async function levelClip(input, output, tools = {}, target = SAY_IT_TARGET_LUFS) {
  const { measure = measureClip, render = renderClip } = tools;
  const before = await measure(input);
  let gain = target - before.lufs;
  // Encoding can lift a peak slightly, so leave a little room below the ceiling.
  let ceiling = before.peak + gain > SAY_IT_PEAK_DBTP - 0.3 ? SAY_IT_PEAK_DBTP - 0.5 : null;
  let after;
  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    await render(input, output, gain, ceiling);
    after = await measure(output);
    const miss = target - after.lufs;
    const over = after.peak - SAY_IT_PEAK_DBTP;
    if (Math.abs(miss) <= 0.3 && over <= 0) break;
    if (attempt === ATTEMPTS) break;
    if (over > 0) ceiling = (ceiling ?? SAY_IT_PEAK_DBTP) - over - 0.2;
    gain += miss;
  }
  const name = path.basename(input);
  if (Math.abs(after.lufs - target) > SAY_IT_TOLERANCE_LU || after.peak > SAY_IT_PEAK_DBTP) {
    throw new Error(`${name} could not be levelled: ${after.lufs} LUFS, peak ${after.peak} dBTP`);
  }
  if (Math.abs(after.seconds - before.seconds) > LENGTH_TOLERANCE_SECONDS) {
    throw new Error(`${name} changed length: ${before.seconds}s to ${after.seconds}s`);
  }
  return { before, after, gainDb: Number(gain.toFixed(2)), peakLimited: ceiling !== null };
}

/** Levels the Say it clips of a downloaded review artifact. */
export function levelSayItClips(options) {
  return levelReviewedClips({ ...options, label: 'Say it', manifestFile: SAY_IT_MANIFEST, filePattern: SAY_IT_FILE });
}

/**
 * Levels every clip of a downloaded review artifact into `outputDir`, with a
 * manifest that a release reads like any other. `prepare` may first turn an
 * original into another file. Files only: takes no Supabase client and no API key.
 */
export async function levelReviewedClips({ sourceDir, outputDir, sourceRun, label, manifestFile, filePattern, prepare = async (file) => file, target = SAY_IT_TARGET_LUFS, tools, log = () => {} }) {
  if (!/^\d+$/.test(String(sourceRun ?? ''))) throw new Error('Give the number of the reviewed run the clips come from');
  const reviewed = JSON.parse(await readFile(path.join(sourceDir, manifestFile), 'utf8'));
  if (!reviewed.clips?.length) throw new Error(`The reviewed run has no ${label} clips`);
  if (reviewed.clips.some((clip) => clip.source)) throw new Error('These clips are already levelled; use the original recordings');
  const sha256 = async (file) => createHash('sha256').update(await readFile(file)).digest('hex');
  // Check every original before the first one is processed.
  for (const clip of reviewed.clips) {
    if (!filePattern.test(`${clip.name}.mp3`)) throw new Error(`Refusing "${clip.name}": it is not a ${label} clip`);
    if (await sha256(path.join(sourceDir, `${clip.name}.mp3`)) !== clip.sha256) throw new Error(`${clip.name} is not the file that was reviewed`);
  }
  const listed = new Set(reviewed.clips.map((clip) => `${clip.name}.mp3`));
  const extra = (await readdir(sourceDir)).filter((file) => file.endsWith('.mp3') && !listed.has(file));
  if (extra.length) throw new Error(`Not in the reviewed manifest: ${extra.join(', ')}`);
  await mkdir(outputDir, { recursive: true });
  const clips = [];
  for (const clip of reviewed.clips) {
    const file = `${clip.name}.mp3`;
    const output = path.join(outputDir, file);
    const { before, after, gainDb, peakLimited } = await levelClip(await prepare(path.join(sourceDir, file)), output, tools, target);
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
  const manifest = { sourceRun: String(sourceRun), targetLufs: target, charactersUsed: 0, clips };
  await writeFile(path.join(outputDir, manifestFile), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  return manifest;
}

const PUBLIC_AUDIO = `https://${PRODUCTION_PROJECT_REF}.supabase.co/storage/v1/object/public/${AUDIO_BUCKET}/${TRIAL_PREFIX}`;

/** The site's listening tracks and speaking models: public files, read only. */
export const COMPARISON_FILES = [
  ...[1, 2, 3, 4].map((week) => `week-${week}-listening.mp3`),
  ...[1, 2, 3, 4].map((week) => `speaking-week-${week}-model.mp3`),
];

/**
 * Measures the other course audio, for comparison only. Plain GETs of public
 * files into a temporary folder that is always deleted. A file that cannot be
 * fetched or measured is returned with its reason; it never stops the levelling.
 */
export async function measureCourseAudio({ fetchImpl = globalThis.fetch, measure = measureClip } = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), 'course-audio-compare-'));
  try {
    const results = [];
    for (const file of COMPARISON_FILES) {
      try {
        const response = await fetchImpl(`${PUBLIC_AUDIO}${file}`, { method: 'GET', redirect: 'error', signal: AbortSignal.timeout(60_000) });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const local = path.join(dir, file);
        await writeFile(local, Buffer.from(await response.arrayBuffer()));
        const { lufs, peak } = await measure(local);
        results.push({ file, lufs, peak });
      } catch (error) {
        results.push({ file, error: error.message.replace(/\s+/g, ' ').slice(0, 120) });
      }
    }
    return results;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** One line for the report: does the target fit the audio already on the site? */
export function comparisonAdvice(results, target) {
  const levels = results.filter((item) => !item.error).map((item) => item.lufs);
  if (!levels.length) return 'None of the other course audio could be measured, so the target could not be compared.';
  const average = Number((levels.reduce((sum, lufs) => sum + lufs, 0) / levels.length).toFixed(1));
  const gap = Number((average - target).toFixed(1));
  const found = `The measured course audio averages ${average} LUFS (${Math.min(...levels)} to ${Math.max(...levels)}).`;
  if (Math.abs(gap) <= 1) return `${found} A target of ${target} LUFS fits it.`;
  return `${found} That is ${Math.abs(gap)} LU ${gap > 0 ? 'louder' : 'quieter'} than the ${target} LUFS target. A closer target is ${Math.max(-24, Math.min(-14, Math.round(average)))}.`;
}
