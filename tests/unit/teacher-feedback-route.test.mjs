import * as learnerMessages from '../../lib/curriculum/learner-messages.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as teacherFeedback from '../../lib/b1b2/teacher-feedback.mjs';

const USER = '11111111-1111-4111-8111-111111111111';
const TARGET = '22222222-2222-4222-8222-222222222222';

/** Load the real route against an isolated authenticated client and RPC. */
function loadRoute(options = {}) {
  const source = readFileSync('src/app/api/teacher/feedback/route.ts', 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const calls = [];
  const supabase = {
    auth: { getUser: async () => ({ data: { user: options.user === null ? null : { id: USER } }, error: null }) },
    async rpc(name, args) {
      calls.push([name, args]);
      if (options.rpcError) return { data: null, error: options.rpcError };
      return { data: { ok: true, id: 'row-1', mistakes: (args.p_mistakes ?? []).length }, error: null };
    },
  };
  const mod = { exports: {} };
  runInNewContext(compiled, {
    module: mod,
    exports: mod.exports,
    console: { error() {} },
    require: (name) => {
      if (name === 'next/server') {
        return {
          NextRequest: class {},
          NextResponse: {
            json: (body, init = {}) => ({ body, status: init.status ?? 200 }),
          },
        };
      }
      if (name === '@/utils/supabase/server') {
        return { createServerSupabase: async () => (options.noClient ? null : supabase) };
      }
      if (name === '@/lib/b1b2/teacher-feedback.mjs') return teacherFeedback;
      if (name === '@/lib/curriculum/learner-messages.mjs' || name === './learner-messages.mjs') return learnerMessages;
      throw new Error(`Unexpected dependency ${name}`);
    },
  });
  return { POST: mod.exports.POST, calls };
}

function request(body) {
  return { json: async () => body };
}

test('a teacher comment is written through the staff-gated RPC', async () => {
  const { POST, calls } = loadRoute();
  const res = await POST(request({
    targetType: 'writing',
    targetId: TARGET,
    comment: '  Clear structure. Watch the past simple.  ',
  }));
  assert.equal(res.status, 200);
  assert.equal(calls.length, 1);
  const [name, args] = calls[0];
  assert.equal(name, 'teacher_add_feedback');
  // Trimming happens before the write, so the database stores the real text.
  assert.equal(args.p_comment, 'Clear structure. Watch the past simple.');
  assert.equal(args.p_target_kind, 'writing');
  assert.equal(args.p_target_id, TARGET);
  assert.deepEqual(args.p_mistakes, []);
});

test('every target kind maps to the migration\'s vocabulary', async () => {
  const { POST, calls } = loadRoute();
  for (const [targetType, expected] of [
    ['writing', 'writing'],
    ['take', 'take'],
    ['attempt', 'attempt'],
    ['part3', 'part3'],
  ]) {
    const res = await POST(request({ targetType, targetId: TARGET, comment: 'Good work.' }));
    assert.equal(res.status, 200, targetType);
    assert.equal(calls.at(-1)[1].p_target_kind, expected);
  }
});

test('unauthenticated, unknown and malformed targets are refused before any write', async () => {
  const signedOut = loadRoute({ user: null });
  assert.equal((await signedOut.POST(request({ targetType: 'writing', targetId: TARGET, comment: 'x' }))).status, 401);
  assert.equal(signedOut.calls.length, 0);

  const { POST, calls } = loadRoute();
  assert.equal((await POST(request(null))).status, 400);
  assert.equal((await POST(request({ targetType: 'checkpoint', targetId: TARGET, comment: 'x' }))).status, 400);
  // A non-UUID id must never reach the database.
  assert.equal((await POST(request({ targetType: 'writing', targetId: 'not-a-uuid', comment: 'x' }))).status, 400);
  assert.equal(calls.length, 0);
});

test('the 500-character cap is enforced in the route, not only the database', async () => {
  const { POST, calls } = loadRoute();
  const res = await POST(request({ targetType: 'writing', targetId: TARGET, comment: 'a'.repeat(501) }));
  assert.equal(res.status, 400);
  assert.match(res.body.error, /500/);
  assert.equal(calls.length, 0);
});

test('two ticked mistakes are sent, three are refused', async () => {
  const { POST, calls } = loadRoute();
  const mine = [
    { original: 'I have 25 years', corrected: 'I am 25 years old', category: 'word_choice' },
    { original: 'He go home', corrected: 'He goes home', category: 'tense' },
  ];
  const ok = await POST(request({ targetType: 'attempt', targetId: TARGET, comment: 'Two fixes here.', mistakes: mine }));
  assert.equal(ok.status, 200);
  assert.deepEqual(calls.at(-1)[1].p_mistakes, mine);

  const tooMany = await POST(request({
    targetType: 'attempt',
    targetId: TARGET,
    comment: 'Three fixes.',
    mistakes: [...mine, { original: 'a', corrected: 'b', category: 'other' }],
  }));
  assert.equal(tooMany.status, 400);
  assert.equal(calls.length, 1);
});

test('database refusals keep their meaning: not staff, not found, bad value', async () => {
  assert.equal((await loadRoute({ rpcError: { code: '42501', message: 'Teacher access required' } })
    .POST(request({ targetType: 'writing', targetId: TARGET, comment: 'x' }))).status, 403);
  assert.equal((await loadRoute({ rpcError: { code: 'P0002', message: 'Target work not found' } })
    .POST(request({ targetType: 'writing', targetId: TARGET, comment: 'x' }))).status, 404);
  assert.equal((await loadRoute({ rpcError: { code: '22023', message: 'A comment must be between 1 and 500 characters' } })
    .POST(request({ targetType: 'writing', targetId: TARGET, comment: 'x' }))).status, 400);
});
