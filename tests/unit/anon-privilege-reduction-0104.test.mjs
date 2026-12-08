import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import test from 'node:test';

// 0104 revokes privileges from the anon role. Old app on the new schema and new
// app on the old schema are each proven by tests/database/anon-signed-out-reads.sql,
// which CI runs before 0104 applies (new app, old schema) and after it applies
// (old app, new schema). This file is the executable evidence: it checks that the
// reads the app makes with the anon key are all still granted, that the
// relations removed from anon have no reader, and that CI runs both pairs in order.

const MIGRATION = readFileSync('supabase-b1-b2/migrations/0104_anon_privilege_reduction.sql', 'utf8');
const CODE = MIGRATION.replace(/--[^\n]*/g, '');

// Signed-out reads made with the anon key, and the source file that makes each one.
const SIGNED_OUT_READS = [
  ['placement_questions_safe', 'lib/b1b2/data.ts'],
  ['placement_texts_safe', 'lib/b1b2/data.ts'],
  ['syllabus_week_details_safe', 'lib/curriculum/learner-week.ts'],
  ['syllabus_checkpoints', 'lib/curriculum/syllabus.ts'],
  ['syllabus_weeks', 'lib/curriculum/syllabus.ts'],
  ['listening_audio_trials', 'lib/curriculum/load-listening-audio.ts'],
];

test('every signed-out read the app makes is still granted to anon by 0104', () => {
  const grantBlock = CODE.match(/grant select on([\s\S]*?)to anon;/);
  assert.ok(grantBlock, '0104 must restore SELECT to anon in one explicit grant');
  for (const [relation, source] of SIGNED_OUT_READS) {
    assert.match(readFileSync(source, 'utf8'), new RegExp(`['"\`]${relation}['"\`]`),
      `${source} no longer reads ${relation}; review 0104 before changing this test`);
    assert.match(grantBlock[1], new RegExp(`public\\.${relation}\\b`), `0104 must keep anon SELECT on ${relation}`);
  }
});

test('the relations 0104 takes away from anon have no reader that would break', () => {
  // syllabus_input_items_safe: only the signed-in gloss route reads it, and that
  // route returns 401 before any read when there is no user.
  const gloss = readFileSync('src/app/api/week/reading/gloss/route.ts', 'utf8');
  assert.match(gloss, /\.from\('syllabus_input_items_safe'\)/);
  assert.match(gloss, /if \(!client \|\| !user\) return NextResponse\.json\(.*status: 401/);
  // The three syllabus views no code reads at all.
  const readers = ['syllabus_assessments_safe', 'syllabus_grammar_items_safe', 'syllabus_checkpoint_items_safe'];
  const roots = ['src', 'lib', 'components', 'supabase-b1-b2/scripts'];
  for (const name of readers) {
    for (const root of roots) {
      const found = listFiles(root).filter((file) => readFileSync(file, 'utf8').includes(name));
      assert.deepEqual(found, [], `${name} is read by ${found.join(', ')}; it must keep anon SELECT`);
    }
  }
});

test('0104 removes EXECUTE from anon on the definer functions and keeps is_staff only', () => {
  assert.match(CODE, /revoke execute on function public\.%s from public, anon/);
  const list = CODE.match(/fns text\[\] := array\[([\s\S]*?)\];/);
  assert.ok(list, '0104 must list the functions it revokes');
  assert.match(list[1], /'is_teacher\(\)'/, 'is_teacher() is revoked (0015 intent; live drift)');
  assert.doesNotMatch(list[1], /is_staff/, 'is_staff() keeps anon EXECUTE: the anon placement policy uses it');
  assert.match(CODE, /p\.proname <> 'is_staff'/, 'the post-check allows only is_staff for anon');
});

test('0104 changes the default ACL for future tables and post-checks the allowlist', () => {
  assert.match(CODE, /alter default privileges for role postgres in schema public revoke all on tables from anon;/);
  assert.match(CODE, /revoke all on all tables in schema public from anon;/);
  assert.match(CODE, /raise exception '0104: anon still holds privileges on: %'/);
  assert.match(CODE, /raise exception '0104: anon can still write to: %'/);
});

test('CI runs both compatibility pairs, in order, around the 0104 apply', () => {
  const ci = readFileSync('.github/workflows/ci.yml', 'utf8');
  const before = ci.indexOf('psql "$db" -v ON_ERROR_STOP=1 -q -f tests/database/anon-signed-out-reads.sql');
  const apply = ci.indexOf('timeout 300 psql "$db" -v ON_ERROR_STOP=1 -q -f "$file"', before);
  const after = ci.indexOf('psql "$db" -v ON_ERROR_STOP=1 -f tests/database/anon-signed-out-reads.sql', apply);
  assert.notEqual(before, -1, 'the pre-0104 signed-out-read test must run');
  assert.ok(before < apply && apply < after, 'pre-apply test, then the apply, then the post-apply test');
  assert.match(ci, /psql "\$db" -v ON_ERROR_STOP=1 -f tests\/database\/anon-grants-0104\.sql/);
});

function listFiles(root) {
  const out = [];
  for (const name of readdirSync(root)) {
    const full = `${root}/${name}`;
    if (name === 'node_modules' || name === '.next') continue;
    if (statSync(full).isDirectory()) out.push(...listFiles(full));
    else if (/\.(ts|tsx|mjs|js|cjs|sql|json)$/.test(name)) out.push(full);
  }
  return out;
}
