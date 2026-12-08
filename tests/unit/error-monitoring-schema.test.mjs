import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { validateEvidence } from '../../scripts/check-migration-compatibility.mjs';

const migration = readFileSync('supabase-b1-b2/migrations/0102_error_monitoring.sql', 'utf8');
const dbTest = readFileSync('tests/database/app-error-monitoring-0102.sql', 'utf8');
const deletionFn = readFileSync('supabase-b1-b2/migrations/0101_teacher_feedback.sql', 'utf8');

test('0102 stores daily fixed-label aggregates only and does not identify a learner', () => {
  assert.match(migration, /create table if not exists public\.app_error_daily/i);
  assert.match(migration, /primary key \(day_utc, page, action, event_kind\)/i);
  assert.match(migration, /force row level security/i);
  assert.match(migration, /revoke all on table public\.app_error_daily from public, anon, authenticated, service_role/i);
  assert.doesNotMatch(migration, /\b(user_id|owner_id|request_body|error_message|recording_path|ip_address)\b/i);
  assert.match(migration, /once per second/i);
  assert.match(migration, /event_count < 500/i);
});

test('0102 grants RPCs only to service_role and retains exactly 90 UTC days', () => {
  for (const signature of [
    'record_app_error(text, text, text)',
    'get_app_error_daily(integer)',
    'cleanup_app_error_daily()',
  ]) {
    assert.match(migration, new RegExp(`revoke all on function public\\.${signature.replace(/[()]/g, '\\$&')} from public, anon, authenticated`, 'i'));
    assert.match(migration, new RegExp(`grant execute on function public\\.${signature.replace(/[()]/g, '\\$&')} to service_role`, 'i'));
  }
  assert.match(migration, /day_utc < timezone\('utc', clock_timestamp\(\)\)::date - 89/i);
  assert.match(dbTest, /has_function_privilege\('service_role'.*'execute'\)/s);
  assert.match(dbTest, /has_function_privilege\('anon'.*'execute'\)/s);
  assert.match(dbTest, /has_function_privilege\('authenticated'.*'execute'\)/s);
  assert.match(dbTest, /has_table_privilege\('service_role'.*'select'\)/s);
  assert.match(dbTest, /SET LOCAL ROLE anon/);
  assert.match(dbTest, /SET LOCAL ROLE authenticated/);
  assert.match(dbTest, /SET LOCAL ROLE service_role/);
  assert.match(dbTest, /no test-created privileges/i);
});

test('0102 records executable tests for both rolling app/schema directions', () => {
  const manifest = JSON.parse(readFileSync('tests/migration-compatibility.json', 'utf8'));
  const evidence = validateEvidence([
    { status: 'A', path: 'supabase-b1-b2/migrations/0102_error_monitoring.sql' },
  ], manifest, (path) => {
    try { readFileSync(path); return true; } catch { return false; }
  });
  assert.deepEqual(evidence, [
    'tests/unit/error-monitoring-route.test.mjs',
    'tests/unit/error-monitoring-schema.test.mjs',
    'tests/unit/error-monitoring-ui.test.mjs',
  ]);
});

test('the existing delete_my_learning_data function is not rewritten or extended by 0102', () => {
  assert.doesNotMatch(migration, /delete_my_learning_data/i);
  assert.doesNotMatch(migration, /create or replace function public\.(delete_my_learning_data|cleanup_expired_retention_data)/i);
  assert.match(deletionFn, /create or replace function public\.delete_my_learning_data\(\)/i);
  assert.match(dbTest, /aggregate operational logs must not be wired to learner-data deletion/);
});
