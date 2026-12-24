import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as recordingRetention from '../../lib/b1b2/recording-retention.mjs';
import * as speakingPart3 from '../../lib/b1b2/speaking-part3.mjs';

const USER = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const daysAgo = (days) => new Date(Date.now() - days * 86_400_000).toISOString();
const read = (path) => readFileSync(path, 'utf8');
const compiledPart3Conversation = () => ts.transpileModule(read('lib/curriculum/part3-conversation.ts'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText;

function loadExports(client) {
  const modules = {
    'server-only': {},
    '@/lib/b1b2/speaking-part3.mjs': speakingPart3,
    '@/lib/b1b2/recording-retention.mjs': recordingRetention,
    '@/utils/supabase/server': { createServerSupabase: async () => client },
  };
  const exports = {};
  runInNewContext(compiledPart3Conversation(), {
    exports,
    require: (name) => modules[name] ?? (() => { throw new Error(`Unexpected dependency ${name}`); })(),
    console,
  });
  return exports;
}

test('Labs reads only per-week Part 3 turn counts needed for the accessible discussion pool', async () => {
  const rows = [
    // Turns are counted: numbers 13 and 17 of a repeated week are two turns.
    { user_id: USER, week_number: 1, turn_index: 13, created_at: daysAgo(3) },
    { user_id: USER, week_number: 1, turn_index: 17, created_at: daysAgo(2) },
    { user_id: USER, week_number: 1, turn_index: 1, created_at: daysAgo(400) },
    ...Array.from({ length: 12 }, (_, index) => ({ user_id: USER, week_number: 2, turn_index: index + 1, created_at: daysAgo(1) })),
    { user_id: USER, week_number: 3, turn_index: 2, created_at: daysAgo(1) },
    { user_id: OTHER, week_number: 2, turn_index: 11, created_at: daysAgo(1) },
    { user_id: USER, week_number: 4, turn_index: 4, created_at: daysAgo(1) },
  ];
  const filters = {};
  let requestedWeeks;
  let since;
  const client = {
    from(table) {
      assert.equal(table, 'speaking_part3_turns');
      const chain = {
        select() { return chain; },
        eq(key, value) { filters[key] = value; return chain; },
        in(key, values) { assert.equal(key, 'week_number'); requestedWeeks = values; return chain; },
        gte(key, value) { assert.equal(key, 'created_at'); since = value; return chain; },
        then(resolve, reject) {
          const data = rows.filter((row) => row.user_id === filters.user_id && requestedWeeks.includes(row.week_number) && row.created_at >= since);
          return Promise.resolve({ data, error: null }).then(resolve, reject);
        },
      };
      return chain;
    },
  };

  const counts = await loadExports(client).readPart3TurnCounts(client, USER, [1, 2, 4, 33, 2]);
  assert.deepEqual(JSON.parse(JSON.stringify(counts)), { 1: 2, 2: 12, 4: 1 });
  assert.equal(filters.user_id, USER, 'only the learner’s own rows are queried');
  assert.deepEqual(JSON.parse(JSON.stringify(requestedWeeks)), [1, 2, 4], 'invalid and duplicate weeks are excluded');
});

test('Labs restores saved turns only where the concrete Part 3 set is unchanged', async () => {
  const queries = [];
  const client = {
    from(table) {
      const filters = {};
      let columns = '';
      let requestedWeeks = [];
      const chain = {
        select(value) { columns = value; return chain; },
        eq(key, value) { filters[key] = value; return chain; },
        in(key, values) { assert.equal(key, 'week_number'); requestedWeeks = values; return chain; },
        order() { return chain; },
        gte() { return chain; },
        then(resolve, reject) {
          queries.push({ table, columns, filters: { ...filters }, requestedWeeks: [...requestedWeeks] });
          const data = [];
          return Promise.resolve({ data, error: null }).then(resolve, reject);
        },
      };
      return chain;
    },
  };

  const state = await loadExports(client).readPart3LabState(client, USER, [1, 2, 4, 5, 33, 4]);
  assert.deepEqual(JSON.parse(JSON.stringify(state.turnsUsedByWeek)), { 1: 0, 2: 0, 4: 0, 5: 0 });
  assert.deepEqual(Object.keys(state.conversationsByWeek).map(Number), [1, 2, 4]);
  const conversationReads = queries.filter((query) => query.columns.startsWith('id,user_id'));
  assert.deepEqual(conversationReads.map((query) => query.filters.week_number), [1, 2, 4]);
  assert.ok(conversationReads.every((query) => query.filters.user_id === USER));
  assert.ok(!conversationReads.some((query) => query.filters.week_number > 4), 'old theme-frame transcripts are not loaded under the new Lab task');
});
