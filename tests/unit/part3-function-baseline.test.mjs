import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

// Guard required by review: 0100 rewrites four existing functions as full
// CREATE OR REPLACE definitions copied from the migrations before it. If any
// OTHER migration that changes one of those functions lands on main before
// 0100 is applied, 0100's copies are stale and would silently overwrite the
// newer definition at replay time. This test pins the exact set of
// migrations that modify each function, so such a migration fails CI here
// (no database needed) and tests/database/part3-function-delta.mjs fails the
// db-replay job too — until 0100 is rebased on top of it.

const MIGRATIONS = 'supabase-b1-b2/migrations/';
const FUNCTIONS = [
  'guard_pending_data_deletion_storage',
  'delete_my_learning_data',
  'cleanup_expired_retention_data',
  'list_late_deletion_files',
];

// The migrations (besides 0100 itself) that write or pg_get_functiondef-patch
// each function today. Computed the same way the guard computes them.
const BASELINE = {
  guard_pending_data_deletion_storage: ['0081', '0100'],
  list_late_deletion_files: ['0081', '0100'],
  // 0101 is 0100's definition plus two marked ">>> 0101 teacher feedback"
  // blocks (one direct delete, one on the per-recording path). That is allowed
  // only because it is additive: tests/unit/teacher-feedback-deletion-delta
  // proves the surviving token stream is 0100's, so 0100's copies stay valid
  // and nothing 0100 wrote is silently replaced.
  delete_my_learning_data: [
    '0011', '0013', '0023', '0024', '0030', '0031', '0032', '0035', '0040',
    '0041', '0042', '0043', '0044', '0049', '0059', '0060', '0080', '0081', '0090', '0100', '0101', '0107', '0109',
  ],
  // 0110 starts from 0100's definition and changes only the file section, in
  // marked blocks: tests/unit/recording-retention-0110-compat.test.mjs.
  cleanup_expired_retention_data: ['0012', '0013', '0024', '0090', '0100', '0110'],
};

/** Migration numbers whose SQL writes (create/replace) or patches (do-block) the function. */
function modifyingMigrations(fn) {
  const out = new Set();
  for (const file of readdirSync(MIGRATIONS)) {
    if (!file.endsWith('.sql')) continue;
    const num = file.slice(0, 4);
    const sql = readFileSync(MIGRATIONS + file, 'utf8');
    if (new RegExp(`create (or replace )?function public\\.${fn}\\(`).test(sql)) {
      out.add(num);
      continue;
    }
    // A patch block reads the live definition of exactly this function and
    // executes the modified text.
    for (const block of sql.split(/^do \$\$/m).slice(1)) {
      if (new RegExp(`pg_get_functiondef\\('public\\.${fn}\\(`).test(block) && /\bexecute\b/.test(block)) {
        out.add(num);
        break;
      }
    }
  }
  return [...out].sort();
}

test('no migration other than the pinned baseline modifies the four functions 0100 rewrites', () => {
  for (const fn of FUNCTIONS) {
    const found = modifyingMigrations(fn);
    assert.deepEqual(
      found,
      BASELINE[fn],
      `${fn} is modified by ${found.filter((n) => !BASELINE[fn].includes(n)).join(', ') || '?'}. `
      + `A migration other than the pinned baseline changed this function before 0100: STOP and rebase `
      + `0100's full definition of ${fn} on it (strip its ">>> 0100 part3" blocks, re-copy the new live `
      + `definition, re-add the blocks). Until then tests/database/part3-function-delta.mjs must fail the `
      + `db-replay CI job rather than let 0100 overwrite the newer definition.`,
    );
  }
});

// The only migrations after 0100 allowed to touch these functions, and only
// through marked blocks or exact-anchor patches proven by tests.
const APPROVED_AFTER_0100 = {
  delete_my_learning_data: ['0101', '0107', '0109'],
  cleanup_expired_retention_data: ['0110'],
};

test('only an approved migration with its own proof at or above 0100 rewrites those functions', () => {
  // Anything else numbered after 0100 would replay after it and silently
  // replace 0100's definitions (or patch a body 0100 rewrote).
  for (const fn of FUNCTIONS) {
    const allowed = APPROVED_AFTER_0100[fn] ?? [];
    const late = modifyingMigrations(fn).filter((n) => n > '0100' && !allowed.includes(n));
    assert.deepEqual(late, [], `migrations ${late.join(', ')} land after 0100 and touch ${fn}`);
  }
});

test('0101 keeps 0100\'s definitions of the three functions it does not need to change', () => {
  // 0101 only ever redefines delete_my_learning_data (and the coverage RPC).
  // If it starts rewriting the Storage fence, the late-file lister or the
  // retention cron, that must be a deliberate change with its own delta proof.
  const source = readFileSync(MIGRATIONS + '0101_teacher_feedback.sql', 'utf8');
  for (const fn of FUNCTIONS.filter((name) => name !== 'delete_my_learning_data')) {
    assert.doesNotMatch(
      source,
      new RegExp(`create (or replace )?function public\\.${fn}\\(`),
      `0101 rewrites ${fn} without a delta proof`,
    );
  }
});
