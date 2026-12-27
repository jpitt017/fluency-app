import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import Groq from 'groq-sdk';
import { loadAppModule } from '../helpers/load-app-module.mjs';
import { classifyProviderFailure, learnerFacingProviderError } from '../../lib/b1b2/provider-errors.mjs';
import { geminiBudgetMs } from '../../lib/b1b2/learner-transcription.mjs';

/**
 * The shared Groq client, with the real SDK and a provider on this computer
 * that hangs, fails or answers. No request leaves the machine.
 */
const ANSWER = { choices: [{ message: { content: '{"ok":true}' } }], usage: { prompt_tokens: 1, completion_tokens: 1 } };

async function withProvider(reply, body) {
  let calls = 0;
  const server = createServer((req, res) => { calls += 1; req.resume(); reply(res, calls, req); });
  await new Promise((done) => { server.listen(0, '127.0.0.1', done); });
  const baseURL = `http://127.0.0.1:${server.address().port}`;
  // The app's own module, with the SDK pointed at this computer.
  class LocalGroq extends Groq { constructor(options) { super({ ...options, baseURL }); } }
  const client = await loadAppModule('lib/b1b2/groq-client.ts', { 'groq-sdk': { __esModule: true, default: LocalGroq } });
  try { return await body(client, () => calls); } finally { server.closeAllConnections(); server.close(); }
}
const send = (res, status, body, headers = {}) => { res.writeHead(status, { 'content-type': 'application/json', ...headers }); res.end(JSON.stringify(body)); };
const text = (groq, options) => groq.chat.completions.create({ model: 'fake', messages: [] }, options);
const recording = (groq) => groq.audio.transcriptions.create({ model: 'fake', file: new File(['sound'], 'a.webm') });
const limits = { textMs: 300, transcriptionMs: 300 };
async function timed(promise) {
  const started = Date.now();
  const error = await promise.then(() => null, (cause) => cause);
  return { error, ms: Date.now() - started };
}

test('a provider that never answers is stopped at the limit, and is not asked again', async () => {
  await withProvider(() => {}, async ({ createGroqClient }, calls) => {
    for (const ask of [text, recording]) {
      const before = calls();
      const { error, ms } = await timed(ask(createGroqClient({ apiKey: 'fake', limits })));
      assert.equal(error?.name, 'AiTimeoutError');
      assert.ok(ms >= 280 && ms < 1500, `stopped after ${ms} ms`);
      assert.equal(calls() - before, 1);
      assert.equal(classifyProviderFailure(error), 'timeout');
      assert.match(learnerFacingProviderError(error, { workSaved: true, workKind: 'recording' }).message, /isn't working right now\. Your work is saved/);
    }
  });
});

test('an answer that starts and then stops arriving is stopped too', async () => {
  await withProvider((res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.write('{"choices":'); }, async ({ createGroqClient }) => {
    const { error, ms } = await timed(text(createGroqClient({ apiKey: 'fake', limits })));
    assert.equal(error?.name, 'AiTimeoutError');
    assert.ok(ms < 1500, `stopped after ${ms} ms`);
  });
});

test('all the calls of one learner request share one total limit', async () => {
  await withProvider(() => {}, async ({ createGroqClient }, calls) => {
    const groq = createGroqClient({ apiKey: 'fake', totalMs: 500, limits });
    const started = Date.now();
    for (let call = 0; call < 6; call += 1) assert.equal((await timed(text(groq))).error?.name, 'AiTimeoutError');
    assert.ok(Date.now() - started < 1500, `six calls took ${Date.now() - started} ms`);
    assert.equal(calls(), 2, 'no call starts when the time is over');
  });
});

test('a quick failure is tried once more, never twice', async () => {
  for (const status of [429, 500, 503]) {
    await withProvider((res) => send(res, status, { error: { message: 'busy' } }), async ({ createGroqClient }, calls) => {
      const { error } = await timed(text(createGroqClient({ apiKey: 'fake' })));
      assert.deepEqual([error?.status, calls()], [status, 2]);
    });
  }
  await withProvider((res, call) => (call === 1 ? send(res, 503, {}) : send(res, 200, ANSWER)), async ({ createGroqClient }, calls) => {
    assert.equal((await text(createGroqClient({ apiKey: 'fake' }))).choices[0].message.content, '{"ok":true}');
    assert.equal(calls(), 2);
  });
  // A dropped connection has no status.
  await withProvider((res, call) => (call === 1 ? res.destroy() : send(res, 200, ANSWER)), async ({ createGroqClient }, calls) => {
    await text(createGroqClient({ apiKey: 'fake' }));
    assert.equal(calls(), 2);
  });
});

test('no retry when it cannot help', async () => {
  const cases = [
    [400, {}, undefined, 'our own mistake'],
    [401, {}, undefined, 'a wrong key'],
    [429, { 'retry-after': '120' }, undefined, 'the provider asks for a long wait'],
    [503, {}, { maxRetries: 0 }, 'the caller tries again itself'],
  ];
  for (const [status, headers, options, name] of cases) {
    await withProvider((res) => send(res, status, { error: { message: 'no' } }, headers), async ({ createGroqClient }, calls) => {
      const { error, ms } = await timed(text(createGroqClient({ apiKey: 'fake' }), options));
      assert.deepEqual([error?.status, calls()], [status, 1], name);
      assert.ok(ms < 1500, name);
    });
  }
});

test('the limits keep every learner request under 60 seconds', async () => {
  const { AI_TIME_LIMITS } = await loadAppModule('lib/b1b2/groq-client.ts');
  assert.ok(AI_TIME_LIMITS.requestMs <= 50_000, 'ten seconds are left for saving and the alert email');
  assert.ok(AI_TIME_LIMITS.shortRequestMs < AI_TIME_LIMITS.requestMs);
  assert.ok(AI_TIME_LIMITS.textMs + AI_TIME_LIMITS.transcriptionMs < AI_TIME_LIMITS.requestMs, 'a slow recording still leaves time for one full marking');
  // The other transcriber runs beside Groq, so it may not take longer.
  assert.equal(geminiBudgetMs(600), AI_TIME_LIMITS.transcriptionMs);
});

test('no other app file makes its own Groq client', () => {
  const files = ['src', 'lib', 'components'].flatMap((root) => readdirSync(root, { recursive: true }).map((file) => join(root, String(file))))
    .filter((file) => /\.(?:ts|tsx|js|jsx|mjs|cjs)$/.test(file) && !file.endsWith('.d.ts') && file !== join('lib', 'b1b2', 'groq-client.ts'));
  assert.ok(files.length > 300);
  const own = files.filter((file) => {
    const source = readFileSync(file, 'utf8');
    return /new Groq\(|import\(\s*['"]groq-sdk|require\(\s*['"]groq-sdk|api\.groq\.com/.test(source)
      || /^import (?!type\b)[^;]*from ['"]groq-sdk/m.test(source);
  });
  assert.deepEqual(own, []);
});
