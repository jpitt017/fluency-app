/**
 * Finishes the word card clips without recording again: shortens the silence at
 * the start and the end of each clip.
 */
import { writeFile } from 'node:fs/promises';
import { decodeClip, measureClip } from './say-it-level.mjs';
import { pcmToWav } from './tts.mjs';

export const LEAD_SECONDS = 0.1;
export const TAIL_SECONDS = 0.3;
const RATE = 48_000;
/** 10 ms: short enough to find the first "p" or "t". */
const WINDOW = RATE / 100;
/** Sound is anything less than 35 dB below the clip's own loudness. */
const SOUND_BELOW_LOUDNESS_DB = 35;

/**
 * Where the sound starts and ends, in samples. Softer sound than the threshold
 * can only be in the silence that is kept around these two points.
 */
export function findSound(samples, lufs) {
  const threshold = 32_768 * 10 ** ((lufs - SOUND_BELOW_LOUDNESS_DB) / 20);
  const loud = (from) => {
    for (let i = from; i < Math.min(from + WINDOW, samples.length); i += 1) if (Math.abs(samples[i]) > threshold) return true;
    return false;
  };
  let start = 0;
  while (start < samples.length && !loud(start)) start += WINDOW;
  if (start >= samples.length) throw new Error('The clip has no sound');
  let end = Math.floor((samples.length - 1) / WINDOW) * WINDOW;
  while (!loud(end)) end -= WINDOW;
  return { start, end: Math.min(end + WINDOW, samples.length) };
}

/** Seconds of silence before the first sound and after the last. */
export async function silenceAround(file) {
  const samples = await decodeClip(file);
  const { start, end } = findSound(samples, (await measureClip(file)).lufs);
  return { lead: Number((start / RATE).toFixed(2)), tail: Number(((samples.length - end) / RATE).toFixed(2)) };
}

/**
 * Writes `input` to the WAV `output` with 0.1 s before the first sound and 0.3 s
 * after the last. Only the two ends are cut, so the pause between the word and
 * the sentence is untouched. A clip that has less silence is left as it is.
 */
export async function trimSilence(input, output) {
  const samples = await decodeClip(input);
  const { start, end } = findSound(samples, (await measureClip(input)).lufs);
  const from = Math.max(0, start - LEAD_SECONDS * RATE);
  const to = Math.min(samples.length, end + TAIL_SECONDS * RATE);
  const kept = samples.subarray(from, to);
  await writeFile(output, pcmToWav(Buffer.from(kept.buffer, kept.byteOffset, kept.byteLength), RATE));
}
