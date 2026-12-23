/**
 * Recorded clips for the "Say it" panel, Weeks 1–4 (task 49c-audio).
 *
 * Generation writes MP3s and a manifest to a local folder only: the workflow
 * hands them over as an artifact, and nothing reaches Storage or the database.
 *
 * File names say only the week and the position (`say-it-w3-s1` = line 1,
 * `say-it-w3-c1` = quick check 1), so a name can never give away an answer.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  SPEAKER_VOICES,
  TTS_MODEL,
  encodeMp3,
  pcmDurationSeconds,
  pcmToWav,
  resolvePace,
  silence,
  synthesiseTurn,
} from './tts.mjs';
import { TRIAL_PREFIX } from './delete-guard.mjs';
import { SPEAKING_PAUSE_SECONDS, SPEAKING_WEEK_SPEAKERS } from './speaking-trial.mjs';

export const SAY_IT_CURRICULUM = 'supabase-b1-b2/content/curriculum/weeks-01-04-details.json';
export const SAY_IT_WEEK_SPEAKERS = SPEAKING_WEEK_SPEAKERS;
export const SAY_IT_CHARACTER_LIMIT = 1_000;
export const SAY_IT_MANIFEST = 'say-it-review.json';

/** Written forms whose spoken form must not be left to the synthesiser. */
const SPOKEN_FORMS = [[/\b1890\b/g, 'eighteen ninety']];

/**
 * The parts a written line is spoken as. " · " and " / " are layout: each one
 * becomes a silence between two requests and is never sent to be read aloud.
 * A part with no end mark gets a full stop, so a single word sounds finished.
 */
export function spokenParts(written) {
  const parts = String(written ?? '')
    .split(/\s*[·/]\s*/)
    .map((part) => SPOKEN_FORMS.reduce((text, [from, to]) => text.replace(from, to), part.trim()))
    .filter(Boolean)
    .map((part) => (/[.?!]$/.test(part) ? part : `${part}.`));
  if (!parts.length) throw new Error('A Say it clip has no text');
  for (const part of parts) {
    if (!/^[A-Za-z][A-Za-z'’ ,.?!-]*$/.test(part)) {
      throw new Error(`Refusing to voice "${part}": it has a digit or symbol that would be read aloud`);
    }
  }
  return parts;
}

/**
 * Every clip the panel needs, plus where each quick check gets its sound. A
 * check whose text is one of the week's lines reuses that line's clip.
 *
 * @returns {{clips: object[], checkClips: Record<string, string>}}
 */
export function sayItPlan(document) {
  const clips = [];
  const checkClips = {};
  for (const number of [1, 2, 3, 4]) {
    const grammar = document?.weeks?.find((week) => week.number === number)?.grammar;
    if (!grammar?.sayIt?.length) throw new Error(`Week ${number} has no Say it lines`);
    const clip = (name, text, listenFor) => {
      const parts = spokenParts(text);
      return {
        name,
        week: number,
        speaker: SAY_IT_WEEK_SPEAKERS[number],
        text,
        parts,
        characters: parts.reduce((sum, part) => sum + part.length, 0),
        listenFor,
        key: `${TRIAL_PREFIX}${name}.mp3`,
      };
    };
    const lines = grammar.sayIt.map((entry, index) => clip(`say-it-w${number}-s${index + 1}`, entry.written, entry.tip.replaceAll('**', '')));
    clips.push(...lines);
    (grammar.sayItChecks ?? []).forEach((check, index) => {
      if (!check.audioText) return;
      const line = lines.find((item) => item.text === check.audioText);
      if (line) {
        checkClips[check.id] = line.name;
        return;
      }
      const others = check.options.filter((option) => option !== check.answer).join(', ');
      const own = clip(`say-it-w${number}-c${index + 1}`, check.audioText, `Quick check: must clearly be "${check.answer}", not "${others}".`);
      checkClips[check.id] = own.name;
      clips.push(own);
    });
  }
  return { clips, checkClips };
}

export async function readSayItPlan(curriculum = SAY_IT_CURRICULUM) {
  return sayItPlan(JSON.parse(await readFile(curriculum, 'utf8')));
}

/** The named clips, or all of them. An unknown name is an error, not a skip. */
export function selectSayItClips(clips, names = null) {
  if (!names) return clips;
  const wanted = [...new Set(names.map((name) => name.replace(/\.mp3$/, '')))];
  const unknown = wanted.filter((name) => !clips.some((clip) => clip.name === name));
  if (unknown.length) throw new Error(`Unknown Say it clip: ${unknown.join(', ')}`);
  return clips.filter((clip) => wanted.includes(clip.name));
}

export function totalCharacters(clips) {
  return clips.reduce((sum, clip) => sum + clip.characters, 0);
}

export function assertWithinCharacterLimit(clips, limit = SAY_IT_CHARACTER_LIMIT) {
  const total = totalCharacters(clips);
  if (total > limit) throw new Error(`Stopped before recording: ${total} characters is over the ${limit} limit`);
  return total;
}

/**
 * Counts every character sent, retries included, and refuses the request that
 * would pass the limit. `noRetry` stops synthesiseTurn trying it again.
 */
function meteredFetch(fetchImpl, limit) {
  const meter = { sent: 0 };
  meter.fetch = async (url, init) => {
    const { length } = JSON.parse(init.body).text;
    if (meter.sent + length > limit) {
      throw Object.assign(new Error(`Stopped: the next request would pass the ${limit}-character limit`), { noRetry: true });
    }
    meter.sent += length;
    return fetchImpl(url, init);
  };
  return meter;
}

/** Records the clips to `outputDir` with a manifest. Takes no Supabase client. */
export async function generateSayItClips(options) {
  const { apiKey, outputDir, only = null, curriculum, pace = 'b1', encoder = encodeMp3, fetchImpl = globalThis.fetch, limit = SAY_IT_CHARACTER_LIMIT, log = () => {} } = options;
  if (!apiKey) throw new Error('ELEVENLABS_API_KEY is not set');
  const plan = selectSayItClips((await readSayItPlan(curriculum)).clips, only);
  assertWithinCharacterLimit(plan, limit);
  const resolvedPace = resolvePace(pace);
  const meter = meteredFetch(fetchImpl, limit);
  await mkdir(outputDir, { recursive: true });
  const clips = [];
  for (const spec of plan) {
    log(`  ${spec.name} — ${spec.speaker}: ${spec.parts.join(' | ')}`);
    const before = meter.sent;
    const audio = [silence(SPEAKING_PAUSE_SECONDS)];
    for (const [index, text] of spec.parts.entries()) {
      if (index) audio.push(silence(resolvedPace.paragraphPauseSeconds));
      const turn = await synthesiseTurn({ speaker: spec.speaker, text, apiKey, rate: resolvedPace.speed, fetchImpl: meter.fetch, log });
      audio.push(turn.pcm);
    }
    audio.push(silence(SPEAKING_PAUSE_SECONDS));
    const pcm = Buffer.concat(audio);
    const mp3Path = path.join(outputDir, `${spec.name}.mp3`);
    await encoder(pcmToWav(pcm), mp3Path);
    clips.push({
      ...spec,
      voice: SPEAKER_VOICES[spec.speaker].name,
      model: TTS_MODEL,
      durationSeconds: Number(pcmDurationSeconds(pcm).toFixed(2)),
      charactersUsed: meter.sent - before,
      sha256: createHash('sha256').update(await readFile(mp3Path)).digest('hex'),
    });
  }
  const manifest = { charactersUsed: meter.sent, clips };
  await writeFile(path.join(outputDir, SAY_IT_MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  return manifest;
}
