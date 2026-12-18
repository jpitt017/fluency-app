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
