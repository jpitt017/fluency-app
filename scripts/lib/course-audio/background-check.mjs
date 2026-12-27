/**
 * Finds a steady background sound in a recording. Files only: no key, no upload.
 *
 * The sound is cut into 20 ms frames. The quiet moments (10th percentile) are
 * compared with the loud speech (90th percentile): a clean voice drops far below
 * its own level between words, a voice with a background sound does not.
 *
 * Complete silence is ignored, with the frame on each side of it. The pauses the
 * pipeline adds are silent, so counting them would hide any background sound.
 *
 * The limits only work on enough speech. On the clean voice of Week 2, short
 * pieces (2–8 s) are often below 30 dB because they have few quiet moments. So
 * less than MIN_SOUND_SECONDS gives a number but no verdict: `short`.
 */
import path from 'node:path';
import { decodeClip } from './say-it-level.mjs';

export const FAIL_BELOW_DB = 30;
export const WARN_BELOW_DB = 35;
export const MIN_SOUND_SECONDS = 20;
const SILENCE_DB = -80;
const RATE = 48_000;
const FRAME = RATE / 50;
export const FRAME_SECONDS = FRAME / RATE;
/** A quiet moment worth listening to: at least 0.1 s. */
const QUIET_FRAMES = 5;
const LISTEN_TIMES = 5;

/** The level of each 20 ms frame, in dB. Complete silence is -Infinity. */
export function frameLevels(samples) {
  const levels = [];
  for (let start = 0; start + FRAME <= samples.length; start += FRAME) {
    let sum = 0;
    for (let i = start; i < start + FRAME; i += 1) sum += (samples[i] / 32_768) ** 2;
    levels.push(10 * Math.log10(sum / FRAME));
  }
  return levels;
}

/** The frames that count: not silent, and not next to a silent frame. */
export function soundFrames(levels) {
  const silent = (index) => levels[index] < SILENCE_DB;
  return levels.map((_, index) => index).filter((index) => !silent(index) && !silent(index - 1) && !silent(index + 1));
}

function percentile(sorted, share) {
  const at = (sorted.length - 1) * share;
  const low = Math.floor(at);
  return sorted[low] + (sorted[Math.ceil(at)] - sorted[low]) * (at - low);
}

const round = (value) => Number(value.toFixed(1));

export function verdictFor(gapDb, soundSeconds) {
  if (soundSeconds < MIN_SOUND_SECONDS) return 'short';
  if (gapDb < FAIL_BELOW_DB) return 'fail';
  return gapDb < WARN_BELOW_DB ? 'warn' : 'pass';
}

/** Measures a list of frame levels that are already known to be sound. */
export function measureLevels(levels) {
  if (!levels.length) throw new Error('The recording has no sound');
  const sorted = [...levels].sort((a, b) => a - b);
  const quiet = percentile(sorted, 0.1);
  const loud = percentile(sorted, 0.9);
  const soundSeconds = round(levels.length * FRAME_SECONDS);
  const gapDb = loud - quiet;
  return { soundSeconds, quietDb: round(quiet), loudDb: round(loud), gapDb: round(gapDb), verdict: verdictFor(gapDb, soundSeconds) };
}

/** The longest quiet moments, in order of time: where a background sound is easiest to hear. */
export function quietMoments(levels, frames) {
  const limit = percentile(frames.map((index) => levels[index]).sort((a, b) => a - b), 0.2);
  const runs = [];
  let run = [];
  const close = () => { if (run.length >= QUIET_FRAMES) runs.push(run); run = []; };
  for (const index of frames) {
    if (levels[index] > limit) { close(); continue; }
    if (run.length && index !== run.at(-1) + 1) close();
    run.push(index);
  }
  close();
  return runs.sort((a, b) => b.length - a.length).slice(0, LISTEN_TIMES).sort((a, b) => a[0] - b[0])
    .map((item) => ({ at: round(item[0] * FRAME_SECONDS), seconds: Number((item.length * FRAME_SECONDS).toFixed(2)) }));
}

/** The level of the quietest 0.1 s. A steady background sound never drops far below the speech. */
export function quietestDb(levels, frames) {
  let lowest = null;
  for (let i = 0; i + QUIET_FRAMES <= frames.length; i += 1) {
    if (frames[i + QUIET_FRAMES - 1] - frames[i] !== QUIET_FRAMES - 1) continue;
    let power = 0;
    for (let k = i; k < i + QUIET_FRAMES; k += 1) power += 10 ** (levels[frames[k]] / 10) / QUIET_FRAMES;
    const level = 10 * Math.log10(power);
    if (lowest === null || level < lowest) lowest = level;
  }
  return lowest === null ? null : round(lowest);
}

/** "0:52.4" */
export function clock(seconds) {
  const tenths = Math.round(seconds * 10);
  return `${Math.floor(tenths / 600)}:${String(Math.floor((tenths % 600) / 10)).padStart(2, '0')}.${tenths % 10}`;
}

const RANK = { short: 0, pass: 1, warn: 2, fail: 3 };
export const worst = (verdicts) => verdicts.reduce((a, b) => (RANK[b] > RANK[a] ? b : a));

/**
 * One recording, as a whole and for each speaker. `cues` are its captions:
 * `{ speaker, start, end }` in seconds. The verdict is the worst of them all,
 * because a clean speaker can hide a noisy one in the total.
 */
export function measureSamples(samples, cues = []) {
  const levels = frameLevels(samples);
  const frames = soundFrames(levels);
  const part = (indexes) => ({ ...measureLevels(indexes.map((index) => levels[index])), quietestDb: quietestDb(levels, indexes), quietMoments: quietMoments(levels, indexes) });
  const total = part(frames);
  const speakers = {};
  for (const speaker of new Set(cues.map((cue) => cue.speaker))) {
    const own = cues.filter((cue) => cue.speaker === speaker);
    const inside = frames.filter((index) => own.some(({ start, end }) => index * FRAME_SECONDS >= start && (index + 1) * FRAME_SECONDS <= end));
    if (!inside.length) throw new Error(`The captions of ${speaker} have no sound: they do not fit this recording`);
    speakers[speaker] = part(inside);
  }
  return { ...total, speakers, verdict: worst([total, ...Object.values(speakers)].map((item) => item.verdict)) };
}

export async function measureBackground(file, cues = [], decode = decodeClip) {
  return measureSamples(await decode(file), cues);
}

/** One line per speaker (or one for the recording) that has this verdict. */
export function describeProblems(result, verdict) {
  const speakers = Object.entries(result.speakers);
  const parts = speakers.some(([, item]) => item.verdict === verdict) ? speakers : [['whole recording', result]];
  return parts.filter(([, item]) => item.verdict === verdict)
    .map(([name, item]) => `${name}: ${item.gapDb} dB, listen at ${item.quietMoments.map(({ at }) => clock(at)).join(', ')}`);
}

/**
 * The gate for a new listening track, used before it is uploaded. Throws below
 * 30 dB, and warns from 30 to 35 dB.
 */
export async function assertQuietBackground(file, cues, { log = () => {}, measure = measureBackground } = {}) {
  const result = await measure(file, cues);
  const name = path.basename(file);
  if (result.verdict === 'fail') {
    throw new Error(`${name} has a background sound (below ${FAIL_BELOW_DB} dB). ${describeProblems(result, 'fail').join('; ')}. It was not uploaded`);
  }
  if (result.verdict === 'warn') {
    log(`::warning::${name} may have a background sound (${FAIL_BELOW_DB} to ${WARN_BELOW_DB} dB). ${describeProblems(result, 'warn').join('; ')}`);
  } else {
    log(`  background sound check: ${result.gapDb} dB, ${result.verdict}`);
  }
  return result;
}
