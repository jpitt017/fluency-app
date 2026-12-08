import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// 0103 pins the search_path of every public SECURITY DEFINER function. It is a
// configuration-only change (ALTER FUNCTION ... SET), so no body is rewritten
// and the app code is unaffected. This file is the executable compatibility
// evidence for both app/schema directions. The live-equivalent proof is
// tests/database/search-path-0103.sql, which CI runs against the replay.

const MIGRATION = 'supabase-b1-b2/migrations/0103_security_definer_search_path.sql';
const PINNED = 'search_path = pg_catalog, public, pg_temp';
const sql = readFileSync(MIGRATION, 'utf8');
// Comments and string literals removed, so a message like 'SECURITY DEFINER
// functions without the pinned search_path' cannot trip the checks below.
const code = sql.replace(/--[^\n]*/g, '').replace(/'(?:[^']|'')*'/g, "''");

test('0103 only changes configuration: no function body is written or dropped', () => {
  assert.doesNotMatch(code, /create\s+(or\s+replace\s+)?function/i, '0103 must not rewrite a function body');
  assert.doesNotMatch(code, /\bdrop\s+function/i, '0103 must not drop a function');
  assert.doesNotMatch(code, /alter\s+function[^;]*\bsecurity\s+(definer|invoker)\b/i, '0103 must not change a security mode');
});

test('every pin in 0103 uses the one pinned search_path, and the guarded names are the known drift', () => {
  const alters = [...code.matchAll(/alter function public\.([a-z0-9_]+)\(([^)]*)\) set (search_path = [^;]+);/gi)];
  assert.ok(alters.length >= 66, `expected at least 66 pins, found ${alters.length}`);
  for (const [, , , config] of alters) {
    assert.equal(config.trim(), PINNED, 'every pin must use the same pinned search_path');
  }
  const guarded = [...sql.matchAll(/to_regprocedure\('public\.([a-z0-9_]+)\(/g)].map((m) => m[1]).sort();
  assert.deepEqual(guarded, ['complete_checkpoint', 'import_modules'],
    'only the two live/replay drift functions are pinned conditionally');
});

test('0103 ends with a post-check that aborts when a SECURITY DEFINER function is unpinned', () => {
  assert.match(sql, /p\.prosecdef/);
  assert.match(sql, /coalesce\(p\.proconfig, '\{\}'::text\[\]\) is distinct from array\['search_path=pg_catalog, public, pg_temp'\]/);
  assert.match(sql, /raise exception '0103: SECURITY DEFINER functions without the pinned search_path/);
});

test('the part3 delta proof expects exactly the value 0103 pins', () => {
  const delta = readFileSync('tests/database/part3-function-delta.mjs', 'utf8');
  assert.match(delta, /const PINNED_SEARCH_PATH = '\{"search_path=pg_catalog, public, pg_temp"\}';/);
  assert.match(delta, /assert\.equal\(now\.config, PINNED_SEARCH_PATH,/);
});

test('CI replays 0103 again after the re-applied 0059 and 0101, which reset the pins', () => {
  const ci = readFileSync('.github/workflows/ci.yml', 'utf8');
  const reapply = ci.indexOf('-f tests/database/app-error-monitoring-0102.sql\n          # 0103 and 0104 are idempotent');
  assert.notEqual(reapply, -1, 'the re-apply block must re-run 0103 and 0104');
  const rerun = ci.indexOf('-q -f supabase-b1-b2/migrations/0103_security_definer_search_path.sql', reapply);
  const verify = ci.indexOf('part3-function-delta.mjs verify', reapply);
  assert.ok(rerun > reapply && rerun < verify, '0103 must be re-run before the delta verify');
  assert.match(ci, /psql "\$db" -v ON_ERROR_STOP=1 -f tests\/database\/search-path-0103\.sql/);
});
