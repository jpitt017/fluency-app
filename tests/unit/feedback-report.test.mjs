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
  const emailed = [];
  const client = { auth: { getUser: async () => ({ data: { user: signedIn ? { id: USER } : null } }) },
    from: name => ({ select: () => ({ eq: (key, value) => { filters.push([key, value]); return { eq: (key2, value2) => { filters.push([key2, value2]); return { maybeSingle: async () => ({ data: owned ? name === 'writing_submissions' ? { corrections: [{ original: EDIT.before, corrected_sentence: EDIT.after }], body: 'PRIVATE DRAFT' } : { feedback: { wordsToBetter: { changes: [EDIT] } }, transcript: 'PRIVATE TRANSCRIPT' } : null, error: null }) }; } }; } }) }) };
  const admin = { from: () => ({ insert: async value => { inserted = value; return { error: saveError ? 'error' : null }; } }) };
  const modules = { '@/lib/curriculum/learner-messages.mjs': learnerMessages, zod: req('zod'), 'next/server': { NextResponse: { json: (body, init = {}) => ({ body, status: init.status ?? 200 }) } },
    '@/utils/supabase/server': { createServerSupabase: async () => client }, '@/utils/supabase/admin': { createAdminSupabase: () => admin },
    '@/lib/b1b2/deletion-generation.mjs': { readDeletionGeneration: async () => { if (stale) throw new Error('stale'); return 'generation'; } },
    '@/lib/b1b2/recording-key.mjs': { freshRecordingKeyId: async () => 'report-id' }, '@/lib/b1b2/feedback-report.mjs': helpers,
    '@/lib/issues/email': { sendIssueAlert: async (_admin, id) => { emailed.push(id); return true; } } };
  const exports = {}; const compiled = ts.transpileModule(readFileSync('src/app/api/feedback/report/route.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  runInNewContext(compiled, { exports, require: name => { if (!(name in modules)) throw new Error(name); return modules[name]; } });
  const post = body => exports.POST({ json: async () => body, headers: new Headers() });
  return { post, emailed, result: () => inserted, filters: () => filters };
}
for (const kind of ['writing', 'attempt', 'take']) test(`reports only one owned ${kind} edit and identifier`, async () => {
  const f = fixture(); const response = await f.post({ kind, feedbackId: ID, editIndex: 0 });
  assert.equal(response.status, 201); const row = f.result();
  assert.deepEqual(f.emailed, ['report-id'], 'the owner gets an email about it');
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
  const unsaved = fixture({ saveError: true });
  assert.equal((await unsaved.post({ kind: 'take', feedbackId: ID, editIndex: 0 })).status, 503);
  assert.deepEqual(unsaved.emailed, [], 'no email about a report that was not saved');
});

// --- Task 37 · F5: reporting feedback also hides the related Review card ---

const card = (overrides = {}) => ({
  id: '33333333-3333-4333-8333-333333333333',
  learner_error_id: null,
  prompt_sentence: 'We go restaurant on Fridays.',
  corrected_sentence: 'We go to a restaurant on Fridays.',
  suspended: false,
  ...overrides,
});

test('relatedReviewCards matches the reported words in prompt and correction', () => {
  const related = helpers.relatedReviewCards([card()], EDIT, new Set());
  assert.equal(related.length, 1);
  // Another mistake from the same learner stays untouched.
  const other = card({ id: '44444444-4444-4444-8444-444444444444', prompt_sentence: 'She go school.', corrected_sentence: 'She goes to school.' });
  assert.equal(helpers.relatedReviewCards([other], EDIT, new Set()).length, 0);
});

test('relatedReviewCards follows the learner-error link even when the card text was narrowed', () => {
  const linked = card({ prompt_sentence: 'We dine out on Fridays.', corrected_sentence: 'We eat out on Fridays.', learner_error_id: '55555555-5555-4555-8555-555555555555' });
  assert.equal(helpers.relatedReviewCards([linked], EDIT, new Set(['55555555-5555-4555-8555-555555555555'])).length, 1);
  assert.equal(helpers.relatedReviewCards([linked], EDIT, new Set()).length, 0, 'without the link, unrelated text does not match');
});

test('hideRelatedReviewCards suspends only this learner’s related, open cards', async () => {
  const updates = [];
  const rows = {
    learner_errors: [{ id: '66666666-6666-4666-8666-666666666666', source_id: ID }],
    error_review_cards: [
      card({ learner_error_id: '66666666-6666-4666-8666-666666666666' }),
      card({ id: '77777777-7777-4777-8777-777777777777', prompt_sentence: 'She go school.', corrected_sentence: 'She goes to school.' }),
    ],
  };
  const admin = {
    from(name) {
      if (name === 'learner_errors') {
        return { select: () => ({ eq: () => ({ eq: () => ({ limit: async () => ({ data: rows.learner_errors, error: null }) }) }) }) };
      }
      return {
        select: () => ({ eq: () => ({ eq: () => ({ limit: async () => ({ data: rows.error_review_cards, error: null }) }) }) }),
        update: (value) => ({ eq: (key, val) => ({ eq: () => ({ eq: () => ({ select: async () => { updates.push({ id: val, ...value }); return { data: [{ id: val }], error: null }; } }) }) }) }),
      };
    },
  };
  const hidden = await helpers.hideRelatedReviewCards(admin, { userId: USER, feedbackId: ID, edit: EDIT });
  assert.deepEqual(hidden, ['33333333-3333-4333-8333-333333333333']);
  assert.equal(updates.length, 1);
  assert.deepEqual(updates[0], { id: '33333333-3333-4333-8333-333333333333', suspended: true });
});
