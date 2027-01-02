/**
 * Speaking clips: a week's talk and three pieces to repeat. Generation stores files only in the
 * private review bucket; it does not create approval rows or public URLs.
 */
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  SPEAKER_VOICES,
  TTS_MODEL,
  assembleTrack,
  buildUtterances,
  encodeMp3,
  meteredFetch,
  pcmToWav,
  resolvePace,
  scheduleTrack,
  silence,
  synthesiseTurn,
  wordsPerMinute,
  countWords,
} from './tts.mjs';
import { weekDetails } from '../../../lib/curriculum/content/week-details.mjs';
import { readCourse, weekSpeaker } from './course-text.mjs';
import { DEFAULT_REVIEW_BUCKET, TRIAL_WEEKS, assertWrittenWeek, trialFolder } from './delete-guard.mjs';
import { downloadFromReview, uploadToBucket } from './publish.mjs';
import { changedSentences, evenOut, logWarnings, tooQuietError, usesEvenVolume, volumeReportLines } from './even-volume.mjs';

export const SPEAKING_PAUSE_SECONDS = 0.5;
export const SPEAKING_WEEK_SPEAKERS = Object.freeze({ 1: 'Aisha', 2: 'Host', 3: 'Aisha', 4: 'Host' });

export function speakingClipKey(week, kind, index = null) {
  if (kind === 'model') return `${trialFolder(week)}speaking-week-${week}-model.mp3`;
  if (kind === 'shadowing' && Number.isInteger(index) && index >= 1 && index <= 3) {
    return `${trialFolder(week)}speaking-week-${week}-shadowing-${index}.mp3`;
  }
  throw new Error(`Refusing unknown speaking clip: week=${week}, kind=${kind}, index=${index}`);
}

/**
 * From Week 5: the three sentences that speaking-release saves beside their addresses.
 * Weeks 1–4 have theirs in the database already, so they get null.
 */
export function releasedSentences(week, course = weekDetails) {
  if (TRIAL_WEEKS.includes(week)) return null;
  const sentences = (course.weeks.find(({ number }) => number === week)?.speaking?.shadowingChunks ?? []).map((piece) => piece?.chunk);
  if (sentences.length !== 3 || !sentences.every((text) => typeof text === 'string' && text.trim())) {
    throw new Error(`Week ${week}: the course file needs exactly three sentences to repeat. Nothing was copied or changed`);
  }
  return sentences;
}

/** The clip texts and voices of the given weeks. */
export async function readSpeakingClipSpecs(curriculum, weeks = TRIAL_WEEKS) {
  const course = await readCourse(curriculum);
  return weeks.flatMap((weekNumber) => {
    const speaking = course?.weeks?.find((item) => item.number === weekNumber)?.speaking;
    if (!speaking) throw new Error(`Week ${weekNumber} has no speaking text yet`);
    if (!speaking.model || !Array.isArray(speaking.shadowingChunks) || speaking.shadowingChunks.length < 3) {
      throw new Error(`Week ${weekNumber} needs a model answer and three shadowing chunks`);
    }
    const speaker = SPEAKING_WEEK_SPEAKERS[weekNumber] ?? weekSpeaker(weekNumber);
    const modelText = speaking.model.replace(/^>\s*/, '').replace(/\s+/g, ' ').trim();
    return [
      { week: weekNumber, kind: 'model', index: null, speaker, title: `Week ${weekNumber} speaking model`, text: modelText },
      ...speaking.shadowingChunks.map((item, index) => ({
        week: weekNumber,
        kind: 'shadowing',
        index: index + 1,
        speaker,
        title: `Week ${weekNumber} shadowing chunk ${index + 1}`,
        text: item.chunk,
      })),
    ].map((clip) => ({ ...clip, key: speakingClipKey(weekNumber, clip.kind, clip.index) }));
  });
}

export async function generateSpeakingVoiceCheck(options) {
  const { outputDir, pace = 'b1', log = () => {} } = options;
  if (!options.apiKey) throw new Error('ELEVENLABS_API_KEY is not set');
  const specs = (await readSpeakingClipSpecs(options.curriculum)).filter((clip) => clip.week === 1).slice(0, 3);
  if (specs.length !== 3) throw new Error('Week 1 speaking voice check needs its model and two shadowing chunks');
  await mkdir(outputDir, { recursive: true });
  const clips = [];
  for (const spec of specs) {
    log(`  ${spec.title} — ${spec.speaker}`);
    clips.push(await synthesizeClip(spec, { ...options, outputDir, pace, log }));
  }
  return clips;
}

async function synthesizeClip(spec, options) {
  const { apiKey, outputDir, pace = 'b1', fetchImpl, encoder = encodeMp3, log = () => {} } = options;
  const resolvedPace = resolvePace(pace);
  if (!SPEAKER_VOICES[spec.speaker]) throw new Error(`No voice configured for speaker "${spec.speaker}"`);
  const turn = await synthesiseTurn({
    speaker: spec.speaker,
    text: spec.text,
    apiKey,
    rate: resolvedPace.speed,
    fetchImpl,
    log,
  });
  return saveClip(spec, turn.pcm, { outputDir, encoder, resolvedPace });
}

/** Adds the silence around the speech, writes the MP3 and describes the clip. */
async function saveClip(spec, speech, { outputDir, encoder, resolvedPace }) {
  const pcm = Buffer.concat([
    silence(SPEAKING_PAUSE_SECONDS),
    speech,
    silence(SPEAKING_PAUSE_SECONDS),
  ]);
  const mp3Path = path.join(outputDir, path.basename(spec.key));
  await encoder(pcmToWav(pcm), mp3Path);
  const words = countWords(spec.text);
  const speechSeconds = speech.length / (2 * 24_000);
  const durationSeconds = pcm.length / (2 * 24_000);
  return {
    ...spec,
    voice: SPEAKER_VOICES[spec.speaker].name,
    voiceId: SPEAKER_VOICES[spec.speaker].voice,
    model: TTS_MODEL,
    pace: resolvedPace.speed,
    words,
    speechSeconds: Number(speechSeconds.toFixed(2)),
    durationSeconds: Number(durationSeconds.toFixed(2)),
    wordsPerMinute: wordsPerMinute(words, durationSeconds),
    speakingWordsPerMinute: wordsPerMinute(words, speechSeconds),
    leadingAndTrailingSilenceSeconds: SPEAKING_PAUSE_SECONDS,
    mp3Path,
  };
}

/**
 * The clips of one week from Week 5, one request for each sentence, so that a
 * quiet sentence can be recorded again on its own. A piece to repeat is only one
 * sentence, so the talk and the pieces are compared together: they have the same
 * voice. Uploads nothing: the caller does that when every week has passed.
 */
async function recordEvenWeek(week, specs, options) {
  const { apiKey, outputDir, pace = 'b1', fetchImpl, encoder = encodeMp3, log = () => {} } = options;
  const resolvedPace = resolvePace(pace);
  const record = ({ speaker, text }) => synthesiseTurn({ speaker, text, apiKey, rate: resolvedPace.speed, fetchImpl, log });
  const recorded = [];
  for (const spec of specs) {
    log(`  ${spec.title} — ${spec.speaker}`);
    for (const utterance of buildUtterances([{ speaker: spec.speaker, text: spec.text, index: 1 }])) {
      recorded.push({ ...(await record(utterance)), ...utterance, spec });
    }
  }
  const volume = await evenOut(recorded, { record, log });
  const clips = [];
  const changed = [];
  for (const spec of specs) {
    const turns = volume.turns.filter((turn) => turn.spec === spec);
    clips.push(await saveClip(spec, assembleTrack(turns, resolvedPace), { outputDir, encoder, resolvedPace }));
    const clip = spec.kind === 'model' ? 'Talk' : `Piece ${spec.index}`;
    changed.push(...changedSentences(turns, scheduleTrack(turns, { pace: resolvedPace }).cues, { clip, offset: SPEAKING_PAUSE_SECONDS }));
  }
  const title = `Week ${week} speaking`;
  if (volume.stopped) throw tooQuietError(title, changed, { ...volume, notUploaded: options.notUploaded });
  logWarnings(changed, log);
  return { clips, volumeReport: volumeReportLines(title, changed) };
}

/** The Week 4 talk once, and once more if the service fails. Nothing passes this. */
export const WEEK_4_TALK_CHARACTER_LIMIT = 1_400;

/** Only the Week 4 model talk, with its year written the way it is said. */
export async function readWeek4Talk(curriculum) {
  const talk = (await readSpeakingClipSpecs(curriculum)).find((clip) => clip.week === 4 && clip.kind === 'model');
  return { ...talk, text: talk.text.replace(/\b1890\b/g, 'eighteen ninety') };
}

/** Records the Week 4 talk to private review; the other 15 clips stay as they are. */
export async function generateWeek4Talk(options) {
  return recordWithinLimit([await readWeek4Talk(options.curriculum)], { limit: WEEK_4_TALK_CHARACTER_LIMIT, ...options });
}

/** For each week, retries included. A week has about 700 to 900 characters. */
export const SPEAKING_CHARACTER_LIMIT = 2_000;

/** What `speaking-generate` will record, or an error when it is over the limit. */
export async function planSpeakingWeeks({ weeks, curriculum, limit = SPEAKING_CHARACTER_LIMIT * weeks.length }) {
  const specs = await readSpeakingClipSpecs(curriculum, weeks);
  return { specs, limit, characters: assertSpeakingLimit(specs, limit) };
}

/** Records the talk and the pieces to repeat of the given weeks, to private review. */
export async function generateSpeakingWeeks(options) {
  const { specs, limit } = await planSpeakingWeeks(options);
  return recordWithinLimit(specs, { ...options, limit });
}

function assertSpeakingLimit(specs, limit) {
  const total = specs.reduce((sum, { text }) => sum + text.length, 0);
  if (total > limit) throw new Error(`Stopped before recording: ${total} characters is over the ${limit} limit`);
  return total;
}

async function recordWithinLimit(specs, options) {
  const { fetchImpl = globalThis.fetch, limit } = options;
  assertSpeakingLimit(specs, limit);
  const meter = meteredFetch(fetchImpl, limit);
  const volumeReport = [];
  const clips = await generateSpeakingTrials({ ...options, fetchImpl: meter.fetch, specs, volumeReport });
  return { clips, charactersUsed: meter.sent, volumeReport };
}

/**
 * Generate the 16 clips of Weeks 1–4, or the given ones; the private bucket is the only Storage destination.
 * From Week 5 every week is recorded and checked before the first of those clips is uploaded.
 * `volumeReport` (a list) gets the lines for the run's report.
 */
export async function generateSpeakingTrials(options) {
  const { apiKey, outputDir, client, curriculum, pace = 'b1', log = () => {} } = options;
  if (!apiKey) throw new Error('ELEVENLABS_API_KEY is not set');
  if (!client) throw new Error('Generating speaking trials requires a Supabase client for private review upload');
  const specs = options.specs ?? await readSpeakingClipSpecs(curriculum);
  await mkdir(outputDir, { recursive: true });
  const results = [];
  const upload = async (result) => {
    const body = await readFile(result.mp3Path);
    await uploadToBucket(client, {
      bucket: DEFAULT_REVIEW_BUCKET,
      key: result.key,
      contentType: 'audio/mpeg',
      body,
    });
    results.push(result);
  };
  for (const spec of specs.filter(({ week }) => !usesEvenVolume(week))) {
    log(`  ${spec.title} — ${spec.speaker}`);
    await upload(await synthesizeClip(spec, { ...options, pace }));
  }
  const checked = [];
  const evenWeeks = [...new Set(specs.map((spec) => spec.week).filter(usesEvenVolume))];
  const notUploaded = `No clip of Week ${evenWeeks.join(', ')} was uploaded`;
  for (const week of evenWeeks) {
    const made = await recordEvenWeek(week, specs.filter((spec) => spec.week === week), { ...options, pace, notUploaded });
    checked.push(...made.clips);
    options.volumeReport?.push(...made.volumeReport);
  }
  for (const clip of checked) await upload(clip);
  return results;
}

/** Copy one reviewed week's four clips from private review to the public bucket. */
export async function publishSpeakingWeek(client, week, log = () => {}) {
  assertWrittenWeek(week, 'speaking');
  const clips = [
    speakingClipKey(week, 'model'),
    ...[1, 2, 3].map((index) => speakingClipKey(week, 'shadowing', index)),
  ];
  for (const key of clips) {
    const audio = await downloadFromReview(client, key, DEFAULT_REVIEW_BUCKET);
    await uploadToBucket(client, {
      bucket: 'course-audio',
      key,
      contentType: 'audio/mpeg',
      body: audio,
    });
    log(`  copied ${key} to course-audio`);
  }
  return clips;
}
