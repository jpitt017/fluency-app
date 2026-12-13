import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const USER = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const read = (path) => readFileSync(path, 'utf8');
const compiledPart3Conversation = () => ts.transpileModule(read('lib/curriculum/part3-conversation.ts'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText;

function loadExports(client, { projectPart3Conversation = () => ({ turns: [], turnsUsed: 0 }), isPart3ConversationFinished = () => false } = {}) {
  const modules = {
    'server-only': {},
    '@/lib/b1b2/speaking-part3.mjs': { isPart3ConversationFinished, projectPart3Conversation },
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
    { user_id: USER, week_number: 1, turn_index: 1 },
    { user_id: USER, week_number: 1, turn_index: 5 },
    { user_id: USER, week_number: 2, turn_index: 12 },
    { user_id: USER, week_number: 3, turn_index: 2 },
    { user_id: OTHER, week_number: 2, turn_index: 11 },
    { user_id: USER, week_number: 4, turn_index: 4 },
  ];
  const filters = {};
  let requestedWeeks;
  const client = {
    from(table) {
      assert.equal(table, 'speaking_part3_turns');
      const chain = {
        select() { return chain; },
        eq(key, value) { filters[key] = value; return chain; },
        in(key, values) { assert.equal(key, 'week_number'); requestedWeeks = values; return chain; },
        then(resolve, reject) {
          const data = rows.filter((row) => row.user_id === filters.user_id && requestedWeeks.includes(row.week_number));
          return Promise.resolve({ data, error: null }).then(resolve, reject);
        },
      };
      return chain;
    },
  };

  const counts = await loadExports(client).readPart3TurnCounts(client, USER, [1, 2, 4, 33, 2]);
  assert.deepEqual(JSON.parse(JSON.stringify(counts)), { 1: 5, 2: 12, 4: 4 });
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
