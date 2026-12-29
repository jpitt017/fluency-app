/**
 * Makes a cleaned copy of a public recording that failed the background sound
 * check. Files only: it takes no key and no client, records nothing and uploads
 * nothing. The settings are the ones of the sample the owner approved.
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { CLEANED_AUDIO, cleanedFileName } from '../../../lib/curriculum/cleaned-audio.mjs';
import { FAIL_BELOW_DB, WARN_BELOW_DB } from './background-check.mjs';
import { checkPublicAudio, publicRecordings } from './public-background.mjs';
import { decodeClip } from './say-it-level.mjs';

/** The approved sample: cut the rumble below 75 Hz, then lower the hiss by 12 dB. */
export const CLEAN_SETTINGS = Object.freeze(['highpass=f=75', 'afftdn=nr=12:nf=-30']);
/** ffmpeg's hiss filter gives the sound back 1,200 samples (25 ms) late. */
const DELAY_SAMPLES = 1_200;
/** The same sound as the approved sample, moved back into its place. */
export const CLEAN_FILTER = [CLEAN_SETTINGS[0], `apad=pad_len=${DELAY_SAMPLES}`, CLEAN_SETTINGS[1], `atrim=start_sample=${DELAY_SAMPLES}`].join(',');
/** The captions still fit: at most 5 ms longer, shorter, earlier or later. */
export const TIMING_TOLERANCE_SECONDS = 0.005;
const RATE = 48_000;

const sha256 = (body) => createHash('sha256').update(body).digest('hex');

export function cleanWithFfmpeg(input, output) {
  return new Promise((resolve, reject) => {
    const child = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', input, '-af', CLEAN_FILTER, '-ac', '1', '-ar', String(RATE), '-codec:a', 'libmp3lame', '-b:a', '128k', output], { stdio: ['ignore', 'ignore', 'pipe'] });
    let log = '';
    child.stderr.on('data', (chunk) => { log += chunk; });
    child.once('error', (error) => reject(error.code === 'ENOENT' ? new Error('ffmpeg is not installed; install it to clean a recording') : error));
    child.once('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exited with ${code}: ${log.trim().slice(-400)}`))));
  });
}

/** Loudness of each millisecond, for finding a shift. */
function envelope(samples) {
  const step = RATE / 1_000;
  const values = [];
  for (let start = 0; start + step <= samples.length; start += step) {
    let sum = 0;
    for (let i = start; i < start + step; i += 1) sum += Math.abs(samples[i]);
    values.push(sum / step);
  }
  return values;
}

/** How much later the sound is in `after`, in seconds. Looks 100 ms each way. */
export function soundShift(before, after) {
  const a = envelope(before);
  const b = envelope(after);
  let best = { score: -Infinity, shift: 0 };
  for (let shift = -100; shift <= 100; shift += 1) {
    let score = 0;
    for (let i = Math.max(0, -shift); i < a.length && i + shift < b.length; i += 1) score += a[i] * b[i + shift];
    if (score > best.score) best = { score, shift };
  }
  return best.shift / 1_000;
}

/** Throws when the captions of the original would no longer fit. */
export function assertSameTiming(before, after) {
  const change = Math.abs(after.length - before.length) / RATE;
  if (change > TIMING_TOLERANCE_SECONDS) {
    throw new Error(`The length changed from ${(before.length / RATE).toFixed(3)}s to ${(after.length / RATE).toFixed(3)}s, so the captions would not match`);
  }
  const shift = soundShift(before, after);
  if (Math.abs(shift) > TIMING_TOLERANCE_SECONDS) throw new Error(`The sound moved by ${shift}s, so the captions would not match`);
  return { seconds: after.length / RATE, shiftSeconds: shift };
}

/**
 * Downloads one public recording, checks that it really fails, and writes the
 * cleaned copy into `outputDir`. A warning is refused: a person listens first.
 */
export async function cleanPublicRecording({ name, outputDir, config = CLEANED_AUDIO, fetchImpl = globalThis.fetch, clean = cleanWithFfmpeg, decode = decodeClip, recordings }) {
  const all = recordings ?? await publicRecordings();
  const target = all.find((item) => item.name === name);
  if (!target) throw new Error(`"${name}" is not one of the public recordings. Give one file name from the background sound report, such as week-4-listening.mp3`);
  // A short clip is judged with the other clips of its voice.
  const group = all.filter((item) => item === target || (item.kind === target.kind && item.speaker === target.speaker && ['phrase', 'word'].includes(item.kind)));
  const before = await checkPublicAudio({ recordings: group, fetchImpl, decode });
  const measured = before.results.find((item) => item.name === name);
  if (!measured) throw new Error(`${name} is not online, so there is nothing to clean`);
  if (measured.error) throw new Error(`${name} could not be read: ${measured.error}`);
  if (measured.outcome !== 'fail') {
    throw new Error(`${name} did not fail (${measured.gapDb} dB, ${measured.outcome}), so it is not cleaned. Only a recording below ${FAIL_BELOW_DB} dB is`);
  }
  await mkdir(outputDir, { recursive: true });
  const response = await fetchImpl(target.url, { method: 'GET', redirect: 'error', signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`${name} could not be read: HTTP ${response.status}`);
  const original = Buffer.from(await response.arrayBuffer());
  const sourceSha256 = sha256(original);
  const expected = Object.hasOwn(config, name) ? config[name].sourceSha256 : null;
  if (expected && expected !== sourceSha256) throw new Error(`The public ${name} (${sourceSha256}) is not the file named in cleaned-audio.json (${expected})`);
  const input = path.join(outputDir, 'original.tmp');
  const output = path.join(outputDir, cleanedFileName(name));
  await writeFile(input, original);
  try {
    await clean(input, output);
    const timing = assertSameTiming(await decode(input), await decode(output));
    // Measured the same way as the original: each speaker, or with its group.
    const cleanedFetch = async (url, init) => (url === target.url ? new Response(await readFile(output)) : fetchImpl(url, init));
    const after = (await checkPublicAudio({ recordings: [target], fetchImpl: cleanedFetch, decode })).results[0];
    if (after.error) throw new Error(`The cleaned copy could not be measured: ${after.error}`);
    return { name, file: cleanedFileName(name), before: measured, after, ...timing, sourceSha256, sha256: sha256(await readFile(output)) };
  } finally {
    await rm(input, { force: true });
  }
}

/** The page for the person who listens. */
export function cleanReportLines(result) {
  const rows = (item) => Object.entries(item.speakers).length ? Object.entries(item.speakers) : [[item.speaker, item]];
  const after = Object.fromEntries(rows(result.after));
  const still = rows(result.after).filter(([, part]) => part.gapDb < WARN_BELOW_DB);
  return [
    `# Cleaned copy of ${result.name}`,
    '',
    'Download the `cleaned-audio` artifact from this run and listen to all of it. Nothing was uploaded to Storage or released, and the recording on the site is unchanged.',
    '',
    '| Speaker | Before | After |',
    '| --- | ---: | ---: |',
    ...rows(result.before).map(([speaker, part]) => `| ${speaker} | ${part.gapDb} dB | ${after[speaker].gapDb} dB |`),
    '',
    ...(still.length ? [`**Still below ${WARN_BELOW_DB} dB: ${still.map(([speaker]) => speaker).join(', ')}. Listen with care.**`, ''] : []),
    `Length: ${result.seconds.toFixed(3)} s, the same as the original, and the sound did not move. The captions still match.`,
    '',
    `- original: ${result.sourceSha256}`,
    `- ${result.file}: ${result.sha256}`,
  ];
}
