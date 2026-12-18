#!/usr/bin/env node
/**
 * Task 47 follow-up: re-record the owner's S1–S4 readings the way the app's
 * browser recorders do, so the eval hears what production hears from Chrome.
 *
 * Every recorder in the app (SpeakingLab, SpeakingFeedbackDetails,
 * ShadowingLab, MediationTask) calls
 *   navigator.mediaDevices.getUserMedia({ audio: true })
 *   new MediaRecorder(stream, { mimeType: 'audio/webm;codecs=opus' })  // first supported of webm;codecs=opus, webm, mp4
 *   recorder.start()
 * with no bitrate, sample-rate or channel settings — Chrome's defaults,
 * including its default voice processing (echo cancellation, noise
 * suppression, auto gain).
 *
 * Here Chromium's fake microphone plays each file (decoded to 48 kHz WAV by
 * ffmpeg) into getUserMedia, and the SAME MediaRecorder code records it in
 * real time. The output is a real Chrome WebM/Opus file.
 *
 * Usage: node chrome-record.mjs <inDir> <outDir>
 * TEST ONLY: never used by the app; the audio is the owner's own reading.
 */
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';

const [inDir, outDir] = process.argv.slice(2).map((p) => resolve(p));
if (!inDir || !outDir) throw new Error('usage: chrome-record.mjs <inDir> <outDir>');
mkdirSync(outDir, { recursive: true });

let chromium;
try { ({ chromium } = await import('playwright')); } catch { ({ chromium } = await import('@playwright/test')); }

// The page code mirrors components/labs/SpeakingLab.tsx exactly.
const PAGE = `<!doctype html><meta charset="utf-8"><script>
window.recordFor = async (ms) => {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const mimeType = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((type) => MediaRecorder.isTypeSupported(type));
  const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
  const chunks = [];
  recorder.ondataavailable = (event) => { if (event.data.size > 0) chunks.push(event.data); };
  const done = new Promise((resolve) => { recorder.onstop = resolve; });
  recorder.start();
  await new Promise((r) => setTimeout(r, ms));
  recorder.stop();
  await done;
  stream.getTracks().forEach((track) => track.stop());
  const settings = stream.getAudioTracks()[0]?.getSettings?.() ?? {};
  const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { base64: btoa(binary), type: blob.type, settings: { sampleRate: settings.sampleRate, channelCount: settings.channelCount, echoCancellation: settings.echoCancellation, noiseSuppression: settings.noiseSuppression, autoGainControl: settings.autoGainControl } };
};
</script>`;

// localhost is a secure context, so getUserMedia is allowed.
const server = createServer((_req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(PAGE); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;

const ffprobe = (file) => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,sample_rate,channels:format=duration,bit_rate,format_name', '-of', 'json', file], { encoding: 'utf8' }));

const report = [];
const inputs = readdirSync(inDir).filter((name) => /^S\d+\.(m4a|mp3|wav|mp4|ogg|flac)$/i.test(name)).sort();
for (const name of inputs) {
  const id = name.replace(extname(name), '');
  const wav = join(tmpdir(), `${id}-fake-mic.wav`);
  // The fake capture device reads 16-bit PCM WAV; 48 kHz is Chrome's capture rate.
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', join(inDir, name), '-ar', '48000', '-ac', '1', '-c:a', 'pcm_s16le', wav]);
  const seconds = Number(ffprobe(wav).format.duration);
  const browser = await chromium.launch({
    ...(process.env.CHROMIUM_EXECUTABLE ? { executablePath: process.env.CHROMIUM_EXECUTABLE } : {}),
    args: [
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-audio-capture=${wav}%noloop`,
      '--autoplay-policy=no-user-gesture-required',
    ],
  });
  try {
    const page = await browser.newPage();
    await page.goto(url);
    // Record the whole reading plus a short tail, as a learner presses stop.
    const result = await page.evaluate((ms) => window.recordFor(ms), Math.round(seconds * 1000) + 800);
    const out = join(outDir, `${id}.webm`);
    writeFileSync(out, Buffer.from(result.base64, 'base64'));
    const probe = ffprobe(out);
    const stream = probe.streams?.[0] ?? {};
    const row = { id, sourceSeconds: Math.round(seconds * 10) / 10, type: result.type, track: result.settings, codec: stream.codec_name, sampleRate: Number(stream.sample_rate), channels: stream.channels, bitRate: Number(probe.format?.bit_rate) || null, bytes: Buffer.byteLength(result.base64, 'base64') };
    // MediaRecorder WebM has no duration header: bitrate from size ÷ source length.
    row.kbps = row.sourceSeconds ? Math.round((row.bytes * 8) / row.sourceSeconds / 100) / 10 : null;
    report.push(row);
    console.log(`${id}: ${row.type}, ${row.codec} ${row.sampleRate} Hz ${row.channels} ch, ~${row.kbps} kbit/s, track ${JSON.stringify(row.track)}`);
  } finally {
    await browser.close();
  }
}
server.close();
writeFileSync(join(outDir, 'recording-report.json'), JSON.stringify(report, null, 2));
if (!report.length) throw new Error(`No S*.m4a/mp3/wav in ${inDir}`);
