/**
 * Finds sentences that are too quiet, and evens out the volume of a recording.
 * Weeks 5–32 only: Weeks 1–4 are recorded exactly as before.
 *
 * It works on the raw sound of each sentence, before the MP3 is made:
 *   1. measure the speech level, without the silence
 *   2. record a sentence again when it is far quieter than its speaker's median
 *   3. change the volume of a sentence that is still a little off
 *   4. shorten a long start without speech
 *
 * No service and no file here: the caller gives `record`, which makes one new
 * recording of one sentence.
 */
import { clock } from './background-check.mjs';
import { PCM_SAMPLE_RATE } from './tts.mjs';

export const FIRST_EVEN_WEEK = 5;
/** More than this below the median: record the sentence again. */
export const TOO_QUIET_DB = 10;
export const EXTRA_RECORDINGS = 2;
/** The volume is changed only outside this distance from the median. */
export const NEAR_DB = 3;
/**
 * Where a changed sentence goes. One dB inside the limit, so a sentence at the
 * edge of "too quiet" needs exactly MAX_GAIN_DB.
 */
const AIM_DB = 2;
export const MAX_GAIN_DB = 8;
/** No sentence is made louder than this peak. */
export const PEAK_DBFS = -1;
/** With fewer sentences, one odd sentence can move the median itself. */
export const MIN_SENTENCES = 5;

export const LONG_START_SECONDS = 0.3;
export const KEPT_START_SECONDS = 0.1;

const FRAME = PCM_SAMPLE_RATE / 100;
const FRAMES_PER_SECOND = PCM_SAMPLE_RATE / FRAME;
const SILENCE_DB = -70;
/** Speech is what is less than 20 dB below the average of the speech itself. */
const SPEECH_RANGE_DB = 20;
/** Clear speech lasts at least 0.05 s, so a click is not speech. */
const CLEAR_FRAMES = 5;
/** A soft sound before the clear speech ("h", "f", "s") is shorter than this. */
const SOFT_FRAMES = 25;
/** The silence inside a sound such as "st" is shorter than this. */
const GAP_FRAMES = 12;
/** A sound this much above the noise is not noise. */
const ABOVE_NOISE_DB = 6;
/** Closer to the speech than this is never called noise: it could be soft speech. */
const NOISE_BELOW_SPEECH_DB = 30;

export function usesEvenVolume(week) {
  return week >= FIRST_EVEN_WEEK;
}

const toDb = (power) => (power > 0 ? 10 * Math.log10(power) : -Infinity);
const fromDb = (db) => 10 ** (db / 10);
const round = (value) => Number(value.toFixed(1));
const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length / 2;
  return sorted.length % 2 ? sorted[Math.floor(middle)] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** The power of each 10 ms. */
function framePowers(pcm) {
  const count = Math.floor(pcm.length / 2);
  const powers = [];
  for (let start = 0; start < count; start += FRAME) {
    const end = Math.min(start + FRAME, count);
    let sum = 0;
    for (let i = start; i < end; i += 1) sum += (pcm.readInt16LE(i * 2) / 32_768) ** 2;
    powers.push(sum / (end - start));
  }
  return powers;
}

/** The average level of the speech in dBFS, without the silence. -Infinity when there is no sound. */
export function speechLevel(pcm) {
  let speech = framePowers(pcm).filter((power) => toDb(power) > SILENCE_DB);
  for (;;) {
    if (!speech.length) return -Infinity;
    const limit = mean(speech) * fromDb(-SPEECH_RANGE_DB);
    const louder = speech.filter((power) => power >= limit);
    if (louder.length === speech.length) return toDb(mean(speech));
    speech = louder;
  }
}

export function peakLevel(pcm) {
  let peak = 0;
  for (let at = 0; at + 1 < pcm.length; at += 2) peak = Math.max(peak, Math.abs(pcm.readInt16LE(at)));
  return toDb((peak / 32_768) ** 2);
}

/**
 * Where the speech starts, in seconds. `clear` is the first clear speech. `start`
 * is earlier when a soft sound leads into it. Steady noise is not speech.
 */
export function findSpeechStart(pcm) {
  const levels = framePowers(pcm).map(toDb);
  const level = speechLevel(pcm);
  const clear = levels.findIndex((_, index) => index + CLEAR_FRAMES <= levels.length
    && levels.slice(index, index + CLEAR_FRAMES).every((item) => item >= level - SPEECH_RANGE_DB));
  if (level === -Infinity || clear < 0) return { start: 0, clear: 0 };
  const lead = levels.slice(0, Math.max(0, clear - SOFT_FRAMES)).map((item) => Math.max(item, SILENCE_DB));
  const noise = lead.length ? median(lead) + ABOVE_NOISE_DB : SILENCE_DB;
  const limit = Math.min(noise, level - NOISE_BELOW_SPEECH_DB);
  let start = clear;
  for (let index = clear - 1; index >= 0 && start - index <= GAP_FRAMES; index -= 1) {
    if (levels[index] > limit) start = index;
  }
  return { start: start / FRAMES_PER_SECOND, clear: clear / FRAMES_PER_SECOND };
}

/** Shortens a start of more than 0.3 s without speech to 0.1 s. */
export function cutLongStart(pcm) {
  const { start, clear } = findSpeechStart(pcm);
  if (start <= LONG_START_SECONDS) return { pcm, startSeconds: start, cut: false, softSeconds: clear - start };
  const from = Math.round((start - KEPT_START_SECONDS) * PCM_SAMPLE_RATE) * 2;
  return { pcm: pcm.subarray(from), startSeconds: start, cut: true, softSeconds: clear - start };
}

/** The change in dB for one sentence: never more than 8 dB, and never past the peak limit. */
export function gainFor(level, target, peak) {
  const distance = level - target;
  if (Math.abs(distance) <= NEAR_DB) return 0;
  if (distance > 0) return -Math.min(distance - AIM_DB, MAX_GAIN_DB);
  return Math.min(-distance - AIM_DB, MAX_GAIN_DB, Math.max(0, PEAK_DBFS - peak));
}

export function applyGain(pcm, gainDb) {
  const factor = 10 ** (gainDb / 20);
  const out = Buffer.alloc(pcm.length);
  for (let at = 0; at + 1 < pcm.length; at += 2) {
    out.writeInt16LE(Math.max(-32_768, Math.min(32_767, Math.round(pcm.readInt16LE(at) * factor))), at);
  }
  return out;
}

/**
 * The level each speaker is compared with: the median of their own sentences.
 * A speaker with fewer than five is compared with all the sentences of the
 * recording. With fewer than five in total there is no fair level: null.
 */
export function targetLevels(sentences) {
  const spoken = sentences.filter(({ level }) => level > -Infinity);
  const levels = (list) => (list.length >= MIN_SENTENCES ? median(list.map(({ level }) => level)) : null);
  const everyone = levels(spoken);
  return Object.fromEntries([...new Set(sentences.map(({ speaker }) => speaker))]
    .map((speaker) => [speaker, levels(spoken.filter((item) => item.speaker === speaker)) ?? everyone]));
}

function isTooQuiet(level, target) {
  return level === -Infinity || (target !== null && level < target - TOO_QUIET_DB);
}

/**
 * Checks and evens out the sentences of one recording: `{ speaker, text, pcm }`.
 * `record(sentence)` records one sentence again.
 *
 * Returns the same sentences in the same order, each with an `even` note. When
 * `stopped` is true, a sentence is still too quiet: nothing may be uploaded. The
 * volume is then left alone, so a person hears the real recordings.
 */
export async function evenOut(turns, { record, log = () => {} }) {
  const take = (pcm) => ({ pcm, level: speechLevel(pcm) });
  const items = turns.map((turn) => {
    const first = take(turn.pcm);
    return { turn, speaker: turn.speaker, takes: [first], best: first, get level() { return this.best.level; } };
  });
  let targets = targetLevels(items);
  let limitReached = false;
  const tooQuiet = () => items.filter((item) => isTooQuiet(item.level, targets[item.speaker]));

  // The median can move when a sentence is replaced, so look again after each round.
  for (;;) {
    const again = tooQuiet().filter(({ takes }) => takes.length <= EXTRA_RECORDINGS);
    if (!again.length || limitReached) break;
    for (const item of again) {
      log(`  too quiet, recording again (${item.takes.length} of ${EXTRA_RECORDINGS}): ${item.speaker}: "${item.turn.text}"`);
      try {
        item.takes.push(take((await record(item.turn)).pcm));
      } catch (error) {
        // The character limit. Keep what is paid for, for a listen.
        if (!error.noRetry) throw error;
        limitReached = true;
        break;
      }
      const target = targets[item.speaker];
      const distance = ({ level }) => (target === null ? -level : Math.abs(level - target));
      item.best = item.takes.reduce((best, next) => (distance(next) < distance(best) ? next : best));
    }
    targets = targetLevels(items);
  }

  const stopped = tooQuiet().length > 0;
  const result = items.map(({ turn, takes, best }) => {
    const target = targets[turn.speaker];
    const start = cutLongStart(best.pcm);
    const gainDb = stopped || target === null ? 0 : gainFor(best.level, target, peakLevel(start.pcm));
    const pcm = gainDb ? applyGain(start.pcm, gainDb) : start.pcm;
    const after = gainDb ? speechLevel(pcm) : best.level;
    const still = isTooQuiet(best.level, target);
    const notes = [];
    if (takes.length > 1) notes.push('recorded again');
    if (gainDb) notes.push(`volume ${gainDb > 0 ? '+' : ''}${round(gainDb)} dB`);
    if (start.cut) notes.push(`start cut from ${start.startSeconds.toFixed(2)} s to ${KEPT_START_SECONDS.toFixed(2)} s`);
    if (still) notes.push('STILL TOO QUIET');
    const warnings = [];
    if (!stopped && target !== null && Math.abs(after - target) > NEAR_DB) {
      warnings.push(`still ${round(Math.abs(after - target))} dB ${after < target ? 'quieter' : 'louder'} than the median`);
    }
    if (start.softSeconds > LONG_START_SECONDS) warnings.push(`${start.softSeconds.toFixed(2)} s of soft sound before the clear speech was kept: it could be speech`);
    return {
      ...turn,
      pcm,
      even: { before: takes[0].level, after, target, recordings: takes.length, gainDb, cut: start.cut, tooQuiet: still, notes: [...notes, ...warnings], warnings },
    };
  });
  if (Object.values(targets).includes(null)) {
    log(`::warning::Fewer than ${MIN_SENTENCES} sentences: there is no fair median, so the volume was not checked`);
  }
  return { turns: result, stopped, limitReached };
}

/** The rows of the report: every sentence with a note, at its time in the finished file. */
export function changedSentences(turns, cues, { clip = null, offset = 0 } = {}) {
  return turns.flatMap(({ speaker, text, even }, index) => (even.notes.length ? [{ clip, at: cues[index].start + offset, speaker, text, ...even }] : []));
}

const decibels = (level) => (level === -Infinity ? 'no sound' : `${level.toFixed(1)} dB`);

/** The report as Markdown, for the run's page. */
export function volumeReportLines(title, rows) {
  if (!rows.length) return ['', `**${title}:** the volume is even. No sentence was changed.`, ''];
  return [
    '',
    `**${title}:** ${rows.length} sentence(s) in the volume report. The levels are the speech only, before the MP3 is made.`,
    '',
    '| Time | Speaker | Sentence | Before | After | Median | Times recorded | What changed |',
    '| --- | --- | --- | ---: | ---: | ---: | ---: | --- |',
    ...rows.map((row) => `| ${row.clip ? `${row.clip}, ` : ''}${clock(row.at)} | ${row.speaker} | ${row.text.replaceAll('|', '\\|')} | ${decibels(row.before)} | ${decibels(row.after)} | ${row.target === null ? '-' : decibels(row.target)} | ${row.recordings} | ${row.notes.join('; ')} |`),
    '',
  ];
}

export function logWarnings(rows, log) {
  for (const row of rows) for (const warning of row.warnings) log(`::warning::${row.clip ? `${row.clip}, ` : ''}${clock(row.at)} ${row.speaker}: "${row.text}": ${warning}`);
}

/** The error that stops a run before any upload. `volumeReport` goes on the run's page. */
export function tooQuietError(title, rows, { limitReached, notUploaded = 'It was not uploaded' }) {
  const quiet = rows.filter((row) => row.tooQuiet).map((row) => `${row.clip ? `${row.clip}, ` : ''}${clock(row.at)} ${row.speaker}: "${row.text}" (${decibels(row.after)}, median ${row.target === null ? 'unknown' : decibels(row.target)}, recorded ${row.recordings} time(s))`);
  const why = limitReached ? ' The character limit left no room for another recording.' : '';
  return Object.assign(
    new Error(`${title}: stopped, because a sentence is still more than ${TOO_QUIET_DB} dB too quiet. ${quiet.join('; ')}.${why} ${notUploaded}. The files are in the run's download, for a listen`),
    { volumeReport: volumeReportLines(title, rows) },
  );
}
