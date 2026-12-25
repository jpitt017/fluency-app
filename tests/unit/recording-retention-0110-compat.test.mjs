import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import ts from 'typescript';
import * as recordingRetention from '../../lib/b1b2/recording-retention.mjs';
import * as issueTypes from '../../lib/issues/types.mjs';
import * as recordingCleanup from '../../lib/b1b2/recording-cleanup.mjs';
import { validateEvidence } from '../../scripts/check-migration-compatibility.mjs';

const read = (path) => readFileSync(path, 'utf8');
const m0100 = read('supabase-b1-b2/migrations/0100_speaking_part3_turns.sql');
const m0110 = read('supabase-b1-b2/migrations/0110_recording_retention.sql');
const undo = read('docs/rollouts/recording-retention-0110-undo.sql');
const PIN = 'set search_path = pg_catalog, public, pg_temp';

function definition(source, name) {
  const start = source.indexOf(`create or replace function public.${name}(`);
  assert.notEqual(start, -1, `${name} is not defined`);
  const open = source.indexOf(' as $$', start) + ' as $$'.length;
  return { head: source.slice(start, open), body: source.slice(open, source.indexOf('$$;', open)) };
}
const stripBlocks = (body, marker) => body.replace(new RegExp(`^[ \\t]*-- >>> ${marker}\\n[\\s\\S]*?^[ \\t]*-- <<< ${marker}\\n`, 'gm'), '');
const without = (body, part) => { assert.equal(body.split(part).length, 2, `expected once: ${part.slice(0, 60)}`); return body.replace(part, ''); };
const tokens = (body) => body.replace(/--[^\n]*/g, '').split(/\s+/).filter(Boolean).join(' ');

test('0110 changes only its marked blocks in the daily clean-up', () => {
  let old = stripBlocks(definition(m0100, 'cleanup_expired_retention_data').body, '0100 part3');
  // The two Practice statements that 0110 replaces: collect, then clear.
  const from = old.indexOf('  select coalesce(array_agg(audio_path)');
  const to = old.indexOf('  return jsonb_build_object(');
  assert.match(old.slice(from, to), /update public\.speaking_attempts\s+set audio_path = null/);
  old = old.slice(0, from) + old.slice(to);
  const now = stripBlocks(definition(m0110, 'cleanup_expired_retention_data').body, '0110 recording retention');
  assert.equal(tokens(now), tokens(old));
});

test('0110 changes only the number and the limit when a turn is reserved', () => {
  const old = definition(m0100, 'reserve_speaking_part3_turn').body;
  const now = stripBlocks(definition(m0110, 'reserve_speaking_part3_turn').body, '0110 recording retention');
  const oldLimit = `  select coalesce(max(turn_index), 0) + 1 into v_index
    from public.speaking_part3_turns
   where user_id = p_user_id and week_number = p_week_number;
  if v_index > 12 then
`;
  assert.equal(tokens(now).replace("'path', v_path, );", "'path', v_path);"), tokens(without(old, oldLimit)));
});

test('0110 and its undo keep the search_path from 0103 and server-only grants', () => {
  const names = ['reserve_speaking_part3_turn', 'cleanup_expired_retention_data'];
  for (const [source, list] of [[m0110, [...names, 'list_expired_practice_files', 'list_expired_week_speaking_files']], [undo, names]]) {
    for (const name of list) {
      assert.ok(definition(source, name).head.includes(PIN), `${name} does not restate the pinned search_path`);
      assert.match(source, new RegExp(`revoke all on function public\\.${name}\\([^)]*\\) from public, anon, authenticated;\\ngrant execute on function public\\.${name}\\([^)]*\\) to service_role;`));
    }
    assert.doesNotMatch(source, /set search_path = (?!pg_catalog, public, pg_temp)/);
    assert.doesNotMatch(source, /grant [^;]* to [^;]*(?:anon|authenticated|public)/);
  }
  // The undo puts the 0100 bodies back exactly.
  for (const name of names) assert.equal(definition(undo, name).body, definition(m0100, name).body);
});

test('0110 only lists files, and removes nothing', () => {
  const code = m0110.replace(/--[^\n]*/g, '');
  assert.doesNotMatch(code, /drop (?:table|column|function|policy|index)|delete from (?:storage|public\.(?:speaking|week|teacher))|update (?:storage|public\.(?!speaking_part3_turns\s+set status = 'failed'))/i);
  assert.deepEqual([...code.matchAll(/drop constraint if exists (\w+)/g)].map((m) => m[1]), ['speaking_part3_turns_turn_index_check']);
  for (const name of ['list_expired_practice_files', 'list_expired_week_speaking_files']) {
    assert.match(definition(m0110, name).head, /language sql stable/);
  }
});

const LISTS = ['list_expired_practice_files', 'list_expired_week_speaking_files'];

/** Run the real daily route with a fake database and fake Storage. */
async function runRoute(cleanup, { lists = null } = {}) {
  const calls = { rpc: [], removed: [] };
  const query = { select: () => query, eq: () => query, neq: () => query, gte: () => query, is: () => query, order: () => query, limit: async () => ({ data: [], error: null }) };
  const admin = {
    rpc: async (name) => {
      calls.rpc.push(name);
      if (LISTS.includes(name)) {
        if (!lists) return { data: null, error: { code: 'PGRST202', message: 'not found' } };
        const data = lists[name] ?? [];
        lists[name] = [];
        return { data, error: null };
      }
      return name === 'cleanup_expired_retention_data' ? { data: cleanup, error: null } : { data: 0, error: null };
    },
    from: () => query,
    storage: { from: (bucket) => ({ remove: async (paths) => { assert.equal(bucket, 'speaking-recordings'); calls.removed.push(...paths); return { data: paths.map((name) => ({ name })), error: null }; } }) },
  };
  const compiled = ts.transpileModule(read('src/app/api/cron/retention/route.ts'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  const modules = {
    'next/server': { NextResponse: { json: (body, init) => ({ body, status: init?.status ?? 200 }) } },
    '@supabase/supabase-js': { createClient: () => admin },
    '@/lib/issues/email': { sendIssueAlert: async () => {} },
    '@/lib/issues/types.mjs': issueTypes,
    '@/lib/observability/server': { recordOperationalError: async () => {} },
    '@/lib/b1b2/recording-retention.mjs': recordingRetention,
    '@/lib/b1b2/recording-cleanup.mjs': recordingCleanup,
  };
  runInNewContext(compiled, {
    exports, console: { error() {}, log() {} },
    require: (name) => { if (!(name in modules)) throw new Error(`Unexpected dependency ${name}`); return modules[name]; },
    process: { env: { CRON_SECRET: 'fake', NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:1', SUPABASE_SERVICE_ROLE_KEY: 'fake' } },
  });
  const response = await exports.GET({ headers: { get: () => 'Bearer fake' } });
  return { response, calls };
}

test('new app + new schema: the daily route deletes from the lists, not from the clean-up', async () => {
  const path = `${'1'.repeat(8)}-1111-4111-8111-${'1'.repeat(12)}/part3/1/a.webm`;
  const { response, calls } = await runRoute({ cache_deleted: 1, part3_turns_deleted: 0, expired_audio_paths: [path] }, {
    lists: { list_expired_practice_files: [{ object_name: path, file_created_at: '2020-01-01T00:00:00.123456+00:00' }] },
  });
  assert.equal(response.status, 200);
  assert.deepEqual(calls.removed, [path], 'deleted once');
  assert.equal(response.body.storageFilesRemoved, 1);
  assert.equal(response.body.recordings.mode, 'count');
});

test('new app + old schema: files named by the 0100 clean-up are deleted, weekly lessons are skipped', async () => {
  const paths = ['fake/part3/1/a.webm', 'fake/practice.webm'];
  const { response, calls } = await runRoute({ cache_deleted: 1, logs_deleted: 2, usage_deleted: 3, drafts_deleted: 0, part3_turns_deleted: 2, expired_audio_paths: paths });
  assert.equal(response.status, 200);
  assert.deepEqual(calls.removed, paths);
  assert.equal(response.body.storageFilesRemoved, 2);
  assert.match(response.body.recordings.weekly, /skipped/);
});

test('0110 registers evidence for both rolling directions', () => {
  validateEvidence([{ status: 'A', path: 'supabase-b1-b2/migrations/0110_recording_retention.sql' }], JSON.parse(read('tests/migration-compatibility.json')), (path) => {
    try { read(path); return true; } catch { return false; }
  });
});
