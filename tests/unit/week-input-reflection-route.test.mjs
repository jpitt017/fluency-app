import { weekAccessFor } from '../helpers/week-access.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import ts from 'typescript';

const source = readFileSync(new URL('../../src/app/api/week/input/reflection/route.ts', import.meta.url), 'utf8');

function loadRoute({ user = { id: 'learner-1' }, currentWeek = 2, saved = { ok: true, supported: true, updatedAt: '2026-12-09T12:00:00.000Z' } } = {}) {
  const calls = [];
  const exports = {};
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const modules = {
    'next/server': { NextResponse: { json: (body, init = {}) => ({ body: JSON.parse(JSON.stringify(body)), status: init.status ?? 200, headers: init.headers ?? {} }) } },
    '@/utils/supabase/server': { createServerSupabase: async () => user === null ? null : {
      auth: { getUser: async () => ({ data: { user } }) },
    } },
    '@/lib/curriculum/week-access': weekAccessFor(currentWeek),
    '@/lib/curriculum/work-storage': { saveInputReflection: async (...args) => { calls.push(args); return saved; } },
    '@/lib/curriculum/learner-messages.mjs': { LEARNER_MESSAGES: { saveFailed: 'Sorry, we couldn\'t save — please try again.' } },
  };
  runInNewContext(compiled, {
    exports,
    require(name) {
      if (!(name in modules)) throw new Error(`Unexpected dependency: ${name}`);
      return modules[name];
    },
  });
  return { post: exports.POST, calls };
}

const request = (body) => ({ json: async () => body });

test('reflection writes require a signed-in learner and validate the week, skill and text length', async () => {
  const signedOut = loadRoute({ user: null });
  assert.equal((await signedOut.post(request({ week: 2, skill: 'reading', response: 'A thought.' }))).status, 401);
  assert.equal(signedOut.calls.length, 0);

  const route = loadRoute();
  for (const body of [
    null,
    { week: 0, skill: 'reading', response: 'A thought.' },
    { week: 33, skill: 'reading', response: 'A thought.' },
    { week: 2, skill: 'speaking', response: 'A thought.' },
    { week: 2, skill: 'listening', response: 12 },
    { week: 2, skill: 'reading', response: 'x'.repeat(2001) },
  ]) {
    assert.equal((await route.post(request(body))).status, 400, JSON.stringify(body));
  }
  assert.equal(route.calls.length, 0, 'invalid input is never sent to storage');
  assert.equal((await route.post({ json: async () => { throw new Error('bad JSON'); } })).status, 400);
});

test('future weeks are blocked and progress lookup failures fail closed', async () => {
  const future = loadRoute({ currentWeek: 1 });
  assert.equal((await future.post(request({ week: 2, skill: 'reading', response: 'A thought.' }))).status, 403);
  assert.equal(future.calls.length, 0);

  const unavailable = loadRoute({ currentWeek: null });
  assert.equal((await unavailable.post(request({ week: 1, skill: 'listening', response: 'A thought.' }))).status, 503);
  assert.equal(unavailable.calls.length, 0);
});

test('missing 0107 storage is reported as unsupported, never as saved', async () => {
  const route = loadRoute({ saved: { ok: false, supported: false } });
  const response = await route.post(request({ week: 2, skill: 'reading', response: 'A thought.' }));
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, { supported: false, saved: false });
  assert.equal(route.calls.length, 1);
});

test('successful save and clear return confirmed state without exposing storage errors', async () => {
  const saved = loadRoute();
  const response = await saved.post(request({ week: 2, skill: 'reading', response: 'A thought.' }));
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, {
    supported: true,
    saved: true,
    cleared: false,
    updatedAt: '2026-12-09T12:00:00.000Z',
  });
  assert.equal(response.headers['Cache-Control'], 'no-store');
  assert.equal(saved.calls[0][1], 'learner-1');
  assert.equal(JSON.stringify(saved.calls[0][2]), JSON.stringify({ week: 2, skill: 'reading', response: 'A thought.' }));

  const cleared = loadRoute({ saved: { ok: true, supported: true, updatedAt: null } });
  const clearResponse = await cleared.post(request({ week: 2, skill: 'listening', response: '  ' }));
  assert.equal(clearResponse.status, 200);
  assert.equal(clearResponse.body.cleared, true);
  assert.equal(cleared.calls[0][2].response, '  ');

  const failed = loadRoute({ saved: { ok: false, supported: true } });
  const failure = await failed.post(request({ week: 2, skill: 'reading', response: 'A thought.' }));
  assert.equal(failure.status, 503);
  assert.deepEqual(failure.body, { error: "Sorry, we couldn't save — please try again." });
  assert.doesNotMatch(JSON.stringify(failure.body), /database|storage|SQL|private/i);
});

test('the route counts Unicode characters as the database does', async () => {
  const route = loadRoute();
  const response = await route.post(request({ week: 2, skill: 'reading', response: '😀'.repeat(2000) }));
  assert.equal(response.status, 200);
  assert.equal(route.calls[0][2].response, '😀'.repeat(2000));
});
