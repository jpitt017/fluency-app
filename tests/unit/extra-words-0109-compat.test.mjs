import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { validateEvidence } from '../../scripts/check-migration-compatibility.mjs';
import { addWordsToKnow, setWordKept } from '../../lib/curriculum/extra-words.mjs';

const migration = readFileSync('supabase-b1-b2/migrations/0109_extra_words.sql', 'utf8');
const code = migration.replace(/--[^\n]*/g, '');
const NEW_TABLES = ['extra_word_settings', 'learner_extra_words', 'extra_input_log', 'review_time_daily', 'external_test_results'];

test('old app + new schema: 0109 only adds, and touches no object the old app uses', () => {
  const created = [...code.matchAll(/create table if not exists public\.(\w+)/g)].map((match) => match[1]);
  assert.deepEqual(created, NEW_TABLES);
  assert.doesNotMatch(code, /\bdrop\s+(?:table|column|function|index)\b/i);
  for (const [, table] of code.matchAll(/(?:alter table|drop (?:policy|trigger)[^;]*? on|grant[^;]*? on table|revoke[^;]*? on table) public\.(\w+)/gi)) {
    assert.ok(NEW_TABLES.includes(table), `${table} is not a 0109 table`);
  }
  // The two shared functions are patched by anchor, never written out again.
  assert.doesNotMatch(code, /create or replace function public\.(?:delete_my_learning_data|verify_app_schema|apply_review_grade|apply_fsrs_review)/i);
});

test('the browser can never send its own word: writes with text are server-only', () => {
  assert.match(code, /revoke all on function public\.add_extra_words\([^)]*\) from public, anon, authenticated;/);
  assert.match(code, /grant select on table public\.learner_extra_words to authenticated;/);
  assert.doesNotMatch(code, /grant (?!select)[^;]*on table public\.learner_extra_words to authenticated/);
});

for (const [name, error] of [
  ['a missing function', { code: 'PGRST202', message: 'Could not find the function public.add_extra_words' }],
  ['a missing table', { code: 'PGRST205', message: "Could not find the table 'public.learner_extra_words'" }],
]) {
  test(`new app + old schema: ${name} reads as "not available yet", not as a failure`, async () => {
    const query = { select: () => query, eq: () => query, then: (done) => done({ data: [], error: null }) };
    const client = { from: () => query, rpc: async () => ({ data: null, error }) };
    const words = [{ word: 'a rota', term: 'rota', meaning: 'a list', es: 'un turno' }];
    assert.deepEqual(await addWordsToKnow({ client, admin: client, userId: 'u', week: 3, skill: 'reading', words, text: '' }), { supported: false, ok: false, items: [] });
    assert.equal((await setWordKept(client, 'id', false)).supported, false);
  });
}

test('0109 registers evidence for both rolling directions', () => {
  const manifest = JSON.parse(readFileSync('tests/migration-compatibility.json', 'utf8'));
  validateEvidence([{ status: 'A', path: 'supabase-b1-b2/migrations/0109_extra_words.sql' }], manifest, (path) => {
    try { readFileSync(path); return true; } catch { return false; }
  });
});
