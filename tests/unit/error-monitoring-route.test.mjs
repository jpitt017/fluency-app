import * as learnerMessages from '../../lib/curriculum/learner-messages.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import ts from 'typescript';
import * as labels from '../../lib/observability/error-labels.mjs';

const source = readFileSync('src/app/api/monitor/errors/route.ts', 'utf8');

function loadRoute({ admin = true, rpcError = null } = {}) {
  const calls = [];
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const mod = { exports: {} };
  runInNewContext(compiled, {
    module: mod,
    exports: mod.exports,
    TextDecoder,
    require(name) {
      if (name === 'next/server') {
        return {
          NextRequest: class {},
          NextResponse: class {
            constructor(_body, init = {}) { this.status = init.status ?? 200; }
            static json(body, init = {}) { return { body, status: init.status ?? 200 }; }
          },
        };
      }
      if (name === '@/utils/supabase/admin') {
        return { createAdminSupabase: () => admin ? { rpc: async (...args) => { calls.push(args); return { error: rpcError }; } } : null };
      }
      if (name === '@/lib/observability/error-labels.mjs') return labels;
      if (name === '@/lib/curriculum/learner-messages.mjs' || name === './learner-messages.mjs') return learnerMessages;
      throw new Error(`Unexpected dependency ${name}`);
    },
  });
  return { POST: mod.exports.POST, calls };
}

function request(body, { contentType = 'application/json', contentLength } = {}) {
  const bytes = new TextEncoder().encode(typeof body === 'string' ? body : JSON.stringify(body));
  let sent = false;
  return {
    headers: new Headers({ 'content-type': contentType, ...(contentLength ? { 'content-length': String(contentLength) } : {}) }),
    body: { getReader: () => ({
      read: async () => sent ? { done: true } : (sent = true, { done: false, value: bytes }),
      cancel: async () => {},
    }) },
  };
}

const valid = { page: '/week/[n]', action: 'api-save', eventKind: 'save_failure' };

test('valid client event writes only fixed labels through the service route', async () => {
  const { POST, calls } = loadRoute();
  assert.equal((await POST(request(valid))).status, 204);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], 'record_app_error');
  assert.deepEqual({ ...calls[0][1] }, { p_page: '/week/[n]', p_action: 'api-save', p_event_kind: 'save_failure' });
});

test('the route rejects content, unknown labels and oversized bodies before any insert', async () => {
  const { POST, calls } = loadRoute();
  assert.equal((await POST(request(valid, { contentType: 'text/plain' }))).status, 415);
  assert.equal((await POST(request({ ...valid, learnerText: 'must not be accepted' }))).status, 400);
  assert.equal((await POST(request({ ...valid, page: '/week/123?private=value' }))).status, 400);
  assert.equal((await POST(request({ ...valid, action: 'custom secret action' }))).status, 400);
  assert.equal((await POST(request({ ...valid, eventKind: 'custom error' }))).status, 400);
  assert.equal((await POST(request('{}', { contentLength: 3000 }))).status, 413);
  assert.equal(calls.length, 0);
});

test('monitoring endpoint never retries or returns database error content', async () => {
  const { POST } = loadRoute({ rpcError: { message: 'secret database details' } });
  const response = await POST(request(valid));
  assert.equal(response.status, 204);
  assert.equal('body' in response ? response.body : null, null);

  const unavailable = loadRoute({ admin: false });
  assert.equal((await unavailable.POST(request(valid))).status, 204);
});
