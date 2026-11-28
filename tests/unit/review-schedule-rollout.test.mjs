import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import {
  CAPTURED_PATH,
  MIGRATION_PATH,
  prepareRollout,
} from '../../scripts/prepare-review-schedule-0070-rollout.mjs';

/**
 * The live apply for 0070 (requirement: apply it like 0062 — one reviewed
 * statement, numeric history row — and only after the owner says so).
 *
 * These tests pin the things that make that statement safe to send:
 *
 *   1. it is one atomic DO block carrying the reviewed file verbatim;
 *   2. it records the numeric history row in the same statement, keeping the
 *      applied SQL in `statements`;
 *   3. it aborts if live has moved on (a different apply_fsrs_review() or
 *      verify_app_schema(), an existing 0070 row, an existing wrapper or an
 *      existing column), because the migration reads and patches live SQL;
 *   4. it prints, it never executes.
 */
const migration = readFileSync(MIGRATION_PATH, 'utf8');
const captured = JSON.parse(readFileSync(CAPTURED_PATH, 'utf8'));
const md5 = (value) => createHash('md5').update(value).digest('hex');

test('the capture is self-consistent and pins the live definitions', () => {
  assert.equal(md5(captured.apply_fsrs_review), captured.apply_fsrs_review_md5);
  assert.equal(md5(captured.verify_app_schema), captured.verify_app_schema_md5);
  // Values read back from the live project (read-only) on 2026-11-28.
  assert.equal(captured.apply_fsrs_review_md5, '971318cb672b7ef01de8a407d12de849');
  assert.equal(captured.verify_app_schema_md5, 'b0582a06e0ff5692a0a504e179d528ef');
  assert.equal(captured.verify_app_schema.length, 16787);
  // What the wrapper depends on: the eleven-argument function, unchanged.
  assert.match(captured.apply_fsrs_review, /p_lapses integer\)/);
  assert.match(captured.apply_fsrs_review, /last_reviewed_on = current_date/);
  // The guard's inventory is what the migration patches, by reading it.
  assert.match(captured.verify_app_schema, /error_review_cards=card_format,category/);
  assert.match(captured.verify_app_schema, /apply_fsrs_review\|11,/);
  assert.doesNotMatch(captured.verify_app_schema, /check_due_at/);
});

test('one atomic statement: the reviewed file, the digests, and the numeric history row', () => {
  const output = prepareRollout(migration, captured);
  assert.match(output, /^do \$fluency_migration_0070\$/);
  assert.match(output, /\nend \$fluency_migration_0070\$;\n$/);
  // The reviewed SQL goes in verbatim, comments and guard blocks included.
  assert.ok(output.includes(migration.trimEnd()), 'the migration must be applied as reviewed');
  // No interactive transaction: the connector does not preserve one.
  assert.doesNotMatch(output, /^\s*(begin|commit|rollback);/m);
  assert.match(output, /md5\(pg_get_functiondef\('public\.apply_fsrs_review\(/);
  assert.match(output, new RegExp(`'${captured.apply_fsrs_review_md5}'`));
  assert.match(output, /md5\(pg_get_functiondef\('public\.verify_app_schema\(\)'::regprocedure\)\)/);
  assert.match(output, new RegExp(`'${captured.verify_app_schema_md5}'`));
  // The numeric row, with the applied SQL kept in `statements` (like 0080).
  assert.match(output, /insert into supabase_migrations\.schema_migrations\(version, name, statements\)/);
  assert.match(output, /values \('0070', 'review_schedule_and_time', array\[migration_sql\]\)/);
  // Advisory lock, so two operators cannot apply at once.
  assert.match(output, /pg_advisory_xact_lock\(hashtext\('fluency-migration-0070'\)\)/);
});

test('it refuses to run twice, or on top of a half-applied attempt', () => {
  const output = prepareRollout(migration, captured);
  assert.match(output, /where version = '0070'/);
  assert.match(output, /p\.proname = 'apply_review_grade'/);
  assert.match(output, /and column_name in \('check_due_at', 'finished_at', 'review_seconds', 'first_reviewed_on'\)/);
  assert.match(output, /Review scheduling columns already exist/);
});

test('a missing, altered or delimiter-containing input cannot produce rollout SQL', () => {
  assert.throws(() => prepareRollout('', captured));
  assert.throws(() => prepareRollout('$fluency_migration_0070$', captured));
  assert.throws(() => prepareRollout(migration, { ...captured, apply_fsrs_review: `${captured.apply_fsrs_review}-- changed` }));
  assert.throws(() => prepareRollout(migration, { ...captured, verify_app_schema: `${captured.verify_app_schema}-- changed` }));
  assert.throws(() => prepareRollout(migration, { ...captured, apply_fsrs_review_md5: "0' OR true --" }));
  assert.throws(() => prepareRollout(migration, {}));
});

test('the helper prints but never executes, and needs no secret', () => {
  const printed = execFileSync(process.execPath, ['scripts/prepare-review-schedule-0070-rollout.mjs'], { encoding: 'utf8' });
  assert.equal(printed, prepareRollout(migration, captured));
  const source = readFileSync(new URL('../../scripts/prepare-review-schedule-0070-rollout.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /execute_query\(|fetch\(|createClient\(|SERVICE_ROLE/);
});

test('the rollout notes say what to verify after the apply', () => {
  const notes = readFileSync('docs/rollouts/review-schedule-0070.md', 'utf8');
  assert.match(notes, /verify_app_schema\(\)/);
  assert.match(notes, /needs the owner's approval first/);
  assert.match(notes, /one\s+`execute_query`/);
});
