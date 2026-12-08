import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// 0106 (owner-approved): authenticated EXECUTE is revoked on the eight definer
// functions only triggers or owner-internal calls use; is_staff() loses anon
// EXECUTE; the placement-questions anon policy is narrowed to {authenticated}
// with the USING expression unchanged; the nine non-definer functions that had
// no search_path get the pin; the course-audio listing policy is dropped.
// This file is the executable compatibility evidence for both app/schema
// directions. The live-equivalent proofs are tests/database/authenticated-revoke-0106.sql
// and tests/database/anon-grants-0104.sql, both run by CI against the replay.

const MIGRATION = readFileSync('supabase-b1-b2/migrations/0106_authenticated_revoke_and_audio_listing.sql', 'utf8');
const CODE = MIGRATION.replace(/--[^\n]*/g, '').replace(/'(?:[^']|'')*'/g, "''");

test('0106 rewrites no schema function body; the only replacement is verify_app_schema losing exactly the expected course-audio policy entry', () => {
  // Exactly one CREATE OR REPLACE FUNCTION in the file: the declared-object
  // guard. Every other function is untouched except for ALTERs.
  const created = [...CODE.matchAll(/create\s+(or\s+replace\s+)?function\s+public\.([a-z_]+)/gi)].map((m) => m[2]);
  assert.deepEqual(created, ['verify_app_schema'], '0106 must not rewrite any function other than the guard');
  assert.doesNotMatch(CODE, /\bdrop\s+function/i, '0106 must not drop a function');

  // The guard replacement must be the 0101 definition with exactly one
  // expected policy removed. Anything else is a body rewrite.
  const migration101 = readFileSync('supabase-b1-b2/migrations/0101_teacher_feedback.sql', 'utf8');
  const take = (src, label) => {
    const start = src.indexOf('create or replace function public.verify_app_schema()');
    const end = src.indexOf('$$;', start);
    assert.notEqual(start, -1, `${label}: guard definition found`);
    return src.slice(start, end + 3);
  };
  const body101 = take(migration101, '0101');
  const body0106 = take(MIGRATION, '0106');
  const entry = 'storage|objects|public read course audio,';
  assert.equal(body101.split(entry).length, 2, 'the 0101 guard mentions the policy exactly once');
  assert.equal(body0106.split(entry).length, 1, 'the 0106 guard must not expect the course-audio policy');
  assert.equal(body101.replace(entry, ''), body0106, 'the 0106 guard must differ from 0101 by exactly that entry');
  assert.doesNotMatch(body0106, /course audio/);
  // And the proconfig 0103 pinned is re-applied after the replacement.
  assert.match(CODE, /alter function public\.verify_app_schema\(\) set search_path = pg_catalog, public, pg_temp;/);
});

test('0106 revokes exactly the eight trigger-only / owner-internal definers and the two raw eval-cache wrappers from authenticated and PUBLIC', () => {
  const revocations = [...CODE.matchAll(/revoke execute on function public\.([a-z0-9_]+)\(([^)]*)\) from ([a-z, ]+);/gi)]
    .map(([, name, args, from]) => `${name}(${args}) from ${from}`);
  const expected = [
    'enforce_output_before_progress() from authenticated, public',
    'handle_new_user() from authenticated, public',
    'import_curriculum_preference() from authenticated, public',
    'record_activity(uuid, date) from authenticated, public',
    'reward_checkpoint() from authenticated, public',
    'reward_lesson_completion() from authenticated, public',
    'reward_speaking_attempt() from authenticated, public',
    'reward_writing_submission() from authenticated, public',
    'get_ai_eval_cache(text) from authenticated, public',
    'set_ai_eval_cache(text,text,text,jsonb) from authenticated, public',
    'is_staff() from anon, public',
  ];
  assert.deepEqual(revocations.sort(), expected.sort());
});

test('0106 keeps authenticated EXECUTE on every function the app calls with the user JWT', () => {
  // Not in the revoke list: the app calls all of these or CI pins them.
  const kept = [
    'apply_fsrs_review', 'apply_review_grade', 'consume_ai_usage', 'evaluate_badges',
    'get_ai_usage_status', 'is_teacher',
    'log_ai_request', 'mark_error_card_mastered', 'mark_teacher_feedback_seen',
    'refresh_current_week', 'reserve_issue_report', 'reveal_error_card_hint',
    'review_vocab_card', 'teacher_add_feedback', 'teacher_get_data_deletion_generations',
    'teacher_get_roster', 'teacher_set_pilot', 'teacher_submit_review',
  ];
  for (const name of kept) {
    assert.doesNotMatch(CODE, new RegExp(`revoke[^;]*public\\.${name}\\(`), `${name} must keep authenticated EXECUTE`);
  }
});

test('0106 is_staff revoke is anon-only: authenticated keeps it and the policy keeps using it', () => {
  assert.match(CODE, /revoke execute on function public\.is_staff\(\) from anon, public;/);
  assert.doesNotMatch(CODE, /revoke[^;]*is_staff\(\)[^;]*authenticated/);
  // The policy is narrowed to {authenticated} and the USING expression is the
  // byte-for-byte live one.
  assert.match(MIGRATION, /drop policy if exists "public read placement questions" on public\.placement_questions;/);
  assert.match(MIGRATION, /for select\s+to authenticated\s+using \(is_staff\(\)\)/);
});

test('0106 pins the eight replay-present non-definer functions unconditionally and the live-only two-argument get_due_cards only when it exists', () => {
  // The guarded pin lives inside a DO block; take it out of the flat scan so
  // everything matched here is unguarded.
  const unguarded = CODE.replace(/do\s*\$\$[\s\S]*?\$\$;/g, '');
  const pins = [...unguarded.matchAll(/alter function public\.([a-z0-9_]+)\(([^)]*)\) set (search_path = [^;]+);/gi)]
    .map(([, name, args, config]) => `${name}(${args}): ${config.trim()}`)
    // The guard's re-pin (0103's proconfig, re-applied after the replacement)
    // is asserted in the body-rewrite test, not here.
    .filter((line) => !line.startsWith('verify_app_schema('));
  const expected = [
    'touch_updated_at(): search_path = pg_catalog, public, pg_temp',
    'level_for_xp(integer): search_path = pg_catalog, public, pg_temp',
    'get_learner_dashboard(): search_path = pg_catalog, public, pg_temp',
    'strip_answer_fields(jsonb): search_path = pg_catalog, public, pg_temp',
    'import_course(jsonb): search_path = pg_catalog, public, pg_temp',
    'import_assessments(jsonb): search_path = pg_catalog, public, pg_temp',
    'get_due_cards(integer): search_path = pg_catalog, public, pg_temp',
    'get_ai_observability_summary(integer): search_path = pg_catalog, public, pg_temp',
  ];
  assert.deepEqual(pins.sort(), expected.sort());
  // The two-argument overload is live-only drift: pinned inside an existence
  // guard, never by an unguarded ALTER. (Assert against the raw file: the
  // literals this depends on are stripped from CODE.)
  assert.match(MIGRATION, /if exists \(\s*select 1 from pg_proc p join pg_namespace n on n\.oid = p\.pronamespace\s*where n\.nspname = 'public' and p\.proname = 'get_due_cards' and p\.pronargs = 2\s*\) then\s*alter function public\.get_due_cards\(integer, text\) set search_path/);
  assert.doesNotMatch(MIGRATION, /^alter function public\.get_due_cards\(integer, text\)/m);
});

test('0106 drops the course-audio listing policy and touches no other storage policy or the bucket', () => {
  // The verify_app_schema guard legitimately references storage.buckets;
  // scope the "touches nothing else" assertions to the rest of the file.
  const guardStart = CODE.indexOf('create or replace function public.verify_app_schema()');
  const guardEnd = CODE.indexOf('$$;', guardStart);
  const code = CODE.slice(0, guardStart) + CODE.slice(guardEnd);
  assert.match(code, /drop policy if exists "public read course audio" on storage\.objects;/);
  assert.doesNotMatch(code, /create policy "public read course audio"/i);
  assert.doesNotMatch(code, /alter\s+table\s+storage/i);
  assert.doesNotMatch(code, /storage\.buckets/i);
});

test('0106 ends with a post-check that aborts on any deviation, including the trigger bindings', () => {
  assert.match(MIGRATION, /0106: authenticated can still execute/);
  assert.match(MIGRATION, /0106: service_role lost EXECUTE on %/);
  assert.match(MIGRATION, /0106: authenticated lost EXECUTE on app RPC %/);
  assert.match(MIGRATION, /0106: anon can still execute SECURITY DEFINER functions/);
  assert.match(MIGRATION, /0106: SECURITY DEFINER functions without the pinned search_path/);
  assert.match(MIGRATION, /0106: the placement-questions policy does not match/);
  assert.match(MIGRATION, /0106: the public read course audio storage policy still exists/);
  assert.match(MIGRATION, /writing_submission_reward/);
});

test('CI runs the 0106 proof and the rewritten 0104 assertions after the replay', () => {
  const ci = readFileSync('.github/workflows/ci.yml', 'utf8');
  const apply = ci.indexOf('timeout 300 psql "$db" -v ON_ERROR_STOP=1 -q -f "$file"');
  const proof = ci.indexOf('psql "$db" -v ON_ERROR_STOP=1 -f tests/database/authenticated-revoke-0106.sql');
  assert.notEqual(proof, -1, 'the 0106 database proof must run');
  assert.ok(apply < proof, '0106 proof runs after the migration replay');
  assert.match(ci, /psql "\$db" -v ON_ERROR_STOP=1 -f tests\/database\/anon-grants-0104\.sql/);
});
