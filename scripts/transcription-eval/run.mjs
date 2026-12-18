#!/usr/bin/env node
/**
 * Transcription eval (task 42 · items 2–3, 33). Runs only in CI through the
 * Real-model fixture evaluation workflow (`transcription_eval` input): the
 * Groq key is a GitHub secret and is never used locally.
 *
 * For each script in tests/fixtures/audio/scripts.mjs, find its audio
 * (`S1.*` … in TRANSCRIPTION_AUDIO_DIR, default tests/fixtures/audio), then
 * transcribe it with the OLD settings (the task-34 prompt) and the NEW ones
 * (TRANSCRIPTION_SETTINGS). Same model, language and temperature; only the
 * prompt differs. Reports kept / fixed / changed per scripted error and the
 * word error rate on correct words. Only the scripts' own audio is sent —
 * never a learner recording.
 */
import { createReadStream, existsSync, mkdirSync, readdirSync, writeFileSync, appendFileSync } from 'node:fs';
import { join, extname } from 'node:path';
import Groq from 'groq-sdk';
import { TRANSCRIPTION_SCRIPTS } from '../../tests/fixtures/audio/scripts.mjs';
import { TRANSCRIPTION_SETTINGS } from '../../lib/b1b2/verbatim-transcription.mjs';
import { meetsTarget, scoreTranscript, summarise } from './score.mjs';

/** The task-34 prompt, as it was before task 42 (the "old settings"). */
export const LEGACY_PROMPT = 'Um, er, like, you know. He go to the shop. I have went there before. It was more better. She don\'t like it.';

const AUDIO_EXTENSIONS = new Set(['.m4a', '.mp3', '.wav', '.webm', '.ogg', '.flac', '.mp4', '.mpeg', '.mpga']);
const audioDir = process.env.TRANSCRIPTION_AUDIO_DIR || 'tests/fixtures/audio';
const source = process.env.TRANSCRIPTION_AUDIO_SOURCE || 'unknown';
const outDir = process.env.EVAL_OUT_DIR || 'transcription-eval-results';

if (!process.env.GROQ_API_KEY) throw new Error('GROQ_API_KEY is required (run through the workflow).');
const groq = new Groq({ apiKey: process.env.GROQ_API_KEY, maxRetries: 2 });

function audioFor(id) {
  if (!existsSync(audioDir)) return null;
  const file = readdirSync(audioDir).find((name) => name.replace(extname(name), '') === id && AUDIO_EXTENSIONS.has(extname(name).toLowerCase()));
  return file ? join(audioDir, file) : null;
}

async function transcribe(path, prompt) {
  const result = await groq.audio.transcriptions.create({
    file: createReadStream(path),
    ...TRANSCRIPTION_SETTINGS,
    prompt,
    timestamp_granularities: [...TRANSCRIPTION_SETTINGS.timestamp_granularities],
  });
  return String(result?.text ?? '').trim();
}

const settings = [
  { name: 'old', prompt: LEGACY_PROMPT },
  { name: 'new', prompt: TRANSCRIPTION_SETTINGS.prompt },
];
const rows = [];
for (const script of TRANSCRIPTION_SCRIPTS) {
  const path = audioFor(script.id);
  if (!path) { rows.push({ id: script.id, missing: true }); continue; }
  const row = { id: script.id, label: script.label };
  for (const setting of settings) {
    const transcript = await transcribe(path, setting.prompt);
    row[setting.name] = { transcript, score: scoreTranscript(script, transcript) };
  }
  rows.push(row);
  console.log(`Transcribed ${script.id}`);
}

const done = rows.filter((row) => !row.missing);
const before = summarise(done.map((row) => row.old.score));
const after = summarise(done.map((row) => row.new.score));
const target = meetsTarget(before, after);
const pct = (value) => `${(100 * value).toFixed(1)}%`;
const lines = [
  '# Transcription eval (task 42)',
  '',
  `Audio: **${source}**. Model ${TRANSCRIPTION_SETTINGS.model}, language ${TRANSCRIPTION_SETTINGS.language}, temperature ${TRANSCRIPTION_SETTINGS.temperature}; only the prompt differs.`,
  '',
  '| Setting | Errors kept | Silently fixed | Changed | WER on correct words |',
  '|---|---:|---:|---:|---:|',
  `| old (task-34 prompt) | ${before.kept} | ${before.fixed} | ${before.changed} | ${pct(before.wer)} (${before.errors}/${before.correctWords}) |`,
  `| new (task-42 prompt) | ${after.kept} | ${after.fixed} | ${after.changed} | ${pct(after.wer)} (${after.errors}/${after.correctWords}) |`,
  '',
  `Target (≥2× kept, WER no worse): ${target.pass ? 'met' : 'NOT met'} (doubled: ${target.doubled}, accuracy held: ${target.accuracyHeld}).`,
  '',
  '## Per scripted error',
  '',
  '| Script | Error | Old | New |',
  '|---|---|---|---|',
];
for (const row of rows) {
  if (row.missing) { lines.push(`| ${row.id} | (no audio) | — | — |`); continue; }
  row.old.score.errors.forEach((item, index) => lines.push(`| ${row.id} | ${item.id} | ${item.verdict} | ${row.new.score.errors[index].verdict} |`));
}
lines.push('', '## Transcripts and correct-word differences', '');
for (const row of done) {
  for (const name of ['old', 'new']) {
    lines.push(`**${row.id} ${name}:** ${row[name].transcript}`, '', `Correct-word differences: ${row[name].score.wer.examples.join(', ') || 'none'}`, '');
  }
}
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'transcription.json'), JSON.stringify({ source, before, after, target, rows }, null, 2));
writeFileSync(join(outDir, 'transcription.md'), `${lines.join('\n')}\n`);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n`);
console.log(lines.join('\n'));
if (!done.length) process.exitCode = 1;
