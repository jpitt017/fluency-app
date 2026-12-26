import { weekAccessFor } from '../helpers/week-access.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

/**
 * POST /api/writing/revision-skip, run from its real TypeScript source with the
 * Next and Supabase modules replaced by small fakes that record every query.
 */

const require = createRequire(import.meta.url);
const SOURCE = readFileSync('src/app/api/writing/revision-skip/route.ts', 'utf8');
const SUBMISSION = '6f1c2a3e-4b5d-4e6f-8a9b-0c1d2e3f4a5b';
const OWNER = 'a1b2c3d4-0000-4000-8000-000000000001';
const GOOD_REASON = 'I ran out of time today';

function chain(result) {
  const calls = [];
  const builder = {
    select(...args) { calls.push(['select', args]); return builder; },
    update(payload) { calls.push(['update', payload]); return builder; },
    eq(column, value) { calls.push(['eq', column, value]); return builder; },
    maybeSingle: async () => result,
    then(resolve) { resolve(result); },
  };
  return { builder, calls };
}

function loadRoute({ user = { id: OWNER }, authError = null, serverClient = true, row = { id: SUBMISSION, feedback: { areas: { organisation: { score: 2 } }, summary: 'Good start.' } }, readError = null, writeError = null, admin = true } = {}) {
  const log = { reads: null, writes: null, adminWrites: [] };
  const serverSupabase = {
    auth: { getUser: async () => ({ data: { user }, error: authError }) },
    from(table) {
      const { builder, calls } = chain({ data: row, error: readError });
      log.reads = { table, calls };
      return builder;
    },
  };
  const adminSupabase = {
    from(table) {
      const { builder, calls } = chain({ error: writeError });
      log.adminWrites.push({ table, calls });
      return builder;
    },
  };
  const exportsObject = {};
  const fakeRequire = (name) => {
    if (name === 'next/server') {
      return {
        NextResponse: {
          json: (body, init = {}) => ({ status: init.status ?? 200, headers: init.headers ?? {}, body }),
        },
      };
    }
    if (name === '@/utils/supabase/server') {
      return { createServerSupabase: async () => (serverClient ? serverSupabase : null) };
    }
    if (name === '@/utils/supabase/admin') {
      return { createAdminSupabase: () => (admin ? adminSupabase : null) };
    }
    if (name === '@/lib/curriculum/week-access') return weekAccessFor(4);
    if (name === '@/lib/b1b2/writing-revision.mjs') {
      return require('../../lib/b1b2/writing-revision.mjs');
    }
    throw new Error(`unexpected import ${name}`);
  };
  const compiled = ts.transpileModule(SOURCE, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  runInNewContext(compiled, { exports: exportsObject, require: fakeRequire, console });
  return { POST: exportsObject.POST, log };
}

// Objects built inside the VM come from another realm; compare plain copies.
const plain = (value) => JSON.parse(JSON.stringify(value));

function request(body) {
  return { json: async () => body };
}

test('a learner who is signed out is refused and nothing is written', async () => {
  const { POST, log } = loadRoute({ user: null });
  const response = await POST(request({ submissionId: SUBMISSION, reason: GOOD_REASON }));
  assert.equal(response.status, 401);
  assert.equal(log.adminWrites.length, 0);
});

test('a missing or malformed submission id is a bad request', async () => {
  const { POST, log } = loadRoute();
  for (const submissionId of [undefined, '', 'not-a-uuid', 42]) {
    const response = await POST(request({ submissionId, reason: GOOD_REASON }));
    assert.equal(response.status, 400, `submissionId ${JSON.stringify(submissionId)}`);
  }
  assert.equal(log.adminWrites.length, 0);
});

test('a skip reason shorter than 8 characters, after trimming, is refused', async () => {
  const { POST, log } = loadRoute();
  for (const reason of ['', 'no', '   short   ']) {
    const response = await POST(request({ submissionId: SUBMISSION, reason }));
    assert.equal(response.status, 400, `reason ${JSON.stringify(reason)}`);
    assert.equal(response.body.reason, 'bad-reason');
  }
  assert.equal(log.adminWrites.length, 0);
});

test('a skip reason longer than 200 characters is refused, not silently cut', async () => {
  const { POST, log } = loadRoute();
  const response = await POST(request({ submissionId: SUBMISSION, reason: 'x'.repeat(201) }));
  assert.equal(response.status, 400);
  assert.equal(response.body.reason, 'bad-reason');
  assert.equal(log.adminWrites.length, 0);
});

test('a submission the learner does not own (or that does not exist) is not found', async () => {
  const { POST, log } = loadRoute({ row: null });
  const response = await POST(request({ submissionId: SUBMISSION, reason: GOOD_REASON }));
  assert.equal(response.status, 404);
  assert.equal(log.adminWrites.length, 0);
});

test('the ownership read is scoped to the signed-in learner', async () => {
  const { POST, log } = loadRoute();
  await POST(request({ submissionId: SUBMISSION, reason: GOOD_REASON }));
  assert.equal(log.reads.table, 'writing_submissions');
  assert.deepEqual(plain(log.reads.calls.filter((c) => c[0] === 'eq')), [
    ['eq', 'id', SUBMISSION],
    ['eq', 'user_id', OWNER],
  ]);
});

test('success records the reason on the first draft, counted as with help, and keeps its existing feedback', async () => {
  const { POST, log } = loadRoute();
  const response = await POST(request({ submissionId: SUBMISSION, reason: `  ${GOOD_REASON}  ` }));
  assert.equal(response.status, 200);
  assert.deepEqual(plain(response.body), { ok: true, countedAs: 'with help' });

  assert.equal(log.adminWrites.length, 1);
  const write = log.adminWrites[0];
  assert.equal(write.table, 'writing_submissions');
  const update = write.calls.find((c) => c[0] === 'update')[1];
  assert.equal(update.feedback.summary, 'Good start.');
  assert.deepEqual(plain(update.feedback.areas), { organisation: { score: 2 } });
  assert.equal(update.feedback.revisionSkip.reason, GOOD_REASON);
  assert.equal(update.feedback.revisionSkip.countedAs, 'with help');
  assert.match(update.feedback.revisionSkip.skippedAt, /^\d{4}-\d{2}-\d{2}T/);
  // The admin write is scoped to the same learner, not only to the row id.
  assert.deepEqual(plain(write.calls.filter((c) => c[0] === 'eq')), [
    ['eq', 'id', SUBMISSION],
    ['eq', 'user_id', OWNER],
  ]);
});

test('a failed write is reported as a server error, not as success', async () => {
  const { POST } = loadRoute({ writeError: { message: 'connection reset' } });
  const response = await POST(request({ submissionId: SUBMISSION, reason: GOOD_REASON }));
  assert.equal(response.status, 500);
  assert.equal(response.body.ok, false);
});

test('no admin client means the skip is not recorded and says so', async () => {
  const { POST } = loadRoute({ admin: false });
  const response = await POST(request({ submissionId: SUBMISSION, reason: GOOD_REASON }));
  assert.equal(response.status, 503);
  assert.equal(response.body.ok, false);
});

test('responses are never cached', async () => {
  const { POST } = loadRoute();
  const response = await POST(request({ submissionId: SUBMISSION, reason: GOOD_REASON }));
  assert.equal(response.headers['cache-control'], 'private, no-store');
});
