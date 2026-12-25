/**
 * Task 47: Gemini 3.5 Flash-Lite transcription (strict verbatim) with Whisper
 * turbo in parallel for timings, confidence and fallback. Every provider call
 * here is a fake: no network, no key, no audio leaves the test.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  GEMINI_TRANSCRIPTION_MODEL,
  GEMINI_TRANSCRIPTION_SETTINGS,
  GEMINI_VERBATIM_INSTRUCTION,
  GEMINI_VERBATIM_USER,
  geminiMimeType,
  geminiTranscriptionBody,
  isBareTag,
  normaliseGeminiTranscript,
  transcribeGemini,
} from '../../lib/b1b2/verbatim-transcription.mjs';

// ---- item 2: the pinned instruction ---------------------------------------

test('the Gemini instruction is pinned line by line (task 47 · 2)', () => {
  assert.deepEqual(GEMINI_VERBATIM_INSTRUCTION.split('\n'), [
    'You are a verbatim transcriber for an English course. The speaker is a learner of English.',
    'Transcribe exactly what the speaker says, word for word.',
    'Keep every grammar, vocabulary and word-form mistake exactly as spoken (for example "he go", "every days", "we can swimming", "you works").',
    'Never correct, complete or improve anything: do not fix grammar, tense, agreement, plurals, articles or word choice, and do not add missing words.',
    'Keep repetitions and self-corrections as spoken (for example "I go, I went").',
    'Use British spelling (for example "colour", "neighbour", "realise").',
    'Write numbers and times as words, the way they were said (for example "ten o\'clock", "eight", "half past six"), never as digits such as "10:00" or "8".',
    'Leave out hesitation fillers such as "um", "uh", "erm" and "er".',
    'Output only the transcript: no title, no notes, no tags, no quotation marks, no explanation.',
  ]);
  assert.equal(GEMINI_VERBATIM_USER, 'Transcribe this recording exactly, word for word.');
});

test('the Gemini settings: stable model, temperature 0, minimal thinking', () => {
  assert.equal(GEMINI_TRANSCRIPTION_MODEL, 'gemini-3.5-flash-lite');
  assert.doesNotMatch(GEMINI_TRANSCRIPTION_MODEL, /preview|exp/i);
  assert.deepEqual({ ...GEMINI_TRANSCRIPTION_SETTINGS }, { model: 'gemini-3.5-flash-lite', temperature: 0, thinkingLevel: 'minimal' });
  assert.ok(Object.isFrozen(GEMINI_TRANSCRIPTION_SETTINGS));
});

test('the request body sends audio inline with the strict instruction', () => {
  const body = geminiTranscriptionBody({ audioBase64: 'QUJD', mimeType: 'audio/webm' });
  assert.equal(body.systemInstruction.parts[0].text, GEMINI_VERBATIM_INSTRUCTION);
  assert.deepEqual(body.contents[0].parts[0], { inline_data: { mime_type: 'audio/webm', data: 'QUJD' } });
  assert.equal(body.contents[0].parts[1].text, GEMINI_VERBATIM_USER);
  assert.deepEqual(body.generationConfig, { temperature: 0, thinkingConfig: { thinkingLevel: 'minimal' } });
});

test('MIME types: codec parameters dropped, m4a → audio/mp4', () => {
  assert.equal(geminiMimeType({ type: 'audio/webm;codecs=opus' }), 'audio/webm');
  assert.equal(geminiMimeType({ type: 'audio/x-m4a' }), 'audio/mp4');
  assert.equal(geminiMimeType({ type: '', name: 'recording.m4a' }), 'audio/mp4');
  assert.equal(geminiMimeType({ type: '', name: 'recording.ogg' }), 'audio/ogg');
});

function fakeFetch(handler) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    return handler(url, init);
  };
  fn.calls = calls;
  return fn;
}
const okResponse = (payload) => ({ ok: true, status: 200, json: async () => payload });
const clip = new Blob([Buffer.from('fake audio')], { type: 'audio/webm;codecs=opus' });

test('transcribeGemini posts to the stable model with the key in a header, not the URL', async () => {
  const fetchImpl = fakeFetch(() => okResponse({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'He go to school.' }] } }], usageMetadata: { promptTokenCount: 300, candidatesTokenCount: 6 } }));
  const result = await transcribeGemini({ apiKey: 'test-key', file: clip, fetchImpl });
  assert.equal(result.text, 'He go to school.');
  assert.equal(result.finishReason, 'STOP');
  const [{ url, init }] = fetchImpl.calls;
  assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent');
  assert.doesNotMatch(url, /key=/);
  assert.equal(init.headers['x-goog-api-key'], 'test-key');
  const body = JSON.parse(init.body);
  assert.equal(body.contents[0].parts[0].inline_data.data, Buffer.from('fake audio').toString('base64'));
});

test('transcribeGemini ignores thought parts and reports errors by reason only', async () => {
  const withThought = fakeFetch(() => okResponse({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'thinking', thought: true }, { text: 'I go.' }] } }] }));
  assert.equal((await transcribeGemini({ apiKey: 'k', file: clip, fetchImpl: withThought })).text, 'I go.');
  await assert.rejects(transcribeGemini({ file: clip, fetchImpl: withThought }), (error) => error.reason === 'no_key');
  const failing = fakeFetch(() => ({ ok: false, status: 429, json: async () => ({ error: { message: 'secret detail' } }) }));
  await assert.rejects(transcribeGemini({ apiKey: 'k', file: clip, fetchImpl: failing }), (error) => error.reason === 'http_429' && !/secret|k\b/.test(error.message));
  const down = fakeFetch(() => { throw new TypeError('fetch failed'); });
  await assert.rejects(transcribeGemini({ apiKey: 'k', file: clip, fetchImpl: down }), (error) => error.reason === 'network');
});

// ---- item 6: normalising Gemini's text -------------------------------------

test('bare tags are not a transcript; tags are stripped from real text', () => {
  assert.equal(isBareTag('<noise>'), true);
  assert.equal(isBareTag(' [inaudible] '), true);
  assert.equal(isBareTag('<noise> <silence>.'), true);
  assert.equal(isBareTag(''), true);
  assert.equal(isBareTag('I go <noise> to school'), false);
  assert.equal(normaliseGeminiTranscript('"I go <noise> to school\nevery days ."'), 'I go to school every days.');
  // Spelling, numbers and grammar are never changed.
  assert.equal(normaliseGeminiTranscript('my neighbors come at 10:00 in night'), 'my neighbors come at 10:00 in night');
  assert.equal(normaliseGeminiTranscript('I go, I went to the the shop.'), 'I go, I went to the the shop.');
});

// ---- item 3: the provider switch, one shared function -----------------------

import { readFileSync } from 'node:fs';
import {
  FALLBACK_REASONS,
  geminiBudgetMs,
  geminiFallbackReason,
  mapWordConfidences,
  transcribeLearnerAudio,
  transcriptionProvider,
} from '../../lib/b1b2/learner-transcription.mjs';

test('TRANSCRIPTION_PROVIDER: only "gemini" turns Gemini on; default is whisper', () => {
  assert.equal(transcriptionProvider({}), 'whisper');
  assert.equal(transcriptionProvider({ TRANSCRIPTION_PROVIDER: '' }), 'whisper');
  assert.equal(transcriptionProvider({ TRANSCRIPTION_PROVIDER: 'whisper' }), 'whisper');
  assert.equal(transcriptionProvider({ TRANSCRIPTION_PROVIDER: ' Gemini ' }), 'gemini');
  assert.equal(transcriptionProvider({ TRANSCRIPTION_PROVIDER: 'openai' }), 'whisper');
});

test('every learner-recording call site goes through transcribeLearnerAudio()', () => {
  const sites = {
    'src/app/api/speaking/evaluate/route.ts': 'transcribeLearnerAudio({ groq, file: audioFile })',
    'src/app/api/week/speaking/check/route.ts': 'transcribeLearnerAudio({ groq, file: audio })',
    'src/app/api/speaking/part3/turn/route.ts': 'transcribeLearnerAudio({ groq, file: audio })',
    'lib/b1b2/transcription.ts': 'transcribeLearnerAudio({ groq: createGroqClient({ apiKey, totalMs: AI_TIME_LIMITS.transcriptionMs }), file: audio })',
  };
  for (const [file, call] of Object.entries(sites)) {
    const source = readFileSync(file, 'utf8');
    assert.ok(source.includes(call), file);
    assert.doesNotMatch(source, /transcribeVerbatim\(|transcribeGemini\(/, `${file} must not call a provider directly`);
  }
});

/** Fake Groq whose Whisper answer resolves after `delayMs` of fake time. */
function fakeGroq(result, { fail = false } = {}) {
  const calls = [];
  return {
    calls,
    audio: { transcriptions: { create: async (params) => {
      calls.push(params);
      if (fail) throw Object.assign(new Error('groq down'), { status: 503 });
      return result;
    } } },
  };
}

const WHISPER = {
  text: 'He goes to the shop every day.',
  duration: 4.2,
  segments: [{ start: 0, end: 4.2, avg_logprob: -0.2 }],
  words: [
    { word: 'He', start: 0, end: 0.3 },
    { word: 'goes', start: 0.3, end: 0.7, probability: 0.3 },
    { word: 'to', start: 0.7, end: 0.8 },
    { word: 'the', start: 0.8, end: 0.9 },
    { word: 'shop', start: 0.9, end: 1.4, probability: 0.2 },
    { word: 'every', start: 1.4, end: 1.8 },
    { word: 'day', start: 1.8, end: 2.2, probability: 0.9 },
  ],
};
const geminiOk = (text, finishReason = 'STOP') => fakeFetch(() => okResponse({ candidates: [{ finishReason, content: { parts: [{ text }] } }], usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 9 } }));

test('provider whisper: Gemini is never called, Whisper result is returned unchanged', async () => {
  const groq = fakeGroq(WHISPER);
  const fetchImpl = geminiOk('should not be used');
  const logs = [];
  const result = await transcribeLearnerAudio({ groq, file: clip, env: { GEMINI_API_KEY: 'k' }, fetchImpl, log: (e) => logs.push(e) });
  assert.equal(fetchImpl.calls.length, 0);
  assert.equal(groq.calls.length, 1);
  assert.equal(result.text, WHISPER.text);
  assert.equal(result.provider, 'whisper');
  assert.equal(result.fallbackReason, null);
  assert.deepEqual(logs.map((e) => [e.provider, e.reason]), [['whisper', null]]);
});

// ---- item 4: parallel turbo, Gemini text, Whisper timings ----------------

test('provider gemini: both called in parallel; Gemini text, Whisper duration and segments', async () => {
  let resolveWhisper;
  const order = [];
  const groq = { audio: { transcriptions: { create: () => { order.push('whisper'); return new Promise((r) => { resolveWhisper = r; }); } } } };
  const fetchImpl = fakeFetch(() => { order.push('gemini'); return okResponse({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'He go to the shop every days.' }] } }] }); });
  const pending = transcribeLearnerAudio({ groq, file: clip, env: { TRANSCRIPTION_PROVIDER: 'gemini', GEMINI_API_KEY: 'k' }, fetchImpl, log: () => {} });
  // Gemini starts before Whisper has answered: the calls overlap.
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(order.sort(), ['gemini', 'whisper']);
  resolveWhisper(WHISPER);
  const result = await pending;
  assert.equal(result.provider, 'gemini');
  assert.equal(result.text, 'He go to the shop every days.');
  assert.equal(result.duration, 4.2);
  assert.deepEqual(result.segments, WHISPER.segments);
  assert.equal(typeof result.timings.whisperMs, 'number');
  assert.equal(typeof result.timings.geminiMs, 'number');
  assert.ok(result.timings.totalMs >= Math.max(result.timings.whisperMs, result.timings.geminiMs) - 1);
});

test('total time is the slower of the two, not the sum (parallel timings)', async () => {
  let t = 0;
  const now = () => t;
  const groq = { audio: { transcriptions: { create: async () => { await new Promise((r) => setTimeout(r, 10)); t += 500; return WHISPER; } } } };
  const fetchImpl = fakeFetch(async () => { await new Promise((r) => setTimeout(r, 20)); t += 700; return okResponse({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'He go to the shop every day.' }] } }] }); });
  const result = await transcribeLearnerAudio({ groq, file: clip, env: { TRANSCRIPTION_PROVIDER: 'gemini', GEMINI_API_KEY: 'k' }, fetchImpl, now, log: () => {} });
  assert.deepEqual(result.timings, { whisperMs: 500, geminiMs: 1200, totalMs: 1200 });
});

test('confidence is mapped only onto words both providers heard the same', () => {
  const mapped = mapWordConfidences('He go to the shop every days.', WHISPER.words);
  // "go"/"goes" and "days"/"day" differ: no confidence, so never flagged.
  assert.deepEqual(mapped.map((w) => w.word), ['He', 'to', 'the', 'shop', 'every']);
  assert.equal(mapped.find((w) => w.word === 'shop').probability, 0.2);
  assert.equal(mapped.find((w) => w.word === 'shop').start, 0.9);
  assert.equal(mapped.some((w) => /^go/.test(w.word)), false);
  // Case, punctuation and curly apostrophes do not stop a match.
  assert.deepEqual(mapWordConfidences('I don’t KNOW.', [{ word: " don't", start: 0 }, { word: 'know', start: 1 }]).map((w) => w.word), ['don’t', 'KNOW']);
  assert.deepEqual(mapWordConfidences('', WHISPER.words), []);
  assert.deepEqual(mapWordConfidences('He go', undefined), []);
});

test('a pronunciation flag never lands on a word Whisper heard differently', async () => {
  const { flagHardWords } = await import('../../lib/b1b2/pronunciation-flags.mjs');
  const groq = fakeGroq({ ...WHISPER, words: [
    { word: 'I', start: 0, end: 0.2 },
    { word: 'visited', start: 0.2, end: 0.8, probability: 0.1 },
    { word: 'beautiful', start: 0.8, end: 1.4, probability: 0.1 },
    { word: 'museum', start: 1.4, end: 2, probability: 0.1 },
  ], text: 'I visited beautiful museum.' });
  const result = await transcribeLearnerAudio({ groq, file: clip, env: { TRANSCRIPTION_PROVIDER: 'gemini', GEMINI_API_KEY: 'k' }, fetchImpl: geminiOk('I visit beautiful museum.'), log: () => {} });
  const flags = flagHardWords({ result, transcript: result.text, ipaLookup: (word) => `/${word}/`, firstTryUnclear: ['beautiful', 'museum', 'visited', 'visit'] });
  const words = flags.map((f) => f.word);
  assert.ok(words.includes('beautiful'));
  assert.ok(words.includes('museum'));
  assert.equal(words.includes('visited'), false);
  assert.equal(words.includes('visit'), false);
});

test('fluency uses Whisper timing with Gemini word count', async () => {
  const { fluencyFromWhisper } = await import('../../lib/b1b2/speaking-feedback.mjs');
  const result = await transcribeLearnerAudio({ groq: fakeGroq(WHISPER), file: clip, env: { TRANSCRIPTION_PROVIDER: 'gemini', GEMINI_API_KEY: 'k' }, fetchImpl: geminiOk('He go to the the shop every days.'), log: () => {} });
  const fluency = fluencyFromWhisper(result.text, result);
  assert.equal(fluency.seconds, 4.2);
  assert.equal(fluency.wordCount, 8);
});

test('the log has provider, reason, timings and counts — never text or the key', async () => {
  const logs = [];
  await transcribeLearnerAudio({ groq: fakeGroq(WHISPER), file: clip, env: { TRANSCRIPTION_PROVIDER: 'gemini', GEMINI_API_KEY: 'secret-key' }, fetchImpl: geminiOk('He go to the shop every days.'), log: (e) => logs.push(e) });
  const serialised = JSON.stringify(logs);
  assert.doesNotMatch(serialised, /shop|every|secret-key/);
  assert.equal(logs[0].provider, 'gemini');
  assert.equal(logs[0].reason, null);
  assert.equal(logs[0].words, 7);
});

// ---- item 5: fallback to the Whisper turbo transcript -----------------------

const GEMINI_ENV = { TRANSCRIPTION_PROVIDER: 'gemini', GEMINI_API_KEY: 'k' };

async function runFallback({ env = GEMINI_ENV, fetchImpl, whisper = WHISPER, ...rest }) {
  const logs = [];
  const result = await transcribeLearnerAudio({ groq: fakeGroq(whisper), file: clip, env, fetchImpl, log: (e) => logs.push(e), ...rest });
  return { result, logs };
}

test('fallback reasons are a closed list', () => {
  assert.deepEqual([...FALLBACK_REASONS], ['no_key', 'gemini_error', 'timeout', 'empty', 'bare_tag', 'finish_reason', 'too_short']);
});

test('fallback: no Gemini key → Whisper transcript, Gemini not called', async () => {
  const fetchImpl = geminiOk('unused');
  const { result, logs } = await runFallback({ env: { TRANSCRIPTION_PROVIDER: 'gemini' }, fetchImpl });
  assert.equal(fetchImpl.calls.length, 0);
  assert.equal(result.text, WHISPER.text);
  assert.deepEqual(result.words, WHISPER.words);
  assert.equal(result.provider, 'whisper');
  assert.equal(result.fallbackReason, 'no_key');
  assert.deepEqual([logs[0].provider, logs[0].configured, logs[0].reason], ['whisper', 'gemini', 'no_key']);
});

test('fallback: Gemini HTTP error or network failure → gemini_error', async () => {
  const http = await runFallback({ fetchImpl: fakeFetch(() => ({ ok: false, status: 500, json: async () => ({}) })) });
  assert.equal(http.result.fallbackReason, 'gemini_error');
  assert.equal(http.result.text, WHISPER.text);
  const net = await runFallback({ fetchImpl: fakeFetch(() => { throw new TypeError('fetch failed'); }) });
  assert.equal(net.result.fallbackReason, 'gemini_error');
});

test('fallback: empty text, a bare <noise> tag, or finishReason other than STOP', async () => {
  assert.equal((await runFallback({ fetchImpl: geminiOk('') })).result.fallbackReason, 'empty');
  assert.equal((await runFallback({ fetchImpl: geminiOk('<noise>') })).result.fallbackReason, 'bare_tag');
  assert.equal((await runFallback({ fetchImpl: geminiOk('[inaudible]') })).result.fallbackReason, 'bare_tag');
  assert.equal((await runFallback({ fetchImpl: geminiOk('He go to the shop every days.', 'MAX_TOKENS') })).result.fallbackReason, 'finish_reason');
  assert.equal((await runFallback({ fetchImpl: geminiOk('He go to the shop every days.', 'RECITATION') })).result.fallbackReason, 'finish_reason');
  const noCandidate = await runFallback({ fetchImpl: fakeFetch(() => okResponse({ promptFeedback: { blockReason: 'OTHER' } })) });
  assert.equal(noCandidate.result.fallbackReason, 'empty');
  assert.equal(noCandidate.result.text, WHISPER.text);
});

test('fallback: Gemini far shorter than Whisper (under 60% of the words)', async () => {
  // Whisper heard 7 words; 4 is under 60% (4.2).
  assert.equal((await runFallback({ fetchImpl: geminiOk('He go to shop.') })).result.fallbackReason, 'too_short');
  // 5 of 7 is enough.
  assert.equal((await runFallback({ fetchImpl: geminiOk('He go to the shop.') })).result.fallbackReason, null);
  // The share check needs at least 5 Whisper words.
  assert.equal(geminiFallbackReason({ text: 'Yes.', finishReason: 'STOP' }, 'Yes I do.'), null);
  // Tags do not count as words.
  assert.equal(geminiFallbackReason({ text: '<noise> He go <noise>', finishReason: 'STOP' }, WHISPER.text), 'too_short');
});

test('Gemini budget: 6 s up to 60 s, scaled for longer clips, 12 s before the length is known', () => {
  assert.equal(geminiBudgetMs(4), 6000);
  assert.equal(geminiBudgetMs(60), 6000);
  assert.equal(geminiBudgetMs(90), 9000);
  assert.equal(geminiBudgetMs(120), 12000);
  assert.equal(geminiBudgetMs(null), 12000);
  assert.equal(geminiBudgetMs(0), 12000);
});

/** Manual fake timers so the timeout test runs instantly. */
function fakeClock() {
  let t = 0;
  const timers = new Map();
  let id = 0;
  return {
    now: () => t,
    setTimer: (fn, ms) => { id += 1; timers.set(id, { fn, at: t + ms }); return id; },
    clearTimer: (h) => { timers.delete(h); },
    advance(ms) {
      t += ms;
      for (const [h, timer] of [...timers]) if (timer.at <= t) { timers.delete(h); timer.fn(); }
    },
    pending: () => timers.size,
  };
}

test('fallback: Gemini slower than 6 s for a ≤60 s clip is aborted → timeout', async () => {
  const clock = fakeClock();
  let geminiSignal;
  const fetchImpl = fakeFetch((_url, init) => new Promise((_resolve, reject) => {
    geminiSignal = init.signal;
    init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
  }));
  const groq = { audio: { transcriptions: { create: async () => { clock.advance(500); return { ...WHISPER, duration: 40 }; } } } };
  const logs = [];
  const pending = transcribeLearnerAudio({ groq, file: clip, env: GEMINI_ENV, fetchImpl, log: (e) => logs.push(e), ...clock });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(geminiSignal.aborted, false);
  clock.advance(5400); // 5.9 s since start: still inside the 6 s budget.
  assert.equal(geminiSignal.aborted, false);
  clock.advance(200); // 6.1 s.
  const { fallbackReason, text, provider } = await pending;
  assert.equal(geminiSignal.aborted, true);
  assert.deepEqual({ fallbackReason, text, provider }, { fallbackReason: 'timeout', text: WHISPER.text, provider: 'whisper' });
  assert.equal(logs[0].reason, 'timeout');
  assert.equal(clock.pending(), 0);
});

test('a 90 s clip gets a 9 s budget', async () => {
  const clock = fakeClock();
  let geminiSignal;
  let finishGemini;
  const fetchImpl = fakeFetch((_url, init) => new Promise((resolve, reject) => {
    geminiSignal = init.signal;
    finishGemini = () => resolve(okResponse({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'He go to the shop every days.' }] } }] }));
    init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
  }));
  const groq = { audio: { transcriptions: { create: async () => ({ ...WHISPER, duration: 90 }) } } };
  const pending = transcribeLearnerAudio({ groq, file: clip, env: GEMINI_ENV, fetchImpl, log: () => {}, ...clock });
  await new Promise((r) => setTimeout(r, 5));
  clock.advance(8500);
  assert.equal(geminiSignal.aborted, false);
  finishGemini();
  const result = await pending;
  assert.equal(result.provider, 'gemini');
  assert.equal(clock.pending(), 0);
});

test('Whisper fails but Gemini answers: Gemini text, no timings or confidence', async () => {
  const logs = [];
  const result = await transcribeLearnerAudio({ groq: fakeGroq(null, { fail: true }), file: clip, env: GEMINI_ENV, fetchImpl: geminiOk('He go to the shop.'), log: (e) => logs.push(e) });
  assert.equal(result.provider, 'gemini');
  assert.equal(result.text, 'He go to the shop.');
  assert.deepEqual(result.words, []);
  assert.equal(result.duration, null);
  assert.equal(logs[0].whisperOk, false);
});

test('both fail: the Whisper error is thrown (the route answers as before)', async () => {
  await assert.rejects(
    transcribeLearnerAudio({ groq: fakeGroq(null, { fail: true }), file: clip, env: GEMINI_ENV, fetchImpl: geminiOk('<noise>'), log: () => {} }),
    /groq down/,
  );
});

// ---- item 6: format differences are never a fix ----------------------------

import { formatCanonical, isFormatOnlyChange } from '../../lib/b1b2/format-only-change.mjs';
import { diagnoseSpeakingCorrections, speakingCorrectionDropReason } from '../../lib/b1b2/speaking-quality.mjs';

test('time, number and US/British spelling differences are format-only', () => {
  for (const [before, after] of [
    ['10:00', "ten o'clock"],
    ['at 10', "at ten o'clock"],
    ['until 8', 'until eight'],
    ['8:00', 'eight'],
    ['10:30', 'half past ten'],
    ['ten thirty', '10:30'],
    ['7:45', 'quarter to eight'],
    ['6.15', 'quarter past six'],
    ['10 am', 'ten a.m.'],
    ['twenty-five people', '25 people'],
    ['our neighbors', 'our neighbours'],
    ['my favorite color', 'my favourite colour'],
    ['I realized', 'I realised'],
  ]) assert.equal(isFormatOnlyChange(before, after), true, `${before} → ${after}`);
});

test('real fixes are not format-only, even next to a number', () => {
  for (const [before, after] of [
    ['until to eight', 'until eight'],
    ['in night', 'at night'],
    ['at 10:00 in night', "at ten o'clock at night"],
    ['he go', 'he goes'],
    ['every days', 'every day'],
    ['eight', 'nine'],
    ['one friend', 'a friend'],
    ['the size', 'the sise'],
  ]) assert.equal(isFormatOnlyChange(before, after), false, `${before} → ${after}`);
  assert.equal(formatCanonical("At 10:00 o'clock"), 'at 10');
});

test('the speaking validator drops a format-only edit as format_only', () => {
  const transcript = "You mustn't make loud noise after 10:00 because our neighbors work early.";
  assert.equal(speakingCorrectionDropReason({ original: 'after 10:00', corrected_sentence: "after ten o'clock", explanation: 'Write the time in words.' }, transcript), 'format_only');
  assert.equal(speakingCorrectionDropReason({ original: 'our neighbors', corrected_sentence: 'our neighbours', explanation: 'Use British spelling.' }, transcript), 'format_only');
  const diag = diagnoseSpeakingCorrections(transcript, [
    { original: 'after 10:00', corrected_sentence: "after ten o'clock", explanation: 'Time in words.' },
    { original: 'our neighbors', corrected_sentence: 'our neighbours', explanation: 'British spelling.' },
  ]);
  assert.deepEqual(diag.droppedByReason, { format_only: 2 });
});

// ---- store: false on every Gemini request (owner request, task 47) ---------

import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { geminiRequestBody } from '../../scripts/transcription-eval/settings.mjs';
import { createProviderClient } from '../../scripts/real-model-eval/providers.mjs';

test('store: false — the app\'s Gemini transcription request opts out of request storage', async () => {
  assert.equal(geminiTranscriptionBody({ audioBase64: 'QQ==', mimeType: 'audio/webm' }).store, false);
  const fetchImpl = geminiOk('He go to school.');
  await transcribeGemini({ apiKey: 'k', file: clip, fetchImpl });
  assert.equal(JSON.parse(fetchImpl.calls[0].init.body).store, false);
  // Through the shared function too, with fallback and parallel Whisper.
  const shared = geminiOk('He go to the shop every days.');
  await transcribeLearnerAudio({ groq: fakeGroq(WHISPER), file: clip, env: { TRANSCRIPTION_PROVIDER: 'gemini', GEMINI_API_KEY: 'k' }, fetchImpl: shared, log: () => {} });
  assert.equal(JSON.parse(shared.calls[0].init.body).store, false);
});

test('store: false — the transcription eval\'s Gemini requests opt out too', () => {
  for (const strict of [true, false]) {
    for (const thinking of [true, false]) {
      assert.equal(geminiRequestBody({ audioBase64: 'QQ==', mimeType: 'audio/mp4', strict, thinking }).store, false);
    }
  }
});

test('store: false — the task-39 Gemini eval adapter opts out too', async () => {
  const bodies = [];
  const fetchImpl = async (_url, init) => {
    bodies.push(JSON.parse(init.body));
    return { ok: true, status: 200, headers: new Headers(), json: async () => ({ choices: [{ message: { content: '{"corrections":[]}' } }], usage: {} }), text: async () => '' };
  };
  const client = createProviderClient('gemini', { env: { GEMINI_API_KEY: 'k' }, fetchImpl });
  await client.chat.completions.create({ model: 'x', messages: [{ role: 'user', content: 'hi' }], response_format: { type: 'json_object' } }).catch(() => {});
  assert.ok(bodies.length >= 1);
  for (const body of bodies) assert.equal(body.store, false);
});

test('every file that calls the Gemini API is one whose store: false is tested above', () => {
  const checked = new Set([
    'lib/b1b2/verbatim-transcription.mjs',
    'scripts/transcription-eval/settings.mjs',
    'scripts/real-model-eval/providers.mjs',
  ]);
  const found = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      if (name === 'node_modules' || name.startsWith('.')) continue;
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.(?:m?js|ts|tsx)$/.test(name) && /generativelanguage\.googleapis\.com/.test(readFileSync(path, 'utf8'))) found.push(path);
    }
  };
  for (const dir of ['lib', 'src', 'scripts', 'components', 'utils']) walk(dir);
  // A new Gemini caller must send store: false and be added to this list with a test.
  assert.deepEqual(found.filter((path) => !checked.has(path)), []);
  for (const path of checked) assert.match(readFileSync(path, 'utf8'), /store\s*=?\s*:?\s*false/, path);
});
