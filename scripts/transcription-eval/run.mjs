#!/usr/bin/env node
/**
 * Transcription eval (task 42; settings comparison since task 46). TEST ONLY:
 * runs only in CI through the Real-model fixture evaluation workflow
 * (`transcription_eval` input); the keys are GitHub secrets and are never
 * printed. Nothing here changes the app's transcription provider.
 *
 * For each script in tests/fixtures/audio/scripts.mjs, find its audio
 * (`S1.*` … in TRANSCRIPTION_AUDIO_DIR) and transcribe it with every setting
 * in settings.mjs, TRANSCRIPTION_RUNS times (default 3). Only the scripts'
 * own audio — the owner's readings from the draft release, or CI's synthetic
 * voice — is sent. Never a learner recording.
 *
 * Per setting: errors kept / silently fixed / misheard / changed (mean and
 * worst run), word error rate on the correct words, time per file (median and
 * slowest) and the estimated cost per learner per month.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { join, extname } from 'node:path';
import Groq, { toFile } from 'groq-sdk';
import { TRANSCRIPTION_SCRIPTS } from '../../tests/fixtures/audio/scripts.mjs';
import { scoreTranscript } from './score.mjs';
import { callCost, listGeminiModels, mimeFor, PRICES, PRICES_CHECKED, resolveModel, SECONDS_PER_LEARNER_MONTH, SETTINGS, transcribeGemini, transcribeGroq } from './settings.mjs';
import { aggregate, perErrorCell } from './report.mjs';

const AUDIO_EXTENSIONS = new Set(['.m4a', '.mp3', '.wav', '.webm', '.ogg', '.flac', '.mp4', '.mpeg', '.mpga']);
const audioDir = process.env.TRANSCRIPTION_AUDIO_DIR || 'tests/fixtures/audio';
const source = process.env.TRANSCRIPTION_AUDIO_SOURCE || 'unknown';
const outDir = process.env.EVAL_OUT_DIR || 'transcription-eval-results';
const runs = Math.max(1, Number(process.env.TRANSCRIPTION_RUNS) || 3);
const wanted = (process.env.TRANSCRIPTION_SETTING_IDS || '').split(',').map((s) => s.trim()).filter(Boolean);

let settings = SETTINGS.filter((s) => !wanted.length || wanted.includes(s.id));
const skipped = [];
if (!process.env.GROQ_API_KEY) { skipped.push('Groq settings (GROQ_API_KEY missing)'); settings = settings.filter((s) => s.kind !== 'groq'); }
if (!process.env.GEMINI_API_KEY) { skipped.push('Gemini settings (GEMINI_API_KEY missing)'); settings = settings.filter((s) => s.kind !== 'gemini'); }
if (!settings.length) throw new Error('No setting can run: GROQ_API_KEY / GEMINI_API_KEY missing.');

const groq = process.env.GROQ_API_KEY ? new Groq({ apiKey: process.env.GROQ_API_KEY, maxRetries: 2 }) : null;
const geminiModels = process.env.GEMINI_API_KEY ? await listGeminiModels(fetch, process.env.GEMINI_API_KEY).catch(() => []) : [];
for (const setting of settings) setting.resolvedModel = setting.kind === 'gemini' ? resolveModel(setting.model, geminiModels) : setting.model;

function audioFor(id) {
  if (!existsSync(audioDir)) return null;
  const file = readdirSync(audioDir).find((name) => name.replace(extname(name), '') === id && AUDIO_EXTENSIONS.has(extname(name).toLowerCase()));
  return file ? join(audioDir, file) : null;
}

const audio = TRANSCRIPTION_SCRIPTS.map((script) => {
  const path = audioFor(script.id);
  return path ? { script, path, bytes: readFileSync(path), ext: extname(path) } : { script, missing: true };
});
const durations = {};

async function once(setting, item) {
  const started = performance.now();
  if (setting.kind === 'groq') {
    const file = await toFile(item.bytes, `${item.script.id}${item.ext}`);
    const result = await transcribeGroq(groq, file, setting.model);
    const ms = performance.now() - started;
    if (result.duration) durations[item.script.id] = result.duration;
    return { text: result.text, ms, seconds: result.duration };
  }
  const result = await transcribeGemini(fetch, {
    apiKey: process.env.GEMINI_API_KEY,
    model: setting.resolvedModel,
    audioBase64: item.bytes.toString('base64'),
    mimeType: mimeFor(item.ext),
    strict: setting.strict,
  });
  return { text: result.text, ms: performance.now() - started, usage: result.usage, finishReason: result.finishReason, modelVersion: result.modelVersion, thinkingConfig: result.thinkingConfig };
}

const calls = [];
for (let run = 1; run <= runs; run += 1) {
  for (const item of audio) {
    if (item.missing) continue;
    for (const setting of settings) {
      const call = { setting: setting.id, run, script: item.script.id };
      try {
        Object.assign(call, await once(setting, item));
        call.score = scoreTranscript(item.script, call.text);
      } catch (error) {
        call.error = `${error?.status ?? ''} ${error?.code ?? error?.message ?? 'error'}`.trim();
      }
      calls.push(call);
      console.log(`run ${run} ${item.script.id} ${setting.id}: ${call.error ? `FAILED ${call.error}` : `${Math.round(call.ms)} ms`}`);
    }
  }
}
// Audio length: Whisper's own duration; for a Gemini-only run, 25 tokens/s.
for (const call of calls) {
  if (!durations[call.script] && call.usage?.audioTokens) durations[call.script] = call.usage.audioTokens / 25;
}
for (const call of calls) {
  if (call.error) continue;
  const setting = settings.find((s) => s.id === call.setting);
  call.cost = callCost(setting.model, { seconds: call.seconds ?? durations[call.script] ?? 0, usage: call.usage });
}

const scripts = audio.filter((item) => !item.missing).map((item) => item.script);
const results = settings.map((setting) => ({ setting, ...aggregate(calls.filter((c) => c.setting === setting.id), scripts, durations, SECONDS_PER_LEARNER_MONTH) }));

/** Mean Gemini token use per file, so a cost or a delay can be explained. */
function geminiUsageLines() {
  const rows = settings.filter((s) => s.kind === 'gemini').map((setting) => {
    const ok = calls.filter((c) => c.setting === setting.id && !c.error && c.usage);
    if (!ok.length) return null;
    const mean = (key) => Math.round(ok.reduce((sum, c) => sum + c.usage[key], 0) / ok.length);
    const configs = [...new Set(ok.map((c) => c.thinkingConfig))].join(', ');
    const finishes = [...new Set(ok.map((c) => c.finishReason ?? '?'))].join(', ');
    return `| ${setting.id} | ${mean('audioTokens')} | ${mean('textInputTokens')} | ${mean('outputTokens')} | ${mean('thoughtTokens')} | ${configs} | ${finishes} |`;
  }).filter(Boolean);
  if (!rows.length) return [];
  return ['', '### Gemini token use per file (mean)', '', '| Setting | Audio tokens | Text input tokens | Output tokens | Thinking tokens | Thinking config | Finish reasons |', '|---|---:|---:|---:|---:|---|---|', ...rows];
}

const pct = (v) => (v == null ? '—' : `${(100 * v).toFixed(1)}%`);
const sec = (ms) => (ms == null ? '—' : `${(ms / 1000).toFixed(2)} s`);
const usd = (v) => (v == null ? '—' : `$${v < 0.01 ? v.toFixed(4) : v.toFixed(3)}`);
const one = (v) => (v == null ? '—' : Number.isInteger(v) ? String(v) : v.toFixed(1));
const totalSeconds = scripts.reduce((sum, s) => sum + (durations[s.id] ?? 0), 0);
const lines = [
  '# Transcription settings comparison (task 46)',
  '',
  `Audio: **${source}** — ${scripts.map((s) => `${s.id} ${durations[s.id] ? `${durations[s.id].toFixed(1)} s` : '?'}`).join(', ')} (${totalSeconds.toFixed(0)} s, ${scripts.reduce((n, s) => n + s.errors.length, 0)} scripted errors). ${runs} run(s) per setting. Test only: the app still uses Groq whisper-large-v3-turbo.`,
  '',
  `Models answered: ${settings.map((s) => `${s.id} = \`${s.resolvedModel}\``).join(', ')}.${geminiModels.length ? '' : (settings.some((s) => s.kind === 'gemini') ? ' (Gemini model list unavailable; ids used as written.)' : '')}`,
  ...(skipped.length ? ['', `Skipped: ${skipped.join('; ')}.`] : []),
  '',
  '| Setting | Kept (mean) | Kept (worst run) | Silently fixed (mean / worst) | Misheard (mean / worst) | Changed (mean / worst) | WER on correct words (mean / worst) | Time per file (median / slowest) | Failed calls | Est. cost per learner per month |',
  '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
];
for (const r of results) {
  const total = scripts.reduce((n, s) => n + s.errors.length, 0);
  lines.push(`| ${r.setting.label} | ${one(r.mean.kept)}/${total} | ${one(r.worst?.kept)}/${total} | ${one(r.mean.fixed)} / ${one(r.worstOf.fixed)} | ${one(r.mean.misheard)} / ${one(r.worstOf.misheard)} | ${one(r.mean.changed)} / ${one(r.worstOf.changed)} | ${pct(r.mean.wer)} / ${pct(r.worstOf.wer)} | ${sec(r.medianMs)} / ${sec(r.maxMs)} | ${r.failures} | ${usd(r.costPerLearnerMonth)} |`);
}
lines.push(
  '',
  `"Worst run" = the run with the fewest errors kept; the other worst columns are the worst value over the runs. Cost: measured per call (Whisper: audio length × list price, ≥10 s; Gemini: the API's own token counts × list price), scaled to 20 min of speaking a week (${Math.round(SECONDS_PER_LEARNER_MONTH / 60)} min a month). Prices checked ${PRICES_CHECKED}: ${Object.entries(PRICES).map(([model, p]) => `${model} ${p.perHour ? `$${p.perHour}/h` : `$${p.audioPerM}/1M audio in, $${p.outputPerM}/1M out`}`).join('; ')}.`,
  ...geminiUsageLines(),
  '',
  '## Per scripted error',
  '',
  `Each cell is the verdict over the ${runs} run(s); "kept×3" means kept every time.`,
  '',
  `| Script | Error | ${settings.map((s) => s.id).join(' | ')} |`,
  `|---|---|${settings.map(() => '---').join('|')}|`,
);
for (const script of scripts) {
  for (const error of script.errors) {
    lines.push(`| ${script.id} | ${error.id} | ${settings.map((s) => perErrorCell(calls.filter((c) => c.setting === s.id && c.script === script.id), error.id)).join(' | ')} |`);
  }
}
lines.push('', '## Transcripts (run 1) and run-to-run variation', '');
for (const setting of settings) {
  lines.push(`### ${setting.label}`, '');
  for (const script of scripts) {
    const mine = calls.filter((c) => c.setting === setting.id && c.script === script.id);
    const first = mine.find((c) => !c.error);
    const distinct = new Set(mine.filter((c) => !c.error).map((c) => c.text)).size;
    lines.push(`**${script.id}** (${distinct} distinct transcript(s) over ${mine.length} run(s)${mine.some((c) => c.error) ? `; failures: ${mine.filter((c) => c.error).map((c) => c.error).join(', ')}` : ''}): ${first ? first.text : '(no transcript)'}`, '');
    if (first) lines.push(`Correct-word differences: ${first.score.wer.examples.join(', ') || 'none'}`, '');
    if (distinct > 1) {
      for (const c of mine.filter((c) => !c.error && c.text !== first.text)) lines.push(`Run ${c.run} differs: ${c.text}`, '');
    }
  }
}
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'transcription.json'), JSON.stringify({ source, runs, durations, settings, results: results.map(({ setting, ...rest }) => ({ setting: setting.id, ...rest })), calls }, null, 2));
writeFileSync(join(outDir, 'transcription.md'), `${lines.join('\n')}\n`);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n`);
console.log(lines.join('\n'));
if (!scripts.length || calls.every((c) => c.error)) process.exitCode = 1;
