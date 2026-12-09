import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { validateEvidence } from '../../scripts/check-migration-compatibility.mjs';

const migration = readFileSync('supabase-b1-b2/migrations/0107_week_input_reflections.sql', 'utf8');
const priorGuard = readFileSync('supabase-b1-b2/migrations/0106_authenticated_revoke_and_audio_listing.sql', 'utf8');
const priorDeletion = readFileSync('supabase-b1-b2/migrations/0101_teacher_feedback.sql', 'utf8');
const acceptance = readFileSync('tests/database/week-input-reflections-0107.sql', 'utf8');

test('0107 is additive for the old app: it adds one private table and does not narrow existing access', () => {
  assert.match(migration, /create table if not exists public\.week_input_reflections/i);
  assert.match(migration, /alter table public\.week_input_reflections enable row level security/i);
  assert.match(migration, /revoke all on table public\.week_input_reflections from public, anon, authenticated/i);
  assert.match(migration, /grant select, insert, update, delete on table public\.week_input_reflections to authenticated/i);
  assert.match(migration, /create policy "week input reflections own select"[\s\S]*?using \(auth\.uid\(\) = user_id\)/i);

  // Re-runnable policy/trigger replacement is limited to the new table. There
  // is no destructive schema change or revoke against an object the old app uses.
  const drops = [...migration.matchAll(/^\s*drop\s+(?:policy|trigger)\b[\s\S]*?;/gim)].map(([statement]) => statement);
  assert.ok(drops.length > 0);
  assert.ok(drops.every((statement) => /on public\.week_input_reflections\b/i.test(statement)));
  assert.doesNotMatch(migration, /\bdrop\s+(?:table|column|function)\b/i);
  assert.doesNotMatch(migration, /\balter\s+table\s+public\.(?!week_input_reflections\b)/i);
  assert.doesNotMatch(migration, /\brevoke\b[^;]*\bon\s+(?:table|function)\s+public\.(?!week_input_reflections\b)/i);
  assert.doesNotMatch(migration, /create\s+or\s+replace\s+function\s+public\.(?:delete_my_learning_data|verify_app_schema)/i);
});

test('the 0107 exact anchors match the current replayed deletion and schema-guard definitions', () => {
  for (const anchor of [
    'weekly_reports,writing_drafts,teacher_feedback,writing_submissions',
    'writing_drafts=created_at,plan_notes,source,text,updated_at,user_id,week_number;',
    'public|writing_drafts|writing drafts own delete',
    'public|writing_drafts|writing_drafts_touch',
  ]) assert.ok(priorGuard.includes(anchor), `0106 verify_app_schema() is missing anchor: ${anchor}`);
  assert.ok(priorDeletion.includes(
    "if to_regclass('public.week_input_answers') is not null then execute 'delete from public.week_input_answers where user_id = $1' using v_uid; end if;",
  ), '0101 delete_my_learning_data() is missing the 0107 insertion anchor');
  assert.match(migration, /-- >>> 0107 week input reflections[\s\S]*?delete from public\.week_input_reflections[\s\S]*?-- <<< 0107 week input reflections/,
    'the 0107 deletion addition must be isolated for the Part 3 function-delta proof');
});

test('0107 extends the current deletion/schema guards by exact-anchor patch, not stale body replacement', () => {
  assert.match(migration, /pg_get_functiondef\('public\.delete_my_learning_data\(\)'::regprocedure\)/i);
  assert.match(migration, /0107 deletion anchor missing in delete_my_learning_data/i);
  assert.match(migration, /pg_get_functiondef\('public\.verify_app_schema\(\)'::regprocedure\)/i);
  assert.match(migration, /0107 verify_app_schema\(\) anchor missing/i);
  assert.match(migration, /week_input_reflections=created_at,response,skill,updated_at,user_id,week/i);
  assert.match(acceptance, /verify_delete_my_learning_data_coverage\(\)/i);
  assert.match(acceptance, /verify_app_schema\(\)/i);
  assert.match(acceptance, /Deleting the owner must leave the other learner reflection intact/i);
});

test('0107 registers executable evidence for both rolling app/schema directions', () => {
  const manifest = JSON.parse(readFileSync('tests/migration-compatibility.json', 'utf8'));
  const evidence = validateEvidence([
    { status: 'A', path: 'supabase-b1-b2/migrations/0107_week_input_reflections.sql' },
  ], manifest, (path) => {
    try { readFileSync(path); return true; } catch { return false; }
  });
  assert.deepEqual(evidence, [
    'tests/unit/week-input-reflection-route.test.mjs',
    'tests/unit/week-input-reflections-0107-compat.test.mjs',
    'tests/unit/week-work-storage.test.mjs',
  ]);
});
