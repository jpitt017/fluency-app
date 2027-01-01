#!/usr/bin/env node
/**
 * Audio pipeline for Fluency Studio.
 *
 * Speaking audio (ElevenLabs):
 *   --speaking-voice-check Week 1 model + two shadowing chunks, Aisha at B1;
 *                           padded and measured, with no Storage/approval writes
 *   --speaking-generate --weeks 5  the talk and pieces to repeat of the given
 *                           weeks, private review upload only; --dry-run shows
 *                           the texts and characters
 *   --speaking-week-4-talk  only the Week 4 model talk, private review upload;
 *                           --dry-run shows its text and characters
 *   --speaking-release 5    copy one written week to the public bucket behind the
 *                           existing production two-key approval guard. The week
 *                           needs its row in syllabus_week_details first. From Week 5
 *                           it also saves the three sentences from the course file
 *   --speaking-revoke 5     clear that week's addresses (from Week 5 the sentences
 *                           too) and delete its public clips
 *
 * Say it clips (ElevenLabs):
 *   --say-it-generate --weeks 5  the Say it lines and quick-check clips, to
 *                           ./say-it-review/ only: no Storage or database write.
 *                           --only say-it-w3-s1 re-records named clips;
 *                           --dry-run prints the plan and calls nothing
 *   --say-it-level DIR      even out the volume of a downloaded review artifact
 *                           into ./say-it-levelled/ (--source-run N, --target
 *                           -18), and measure the site's public course audio for
 *                           comparison: no key, Storage or database write
 *   --say-it-release DIR    upload the clips named in --only from a downloaded
 *                           review artifact, behind the two-key approval guard
 *
 * Word card clips (ElevenLabs):
 *   --vocab-generate DIR --weeks 5  the word cards (word, pause, example
 *                           sentence), to ./vocab-review/ only: no Storage or
 *                           database write. Clips in DIR, the files of
 *                           --earlier-run N, are kept unless named in --only.
 *                           The first run of a week after Week 4 has no earlier run;
 *                           --dry-run prints the plan and calls nothing
 *   --vocab-level DIR --weeks 5  shorten the silence and even out the volume of those
 *                           clips into ./vocab-levelled/ (--source-run N,
 *                           --target -18): no key, Storage or database write
 *
 *   --speaking-week-4-release DIR  upload the approved Week 4 talk in DIR under
 *                           its new name; same override and --dry-run
 *   --vocab-release DIR --weeks 5  upload the approved word card clips in DIR to
 *                           the public bucket (production needs the release
 *                           override); --dry-run only checks the files. The weeks
 *                           are one whole entry of word-clips.json: 1,2,3,4 or 5
 *
 * Background sound:
 *   --background-check      measure all the public listening tracks,
 *                           talks, phrases and word cards, and write
 *                           ./background-check/: reads only, no key
 *   --clean-audio NAME      a cleaned copy of one public recording that failed,
 *                           such as week-4-listening.mp3, in ./cleaned-audio/
 *                           only: no key, Storage or database write
 *   --clean-release DIR --only NAME  upload the approved cleaned copy in DIR under
 *                           its own name (production needs the release override);
 *                           --dry-run only checks the file
 *
 * Listening (the current production path, ElevenLabs voices). --week and --weeks
 * take any written week from 1 to 32, and so do --review, --release and --revoke:
 *   --voice-check       the reviewed lines -> private review bucket: Tom's first
 *                       two Week 2 lines, Marta's three longest Week 3 turns and
 *                       Ellie's longest Week 1 answer, at the course pace and
 *                       settings
 *   --voice-sample N    three of Week N's own lines per speaker, at the given
 *                       pace and with that speaker's voice settings, so a
 *                       warmer or slower reading can be approved before the
 *                       whole track is re-recorded
 *   --delete-probes     delete the three storage-check probe objects by exact
 *                       name, through the Storage API (dry run unless --confirm)
 *   --week 1            synthesise one AI trial track: MP3 + WebVTT, one voice per
 *                       speaker, B1 pace, unreleased upload to `course-audio-review`
 *   --weeks 1,2,3,4     the same for several weeks
 *   --list              show the approval state of every track
 *   --review 1          print 1-hour signed listening links for a review pass
 *   --release 1         approve a reviewed track: copy it to `course-audio` and
 *                       set audio_url + released = true
 *   --revoke 1          un-approve it again (learners fall back to "Audio coming soon")
 *   --delete-trial      delete a week's files and clear the row (dry run unless --confirm)
 *   --dry-run           parse the scripts and report speakers, length and the exact
 *                       number of characters, generate nothing
 *
 * Voices come from ElevenLabs (`eleven_multilingual_v2`). The accent is the
 * custom voice, never an instruction, and `speed` sets the B1 pace.
 *
 * Legacy Modules 1-8 path (same provider):
 *   1. Vocabulary items -> ElevenLabs TTS (`--vocab-only`, British English)
 *      uploaded to Supabase Storage (`course-audio` bucket) or S3/CDN.
 *   2. Listening tracks -> Export clean actor recording scripts (`--export-scripts`)
 *      first so real speakers / voice actors record multi-accent tracks last, then
 *      upload actor-recorded MP3s + WebVTT captions (`--upload-dir <dir>`).
 *
 * Usage:
 *   node scripts/generate-course-audio.mjs --voice-check
 *   node scripts/generate-course-audio.mjs --weeks 1,2,3,4
 *   node scripts/generate-course-audio.mjs --review 1
 *   node scripts/generate-course-audio.mjs --release 1
 *   node scripts/generate-course-audio.mjs --week 1 --dry-run
 *   node scripts/generate-course-audio.mjs --export-scripts
 *   node scripts/generate-course-audio.mjs --module 2 --vocab-only
 *   node scripts/generate-course-audio.mjs --module 2 --upload-dir ./recordings
 */

import { access, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { createClient } from '@supabase/supabase-js';
import {
  AUDIO_BUCKET,
  DEFAULT_REVIEW_BUCKET,
  SPEAKER_VOICES,
  LISTENING_CHARACTER_LIMIT,
  TTS_MODEL,
  assertCanRecord,
  estimateDurationSeconds,
  generateClip,
  generateListeningTrial,
  generateVoiceCheck,
  planListeningWeek,
  publishReleasedTrial,
  readListeningWeeks,
  week3SampleLines,
} from './lib/course-audio/listening-trial.mjs';
import {
  encodeMp3Buffer,
  resolvePace,
  pcmToWav,
  synthesiseTurn,
} from './lib/course-audio/tts.mjs';
import {
  generateSpeakingWeeks,
  planSpeakingWeeks,
  releasedSentences,
  generateSpeakingVoiceCheck,
  publishSpeakingWeek,
  WEEK_4_TALK_CHARACTER_LIMIT,
  generateWeek4Talk,
  readWeek4Talk,
} from './lib/course-audio/speaking-trial.mjs';
import {
  SAY_IT_CHARACTER_LIMIT,
  assertWithinCharacterLimit,
  generateSayItClips,
  readSayItPlan,
  releaseSayItClips,
  selectSayItClips,
} from './lib/course-audio/say-it-trial.mjs';
import { VOCAB_CHARACTER_LIMIT, generateVocabClips, planVocabRun } from './lib/course-audio/vocab-trial.mjs';
import { finishVocabClips } from './lib/course-audio/vocab-level.mjs';
import { readApprovedTalk, releaseWeek4Talk } from './lib/course-audio/week-4-talk-release.mjs';
import { checkPublicAudio, reportLines, reportNotice } from './lib/course-audio/public-background.mjs';
import { readApprovedCleaned, releaseCleaned } from './lib/course-audio/clean-release.mjs';
import { cleanPublicRecording, cleanReportLines } from './lib/course-audio/clean-audio.mjs';
import { readApprovedVocabClips, releaseVocabClips } from './lib/course-audio/vocab-release.mjs';
import { SAY_IT_PEAK_DBTP, comparisonAdvice, levelSayItClips, measureCourseAudio, parseTargetLufs } from './lib/course-audio/say-it-level.mjs';

/**
 * The voice settings a summary reports, read from the config.
 *
 * A hand-written list here went stale the moment Tom's settings changed, and a
 * summary that misstates the settings is worse than no summary.
 */
function describedVoiceSettings() {
  const overridden = [];
  const defaults = [];
  for (const [speaker, config] of Object.entries(SPEAKER_VOICES)) {
    if (!config.settings) {
      defaults.push(speaker);
      continue;
    }
    const parts = [];
    if (config.settings.stability !== undefined) parts.push(`stability ${config.settings.stability}`);
    if (config.settings.style !== undefined) parts.push(`style ${config.settings.style}`);
    if (config.settings.speed !== undefined) parts.push(`speed ${config.settings.speed}`);
    overridden.push(`${speaker} (${config.name}) ${parts.join(', ')}`);
  }
  const tail = defaults.length ? `; ${defaults.join(' and ')} unchanged on the defaults.` : '.';
  return `Voices: ${overridden.join('; ')}${tail}`;
}
import {
  REVIEW_LINK_SECONDS,
  assertNoneReleased,
  deleteProbeObjects,
  deleteReleasedFiles,
  deleteReleasedSpeakingFiles,
  releaseTrial,
  revokeTrial,
  signReviewUrl,
} from './lib/course-audio/publish.mjs';
import { checkApprovalTarget, isApprovalBypassRequested } from './lib/course-audio/environment.mjs';
import { assertRecordingWeeks, weeksLabel } from './lib/course-audio/course-text.mjs';
import { PROBE_OBJECTS, TRIAL_WEEKS, assertCleanedSwitchOff, assertCourseWeek, assertWrittenWeek, isConfirmed, reviewObjectKeys, speakingObjectKeys } from './lib/course-audio/delete-guard.mjs';
import { runTrialDeletion } from './lib/course-audio/delete-plan.mjs';

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const runAll = args.includes('--all');
const vocabOnly = args.includes('--vocab-only');
const exportScripts = args.includes('--export-scripts');
const moduleIdx = args.indexOf('--module');
const targetModule = moduleIdx !== -1 ? Number(args[moduleIdx + 1]) : 1;
const uploadIdx = args.indexOf('--upload-dir');
const uploadDir = uploadIdx !== -1 ? args[uploadIdx + 1] : null;

/**
 * Week numbers, strictly. Each entry must be a plain run of digits: anything else
 * (letters, signs, decimals, exponents, `..`) is refused rather than coerced, so a
 * crafted value cannot reach a storage path.
 */
/** One or more clip names, e.g. `--only tom-two-lines` or `--only a,b`. */
function nameListArg(flag) {
  const index = args.indexOf(flag);
  if (index === -1) return null;
  const value = args[index + 1];
  if (!value || value.startsWith('--')) throw new Error(`${flag} needs at least one clip name`);
  const names = value
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  if (!names.length) throw new Error(`${flag} needs at least one clip name`);
  return names;
}

function listArg(flag) {
  const index = args.indexOf(flag);
  if (index === -1) return null;
  const value = args[index + 1];
  if (!value || value.startsWith('--')) throw new Error(`${flag} needs a week number. In the workflow, fill in "weeks", such as 5`);
  return value.split(',').map((part) => {
    const trimmed = part.trim();
    if (!/^[0-9]{1,2}$/.test(trimmed)) {
      throw new Error(`${flag}: "${part}" is not a week number`);
    }
    return Number(trimmed);
  });
}

/**
 * Deletion is dry by default: without this it only reports what it would remove.
 * `--confirm` on its own, or `--confirm=true` / `--confirm true`, arms it.
 */
function confirmRequested() {
  const index = args.findIndex((arg) => arg === '--confirm' || arg.startsWith('--confirm='));
  if (index === -1) return false;
  const arg = args[index];
  if (arg.includes('=')) return isConfirmed(arg.slice(arg.indexOf('=') + 1));
  const next = args[index + 1];
  if (next === undefined || next.startsWith('--')) return true;
  return isConfirmed(next);
}

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const elevenLabsKey = process.env.ELEVENLABS_API_KEY;
const s3Bucket = process.env.AUDIO_S3_BUCKET;
const publicBaseUrl = process.env.AUDIO_PUBLIC_BASE_URL;

function slugify(input) {
  return String(input)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

/**
 * The legacy Modules 1-8 material asks for a spread of accents. The Seven
 * lesson voices are British and Irish, so this picks the closest regional voice
 * and otherwise falls back to the Host; the accent is carried by the voice
 * itself, and no prompt tries to talk the model into one. Anything outside the
 * UK/Ireland set can only arrive through human actor recordings.
 */
function selectVoiceForAccent(accentLabel = '') {
  const label = String(accentLabel);
  if (/welsh|cardiff/i.test(label)) return 'Dan';
  if (/scottish|edinburgh|glasgow/i.test(label)) return 'Ellie';
  if (/yorkshire|leeds/i.test(label)) return 'Joanne';
  if (/midlands|birmingham/i.test(label)) return 'Marta';
  if (/northern|manchester|liverpool|geordie|newcastle/i.test(label)) return 'Tom';
  if (/london|mle|multicultural/i.test(label)) return 'Aisha';
  return 'Host';
}

/**
 * Legacy Modules 1-8 vocabulary audio: one line of text -> MP3 bytes.
 *
 * Uses the same ElevenLabs voice set and the same PCM -> WAV -> loudnorm MP3
 * path as the Weeks 1-4 tracks, so there is one synthesiser in the repository.
 */
async function synthesizeMp3(text, accentLabel = 'British') {
  if (!elevenLabsKey) throw new Error('ELEVENLABS_API_KEY is required to synthesise audio.');
  const speaker = selectVoiceForAccent(accentLabel);
  const turn = await synthesiseTurn({ speaker, text, apiKey: elevenLabsKey });
  return encodeMp3Buffer(pcmToWav(turn.pcm));
}

function buildVtt(body, durationSeconds) {
  const cues = body
    .split(/(?=\b[A-Z][A-Z0-9 ]{1,18}:)|(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const totalWords = cues.reduce((sum, c) => sum + c.split(/\s+/).filter(Boolean).length, 0) || 1;
  const totalDur = durationSeconds || Math.max(12, Math.round(totalWords / 2.3));
  const fmt = (s) => {
    const m = Math.floor(s / 60);
    const sec = Math.floor(s % 60);
    const ms = Math.round((s - Math.floor(s)) * 1000);
    return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
  };
  let cursor = 0;
  const out = ['WEBVTT', ''];
  cues.forEach((c, idx) => {
    const words = c.split(/\s+/).filter(Boolean).length || 1;
    const span = (words / totalWords) * totalDur;
    const end = idx === cues.length - 1 ? totalDur : cursor + span;
    out.push(`${idx + 1}`, `${fmt(cursor)} --> ${fmt(end)}`, c, '');
    cursor = end;
  });
  return Buffer.from(out.join('\n'), 'utf8');
}

async function uploadBuffer(key, buffer, contentType, supabase) {
  if (s3Bucket) {
    const s3 = new S3Client({ region: process.env.AWS_REGION || 'eu-west-1' });
    await s3.send(
      new PutObjectCommand({
        Bucket: s3Bucket,
        Key: key,
        Body: buffer,
        ContentType: contentType,
        CacheControl: 'public, max-age=31536000, immutable',
      }),
    );
    return publicBaseUrl ? `${publicBaseUrl.replace(/\/$/, '')}/${key}` : `https://${s3Bucket}.s3.amazonaws.com/${key}`;
  }

  if (supabase) {
    const { error } = await supabase.storage.from('course-audio').upload(key, buffer, {
      contentType,
      upsert: true,
    });
    if (error) throw error;
    const { data } = supabase.storage.from('course-audio').getPublicUrl(key);
    return data.publicUrl;
  }

  const localPath = path.join(process.cwd(), 'public', 'audio', key);
  await mkdir(path.dirname(localPath), { recursive: true });
  await writeFile(localPath, buffer);
  return `/audio/${key}`;
}

async function exportRecordingCueSheets() {
  const contentDir = path.join(process.cwd(), 'supabase-b1-b2/content/curriculum');
  const files = (await readdir(contentDir))
    .filter((f) => /^modules-\d{2}-\d{2}\.json$/.test(f))
    .sort();

  const lines = [
    '# Voice Actor Recording Scripts (Modules 1–8)',
    '',
    'Record multi-accent listening tracks using human speakers after script review.',
    'Save each finished file to `<recordings-dir>/<audioRef>` and upload with:',
    '`node scripts/generate-course-audio.mjs --module <N> --upload-dir <recordings-dir>`',
    '',
  ];

  for (const file of files) {
    const doc = JSON.parse(await readFile(path.join(contentDir, file), 'utf8'));
    for (const mod of doc.modules) {
      for (const inp of mod.inputs.filter((i) => i.kind === 'listening')) {
        lines.push(`## Module ${mod.number}: ${inp.title}`);
        lines.push(`- **Target file:** \`${inp.audioRef}\``);
        lines.push(`- **Status:** \`${inp.audioStatus || 'actor_pending'}\``);
        lines.push(`- **Duration target:** ~${inp.seconds || 90}s`);
        lines.push(
          `- **Speakers:** ${(inp.speaker_accents || []).map((s) => `${s.speaker} (${s.label} · ${s.accent})`).join(', ')}`,
        );
        lines.push('');
        lines.push('```text');
        lines.push(inp.body);
        lines.push('```');
        lines.push('');
      }
    }
  }

  process.stdout.write(lines.join('\n'));
}

async function fileExists(p) {
  try {
    await access(p);
    return true;
  } catch {
    return false;
  }
}

async function processModule(supabase, moduleNum) {
  const { data: mod } = await supabase
    .from('modules')
    .select('id, module_number, title')
    .eq('module_number', moduleNum)
    .single();

  if (!mod) throw new Error(`Module ${moduleNum} not found`);

  const { data: inputs } = await supabase
    .from('content_inputs')
    .select('id, kind, title, accent, speaker_accents, body, duration_seconds, audio_url')
    .eq('module_id', mod.id);

  const { data: decks } = await supabase.from('vocab_decks').select('id').eq('module_id', mod.id);
  const deckIds = (decks ?? []).map((d) => d.id);
  const { data: vocabItems } = deckIds.length
    ? await supabase.from('vocab_items').select('id, term, example, audio_url').in('deck_id', deckIds)
    : { data: [] };

  console.log(`Module ${moduleNum} (${mod.title}): ${inputs?.length ?? 0} inputs, ${vocabItems?.length ?? 0} vocab items.`);
  if (dryRun) return;

  if (!vocabOnly) {
    for (const inp of inputs ?? []) {
      const baseKey = `module-${moduleNum}/${slugify(inp.title)}`;

      // Prefer human-recorded actor tracks from --upload-dir when provided
      if (uploadDir) {
        const candidatePath = path.join(uploadDir, `${baseKey}.mp3`);
        if (await fileExists(candidatePath)) {
          const audioBuffer = await readFile(candidatePath);
          const url = await uploadBuffer(`${baseKey}.mp3`, audioBuffer, 'audio/mpeg', supabase);
          await uploadBuffer(`${baseKey}.vtt`, buildVtt(inp.body, inp.duration_seconds), 'text/vtt; charset=utf-8', supabase);
          await supabase.from('content_inputs').update({ audio_url: url }).eq('id', inp.id);
          console.log(`Uploaded human-recorded input + VTT: ${baseKey}.mp3 -> ${url}`);
          continue;
        }
      }

      if (!elevenLabsKey) continue;
      if (inp.audio_url && /^https?:\/\//i.test(inp.audio_url)) continue;

      const accents = Array.isArray(inp.speaker_accents) ? inp.speaker_accents : [];
      let audioBuffer;
      if (accents.length > 1) {
        const segments = inp.body.split(/(?=\b[A-Z][A-Z0-9 ]{1,18}:)/g).map((s) => s.trim()).filter(Boolean);
        const partBuffers = [];
        for (let i = 0; i < segments.length; i++) {
          const cleanLine = segments[i].replace(/^[A-Z][A-Z0-9 ]{1,18}:\s*/, '');
          const accentLabel = accents[i % accents.length]?.label || inp.accent || 'British';
          partBuffers.push(await synthesizeMp3(cleanLine, accentLabel));
        }
        audioBuffer = Buffer.concat(partBuffers);
      } else {
        audioBuffer = await synthesizeMp3(inp.body, inp.accent ?? 'British');
      }

      const url = await uploadBuffer(`${baseKey}.mp3`, audioBuffer, 'audio/mpeg', supabase);
      await uploadBuffer(`${baseKey}.vtt`, buildVtt(inp.body, inp.duration_seconds), 'text/vtt; charset=utf-8', supabase);
      await supabase.from('content_inputs').update({ audio_url: url }).eq('id', inp.id);
      console.log(`Uploaded TTS input + VTT: ${baseKey}.mp3 -> ${url}`);
    }
  }

  if (elevenLabsKey) {
    for (const item of vocabItems ?? []) {
      if (item.audio_url && /^https?:\/\//i.test(item.audio_url)) continue;
      const mp3 = await synthesizeMp3(`${item.term}. ${item.example}`, 'British');
      const key = `module-${moduleNum}/${slugify(item.term)}.mp3`;
      const url = await uploadBuffer(key, mp3, 'audio/mpeg', supabase);
      await supabase.from('vocab_items').update({ audio_url: url }).eq('id', item.id);
      console.log(`Uploaded vocab: ${key} -> ${url}`);
    }
  }
}

/** Supabase service-role client, or a clear failure when the env is incomplete. */
function requireSupabase() {
  if (!supabaseUrl || !serviceKey) {
    throw new Error('Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to upload and approve audio.');
  }
  return createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

/**
 * The weeks a recording mode may record. There is no default and no "all": a
 * forgotten week must never record Weeks 1–4 again.
 */
function recordingWeeks() {
  const flag = args.includes('--week') ? '--week' : '--weeks';
  return assertRecordingWeeks(args[args.indexOf(flag) + 1]?.trim() ? listArg(flag) : null);
}

/** What a dry run found, on the run's page as well as in the log. */
async function showDryRun(title, lines, total) {
  for (const line of lines) console.log(line);
  console.log(`Dry run: ${total} No audio generated.`);
  if (process.env.GITHUB_STEP_SUMMARY) {
    await appendSummary(`# ${title} — dry run`, '', `${total} No audio generated.`, '', ...lines.map((line) => `- ${line}`), '');
  }
}

function describePlan(plan) {
  const lines = [`Week ${plan.week}: ${plan.title} — ${plan.characters} characters (limit ${LISTENING_CHARACTER_LIMIT}), ${plan.lines.length} lines / ${plan.utterances.length} sentences`];
  if (!plan.missing.length) {
    const { seconds, words } = estimateDurationSeconds(plan.lines);
    lines.push(`Week ${plan.week}: ~${Math.round(seconds)}s (~${Math.round(words / (seconds / 60))} wpm) at the B1 pace`);
  }
  for (const name of plan.speakers) {
    const voice = SPEAKER_VOICES[name];
    const characters = plan.utterances.filter((item) => item.speaker === name).reduce((sum, { text }) => sum + text.length, 0);
    lines.push(`Week ${plan.week}, ${name}: ${characters} characters, ${voice ? `${voice.name}, ${voice.voice} (${voice.accent})` : 'NO VOICE CHOSEN YET, so this week cannot be recorded'}`);
  }
  return lines;
}

async function generateWeeks(weeks) {
  const specs = await readListeningWeeks();
  const wanted = weeks.map((week) => {
    const spec = specs.find((item) => item.week === week);
    if (!spec) throw new Error(`Week ${week} has no listening script yet. Written: ${specs.map((item) => item.week).join(', ')}`);
    return spec;
  });
  const plans = wanted.map(planListeningWeek);

  if (dryRun) {
    const total = plans.reduce((sum, plan) => sum + plan.characters, 0);
    await showDryRun('Listening tracks', plans.flatMap(describePlan), `${weeksLabel(weeks)}, ${plans.length} track(s), ${total} characters.`);
    return;
  }

  // All the weeks are checked before the first one is recorded.
  for (const plan of plans) assertCanRecord(plan);
  if (!elevenLabsKey) throw new Error('Set ELEVENLABS_API_KEY to synthesise the AI trial tracks.');
  const client = requireSupabase();
  await assertNoneReleased(client, weeks);
  const outputDir = path.join(process.cwd(), 'audio-out', 'listening');
  await mkdir(outputDir, { recursive: true });
  let uploaded = 0;

  for (const spec of wanted) {
    console.log(`Week ${spec.week}: ${spec.title} (${TTS_MODEL})`);
    const result = await generateListeningTrial({
      weekSpec: spec,
      outputDir,
      apiKey: elevenLabsKey,
      client,
      upload: true,
      log: (message) => console.log(message),
    });
    uploaded += 1;
    console.log(
      `  ${result.lines} lines / ${result.sentences} sentences -> ${result.mp3Path} ` +
        `(${result.durationSeconds}s, ${result.words} words, ${result.wordsPerMinute} wpm, ${result.cues} caption cues, ${result.charactersUsed} characters used)`,
    );
    console.log(`  uploaded unreleased: ${result.audioKey}`);
    console.log(`  approved? no - run --review ${spec.week} to listen, then --release ${spec.week}`);
    if (process.env.GITHUB_STEP_SUMMARY) {
      await appendSummary(
        `| Week ${spec.week} | ${result.durationSeconds}s | ${result.wordsPerMinute} wpm | ` +
          `${result.speakers.join(', ')} | \`${result.audioKey}\` | unreleased |`,
        ...(result.volumeReport ?? []),
      );
    }
    for (const line of result.volumeReport ?? []) if (line) console.log(`  ${line}`);
  }

  if (process.env.GITHUB_STEP_SUMMARY) {
    await appendSummary('', `Generated ${uploaded} AI trial track(s). None is released to learners.`, '');
  }
  console.log(`Done. ${uploaded} track(s) uploaded as source "ai-trial", none released.`);
}

async function appendSummary(...rows) {
  await writeFile(process.env.GITHUB_STEP_SUMMARY, rows.join('\n') + '\n', { flag: 'a' });
}

async function listTrialState() {
  const client = requireSupabase();
  const { data, error } = await client
    .from('listening_audio_trials')
    .select('week, source, released, audio_url, captions_url, duration_seconds, model, generated_at, released_at')
    .order('week');
  if (error) throw new Error(`Could not read listening_audio_trials: ${error.message}`);
  if (!data?.length) {
    console.log('No listening audio rows yet. Run --weeks 1,2,3,4 first.');
    return;
  }
  for (const row of data) {
    const state = row.released ? 'RELEASED' : 'unreleased';
    console.log(
      `Week ${row.week}: ${state} · source=${row.source ?? '-'} · ${row.duration_seconds ?? '?'}s · audio=${
        row.audio_url ? 'set' : 'not set'
      } · ${row.model ?? '-'} · generated ${row.generated_at ?? '-'}`,
    );
  }
}

/**
 * `delete` mode. Removes generated trial audio from the public bucket and clears
 * the URLs on the approval row, so the week keeps saying "Audio coming soon."
 *
 * Three guards, enforced in scripts/lib/course-audio/delete-guard.mjs:
 *   - only Weeks 1-32, and only paths in the folder of the week's group, such as
 *     weeks-05-08/ai-trial/ (no `..`);
 *   - a dry run unless `--confirm` is passed;
 *   - a released week is refused, because deleting it would break a live page.
 */
async function deleteTrialFiles(weeks, confirmed) {
  if (!weeks.length) throw new Error('--delete-trial needs at least one week');
  for (const week of weeks) assertCourseWeek(week);
  const client = requireSupabase();
  const result = await runTrialDeletion(weeks, client, { confirmed });

  for (const line of result.previews) console.log(line);
  if (!result.confirmed) {
    console.log('Dry run: nothing was deleted. Re-run with --confirm to remove these files.');
    if (process.env.GITHUB_STEP_SUMMARY) {
      await appendSummary('# AI trial deletion - dry run', '', ...result.previews.map((line) => `- ${line}`), '', 'Nothing was deleted. Re-run with confirm enabled to remove these files.');
    }
    return;
  }

  console.log(`Deleted ${result.deleted.length} file(s). Approval rows cleared and still unreleased.`);
  if (process.env.GITHUB_STEP_SUMMARY) {
    await appendSummary('# AI trial files deleted', '', ...result.previews.map((line) => `- ${line}`));
  }
}

async function reviewWeek(weeks) {
  const client = requireSupabase();
  const summary = [];
  const lines = [];
  for (const week of weeks) {
    const { data, error } = await client
      .from('listening_audio_trials')
      .select('week, released, duration_seconds')
      .eq('week', week)
      .maybeSingle();
    if (error) throw new Error(`Could not read week ${week}: ${error.message}`);
    if (!data) throw new Error(`Week ${week} has no generated track yet; run --week ${week} first.`);
    const state = data.released ? 'already released' : 'unreleased - learners cannot hear it yet';
    lines.push(`Week ${week}: ${data.duration_seconds ?? '?'}s, ${state}`);
    if (signedLinksInLog()) {
      // The `review` mode exists to hand out a link, so it prints one. Nothing
      // else does, and it never goes in the summary.
      const url = await signReviewUrl(client, reviewObjectKeys(week)[0]);
      lines.push(`  link (valid ${REVIEW_LINK_SECONDS / 60} minutes): ${url}`);
    }
    summary.push({
      label: `Week ${week}`,
      detail: `${Math.round(Number(data.duration_seconds ?? 0))}s, ${state}`,
    });
  }
  console.log(lines.join('\n'));
  if (process.env.GITHUB_STEP_SUMMARY) {
    await appendSummary(
      ...reviewReport({
        title: 'Listening track review',
        artifact: 'review',
        rows: summary,
        footer: 'Nothing is released until you run mode: release for a week.',
      }),
    );
  }
}

/**
 * Signed review URLs are 1-hour, single-purpose links into a private bucket.
 * They are printed to the step log only when the run asks for it (the `review`
 * mode does: its whole job is handing out links for an existing track). Generate
 * and voice-check runs must not print them: nothing needs a link on the way in,
 * and a link in a log is a link in a screenshot.
 */
function signedLinksInLog() {
  const raw = process.env.SIGNED_LINKS_IN_LOG;
  return raw === '1' || raw === 'true';
}

/**
 * Summary rows for tracks and clips.
 *
 * The summary never contains a signed URL. GitHub redacts the token when it
 * renders the page, so a link there is unusable for a reviewer, and the artifact
 * is the supported way to listen. What the table does carry is everything a
 * person needs to approve a recording: what it is, how long, and whether it is
 * live.
 *
 * @param {{title: string, artifact: string, rows: {label: string, detail: string}[], footer?: string}} report
 */
function reviewReport(report) {
  const rows = [
    `# ${report.title}`,
    '',
    `Download from the **\`${report.artifact}\`** artifact on this run (kept for 3 days): ${runUrl()}`,
    '',
    '| Track | Length | State |',
    '| --- | --- | --- |',
  ];
  for (const row of report.rows) rows.push(`| ${row.label} | ${row.detail} |`);
  if (report.footer) rows.push('', report.footer);
  return rows;
}

/**
 * Auditions the lines a listening review asks for by name, at the course pace
 * and with each speaker's own settings.
 *
 * One MP3 per request: Tom's first two Week 2 lines, Marta's three longest Week 3
 * turns and Ellie's longest Week 1 answer. Each clip's words per minute is
 * reported, measured from the assembled timeline (words actually spoken over the
 * wall-clock length, pauses included), not estimated.
 *
 * The MP3s go to ./voice-check/, which the workflow uploads as the
 * `voice-check` artifact for three days: that is the route to listen to them,
 * because GitHub redacts a signed token from anything it renders.
 */
async function voiceCheck(onlyKeys = null) {
  if (!elevenLabsKey) throw new Error('Set ELEVENLABS_API_KEY to synthesise the voice check.');
  const client = requireSupabase();
  const specs = await readListeningWeeks();
  const outputDir = path.join(process.cwd(), 'voice-check');
  const pace = resolvePace('b1');
  console.log(
    `Voice check (${TTS_MODEL}, speed ${pace.speed}, ${pace.sentencePauseSeconds}s / ` +
      `${pace.speakerPauseSeconds}s / ${pace.paragraphPauseSeconds}s pauses)` +
      (onlyKeys ? ` — only ${onlyKeys.join(', ')}` : ''),
  );
  const clips = await generateVoiceCheck({
    outputDir,
    apiKey: elevenLabsKey,
    client,
    upload: true,
    pace: 'b1',
    weekSpecs: specs,
    onlyKeys,
    log: (message) => console.log(message),
  });

  for (const clip of clips) {
    console.log(
      `${clip.title}: ${clip.words} words in ${clip.durationSeconds}s ` +
        `(${clip.wordsPerMinute} wpm wall clock, ${clip.speechSeconds}s speech) -> ${clip.mp3Path}`,
    );
  }
  const summary = reviewReport({
    title: 'Voice check — real lines, new pace',
    artifact: 'voice-check',
    rows: clips.map((clip) => ({
      label: clip.title,
      detail: `${clip.durationSeconds}s · ${clip.words} words · ${clip.wordsPerMinute} wpm`,
    })),
    footer: [
      describedVoiceSettings(),
      `Pace: ${pace.sentencePauseSeconds} s between sentences, ${pace.speakerPauseSeconds} s between` +
        ` speakers, ${pace.paragraphPauseSeconds} s between paragraphs.`,
      'Nothing is released: these clips are for approval only.',
    ].join(' '),
  });
  if (process.env.GITHUB_STEP_SUMMARY) await appendSummary(...summary);
  // Also as an annotation, so the measured pace is readable from the API on a
  // headless run: the step log sits behind a presigned blob URL that some
  // clients cannot fetch, and the step summary has no API endpoint.
  const measured = clips
    .map((clip) => `${clip.title}: ${clip.wordsPerMinute} wpm wall clock (${clip.speechSeconds} s speech)`)
    .join(' | ');
  console.log(`::notice title=Voice check pace::${measured.replace(/[\r\n]+/g, ' ').slice(0, 4000)}`);
  console.log(`\n${clips.length} clips uploaded to ${DEFAULT_REVIEW_BUCKET}, unreleased.`);
}

/** This run's page, so the summary can point at the artifact. */
function runUrl() {
  const { GITHUB_SERVER_URL, GITHUB_REPOSITORY, GITHUB_RUN_ID } = process.env;
  if (!GITHUB_SERVER_URL || !GITHUB_REPOSITORY || !GITHUB_RUN_ID) return 'the **Artifacts** section of this run';
  return `${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}`;
}

/**
 * Re-auditions one week's voices on their own lines.
 *
 * Same week, same script lines, but the pace and the per-speaker voice settings
 * can be changed and heard before a full track is re-recorded. One clip per
 * speaker; the three lines are that speaker's three longest turns, so a voice is
 * judged on a real answer rather than on "Oh no! OK.". Nothing is released and no
 * approval row is touched.
 */
async function voiceSample(week, mode = 'b1') {
  if (!elevenLabsKey) throw new Error('Set ELEVENLABS_API_KEY to synthesise the voice sample.');
  const client = requireSupabase();
  const specs = await readListeningWeeks();
  const spec = specs.find((item) => item.week === week);
  if (!spec) throw new Error(`No authored listening script for week ${week}`);

  const outputDir = path.join(process.cwd(), 'voice-samples');
  const pace = resolvePace(mode);
  console.log(
    `Week ${week} sample — ${spec.title} (speed ${pace.speed}, ${pace.sentencePauseSeconds}s / ` +
      `${pace.speakerPauseSeconds}s / ${pace.paragraphPauseSeconds}s pauses)`,
  );
  const chosen = week3SampleLines(spec);
  const clips = [];
  for (const [speaker, lines] of Object.entries(chosen)) {
    clips.push(
      await generateClip({
        key: `week-${week}-sample-${speaker}`,
        title: `${speaker} — three lines from Week ${week}`,
        lines,
        outputDir,
        apiKey: elevenLabsKey,
        client,
        upload: true,
        pace: mode,
        log: (message) => console.log(message),
      }),
    );
  }

  for (const clip of clips) {
    console.log(
      `  ${clip.speaker}: ${clip.words} words in ${clip.durationSeconds}s (${clip.wordsPerMinute} wpm) -> ${clip.mp3Path}`,
    );
  }
  const summary = reviewReport({
    title: `Week ${week} voice sample — ${spec.title}`,
    artifact: 'week-sample',
    rows: clips.map((clip) => ({
      label: `${clip.speaker} — ${clip.title}`,
      detail: `${clip.durationSeconds}s · ${clip.words} words · ${clip.wordsPerMinute} wpm`,
    })),
    footer: 'Three of each speaker\'s longest lines, at the course pace. Nothing is released and the full tracks are unchanged.',
  });
  if (process.env.GITHUB_STEP_SUMMARY) await appendSummary(...summary);
  console.log(`\n${clips.length} samples uploaded to ${DEFAULT_REVIEW_BUCKET}, unreleased.`);
}

/**
 * Deletes the three storage-check probe objects by exact name.
 *
 * They are a leftover from proving a bucket accepted an upload, not audio for
 * learners: a 400 kB MP3 and two 6-byte text files. The delete goes through the
 * Storage API (Supabase refuses direct deletes on storage.objects) and each
 * object is re-listed afterwards. Dry run unless --confirm.
 */
async function deleteProbes(confirmed) {
  if (!confirmed) {
    console.log('Probe objects (dry run: nothing is deleted):');
    for (const entry of PROBE_OBJECTS) console.log(`  ${entry.bucket}/${entry.key}`);
    console.log('Re-run with --confirm to delete exactly these three objects.');
    return;
  }
  const client = requireSupabase();
  const result = await deleteProbeObjects(client, (message) => console.log(message));
  console.log(
    `\nProbe cleanup: ${result.removed.length} deleted, ${result.missing.length} already gone, ` +
      `${result.checked} checked.`,
  );
  for (const entry of result.removed) console.log(`  ${entry.bucket}: ${entry.key}`);
}

async function releaseWeek(weeks) {
  // Check the target before any database work: a production release is refused
  // outright, so this must fail on the rule rather than on some later read.
  // The bypass is the workflow's two-key acknowledgement (ALLOW_PRODUCTION_RELEASE),
  // so a deliberate, reviewed release gets through and nothing else does.
  const verdict = checkApprovalTarget({ url: supabaseUrl, bypass: isApprovalBypassRequested() });
  if (!verdict.ok) throw new Error(verdict.reason);
  // Every week is checked before the first one is released.
  for (const week of weeks) assertCleanedSwitchOff(assertWrittenWeek(week, 'listening'), 'listening');
  const client = requireSupabase();
  for (const week of weeks) {
    const { data, error } = await client
      .from('listening_audio_trials')
      .select('week, duration_seconds')
      .eq('week', week)
      .maybeSingle();
    if (error) throw new Error(`Could not read week ${week}: ${error.message}`);
    if (!data) throw new Error(`Week ${week} has no generated track; nothing to release.`);
    const { audioUrl, captionsUrl } = await publishReleasedTrial(client, week);
    await releaseTrial({ client, week, audioUrl, captionsUrl, url: supabaseUrl });
    console.log(`Week ${week}: released · ${audioUrl}`);
    console.log('  once the week is open, learners see "AI voice (British)" and the player.');
  }
}

async function revokeWeek(weeks) {
  const verdict = checkApprovalTarget({ url: supabaseUrl, bypass: isApprovalBypassRequested() });
  if (!verdict.ok) throw new Error(verdict.reason);
  for (const week of weeks) assertWrittenWeek(week, 'listening');
  const client = requireSupabase();
  for (const week of weeks) {
    await revokeTrial({ client, week, url: supabaseUrl });
    // Take the public copies down as well: the row no longer points at them, and
    // an unapproved track should not stay fetchable from a public bucket.
    const removed = await deleteReleasedFiles(client, week);
    console.log(
      `Week ${week}: revoked - the page shows "Audio coming soon." again` +
        (removed.length ? ` (removed ${removed.length} public file(s))` : ''),
    );
    console.log('  the private review copy is kept, so --release can put it back.');
  }
}

/**
 * Argument parsing lives inside the guarded entry point, so a bad `--weeks`
 * value (letters, `..`, exponents) fails with the same clean annotation as any
 * other error instead of a bare stack trace.
 */
async function speakingGenerate(week4TalkOnly = false) {
  if (week4TalkOnly) {
    const { text } = await readWeek4Talk();
    console.log(`Week 4 talk: ${text.length} characters (limit ${WEEK_4_TALK_CHARACTER_LIMIT}).\n${text}`);
    if (dryRun) return console.log('Dry run: no audio generated.');
  }
  const weeks = week4TalkOnly ? [4] : recordingWeeks();
  const plan = week4TalkOnly ? null : await planSpeakingWeeks({ weeks });
  if (dryRun) {
    return showDryRun('Speaking clips', plan.specs.map((clip) => `${path.basename(clip.key)} — ${clip.speaker}, ${clip.text.length} characters: ${clip.text}`),
      `${weeksLabel(weeks)}, ${plan.specs.length} clips, ${plan.characters} characters (limit ${plan.limit}).`);
  }
  if (!elevenLabsKey) throw new Error('Set ELEVENLABS_API_KEY to generate speaking clips.');
  const client = requireSupabase();
  const outputDir = path.join(process.cwd(), 'audio-out', 'speaking');
  const options = { apiKey: elevenLabsKey, client, outputDir, pace: 'b1', log: (message) => console.log(message) };
  const { clips, charactersUsed, volumeReport } = week4TalkOnly
    ? await generateWeek4Talk(options)
    : await generateSpeakingWeeks({ ...options, weeks });
  const rows = [
    week4TalkOnly ? '# Speaking audio review — Week 4 talk' : `# Speaking audio review — ${weeksLabel(weeks)}`,
    '',
    'All clips are unreleased in the private `course-audio-review` bucket. No approval rows or public URLs were changed.',
    '',
    '| Week | Clip | Voice | Words | Duration incl. pads | WPM incl. pads | Speech-only WPM | Review key |',
    '| ---: | --- | --- | ---: | ---: | ---: | ---: | --- |',
    ...clips.map((clip) => `| ${clip.week} | ${clip.title} | ${clip.speaker} (${clip.voice}) | ${clip.words} | ${clip.durationSeconds}s | ${clip.wordsPerMinute} | ${clip.speakingWordsPerMinute} | \`${clip.key}\` |`),
    '',
    'ElevenLabs `eleven_multilingual_v2`; B1 speed 0.8; 0.5s silence before and after every model/chunk clip.',
    `${charactersUsed} characters used (limit ${plan?.limit ?? WEEK_4_TALK_CHARACTER_LIMIT}).`,
    ...volumeReport,
    'Nothing has been released. To publish a week later, use `speaking-release` with the existing production two-key acknowledgement when appropriate.',
  ];
  await writeFile(path.join(outputDir, 'review.md'), `${rows.join('\n')}\n`, 'utf8');
  if (process.env.GITHUB_STEP_SUMMARY) await appendSummary(...rows);
  for (const clip of clips) {
    console.log(`Week ${clip.week} ${clip.title}: ${clip.speaker} (${clip.voice}), ${clip.words} words, ${clip.durationSeconds}s incl. pads, ${clip.wordsPerMinute} wpm wall clock (${clip.speakingWordsPerMinute} speech-only wpm) -> ${clip.key}`);
  }
  const wpmNotice = clips
    .map((clip) => `W${clip.week} ${clip.kind}${clip.index ? ` ${clip.index}` : ''}: ${clip.wordsPerMinute} wpm incl. pads (${clip.speakingWordsPerMinute} speech-only)`)
    .join(' | ');
  console.log(`::notice title=Speaking clip WPM::${wpmNotice.slice(0, 4000)}`);
  console.log(`${clips.length} speaking clips uploaded unreleased to ${DEFAULT_REVIEW_BUCKET}. No release or approval-state write occurred.`);
}

async function releaseSpeaking(weeks) {
  if (weeks.length !== 1) throw new Error('--speaking-release requires exactly one week per run');
  weeks.forEach((week) => assertCleanedSwitchOff(assertWrittenWeek(week, 'speaking'), 'speaking'));
  // It copies all four clips over the ones that learners hear. For Week 4 that
  // would put the newer talk in the older one's place, and leave no way back.
  if (weeks.includes(4)) throw new Error('The Week 4 talk has its own release: use speaking-week-4-release');
  weeks.forEach((week) => releasedSentences(week));
  const verdict = checkApprovalTarget({ url: supabaseUrl, bypass: isApprovalBypassRequested() });
  if (!verdict.ok) throw new Error(verdict.reason);
  const client = requireSupabase();
  for (const week of weeks) {
    // Before any copy: without a complete row, the files would be public and no page could play them.
    const speaking = (await readSpeakingPayload(client, week)).speaking;
    if (speaking.shadowingChunks?.length !== 3) {
      throw new Error(`Week ${week}: the speaking section in syllabus_week_details needs its three pieces to repeat, and it has ${speaking.shadowingChunks?.length ?? 0}. Nothing was copied or changed`);
    }
    const keys = await publishSpeakingWeek(client, week, (message) => console.log(message));
    await setSpeakingWeekPublished(client, week, true);
    console.log(`Week ${week}: ${keys.length} speaking clips copied to public ${AUDIO_BUCKET}; learner audio URLs enabled.`);
  }
}

async function revokeSpeaking(weeks) {
  if (weeks.length !== 1) throw new Error('--speaking-revoke requires exactly one week per run');
  const [week] = weeks;
  assertWrittenWeek(week, 'speaking');
  const verdict = checkApprovalTarget({ url: supabaseUrl, bypass: isApprovalBypassRequested() });
  if (!verdict.ok) throw new Error(verdict.reason);
  const client = requireSupabase();
  // The addresses go first: if that fails, every file is still there to play.
  await setSpeakingWeekPublished(client, week, false);
  const removed = await deleteReleasedSpeakingFiles(client, week);
  console.log(`Week ${week}: speaking clips revoked; removed ${removed.length} public object(s), learner audio URLs cleared. A page can keep the old ones for up to an hour.`);
}

/** The week's syllabus payload with its speaking section, or an error that says what is missing. */
async function readSpeakingPayload(client, week) {
  const { data, error } = await client.from('syllabus_week_details').select('payload').eq('week_number', week).maybeSingle();
  if (error) throw new Error(`Could not load Week ${week} syllabus payload: ${JSON.stringify(error)}`);
  if (!data?.payload) throw new Error(`Week ${week} has no row in syllabus_week_details yet, so there is no place for its addresses. A migration adds the row`);
  if (!data.payload.speaking) throw new Error(`Week ${week} syllabus has no speaking section`);
  return data.payload;
}

/**
 * Persist learner playback URLs in the existing syllabus-week JSON payload. Everyone can
 * read that payload, so from Week 5 the sentences come and go with the addresses.
 */
async function setSpeakingWeekPublished(client, week, released) {
  const payload = structuredClone(await readSpeakingPayload(client, week));
  if (released) {
    const publicBase = `${supabaseUrl.replace(/\/$/, '')}/storage/v1/object/public/${AUDIO_BUCKET}/`;
    const [talk, ...pieces] = speakingObjectKeys(week);
    const sentences = releasedSentences(week);
    payload.speaking.audioUrl = `${publicBase}${talk}`;
    payload.speaking.shadowingChunks = payload.speaking.shadowingChunks.map((chunk, index) => ({
      ...chunk, ...(sentences ? { chunk: sentences[index] } : {}), audioUrl: `${publicBase}${pieces[index]}`,
    }));
  } else {
    delete payload.speaking.audioUrl;
    payload.speaking.shadowingChunks = payload.speaking.shadowingChunks.map((chunk) => { const clean = { ...chunk }; delete clean.audioUrl; if (!TRIAL_WEEKS.includes(week)) delete clean.chunk; return clean; });
  }
  const update = await client.from('syllabus_week_details').update({ payload }).eq('week_number', week);
  if (update.error) throw new Error(`Could not update Week ${week} speaking URLs: ${JSON.stringify(update.error)}`);
}

async function speakingVoiceCheck() {
  if (!elevenLabsKey) throw new Error('Set ELEVENLABS_API_KEY to synthesise the speaking voice check.');
  const outputDir = path.join(process.cwd(), 'speaking-voice-check');
  const clips = await generateSpeakingVoiceCheck({
    apiKey: elevenLabsKey,
    outputDir,
    speaker: 'Aisha',
    pace: 'b1',
    log: (message) => console.log(message),
  });
  const rows = [
    '# Week 1 speaking voice check',
    '',
    'Download the `speaking-voice-check` artifact from this run. These are preview clips only; nothing was uploaded to Supabase Storage or released.',
    '',
    '| Clip | Voice | Words | Duration (incl. pads) | WPM (incl. pads) | Speech-only WPM |',
    '| --- | --- | ---: | ---: | ---: | ---: |',
    ...clips.map((clip) => `| ${clip.title} | ${clip.speaker} (${clip.voice}) | ${clip.words} | ${clip.durationSeconds}s | ${clip.wordsPerMinute} | ${clip.speakingWordsPerMinute} |`),
    '',
    'ElevenLabs model: `eleven_multilingual_v2`; B1 speed: 0.8; leading and trailing silence: 0.5s per clip.',
    'The WPM values use the generated audio duration; the wall-clock value includes both 0.5s pads.',
    'Approval is required before generating the remaining speaking tracks.',
  ];
  if (process.env.GITHUB_STEP_SUMMARY) await appendSummary(...rows);
  for (const clip of clips) {
    console.log(`${clip.title}: ${clip.words} words, ${clip.durationSeconds}s incl. pads, ${clip.wordsPerMinute} wpm wall clock (${clip.speakingWordsPerMinute} speech-only wpm) -> ${clip.mp3Path}`);
  }
  console.log('Speaking voice-check clips generated as workflow artifacts only. Nothing uploaded to Storage or released.');
}

/** Say it clips as a review artifact. Never opens a Supabase client. */
async function sayItGenerate(only) {
  const weeks = recordingWeeks();
  const plan = await readSayItPlan(undefined, weeks);
  const wanted = selectSayItClips(plan.clips, only);
  const planned = assertWithinCharacterLimit(wanted);
  if (dryRun) {
    return showDryRun('Say it clips', wanted.map((clip) => `${clip.name}.mp3 — ${clip.speaker}, ${clip.characters} characters: ${clip.parts.join(' | ')}`),
      `${weeksLabel(weeks)}, ${wanted.length} clips, ${planned} characters (limit ${SAY_IT_CHARACTER_LIMIT}).`);
  }
  if (!elevenLabsKey) throw new Error('Set ELEVENLABS_API_KEY to record the Say it clips.');
  const outputDir = path.join(process.cwd(), 'say-it-review');
  const { clips, charactersUsed } = await generateSayItClips({
    apiKey: elevenLabsKey,
    outputDir,
    only,
    weeks,
    log: (message) => console.log(message),
  });
  const reused = Object.entries(plan.checkClips).filter(([, name]) => /-s\d$/.test(name) && clips.some((clip) => clip.name === name));
  const cell = (value) => String(value).replaceAll('|', '\\|');
  const rows = [
    `# Say it clips for review — ${weeksLabel(weeks)}`,
    '',
    'Download the `say-it-review` artifact from this run. Nothing was uploaded to Storage, saved in the database or released.',
    '',
    '| File | Voice | Text | Spoken as (\u23f8 = pause) | Length | Characters used | Listen for |',
    '| --- | --- | --- | --- | ---: | ---: | --- |',
    ...clips.map((clip) => `| ${clip.name}.mp3 | ${clip.speaker} (${clip.voice}) | ${cell(clip.text)} | ${clip.parts.join(' \u23f8 ')} | ${clip.durationSeconds}s | ${clip.charactersUsed} | ${cell(clip.listenFor)} |`),
    '',
    `Total: ${clips.length} clips, ${charactersUsed} characters used (limit ${SAY_IT_CHARACTER_LIMIT}).`,
    ...reused.map(([id, name]) => `Quick check ${id} reuses ${name}.mp3.`),
  ];
  await writeFile(path.join(outputDir, 'review.md'), `${rows.join('\n')}\n`, 'utf8');
  if (process.env.GITHUB_STEP_SUMMARY) await appendSummary(...rows);
  for (const clip of clips) console.log(`${clip.name}.mp3: "${clip.text}", ${clip.durationSeconds}s, ${clip.charactersUsed} characters`);
  console.log(`${clips.length} clips, ${charactersUsed} characters used. Artifact only: nothing uploaded or released.`);
}

const vocabRows = (clips) => [...clips].sort((a, b) => (a.name < b.name ? -1 : 1));

/** The word card clips, as files only. Never opens a Supabase client. */
async function vocabGenerate(earlierDir, earlierRun, only) {
  const weeks = recordingWeeks();
  const options = { earlierDir, earlierRun, only, weeks };
  const { record, keep } = await planVocabRun(options);
  const planned = assertWithinCharacterLimit(record, VOCAB_CHARACTER_LIMIT);
  const kept = earlierRun ? ` ${keep.length} clips kept from run ${earlierRun}, 0 characters.` : '';
  const cost = `${weeksLabel(weeks)}, ${record.length} clips to record, ${planned} characters (limit ${VOCAB_CHARACTER_LIMIT}).${kept}`;
  if (dryRun) {
    for (const clip of vocabRows(record)) console.log(`${clip.name}.mp3 — ${clip.speaker}, ${clip.characters} characters: ${clip.parts.join(' | ')}`);
    for (const clip of vocabRows(keep)) console.log(`${clip.name}.mp3 — kept`);
    console.log(`Dry run: ${cost} No audio generated.`);
    if (process.env.GITHUB_STEP_SUMMARY) {
      await appendSummary('# Word card clips — dry run', '', `${cost} No audio generated.`, '', '| File | Voice | Spoken as (\u23f8 = pause) | Characters |', '| --- | --- | --- | ---: |',
        ...vocabRows(record).map((clip) => `| ${clip.name}.mp3 | ${clip.speaker} | ${clip.parts.join(' \u23f8 ')} | ${clip.characters} |`),
        ...vocabRows(keep).map((clip) => `| ${clip.name}.mp3 | ${clip.speaker} | kept from run ${clip.keptFrom} | 0 |`));
    }
    return;
  }
  if (!elevenLabsKey) throw new Error('Set ELEVENLABS_API_KEY to record the word card clips.');
  console.log(cost);
  const { clips, charactersUsed } = await generateVocabClips({ ...options, apiKey: elevenLabsKey, outputDir: path.join(process.cwd(), 'vocab-review'), log: (message) => console.log(message) });
  console.log(`${clips.length} clips, ${charactersUsed} characters used. Files only: nothing uploaded to Storage or released.`);
}

/** Shorter silence and even volume for the word cards. No API key, no Supabase. */
async function vocabLevel(sourceDir, sourceRun, target) {
  const outputDir = path.join(process.cwd(), 'vocab-levelled');
  const weeks = recordingWeeks();
  const { manifest, silences } = await finishVocabClips({ weeks, sourceDir, outputDir, sourceRun, target, log: (message) => console.log(message) });
  const clips = vocabRows(manifest.clips);
  const loudness = clips.map((clip) => clip.loudnessLufs);
  const total = `${clips.length} clips, ${Math.min(...loudness)} to ${Math.max(...loudness)} LUFS (target ${target}).`;
  const rows = [
    `# Word card clips for review — ${weeksLabel(weeks)}`,
    '',
    `${total} Download the \`vocab-levelled\` artifact from this run and listen to every clip. Nothing was uploaded to Storage, saved in the database or released.`,
    '',
    '| File | Card | Spoken as (\u23f8 = pause) | Listen for | New or kept | Length | LUFS | Peak | Silence before / after |',
    '| --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: |',
    ...clips.map((clip) => `| ${clip.name}.mp3 | ${clip.text} | ${clip.parts.join(' \u23f8 ')} | ${clip.listenFor} | ${clip.keptFrom ? `kept from run ${clip.keptFrom}` : 'new'} | ${clip.durationSeconds}s | ${clip.loudnessLufs} | ${clip.truePeakDbtp} | ${silences[clip.name].lead}s / ${silences[clip.name].tail}s |`),
  ];
  await writeFile(path.join(outputDir, 'review.md'), `${rows.join('\n')}\n`, 'utf8');
  if (process.env.GITHUB_STEP_SUMMARY) await appendSummary(...rows);
  console.log(`${total} Files only: nothing uploaded to Storage or released.`);
}

/** Same recordings, even volume. Local files only: no API key, no Supabase. */
async function sayItLevel(sourceDir, sourceRun, target) {
  if (!sourceDir || sourceDir.startsWith('--')) throw new Error('--say-it-level needs the review artifact folder');
  const outputDir = path.join(process.cwd(), 'say-it-levelled');
  const { clips } = await levelSayItClips({ sourceDir, outputDir, sourceRun, target, log: (message) => console.log(message) });
  const comparison = await measureCourseAudio();
  const advice = comparisonAdvice(comparison, target);
  const loudness = clips.map((clip) => clip.loudnessLufs);
  const rows = [
    `# Say it clips, levelled — ${weeksLabel([...new Set(clips.map(({ week }) => week))])}`,
    '',
    `Same recordings as run ${sourceRun}, brought to about ${target} LUFS with peaks at or below ${SAY_IT_PEAK_DBTP} dBTP. Download the \`say-it-levelled\` artifact from this run.`,
    'Only the volume changed. Nothing was recorded, uploaded to Storage, saved in the database or released.',
    '',
    '| File | Old LUFS | New LUFS | Old peak | New peak | Gain | Peaks held down | Old length | New length | Original (sha256) |',
    '| --- | ---: | ---: | ---: | ---: | ---: | --- | ---: | ---: | --- |',
    ...clips.map((clip) => `| ${clip.name}.mp3 | ${clip.source.loudnessLufs} | ${clip.loudnessLufs} | ${clip.source.truePeakDbtp} | ${clip.truePeakDbtp} | ${clip.gainDb} dB | ${clip.peakLimited ? 'yes' : 'no'} | ${clip.source.durationSeconds}s | ${clip.durationSeconds}s | run ${clip.source.run}, ${clip.source.file} (${clip.source.sha256.slice(0, 12)}) |`),
    '',
    `Total: ${clips.length} clips, ${Math.min(...loudness)} to ${Math.max(...loudness)} LUFS.`,
    '',
    '## The site\'s other course audio, for comparison',
    '',
    'Measured from the public files, then deleted. Nothing on the site was changed.',
    '',
    '| File | LUFS | True peak (dBTP) |',
    '| --- | ---: | ---: |',
    ...comparison.map((item) => (item.error ? `| ${item.file} | could not be measured (${item.error.replaceAll('|', '/')}) | – |` : `| ${item.file} | ${item.lufs} | ${item.peak} |`)),
    '',
    advice,
  ];
  await writeFile(path.join(outputDir, 'review.md'), `${rows.join('\n')}\n`, 'utf8');
  if (process.env.GITHUB_STEP_SUMMARY) await appendSummary(...rows);
  for (const item of comparison) console.log(item.error ? `::warning::${item.file} could not be measured: ${item.error}` : `${item.file}: ${item.lufs} LUFS, peak ${item.peak} dBTP`);
  console.log(advice);
  console.log(`${clips.length} clips levelled, ${Math.min(...loudness)} to ${Math.max(...loudness)} LUFS. Artifact only: nothing uploaded or released.`);
}

/** Upload the approved Say it clips. Writes files only, never a database row. */
async function sayItRelease(artifactDir, approved) {
  const verdict = checkApprovalTarget({ url: supabaseUrl, bypass: isApprovalBypassRequested() });
  if (!verdict.ok) throw new Error(verdict.reason);
  if (!artifactDir || artifactDir.startsWith('--')) throw new Error('--say-it-release needs the review artifact folder');
  if (!approved) throw new Error('--say-it-release needs --only with the approved clip names');
  const client = requireSupabase();
  const released = await releaseSayItClips({ client, url: supabaseUrl, artifactDir, approved, log: (message) => console.log(message) });
  console.log(`${released.length} approved Say it clips uploaded to public ${AUDIO_BUCKET}. Learners hear them once their URLs are in the curriculum file.`);
  if (process.env.GITHUB_STEP_SUMMARY) {
    await appendSummary('# Say it clips released', '', ...released.map(({ name, url }) => `- ${name}: ${url}`));
  }
}

/** Uploads the approved word card clips. --dry-run checks every file and uploads nothing. */
async function vocabRelease(artifactDir, weeks) {
  if (!artifactDir || artifactDir.startsWith('--')) throw new Error('--vocab-release needs the folder of the approved clips');
  const set = weeks?.join(',');
  let clips;
  if (dryRun) {
    clips = await readApprovedVocabClips({ artifactDir, set });
    for (const { name, sha256 } of clips) console.log(`  ${name}: ${sha256}`);
  } else {
    const verdict = checkApprovalTarget({ url: supabaseUrl, bypass: isApprovalBypassRequested() });
    if (!verdict.ok) throw new Error(verdict.reason);
    clips = await releaseVocabClips({ client: requireSupabase(), url: supabaseUrl, artifactDir, set, log: (message) => console.log(message) });
  }
  const result = dryRun
    ? `Dry run: all ${clips.length} files are the approved ones. Nothing was uploaded.`
    : `All ${clips.length} approved clips are online and correct. Learners hear them once "released" is on for "${set}" in lib/curriculum/word-clips.json.`;
  console.log(result);
  if (process.env.GITHUB_STEP_SUMMARY) {
    await appendSummary(`# Word card clips, ${weeksLabel(weeks)} ${dryRun ? '— release dry run' : 'uploaded'}`, '', result, '', '| File | SHA-256 |', '| --- | --- |', ...clips.map(({ name, sha256 }) => `| ${name}.mp3 | ${sha256} |`));
  }
}

/** Uploads the approved Week 4 talk under its new name. --dry-run only checks the file. */
async function week4TalkRelease(artifactDir) {
  if (!artifactDir || artifactDir.startsWith('--')) throw new Error('--speaking-week-4-release needs the folder of the approved talk');
  let clip;
  if (dryRun) {
    clip = await readApprovedTalk({ artifactDir });
  } else {
    const verdict = checkApprovalTarget({ url: supabaseUrl, bypass: isApprovalBypassRequested() });
    if (!verdict.ok) throw new Error(verdict.reason);
    clip = await releaseWeek4Talk({ client: requireSupabase(), url: supabaseUrl, artifactDir });
  }
  const result = dryRun
    ? 'Dry run: this is the approved Week 4 talk. Nothing was uploaded.'
    : 'The approved Week 4 talk is online and correct. Learners hear it once "released" is on in lib/curriculum/week-4-talk.json.';
  console.log(`${result}\n  ${clip.name}: ${clip.sha256}`);
  if (process.env.GITHUB_STEP_SUMMARY) await appendSummary(`# Week 4 talk ${dryRun ? '— release dry run' : 'uploaded'}`, '', result, '', `${clip.name}: ${clip.sha256}`);
}

/** Measures the public audio and reports. No key: it can only download public files. */
async function backgroundCheck() {
  const report = await checkPublicAudio();
  const lines = reportLines(report);
  const outputDir = path.join(process.cwd(), 'background-check');
  await mkdir(outputDir, { recursive: true });
  await writeFile(path.join(outputDir, 'report.md'), `${lines.join('\n')}\n`, 'utf8');
  await writeFile(path.join(outputDir, 'report.json'), `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  console.log(lines.join('\n'));
  // Also as an annotation: it can be read from the API, unlike the log.
  console.log(`::notice title=Background sound (dB)::${reportNotice(report)}`);
  if (process.env.GITHUB_STEP_SUMMARY) await appendSummary(...lines);
  const unread = report.results.filter((item) => item.error).length;
  if (unread) throw new Error(`${unread} recordings could not be read, so the report is not complete`);
}

/** Cleans one failed public recording into ./cleaned-audio/. No key, no upload. */
async function cleanAudio(name) {
  if (!name || name.startsWith('--')) throw new Error('Give only: one file name, such as week-4-listening.mp3');
  const outputDir = path.join(process.cwd(), 'cleaned-audio');
  const result = await cleanPublicRecording({ name, outputDir });
  const lines = cleanReportLines(result);
  await writeFile(path.join(outputDir, 'review.md'), `${lines.join('\n')}\n`, 'utf8');
  console.log(lines.join('\n'));
  console.log(`::notice title=Cleaned copy::${result.file}: ${result.before.gapDb} dB before, ${result.after.gapDb} dB after, ${result.seconds.toFixed(3)} s, original ${result.sourceSha256}, cleaned ${result.sha256}`);
  if (process.env.GITHUB_STEP_SUMMARY) await appendSummary(...lines);
}

/** Uploads one approved cleaned copy under its own name. --dry-run only checks the files. */
async function cleanRelease(artifactDir, names) {
  if (!artifactDir || artifactDir.startsWith('--')) throw new Error('--clean-release needs the folder of the approved copy');
  if (names?.length !== 1) throw new Error('Give only: exactly one file name, such as week-4-listening.mp3');
  const [name] = names;
  let clip;
  if (dryRun) {
    clip = await readApprovedCleaned({ name, artifactDir });
  } else {
    const verdict = checkApprovalTarget({ url: supabaseUrl, bypass: isApprovalBypassRequested() });
    if (!verdict.ok) throw new Error(verdict.reason);
    clip = await releaseCleaned({ client: requireSupabase(), url: supabaseUrl, name, artifactDir });
  }
  const result = dryRun
    ? `Dry run: this is the approved cleaned copy of ${name}. Nothing was uploaded.`
    : `The approved cleaned copy of ${name} is online and correct. Learners hear it once its "released" is on in lib/curriculum/cleaned-audio.json. The current file is unchanged.`;
  console.log(`${result}\n  ${clip.name}: ${clip.sha256}`);
  if (process.env.GITHUB_STEP_SUMMARY) await appendSummary(`# Cleaned copy ${dryRun ? '— release dry run' : 'uploaded'}`, '', result, '', `${clip.name}: ${clip.sha256}`);
}

async function main() {
  if (args.includes('--clean-release')) return cleanRelease(args[args.indexOf('--clean-release') + 1], nameListArg('--only'));
  if (args.includes('--clean-audio')) return cleanAudio(args[args.indexOf('--clean-audio') + 1]);
  if (args.includes('--background-check')) return backgroundCheck();
  if (args.includes('--vocab-generate')) return vocabGenerate(args[args.indexOf('--vocab-generate') + 1], args.includes('--earlier-run') ? args[args.indexOf('--earlier-run') + 1] : null, nameListArg('--only'));
  if (args.includes('--speaking-week-4-release')) return week4TalkRelease(args[args.indexOf('--speaking-week-4-release') + 1]);
  if (args.includes('--vocab-release')) return vocabRelease(args[args.indexOf('--vocab-release') + 1], listArg('--weeks'));
  if (args.includes('--vocab-level')) return vocabLevel(args[args.indexOf('--vocab-level') + 1], args[args.indexOf('--source-run') + 1], parseTargetLufs(args[args.indexOf('--target') + 1]));
  if (args.includes('--say-it-generate')) return sayItGenerate(nameListArg('--only'));
  if (args.includes('--say-it-level')) {
    const runIdx = args.indexOf('--source-run');
    const targetIdx = args.indexOf('--target');
    return sayItLevel(args[args.indexOf('--say-it-level') + 1], runIdx === -1 ? null : args[runIdx + 1], parseTargetLufs(targetIdx === -1 ? '' : args[targetIdx + 1]));
  }
  if (args.includes('--say-it-release')) return sayItRelease(args[args.indexOf('--say-it-release') + 1], nameListArg('--only'));
  if (args.includes('--speaking-voice-check')) return speakingVoiceCheck();
  if (args.includes('--speaking-generate')) return speakingGenerate();
  if (args.includes('--speaking-week-4-talk')) return speakingGenerate(true);
  const speakingReleaseWeekList = listArg('--speaking-release');
  if (speakingReleaseWeekList) return releaseSpeaking(speakingReleaseWeekList);
  const speakingRevokeWeekList = listArg('--speaking-revoke');
  if (speakingRevokeWeekList) return revokeSpeaking(speakingRevokeWeekList);
  const weekList = listArg('--week') ?? listArg('--weeks');
  const reviewWeekList = listArg('--review');
  const releaseWeekList = listArg('--release');
  const revokeWeekList = listArg('--revoke');
  const listTrials = args.includes('--list');
  const deleteTrial = args.includes('--delete-trial');
  const confirmDelete = confirmRequested();
  const checkVoices = args.includes('--voice-check');
  // `--only tom-two-lines` re-records one named clip instead of all of them.
  const onlyKeys = nameListArg('--only');
  const sampleWeekList = listArg('--voice-sample');
  const paceIdx = args.indexOf('--pace');
  const paceMode = paceIdx !== -1 ? args[paceIdx + 1] : 'b1';
  const deleteProbesFlag = args.includes('--delete-probes');

  if (checkVoices) return voiceCheck(onlyKeys);
  if (deleteProbesFlag) return deleteProbes(confirmDelete);
  if (sampleWeekList) {
    if (sampleWeekList.length !== 1) throw new Error('--voice-sample takes exactly one week');
    return voiceSample(sampleWeekList[0], paceMode);
  }

  if (deleteTrial || listTrials || reviewWeekList || releaseWeekList || revokeWeekList || weekList) {
    if (deleteTrial) return deleteTrialFiles(weekList ?? [], confirmDelete);
    if (listTrials) return listTrialState();
    if (reviewWeekList) return reviewWeek(reviewWeekList);
    if (releaseWeekList) return releaseWeek(releaseWeekList);
    if (revokeWeekList) return revokeWeek(revokeWeekList);
    return generateWeeks(recordingWeeks());
  }

  if (exportScripts) {
    await exportRecordingCueSheets();
    return;
  }

  if (!supabaseUrl || !serviceKey) {
    console.log('Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to sync audio assets with Postgres.');
    process.exit(0);
  }

  const supabase = createClient(supabaseUrl, serviceKey);
  const modules = runAll ? [1, 2, 3, 4, 5, 6, 7, 8] : [targetModule];
  for (const m of modules) {
    await processModule(supabase, m);
  }
}

main().catch(async (err) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(err);
  // One line, so GitHub Actions shows the reason on the failed step itself.
  const annotation = message.replace(/[\r\n]+/g, ' ').slice(0, 900).replace(/%/g, '%25');
  console.log(`::error::${annotation}`);
  if (process.env.GITHUB_STEP_SUMMARY) {
    const volumeReport = err?.volumeReport ? `${err.volumeReport.join('\n')}\n` : '';
    await writeFile(process.env.GITHUB_STEP_SUMMARY, `## Course audio failed\n\n\`\`\`\n${message.slice(0, 4000)}\n\`\`\`\n${volumeReport}`, {
      flag: 'a',
    }).catch(() => {});
  }
  process.exit(1);
});
