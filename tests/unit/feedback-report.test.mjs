import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { createRequire } from 'node:module';
import ts from 'typescript';
import * as helpers from '../../lib/b1b2/feedback-report.mjs';
import * as learnerMessages from '../../lib/curriculum/learner-messages.mjs';
const req = createRequire(import.meta.url);
const USER = '11111111-1111-4111-8111-111111111111';
const ID = '22222222-2222-4222-8222-222222222222';
const EDIT = { before: 'go restaurant', after: 'go to a restaurant' };
function fixture({ signedIn = true, owned = true, saveError = false, stale = false } = {}) {
  let inserted, filters = [];
  const client = { auth: { getUser: async () => ({ data: { user: signedIn ? { id: USER } : null } }) },
    from: name => ({ select: () => ({ eq: (key, value) => { filters.push([key, value]); return { eq: (key2, value2) => { filters.push([key2, value2]); return { maybeSingle: async () => ({ data: owned ? name === 'writing_submissions' ? { corrections: [{ original: EDIT.before, corrected_sentence: EDIT.after }], body: 'PRIVATE DRAFT' } : { feedback: { wordsToBetter: { changes: [EDIT] } }, transcript: 'PRIVATE TRANSCRIPT' } : null, error: null }) }; } }; } }) }) };
  const admin = { from: () => ({ insert: async value => { inserted = value; return { error: saveError ? 'error' : null }; } }) };
  const modules = { '@/lib/curriculum/learner-messages.mjs': learnerMessages, zod: req('zod'), 'next/server': { NextResponse: { json: (body, init = {}) => ({ body, status: init.status ?? 200 }) } },
    '@/utils/supabase/server': { createServerSupabase: async () => client }, '@/utils/supabase/admin': { createAdminSupabase: () => admin },
    '@/lib/b1b2/deletion-generation.mjs': { readDeletionGeneration: async () => { if (stale) throw new Error('stale'); return 'generation'; } },
    '@/lib/b1b2/recording-key.mjs': { freshRecordingKeyId: async () => 'report-id' }, '@/lib/b1b2/feedback-report.mjs': helpers };
  const exports = {}; const compiled = ts.transpileModule(readFileSync('src/app/api/feedback/report/route.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  runInNewContext(compiled, { exports, require: name => { if (!(name in modules)) throw new Error(name); return modules[name]; } });
  const post = body => exports.POST({ json: async () => body, headers: new Headers() });
  return { post, result: () => inserted, filters: () => filters };
}
for (const kind of ['writing', 'attempt', 'take']) test(`reports only one owned ${kind} edit and identifier`, async () => {
  const f = fixture(); const response = await f.post({ kind, feedbackId: ID, editIndex: 0 });
  assert.equal(response.status, 201); const row = f.result();
  assert.ok(row.message.includes(ID)); assert.ok(row.message.includes(EDIT.before)); assert.ok(row.message.includes(EDIT.after));
  assert.doesNotMatch(JSON.stringify(row), /PRIVATE DRAFT|PRIVATE TRANSCRIPT/);
  assert.ok(f.filters().some(([key, value]) => key === 'user_id' && value === USER));
});
test('rejects unsigned, foreign, invented, unsaved, stale, and extra text reports', async () => {
  assert.equal((await fixture({ signedIn: false }).post({ kind: 'take', feedbackId: ID, editIndex: 0 })).status, 401);
  assert.equal((await fixture({ owned: false }).post({ kind: 'take', feedbackId: ID, editIndex: 0 })).status, 404);
  assert.equal((await fixture().post({ kind: 'take', feedbackId: ID, editIndex: 1 })).status, 404);
  assert.equal((await fixture().post({ kind: 'take', feedbackId: ID, editIndex: 0, transcript: 'extra' })).status, 400);
  assert.equal((await fixture({ stale: true }).post({ kind: 'take', feedbackId: ID, editIndex: 0 })).status, 503);
  assert.equal((await fixture({ saveError: true }).post({ kind: 'take', feedbackId: ID, editIndex: 0 })).status, 503);
});
