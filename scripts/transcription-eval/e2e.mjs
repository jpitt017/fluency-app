#!/usr/bin/env node
/**
 * Task 47 · item 11: END-TO-END real-voice check. TEST ONLY — runs in CI from
 * the Real-model fixture evaluation workflow (`transcription_e2e` input).
 *
 * For each of the owner's S1–S4 readings (draft release
 * `transcription-eval-audio`; never a learner recording), and for each
 * provider (`whisper`, `gemini`), TRANSCRIPTION_RUNS times:
 *
 *   1. transcribeLearnerAudio() — the app's own shared function, with
 *      TRANSCRIPTION_PROVIDER set for the call (gemini = Gemini + Whisper turbo
 *      in parallel, with the production fallback rules);
 *   2. evaluateSpeakingTranscript() — the app's full speaking feedback
 *      (correction passes, validators, verifier, Better, "Fix these");
 *   3. score: scripted errors present in the transcript, shown in "Fix these",
 *      fixed in Better, Better edits outside every scripted error (candidate
 *      false corrections, listed for review), and time to feedback.
 *
 * Part 3 latency: S3 (a Part 3 turn) is also sent through the Part 3 partner
 * (composePart3PartnerReply, as /api/speaking/part3/turn does); the turn time
 * is transcription + partner reply.
 *
 * Gemini MIME check: each file is converted to WebM/Opus (what Chrome's
 * MediaRecorder sends) with ffmpeg, when available, and sent to Gemini once.
 *
 * Keys come from the environment and are never printed. The audio is the
 * owner's own reading of the scripts, sent only to Groq and Google.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, extname } from 'node:path';
import { tmpdir } from 'node:os';
import Groq, { toFile } from 'groq-sdk';
import { TRANSCRIPTION_SCRIPTS } from '../../tests/fixtures/audio/scripts.mjs';
import { scoreTranscript } from './score.mjs';
import { mimeFor } from './settings.mjs';
import { matchExpected, normalize, outsideExpectedEdits } from '../real-model-eval/matcher.mjs';
import { transcribeLearnerAudio } from '../../lib/b1b2/learner-transcription.mjs';
import { transcribeGemini } from '../../lib/b1b2/verbatim-transcription.mjs';
import { evaluateSpeakingTranscript } from '../../lib/b1b2/speaking-evaluation.ts';
import { sanitizeLearnerText, wrapLearnerSubmission } from '../../lib/b1b2/prompt-guard.ts';
import { buildPartnerSystemPrompt } from '../../lib/b1b2/partner-prompt.mjs';
import { requestPartnerWithFallback, PARTNER_MODEL } from '../../lib/b1b2/partner-completion.mjs';
import { composePart3PartnerReply } from '../../lib/b1b2/part3-partner-reply.mjs';
import { part3QualityFixture } from '../../tests/fixtures/speaking/part3-quality.mjs';
import syllabus from '../../supabase-b1-b2/content/curriculum/two-stage-syllabus.json' with { type: 'json' };

const AUDIO_EXTENSIONS = new Set(['.m4a', '.mp3', '.wav', '.webm', '.ogg', '.flac', '.mp4']);
const audioDir = process.env.TRANSCRIPTION_AUDIO_DIR || 'tests/fixtures/audio';
const source = process.env.TRANSCRIPTION_AUDIO_SOURCE || 'unknown';
const outDir = process.env.EVAL_OUT_DIR || 'transcription-e2e-results';
const runs = Math.max(1, Number(process.env.TRANSCRIPTION_RUNS) || 3);
const PROVIDERS = ['whisper', 'gemini'];

if (!process.env.GROQ_API_KEY) throw new Error('GROQ_API_KEY missing.');
if (!process.env.GEMINI_API_KEY) console.log('GEMINI_API_KEY missing: the gemini rows will all fall back (no_key).');

const groq = new Groq({ apiKey: process.env.GROQ_API_KEY, maxRetries: 4 });

/** How each script is set as a task (the S-file labels in scripts.mjs). */
const TASKS = {
  S1: { week: 3, partLabel: 'Part 1: Questions about you (~1 min)', prompt: 'Do you help with jobs at home? Tell me about the rules at your old school.' },
  S2: { week: 3, partLabel: 'Part 2: Long turn (60–90 seconds)', prompt: 'A new flatmate is moving in. Welcome them and explain the house rules, something optional, your advice, and ask them a question.' },
  S3: { week: 2, partLabel: 'Part 3: Discuss and decide (~3 min)', prompt: 'Choose a day trip for your class.' },
  S4: { week: 3, partLabel: 'Part 4: Follow-up questions (~2 min)', prompt: 'Are strict rules helpful? Should workplaces have strict dress codes?' },
};
const mainGrammar = (week) => syllabus.weeks.find((w) => Number(w.number) === week)?.mainGrammar ?? null;

function audioFor(id) {
  if (!existsSync(audioDir)) return null;
  const file = readdirSync(audioDir).find((name) => name.replace(extname(name), '') === id && AUDIO_EXTENSIONS.has(extname(name).toLowerCase()));
  return file ? join(audioDir, file) : null;
}

const items = TRANSCRIPTION_SCRIPTS.map((script) => {
  const path = audioFor(script.id);
  return path ? { script, path, bytes: readFileSync(path), ext: extname(path) } : null;
}).filter(Boolean);
if (!items.length) throw new Error(`No S1–S4 audio in ${audioDir}.`);

async function fileFor(item) {
  const file = await toFile(item.bytes, `${item.script.id}${item.ext}`, { type: mimeFor(item.ext) });
  return file;
}

const isFunctionWord = new Set(['the', 'a', 'an', 'to', 'of', 'in', 'on', 'at', 'for', 'and', 'is', 'are', 'i', 'you', 'we', 'it']);
/** A "Fix these" item names this scripted error when its before-words sit inside the error phrase, or cover the error's core. */
function fixNamesError(fix, error) {
  const before = normalize(fix.before);
  const kept = normalize(error.kept);
  const core = normalize(error.id.replace(/\(.*?\)/g, ''));
  if (!before) return false;
  if (` ${kept} `.includes(` ${before} `) && before.split(' ').some((w) => !isFunctionWord.has(w))) return true;
  return ` ${before} `.includes(` ${core} `);
}

async function feedbackFor(provider, item, run) {
  const started = performance.now();
  const logs = [];
  const transcription = await transcribeLearnerAudio({
    groq,
    file: await fileFor(item),
    env: { TRANSCRIPTION_PROVIDER: provider, GEMINI_API_KEY: process.env.GEMINI_API_KEY },
    log: (entry) => logs.push(entry),
  });
  const transcribedAt = performance.now();
  const transcript = sanitizeLearnerText(transcription.text ?? '', 4000).text;
  const task = TASKS[item.script.id];
  const evaluation = await evaluateSpeakingTranscript({
    groq,
    supabase: null,
    transcript,
    prompt: task.prompt,
    targetPhrase: '',
    weekNumber: task.week,
    weekGrammar: mainGrammar(task.week),
    partLabel: task.partLabel,
  });
  const finished = performance.now();
  const validated = evaluation.validated ?? {};
  const better = validated.wordsToBetter?.text ?? '';
  const fixes = Array.isArray(validated.tryTwoFixes) ? validated.tryTwoFixes : [];
  const asr = scoreTranscript(item.script, transcript);
  const errors = item.script.errors.map((error) => {
    const inTranscript = asr.errors.find((e) => e.id === error.id)?.verdict ?? 'changed';
    const present = inTranscript === 'kept';
    const [match] = matchExpected(better, [{ wrong: error.kept, accepted: error.fixed }]);
    const keptInBetter = Boolean(better) && ` ${normalize(better)} `.includes(` ${normalize(error.kept)} `);
    return {
      id: error.id,
      inTranscript,
      inFixThese: present && fixes.some((fix) => fixNamesError(fix, error)),
      fixedInBetter: present && match.found,
      // Present, not left as is, but not one of the listed accepted forms: judged by hand.
      rewrittenInBetter: present && Boolean(better) && !match.found && !keptInBetter,
    };
  });
  const expected = item.script.errors.map((error) => ({ wrong: error.kept, accepted: error.fixed }));
  const outside = better ? outsideExpectedEdits(transcript, better, expected) : [];
  return {
    provider,
    run,
    script: item.script.id,
    providerUsed: transcription.provider,
    fallbackReason: transcription.fallbackReason,
    transcriptionMs: Math.round(transcribedAt - started),
    feedbackMs: Math.round(finished - started),
    timings: transcription.timings,
    transcript,
    better,
    fixThese: fixes.map((fix) => ({ before: fix.before, after: fix.after })),
    errors,
    counts: {
      inTranscript: errors.filter((e) => e.inTranscript === 'kept').length,
      inFixThese: errors.filter((e) => e.inFixThese).length,
      fixedInBetter: errors.filter((e) => e.fixedInBetter).length,
      rewrittenInBetter: errors.filter((e) => e.rewrittenInBetter).length,
      outsideEdits: outside.length,
    },
    outsideEdits: outside,
    logs,
  };
}

/** One Part 3 turn: transcription + partner reply, as the turn route does it. */
async function part3Turn(provider, item) {
  const started = performance.now();
  const transcription = await transcribeLearnerAudio({
    groq,
    file: await fileFor(item),
    env: { TRANSCRIPTION_PROVIDER: provider, GEMINI_API_KEY: process.env.GEMINI_API_KEY },
    log: () => {},
  });
  const transcript = sanitizeLearnerText(transcription.text ?? '', 4000).text;
  const transcribedAt = performance.now();
  const options = part3QualityFixture.options;
  const decisionTask = 'Agree on one place for the class day trip.';
  const scenario = 'Choose a day trip for a group.';
  const systemPrompt = buildPartnerSystemPrompt({ week: 2, scenario, targetPhrase: "I think · That's a good point, but · So, shall we go with", discussOptions: options, discussDecision: decisionTask });
  const messages = [{ role: 'assistant', content: 'Which place should we choose for the class trip?' }];
  const composed = await composePart3PartnerReply({
    complete: async (systemContent, history) => {
      const result = await requestPartnerWithFallback((params) => groq.chat.completions.create(params), {
        model: PARTNER_MODEL,
        messages: [
          { role: 'system', content: systemContent },
          ...history.map((m) => ({ role: m.role, content: m.role === 'assistant' ? m.content : wrapLearnerSubmission(m.content) })),
          { role: 'user', content: wrapLearnerSubmission(transcript) },
        ],
        temperature: 0.65,
        max_completion_tokens: 1024,
        reasoning_effort: 'low',
        include_reasoning: false,
      });
      return { text: result.completion.choices[0]?.message?.content ?? '', fallbackUsed: result.fallbackUsed };
    },
    systemPrompt,
    learnerTurn: transcript,
    messages,
    options,
    decisionTask,
    scenario,
    week: 2,
    countsAsEnglish: true,
  });
  const finished = performance.now();
  return {
    provider,
    providerUsed: transcription.provider,
    fallbackReason: transcription.fallbackReason,
    transcriptionMs: Math.round(transcribedAt - started),
    partnerMs: Math.round(finished - transcribedAt),
    turnMs: Math.round(finished - started),
    learnerWordsReachedPartner: transcript.split(/\s+/).filter(Boolean).length,
    replySource: composed.source,
  };
}

/** Gemini on WebM/Opus, as Chrome records it (ffmpeg needed). */
async function webmCheck(item) {
  try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); } catch { return { script: item.script.id, skipped: 'ffmpeg not available' }; }
  const dir = join(tmpdir(), 'task47-webm');
  mkdirSync(dir, { recursive: true });
  const out = join(dir, `${item.script.id}.webm`);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', item.path, '-c:a', 'libopus', '-b:a', '32k', out]);
  const blob = new Blob([readFileSync(out)], { type: 'audio/webm;codecs=opus' });
  const started = performance.now();
  try {
    const result = await transcribeGemini({ apiKey: process.env.GEMINI_API_KEY, file: blob });
    const score = scoreTranscript(item.script, result.text);
    return { script: item.script.id, ok: true, ms: Math.round(performance.now() - started), finishReason: result.finishReason, kept: score.counts.kept, total: item.script.errors.length };
  } catch (error) {
    return { script: item.script.id, ok: false, reason: error?.reason ?? 'error' };
  }
}

const calls = [];
for (let run = 1; run <= runs; run += 1) {
  for (const item of items) {
    // Alternate the order so neither provider always goes first into Groq's rate limit.
    const order = (run + items.indexOf(item)) % 2 ? PROVIDERS : [...PROVIDERS].reverse();
    for (const provider of order) {
      try {
        const call = await feedbackFor(provider, item, run);
        calls.push(call);
        console.log(`run ${run} ${item.script.id} ${provider}: used ${call.providerUsed}${call.fallbackReason ? ` (${call.fallbackReason})` : ''}, ${call.feedbackMs} ms; transcript ${call.counts.inTranscript}, fix-these ${call.counts.inFixThese}, better ${call.counts.fixedInBetter}, outside ${call.counts.outsideEdits}`);
      } catch (error) {
        calls.push({ provider, run, script: item.script.id, error: `${error?.status ?? ''} ${error?.reason ?? error?.name ?? 'error'}`.trim() });
        console.log(`run ${run} ${item.script.id} ${provider}: FAILED ${error?.status ?? ''} ${error?.reason ?? error?.name ?? ''}`);
      }
    }
  }
}

const part3 = [];
const s3 = items.find((item) => item.script.id === 'S3');
if (s3) {
  for (let run = 1; run <= runs; run += 1) {
    for (const provider of run % 2 ? PROVIDERS : [...PROVIDERS].reverse()) {
      try { part3.push({ run, ...(await part3Turn(provider, s3)) }); } catch (error) { part3.push({ run, provider, error: `${error?.status ?? ''} ${error?.name ?? 'error'}`.trim() }); }
    }
  }
}

const skipWebm = process.env.E2E_SKIP_WEBM_CHECK === '1' ? 'the input is already Chrome WebM' : (!process.env.GEMINI_API_KEY ? 'GEMINI_API_KEY missing' : null);
const webm = skipWebm ? [{ skipped: skipWebm }] : [];
if (!skipWebm) for (const item of items) webm.push(await webmCheck(item));

// ---- report -------------------------------------------------------------
const median = (values) => {
  const sorted = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};
const max = (values) => (values.length ? Math.max(...values) : null);
const mean = (values) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);
const one = (v) => (v == null ? '—' : Number.isInteger(v) ? String(v) : v.toFixed(1));
const sec = (ms) => (ms == null ? '—' : `${(ms / 1000).toFixed(2)} s`);
const total = (script) => script.errors.length;

const lines = [
  '# Task 47 · end-to-end real-voice check (full speaking feedback)',
  '',
  `Audio: **${source}**. ${runs} run(s) per provider per script. "whisper" = Groq turbo only (production today); "gemini" = Gemini 3.5 Flash-Lite + Whisper turbo in parallel with fallback (TRANSCRIPTION_PROVIDER=gemini). Both then run the app's full speaking feedback (evaluateSpeakingTranscript).`,
  '',
  'Columns (mean over runs): scripted errors **in the transcript** (kept as spoken); **in "Fix these"** (a try-2 fix names the error; at most 3 a take); **fixed in Better** (the error is gone and an accepted correct form is there); **rewritten** (error present and changed in Better, but not to a listed form — reviewed by hand); **outside edits** (Better changes touching no scripted error — candidate false corrections, listed below for review); **time to feedback** (transcription + full feedback, median / slowest).',
  '',
  '| Script | Provider | In transcript | In Fix these | Fixed in Better | Rewritten (review) | Outside edits (review) | Time to feedback (median / slowest) | Fallbacks |',
  '|---|---|---:|---:|---:|---:|---:|---:|---|',
];
const summary = {};
for (const item of items) {
  for (const provider of PROVIDERS) {
    const mine = calls.filter((c) => c.provider === provider && c.script === item.script.id && !c.error);
    const failed = calls.filter((c) => c.provider === provider && c.script === item.script.id && c.error).length;
    const m = (key) => mean(mine.map((c) => c.counts[key]));
    const fallbacks = mine.filter((c) => provider === 'gemini' && c.providerUsed !== 'gemini').map((c) => c.fallbackReason);
    lines.push(`| ${item.script.id} | ${provider} | ${one(m('inTranscript'))}/${total(item.script)} | ${one(m('inFixThese'))} | ${one(m('fixedInBetter'))}/${total(item.script)} | ${one(m('rewrittenInBetter'))} | ${one(m('outsideEdits'))} | ${sec(median(mine.map((c) => c.feedbackMs)))} / ${sec(max(mine.map((c) => c.feedbackMs)))} | ${fallbacks.length ? fallbacks.join(', ') : '0'}${failed ? `; ${failed} failed` : ''} |`);
  }
}
const totalErrors = items.reduce((n, item) => n + total(item.script), 0);
lines.push('', '## Totals (all scripts; mean per run, worst run in brackets)', '', '| Provider | In transcript | In Fix these | Fixed in Better | Rewritten (review) | Outside edits (review) | Time to feedback, all calls (median / slowest) | Transcription only (median / slowest) | Gemini used / fell back |', '|---|---:|---:|---:|---:|---:|---:|---:|---|');
for (const provider of PROVIDERS) {
  const perRun = Array.from({ length: runs }, (_, i) => calls.filter((c) => c.provider === provider && c.run === i + 1 && !c.error));
  const sum = (list, key) => list.reduce((n, c) => n + c.counts[key], 0);
  const cell = (key, worstIsMax = false) => {
    const values = perRun.map((list) => sum(list, key));
    const worst = worstIsMax ? Math.max(...values) : Math.min(...values);
    return `${one(mean(values))} (${worst})`;
  };
  const mine = calls.filter((c) => c.provider === provider && !c.error);
  const used = mine.filter((c) => c.providerUsed === 'gemini').length;
  const reasons = mine.filter((c) => provider === 'gemini' && c.providerUsed !== 'gemini').reduce((acc, c) => { acc[c.fallbackReason] = (acc[c.fallbackReason] ?? 0) + 1; return acc; }, {});
  summary[provider] = { feedbackMedianMs: median(mine.map((c) => c.feedbackMs)), used, reasons };
  lines.push(`| ${provider} | ${cell('inTranscript')}/${totalErrors} | ${cell('inFixThese')} | ${cell('fixedInBetter')}/${totalErrors} | ${cell('rewrittenInBetter')} | ${cell('outsideEdits', true)} | ${sec(median(mine.map((c) => c.feedbackMs)))} / ${sec(max(mine.map((c) => c.feedbackMs)))} | ${sec(median(mine.map((c) => c.transcriptionMs)))} / ${sec(max(mine.map((c) => c.transcriptionMs)))} | ${provider === 'gemini' ? `${used} / ${mine.length - used}${Object.keys(reasons).length ? ` (${Object.entries(reasons).map(([k, v]) => `${k}×${v}`).join(', ')})` : ''}` : '—'} |`);
}
if (summary.whisper?.feedbackMedianMs != null && summary.gemini?.feedbackMedianMs != null) {
  lines.push('', `Median time-to-feedback difference (gemini − whisper): **${((summary.gemini.feedbackMedianMs - summary.whisper.feedbackMedianMs) / 1000).toFixed(2)} s** (target ≤ +1.5 s). The feedback step's own time varies with Groq load; the transcription-only column isolates the provider.`);
}

lines.push('', '## Part 3 partner turn (S3 as one turn: transcription + partner reply)', '', '| Provider | Turns | Gemini used | Transcription (median / slowest) | Partner reply (median / slowest) | Whole turn (median / slowest) |', '|---|---:|---:|---:|---:|---:|');
for (const provider of PROVIDERS) {
  const mine = part3.filter((t) => t.provider === provider && !t.error);
  lines.push(`| ${provider} | ${mine.length}${part3.some((t) => t.provider === provider && t.error) ? ' (+failed)' : ''} | ${mine.filter((t) => t.providerUsed === 'gemini').length} | ${sec(median(mine.map((t) => t.transcriptionMs)))} / ${sec(max(mine.map((t) => t.transcriptionMs)))} | ${sec(median(mine.map((t) => t.partnerMs)))} / ${sec(max(mine.map((t) => t.partnerMs)))} | ${sec(median(mine.map((t) => t.turnMs)))} / ${sec(max(mine.map((t) => t.turnMs)))} |`);
}

lines.push('', '## Gemini on WebM/Opus (what Chrome records)', '', '| Script | Accepted | Time | Finish | Errors kept |', '|---|---|---:|---|---:|');
for (const row of webm) lines.push(row.skipped ? `| ${row.script ?? '—'} | skipped: ${row.skipped} | | | |` : `| ${row.script} | ${row.ok ? 'yes' : `no (${row.reason})`} | ${row.ok ? sec(row.ms) : '—'} | ${row.finishReason ?? '—'} | ${row.ok ? `${row.kept}/${row.total}` : '—'} |`);

lines.push('', '## Per scripted error (over runs: T = in transcript, F = in Fix these, B = fixed in Better, R = rewritten)', '', `| Script | Error | ${PROVIDERS.join(' | ')} |`, `|---|---|${PROVIDERS.map(() => '---').join('|')}|`);
for (const item of items) {
  for (const error of item.script.errors) {
    const cells = PROVIDERS.map((provider) => {
      const mine = calls.filter((c) => c.provider === provider && c.script === item.script.id && !c.error).map((c) => c.errors.find((e) => e.id === error.id));
      const count = (fn) => mine.filter(fn).length;
      return `T${count((e) => e.inTranscript === 'kept')} F${count((e) => e.inFixThese)} B${count((e) => e.fixedInBetter)} R${count((e) => e.rewrittenInBetter)}`;
    });
    lines.push(`| ${item.script.id} | ${error.id} | ${cells.join(' | ')} |`);
  }
}

lines.push('', '## Edits outside the scripted errors (candidate false corrections — review each)', '');
for (const provider of PROVIDERS) {
  const seen = new Map();
  for (const call of calls.filter((c) => c.provider === provider && !c.error)) {
    for (const edit of call.outsideEdits) {
      const key = `${call.script}\u0000${edit.before}\u0000${edit.after}`;
      seen.set(key, { ...edit, script: call.script, runs: [...(seen.get(key)?.runs ?? []), call.run] });
    }
  }
  lines.push(`### ${provider} (${seen.size} distinct)`, '');
  for (const edit of seen.values()) lines.push(`- ${edit.script} (run ${edit.runs.join(', ')}): "${edit.before}" → "${edit.after}"`);
  if (!seen.size) lines.push('- none');
  lines.push('');
}

lines.push('## Run 1 transcripts, Fix these and Better', '');
for (const call of calls.filter((c) => c.run === 1 && !c.error)) {
  lines.push(`**${call.script} · ${call.provider}** (used ${call.providerUsed}${call.fallbackReason ? `, ${call.fallbackReason}` : ''}; ${sec(call.feedbackMs)})`, '', `Transcript: ${call.transcript}`, '', `Fix these: ${call.fixThese.map((f) => `"${f.before}" → "${f.after}"`).join('; ') || 'none'}`, '', `Better: ${call.better || '(none)'}`, '');
}

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'e2e.json'), JSON.stringify({ source, runs, calls: calls.map(({ logs, ...rest }) => ({ ...rest, logs })), part3, webm }, null, 2));
writeFileSync(join(outDir, 'e2e.md'), `${lines.join('\n')}\n`);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n`);
console.log(lines.join('\n'));
if (calls.every((c) => c.error)) process.exitCode = 1;
