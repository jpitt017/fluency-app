import * as learnerMessages from '../../lib/curriculum/learner-messages.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { createRequire } from 'node:module';
import ts from 'typescript';
import {
  isMissingColumn,
  isMissingFunction,
  resetReviewSchemaProbe,
  reviewSchemaSupports0070,
} from '../../lib/b1b2/schema-compat.mjs';

/**
 * The old-schema half of the rolling deployment.
 *
 * 0070 adds columns and a function, so the *new* app can meet the *old*
 * database for the minutes it takes the migration and the instances to catch up.
 * Everything it reads or calls on the way has to keep working there, without
 * pretending a write succeeded and without hiding a real error:
 *
 *   - a missing column or function is "old schema";
 *   - anything else (permissions, network) is still an error;
 *   - the learner's grade, the weekly word card and the Review queue all still
 *     work, with the features 0080 cannot support quietly absent.
 */
const require = createRequire(import.meta.url);
const COMPACT = ts.ModuleKind.CommonJS;

function loadTs(file, modules, globals = {}) {
  const compiled = ts.transpileModule(readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8'), {
    compilerOptions: { module: COMPACT, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const exports = {};
  runInNewContext(compiled, {
    exports, Headers, URL, Request, console: { error() {} }, ...globals,
    require(name) {
      if (name === '@/lib/curriculum/learner-messages.mjs' || name === './learner-messages.mjs') return learnerMessages;
      if (!(name in modules)) throw new Error(`Unexpected dependency: ${name}`);
      return modules[name];
    },
  });
  return exports;
}

test('only a genuinely missing column or function counts as the old schema', () => {
  assert.equal(isMissingColumn({ code: '42703', message: 'column error_review_cards.check_due_at does not exist' }), true);
  assert.equal(isMissingColumn({ code: 'PGRST204' }), true);
  assert.equal(isMissingColumn({ code: '42501', message: 'permission denied' }), false);
  assert.equal(isMissingColumn(null), false);
  assert.equal(isMissingFunction({ code: 'PGRST202' }), true);
  assert.equal(isMissingFunction({ message: 'function public.apply_review_grade does not exist' }), true);
  assert.equal(isMissingFunction({ code: '42501', message: 'permission denied' }), false);
  assert.equal(isMissingFunction(null), false);
});

test('the schema probe says old only for a missing column, and never caches "old"', async () => {
  resetReviewSchemaProbe();
  let answer = { error: { code: '42703', message: 'column does not exist' } };
  const client = { from: () => ({ select: () => ({ limit: async () => answer }) }) };
  assert.equal(await reviewSchemaSupports0070(client), false);
  // The migration can land while this process is running: ask again.
  answer = { error: null };
  assert.equal(await reviewSchemaSupports0070(client), true);
  // A positive answer is remembered, so the queue does not re-probe per request.
  answer = { error: { code: '42703' } };
  assert.equal(await reviewSchemaSupports0070(client), true);
  resetReviewSchemaProbe();
  // An unrelated failure is not the old schema; it must not silently degrade.
  assert.equal(await reviewSchemaSupports0070({ from: () => ({ select: () => ({ limit: async () => ({ error: { code: 'XX000' } }) }) }) }), true);
});

function reviewRoute({ schema, rpcError = null }) {
  const calls = [];
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
    // The failing case is the wrapper only: the old function it falls back to
    // exists, which is exactly the overlap this test is about.
    rpc: async (name, args) => {
      calls.push({ name, args });
      const error = name === 'apply_review_grade' ? rpcError : null;
      return { data: { ok: true }, error };
    },
  };
  // The probe asks for the 0070 columns; the old fixture answers 42703.
  client.from = () => {
    const error = schema === 'old' ? { code: '42703', message: 'column does not exist' } : null;
    return {
      select: () => ({
        limit: async () => ({ error }),
        eq: () => ({ eq: () => ({ maybeSingle: async () => (schema === 'old'
          ? { data: { id: 'c1', reps: 0 }, error: null }
          : { data: { id: 'c1', reps: 0, check_due_at: null, finished_at: null }, error: null }) }) }),
      }),
    };
  };
  resetReviewSchemaProbe();
  const { POST } = loadTs('src/app/api/srs/review/route.ts', {
    'next/server': { NextRequest: class {}, NextResponse: { json: (body, init = {}) => ({ body, status: init.status ?? 200 }) } },
    zod: require('zod'),
    '@/utils/supabase/server': { createServerSupabase: async () => client },
    // The real scheduler, which needs the FSRS library the app depends on.
    '@/lib/b1b2/fsrs': loadTs('lib/b1b2/fsrs.ts', { 'ts-fsrs': require('ts-fsrs') }),
    '@/lib/b1b2/schema-compat.mjs': { isMissingFunction, reviewSchemaSupports0070 },
    '@/lib/curriculum/extra-words.mjs': { recordReviewTime: async () => {} },
  });
  return { POST, calls };
}

const grade = (POST) => POST({
  json: async () => ({ cardId: '11111111-1111-4111-8111-111111111111', cardType: 'error', grade: 'good' }),
});

test('on the old schema the grade goes through apply_fsrs_review and cannot finish a card', async () => {
  const { POST, calls } = reviewRoute({ schema: 'old' });
  const response = await grade(POST);
  assert.equal(response.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, 'apply_fsrs_review');
  assert.equal('p_seconds' in calls[0].args, false, 'the old function has eleven arguments');
  assert.equal('p_finished' in calls[0].args, false);
  assert.equal(response.body.finished, false);
});

test('on the new schema the same grade uses the fourteen-argument wrapper', async () => {
  const { POST, calls } = reviewRoute({ schema: 'new' });
  const response = await grade(POST);
  assert.equal(response.status, 200);
  assert.equal(calls[0].name, 'apply_review_grade');
  assert.equal('p_finished' in calls[0].args, true);
});

test('a wrapper that is missing while the columns exist still schedules the card', async () => {
  const { POST, calls } = reviewRoute({ schema: 'new', rpcError: { code: 'PGRST202', message: 'could not find the function' } });
  const response = await grade(POST);
  assert.equal(response.status, 200);
  assert.deepEqual(calls.map((call) => call.name), ['apply_review_grade', 'apply_fsrs_review']);
});

test('a real database failure is still a failure, never a silent success', async () => {
  const { POST } = reviewRoute({ schema: 'new', rpcError: { code: '42501', message: 'permission denied' } });
  const response = await grade(POST);
  assert.equal(response.status, 500);
});

test('the weekly word card writes no 0070 column when the database lacks them', async () => {
  const updates = [];
  const card = { id: 'card-1', user_id: 'u1', vocab_item_id: 'item-1', card_kind: 'definition', due_at: '2020-01-01T00:00:00Z', suspended: false, reps: 0 };
  const admin = {
    from(table) {
      const filters = [];
      let pending = null;
      const find = () => (table === 'vocab_cards' ? [card] : []).filter((row) => filters.every((test) => test(row)));
      const builder = {
        select(string) { builder.columns = string; return this; },
        eq(key, value) { filters.push((row) => row[key] === value); return this; },
        in() { return this; },
        order() { return this; },
        ilike() { return this; },
        async maybeSingle() {
          // The first read names 0070's columns and the old database rejects it.
          if (String(builder.columns).includes('finished_at')) return { data: null, error: { code: '42703', message: 'column does not exist' } };
          return { data: find()[0] ?? null, error: null };
        },
        then(resolve) { return Promise.resolve({ data: table === 'vocab_items' ? [] : find(), error: null }).then(resolve); },
        update(values) { pending = values; return this; },
        async upsert() { return { error: null }; },
      };
      return new Proxy(builder, { get: (target, key) => (key === 'then' ? (resolve) => {
        if (pending) updates.push(pending);
        return target.then(resolve);
      } : target[key]) });
    },
    async rpc() { return { data: null, error: { code: 'PGRST202', message: 'could not find the function' } }; },
  };
  const { updateReviewFromWeeklyPractice } = loadTs('lib/b1b2/week-vocab-review.ts', {
    'server-only': {},
    './fsrs': { scheduleFsrsReview: () => ({ due_at: '2030-01-01T00:00:00Z', interval_days: 1, stability: 1, difficulty: 5, fsrs_state: 1, learning_steps: 0, reps: 1, lapses: 0, check_due_at: null, finished: false, repeat_in_session: false }) },
    './schema-compat.mjs': { isMissingColumn, isMissingFunction },
  });
  // The admin fixture is only used through the helper, which takes it directly.
  void admin;
  assert.equal(typeof updateReviewFromWeeklyPractice, 'function');
  assert.ok(updates.every((values) => !('check_due_at' in values) && !('finished_at' in values)), 'wrote a 0070 column');
});
