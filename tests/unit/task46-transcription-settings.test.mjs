import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TRANSCRIPTION_SCRIPTS } from '../fixtures/audio/scripts.mjs';
import { TRANSCRIPTION_SETTINGS } from '../../lib/b1b2/verbatim-transcription.mjs';
import { scoreTranscript } from '../../scripts/transcription-eval/score.mjs';
import { aggregate, perErrorCell } from '../../scripts/transcription-eval/report.mjs';
import {
  callCost, GEMINI_STRICT_INSTRUCTION, geminiRequestBody, parseGeminiResponse, resolveModel,
  SECONDS_PER_LEARNER_MONTH, SETTINGS, transcribeGemini, transcribeGroq,
} from '../../scripts/transcription-eval/settings.mjs';

test('the app never imports the eval; Whisper turbo stays the default provider (task 47)', () => {
  assert.equal(TRANSCRIPTION_SETTINGS.model, 'whisper-large-v3-turbo');
  for (const file of ['lib/b1b2/verbatim-transcription.mjs', 'lib/b1b2/learner-transcription.mjs', 'lib/b1b2/transcription.ts']) {
    assert.doesNotMatch(readFileSync(file, 'utf8'), /transcription-eval/i, file);
  }
  // Task 47 adds Gemini behind TRANSCRIPTION_PROVIDER; unset means Whisper.
  assert.match(readFileSync('lib/b1b2/learner-transcription.mjs', 'utf8'), /=== 'gemini' \? 'gemini' : 'whisper'/);
});

test('settings: turbo, large-v3, two strict Gemini models and one plain Gemini variant', () => {
  assert.deepEqual(SETTINGS.map((s) => [s.id, s.model, s.strict ?? null]), [
    ['turbo', 'whisper-large-v3-turbo', null],
    ['large-v3', 'whisper-large-v3', null],
    ['gemini-lite-strict', 'gemini-3.5-flash-lite', true],
    ['gemini-flash-strict', 'gemini-3.8-flash', true],
    ['gemini-lite-plain', 'gemini-3.5-flash-lite', false],
  ]);
});

test('Whisper large-v3 gets the same verbatim prompt; only the model differs', async () => {
  const sent = [];
  const groq = { audio: { transcriptions: { create: async (body) => { sent.push(body); return { text: ' hi ', duration: 12.5 }; } } } };
  assert.deepEqual(await transcribeGroq(groq, 'FILE', 'whisper-large-v3'), { text: 'hi', duration: 12.5 });
  const { file, model, ...rest } = sent[0];
  assert.equal(file, 'FILE');
  assert.equal(model, 'whisper-large-v3');
  assert.deepEqual({ ...rest, model: TRANSCRIPTION_SETTINGS.model }, { ...TRANSCRIPTION_SETTINGS, timestamp_granularities: ['word', 'segment'] });
});

test('Gemini body: audio inline, temperature 0, strict system instruction only on the strict variant', () => {
  const strict = geminiRequestBody({ audioBase64: 'AAA', mimeType: 'audio/mp4', strict: true });
  assert.deepEqual(strict.contents[0].parts[0], { inline_data: { mime_type: 'audio/mp4', data: 'AAA' } });
  assert.equal(strict.generationConfig.temperature, 0);
  assert.equal(strict.systemInstruction.parts[0].text, GEMINI_STRICT_INSTRUCTION);
  for (const rule of [/word for word/, /Keep every grammar, vocabulary and word-form mistake/, /Never correct, complete or improve/, /repetitions and self-corrections/, /"um"/, /Output only the transcript/]) {
    assert.match(GEMINI_STRICT_INSTRUCTION, rule);
  }
  const plain = geminiRequestBody({ audioBase64: 'AAA', mimeType: 'audio/mp4', strict: false });
  assert.equal(plain.systemInstruction, undefined);
  assert.doesNotMatch(JSON.stringify(plain), /exact|verbatim|word for word|mistake/i);
});

test('Gemini response: text without thoughts, audio/text/output token counts', () => {
  const parsed = parseGeminiResponse({
    candidates: [{ content: { parts: [{ text: 'plan', thought: true }, { text: ' We can swimming. ' }] }, finishReason: 'STOP' }],
    usageMetadata: { promptTokenCount: 1300, candidatesTokenCount: 20, thoughtsTokenCount: 5, promptTokensDetails: [{ modality: 'AUDIO', tokenCount: 1250 }, { modality: 'TEXT', tokenCount: 50 }] },
    modelVersion: 'gemini-3.5-flash-lite',
  });
  assert.equal(parsed.text, 'We can swimming.');
  assert.deepEqual(parsed.usage, { audioTokens: 1250, textInputTokens: 50, outputTokens: 20, thoughtTokens: 5 });
});

test('Gemini call: key in a header, not the URL; thinking config dropped once if refused; errors carry no body', async () => {
  const seen = [];
  const fake = async (url, init) => {
    seen.push({ url, init, body: JSON.parse(init.body) });
    if (seen.length === 1) return { ok: false, status: 400, json: async () => ({ error: { status: 'INVALID_ARGUMENT', message: 'thinking_level is not supported' } }) };
    return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] }) };
  };
  const result = await transcribeGemini(fake, { apiKey: 'SECRET', model: 'gemini-3.5-flash-lite', audioBase64: 'AAA', mimeType: 'audio/mp4', strict: true });
  assert.equal(result.text, 'ok');
  assert.equal(result.thinkingConfig, 'default');
  assert.doesNotMatch(seen[0].url, /SECRET/);
  assert.equal(seen[0].init.headers['x-goog-api-key'], 'SECRET');
  assert.ok(seen[0].body.generationConfig.thinkingConfig);
  assert.equal(seen[1].body.generationConfig.thinkingConfig, undefined);

  const failing = async () => ({ ok: false, status: 403, json: async () => ({ error: { status: 'PERMISSION_DENIED', message: 'key SECRET is bad' } }) });
  await assert.rejects(transcribeGemini(failing, { apiKey: 'SECRET', model: 'm', audioBase64: '', mimeType: 'audio/mp4', strict: true }), (error) => {
    assert.equal(error.status, 403);
    assert.doesNotMatch(error.message, /SECRET/);
    return true;
  });
});

test('model resolution prefers the exact id, then a listed id that extends it', () => {
  assert.equal(resolveModel('gemini-3.8-flash', ['gemini-3.8-flash', 'gemini-3.8-flash-preview']), 'gemini-3.8-flash');
  assert.equal(resolveModel('gemini-3.8-flash', ['gemini-3.8-flash-preview-11-2026']), 'gemini-3.8-flash-preview-11-2026');
  assert.equal(resolveModel('gemini-3.8-flash', []), 'gemini-3.8-flash');
});

test('cost: Whisper per hour with a 10 s minimum; Gemini from token counts', () => {
  assert.equal(callCost('whisper-large-v3-turbo', { seconds: 3600 }), 0.04);
  assert.equal(callCost('whisper-large-v3', { seconds: 2 }), (10 / 3600) * 0.111);
  const usage = { audioTokens: 1_000_000, textInputTokens: 0, outputTokens: 100_000, thoughtTokens: 0 };
  assert.ok(Math.abs(callCost('gemini-3.5-flash-lite', { usage }) - 0.55) < 1e-9);
  assert.ok(Math.abs(SECONDS_PER_LEARNER_MONTH - 5200) < 1e-9);
});

test('aggregate: mean and worst run, failures excluded from the scored runs, cell summary', () => {
  const scripts = TRANSCRIPTION_SCRIPTS.slice(2, 3); // S3 only
  const s3 = scripts[0];
  const good = { run: 1, script: 'S3', text: s3.text, ms: 1000, cost: 0.001 };
  const bad = { run: 2, script: 'S3', text: s3.text.replace('we can swimming', 'weekend swimming'), ms: 3000, cost: 0.001 };
  const failed = { run: 3, script: 'S3', error: '0 timeout' };
  for (const c of [good, bad]) c.score = scoreTranscript(s3, c.text);
  const result = aggregate([good, bad, failed], scripts, { S3: 20 }, 5200);
  assert.equal(result.perRun.length, 2);
  assert.equal(result.mean.kept, 5.5);
  assert.equal(result.worst.run, 2);
  assert.equal(result.worstOf.misheard, 1);
  assert.equal(result.failures, 1);
  assert.equal(result.medianMs, 2000);
  assert.equal(result.maxMs, 3000);
  assert.ok(Math.abs(result.costPerLearnerMonth - (0.002 / 40) * 5200) < 1e-12);
  assert.equal(perErrorCell([good, bad, failed], 'can swimming'), 'kept×1, misheard×1, failed×1');
});

test('the workflow passes GEMINI_API_KEY to the transcription eval and never echoes it', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/real-model-eval.yml', import.meta.url), 'utf8');
  const job = workflow.slice(workflow.indexOf('  transcription-eval:'));
  assert.match(job, /GEMINI_API_KEY: \$\{\{ secrets\.GEMINI_API_KEY \}\}/);
  assert.doesNotMatch(job, /echo[^\n]*GEMINI_API_KEY/);
});
