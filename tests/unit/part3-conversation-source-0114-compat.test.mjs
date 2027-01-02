// 0114 gives a Part 3 turn a source. What the file changes and does not change,
// and both rolling-deployment directions, without a database. The database
// itself is tested in tests/database/part3-conversation-source-0114.mjs, and the
// learner's side in tests/unit/part3-separate-conversations.test.mjs.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { part3Source, part3TurnSource, readPart3Turns, readPart3TurnsWithSource, reservePart3Turn } from '../../lib/b1b2/speaking-part3.mjs';
import { validateEvidence } from '../../scripts/check-migration-compatibility.mjs';
import { USER, part3World } from '../helpers/part3-world.mjs';

const read = (path) => readFileSync(path, 'utf8');
const code = (sql) => sql.replace(/--[^\n]*/g, '');
const m0110 = read('supabase-b1-b2/migrations/0110_recording_retention.sql');
const m0114 = read('supabase-b1-b2/migrations/0114_part3_conversation_source.sql');
const undo = code(read('docs/rollouts/part3-conversation-source-0114-undo.sql'));
const select = code(read('docs/rollouts/part3-conversation-source-0114.select.sql'));
const RESERVE = 'create or replace function public.reserve_speaking_part3_turn(';

function definition(source) {
  const start = source.indexOf(RESERVE);
  assert.equal(source.split(RESERVE).length, 2, 'defined once');
  const open = source.indexOf(' as $$', start) + ' as $$'.length;
  return { head: source.slice(start, open), body: source.slice(open, source.indexOf('$$;', open)) };
}
const tokens = (sql) => code(sql).replace(/([(),;])/g, ' $1 ').split(/\s+/).filter(Boolean).join(' ');
const withoutSource = (body) => body.replace(/^[ \t]*-- >>> 0114 source\n[\s\S]*?^[ \t]*-- <<< 0114 source\n/gm, '');
const md5 = (text) => createHash('md5').update(text).digest('hex');

test('the new function is the 0110 function plus the marked source lines', () => {
  const [before, after] = [definition(m0110), definition(m0114)];
  assert.equal(tokens(withoutSource(after.body)), tokens(before.body));
  assert.match(after.body, /interval '12 months'[\s\S]*and source = p_source/);
  // No default: a call without a source can only mean the old function.
  assert.match(after.head, /p_extension text, p_source text\n\) returns jsonb/);
  assert.match(after.head, /security definer set search_path = pg_catalog, public, pg_temp as/);
  assert.match(m0114, /revoke all on function public\.reserve_speaking_part3_turn\(uuid, smallint, uuid, text, text\) from public, anon, authenticated;\ngrant execute on function public\.reserve_speaking_part3_turn\(uuid, smallint, uuid, text, text\) to service_role;/);
  // The read-only check names these two bodies.
  for (const { body } of [before, after]) assert.ok(select.includes(md5(body)));
});

test('0114 changes no row and removes only the old unique rule', () => {
  const outside = code(m0114.replace(definition(m0114).body, ''));
  assert.doesNotMatch(outside, /\b(?:update public|insert into|delete from|truncate|drop (?:table|column|function|policy|index|trigger)|create policy|not null)\b/i);
  assert.deepEqual([...outside.matchAll(/drop constraint if exists (\w+)/g)].map((match) => match[1]),
    ['speaking_part3_turns_source_check', 'speaking_part3_turns_user_id_week_number_turn_index_key']);
  assert.ok(outside.indexOf('create unique index') < outside.indexOf('speaking_part3_turns_user_id_week_number_turn_index_key'), 'the new rule comes first');
  assert.match(outside, /add column if not exists source text;/, 'empty, with no default');
});

test('the undo deletes no row, and stops when a turn has a source', () => {
  assert.doesNotMatch(undo, /\b(?:update public|insert into|delete from|truncate)\b/i);
  assert.ok(undo.indexOf('raise exception') < undo.indexOf('drop index'));
  assert.match(undo, /drop function if exists public\.reserve_speaking_part3_turn\(uuid, smallint, uuid, text, text\);/);
});

test('the before and after query only reads, and shows no learner text or id', () => {
  const words = select.replace(/'(?:[^']|'')*'/g, "''");
  assert.doesNotMatch(words, /\b(?:insert|update|delete|alter|create|drop|grant|revoke|truncate|do|set)\b/i);
  assert.equal(words.trim().split(';').filter(Boolean).length, 1, 'one statement');
  assert.doesNotMatch(words, /transcript|recording_path|user_id/i);
});

test('old app, new database: its call and its rows are as before', async () => {
  const world = await part3World();
  const reserve = (week) => world.client.rpc('reserve_speaking_part3_turn', { p_user_id: USER, p_week_number: week, p_turn_id: randomUUID(), p_extension: 'webm' });
  for (let turn = 1; turn <= 12; turn += 1) {
    const { data, error } = await reserve(2);
    assert.deepEqual([error, data.turnIndex, data.turnsUsed], [null, turn, turn]);
  }
  assert.match((await reserve(2)).error.message, /limit reached/);
  assert.ok(world.turns.every((turn) => turn.source === null));
});

test('new app, old database: only a missing column or function starts the old way', async () => {
  const asked = [];
  const answer = (error) => readPart3Turns(5, 'labs', (ofSource) => {
    const query = { eq: (...filter) => { asked.push(filter); return Promise.resolve({ data: null, error }); }, then: (done) => done({ data: ['shared'], error: null }) };
    return ofSource(query);
  });
  for (const code of ['42703', 'PGRST204']) assert.deepEqual((await answer({ code })).data, ['shared']);
  assert.equal((await answer({ code: '57014' })).error.code, '57014', 'another error is never hidden');
  assert.deepEqual(asked, Array(3).fill(['source', 'labs']));
  for (const week of [1, 2, 3, 4]) await readPart3Turns(week, 'labs', (ofSource) => ofSource({ eq: () => assert.fail('Weeks 1-4 have no source') }));
  assert.equal((await readPart3TurnsWithSource(async () => ({ data: null, error: { code: '57014' } }))).error.code, '57014');

  const calls = [];
  const admin = (error) => ({ rpc: async (name, args) => { calls.push('p_source' in args); return 'p_source' in args ? { data: null, error } : { data: 'shared', error: null }; } });
  const turn = { p_user_id: USER, p_week_number: 5, p_turn_id: randomUUID(), p_extension: 'webm' };
  assert.equal((await reservePart3Turn(admin({ code: 'PGRST202' }), turn, 'labs')).data, 'shared');
  const full = { code: 'P0001', message: 'Part 3 discussion limit reached for this week' };
  assert.equal((await reservePart3Turn(admin(full), turn, 'labs')).error, full, 'a full conversation never goes on in the old one');
  assert.deepEqual(calls, [true, false, true]);
});

test('a source is labs, week or unknown', () => {
  assert.deepEqual([part3Source('labs'), part3Source('week'), part3Source(null), part3Source('LABS'), part3Source('x')], ['labs', 'week', 'week', null, null]);
  assert.equal(part3TurnSource({ week_number: 4, source: null }), undefined);
  assert.equal(part3TurnSource({ week_number: 5 }), undefined);
  assert.deepEqual([part3TurnSource({ week_number: 5, source: null }), part3TurnSource({ week_number: 5, source: 'labs' })], [null, 'labs']);
});

test('0114 registers evidence for both rolling directions', () => {
  validateEvidence([{ status: 'A', path: 'supabase-b1-b2/migrations/0114_part3_conversation_source.sql' }], JSON.parse(read('tests/migration-compatibility.json')), (path) => {
    try { read(path); return true; } catch { return false; }
  });
});
