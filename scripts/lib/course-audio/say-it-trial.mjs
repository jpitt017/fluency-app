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
import { AUDIO_BUCKET, TRIAL_PREFIX } from './delete-guard.mjs';
import { checkApprovalTarget, isApprovalBypassRequested } from './environment.mjs';
import { clientProjectUrl, uploadToBucket } from './publish.mjs';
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

/** Records the Say it clips to `outputDir`. Takes no Supabase client. */
export async function generateSayItClips(options) {
  if (!options.apiKey) throw new Error('ELEVENLABS_API_KEY is not set');
  const plan = selectSayItClips((await readSayItPlan(options.curriculum)).clips, options.only);
  return recordClips({ limit: SAY_IT_CHARACTER_LIMIT, ...options, plan, manifestFile: SAY_IT_MANIFEST });
}

/**
 * Records planned clips to `outputDir` with a manifest: every part is its own
 * request, with 0.8 s of silence between parts. Files only, no Supabase client.
 *
 * `kept` holds clips that are already in the folder. The manifest is written even
 * when a run stops early, so clips that were paid for can be used again.
 */
export async function recordClips(options) {
  const { apiKey, plan, kept = [], manifestFile, limit, outputDir, pace = 'b1', encoder = encodeMp3, fetchImpl = globalThis.fetch, log = () => {} } = options;
  if (!apiKey) throw new Error('ELEVENLABS_API_KEY is not set');
  assertWithinCharacterLimit(plan, limit);
  const resolvedPace = resolvePace(pace);
  const meter = meteredFetch(fetchImpl, limit);
  await mkdir(outputDir, { recursive: true });
  const manifest = { charactersUsed: 0, clips: [...kept] };
  try {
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
      manifest.clips.push({
        ...spec,
        voice: SPEAKER_VOICES[spec.speaker].name,
        model: TTS_MODEL,
        durationSeconds: Number(pcmDurationSeconds(pcm).toFixed(2)),
        charactersUsed: meter.sent - before,
        sha256: createHash('sha256').update(await readFile(mp3Path)).digest('hex'),
      });
    }
  } finally {
    manifest.charactersUsed = meter.sent;
    await writeFile(path.join(outputDir, manifestFile), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  }
  return manifest;
}

/**
 * Uploads the approved clips, and only those, from a review artifact to the
 * public bucket. Nothing is written to the database: a clip is heard only once
 * its URL is in the curriculum file, which is a separate reviewed change.
 *
 * Every clip is checked before the first upload: it must be named, be the exact
 * file that was reviewed, and still match the text on the page.
 *
 * @returns {Promise<{name: string, url: string}[]>}
 */
export async function releaseSayItClips(options) {
  const { client, artifactDir, approved, curriculum, log = () => {} } = options;
  const verdict = checkApprovalTarget({
    url: clientProjectUrl(client, options.url),
    productionRef: options.productionRef,
    bypass: options.allowProductionRelease ?? isApprovalBypassRequested(),
  });
  if (!verdict.ok) throw new Error(verdict.reason);
  if (!approved?.length) throw new Error('Name the approved Say it clips: nothing is released by default');

  const wanted = selectSayItClips((await readSayItPlan(curriculum)).clips, approved);
  const manifest = JSON.parse(await readFile(path.join(artifactDir, SAY_IT_MANIFEST), 'utf8'));
  const ready = [];
  for (const spec of wanted) {
    const reviewed = manifest.clips.find((clip) => clip.name === spec.name);
    if (!reviewed) throw new Error(`${spec.name} is not in this review run`);
    if (reviewed.speaker !== spec.speaker || JSON.stringify(reviewed.parts) !== JSON.stringify(spec.parts)) {
      throw new Error(`${spec.name} was recorded from different text or by a different voice; record it again`);
    }
    const body = await readFile(path.join(artifactDir, `${spec.name}.mp3`));
    if (createHash('sha256').update(body).digest('hex') !== reviewed.sha256) {
      throw new Error(`${spec.name} is not the file that was reviewed`);
    }
    ready.push({ spec, body });
  }

  const released = [];
  for (const { spec, body } of ready) {
    const url = await uploadToBucket(client, { bucket: AUDIO_BUCKET, key: spec.key, contentType: 'audio/mpeg', body });
    log(`  ${spec.name}: ${url}`);
    released.push({ name: spec.name, url });
  }
  return released;
}
