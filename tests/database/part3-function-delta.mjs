// 0100 reviewability proof, run against the disposable local replay DB only.
//
//   capture  — run in CI after migrations up to 0099 and before applying 0100:
//              records each rewritten function's live prosrc (plus security
//              settings and privileges) to PART3_DELTA_OUT (JSON).
//   verify   — run after 0100: strips the ">>> 0100 part3" ... "<<< 0100 part3"
//              blocks from the definitions written in 0100 and asserts that
//              what remains is token-identical to the captured pre-0100
//              definitions, and that the live functions now match 0100's
//              written definitions exactly (body, security, settings, ACLs).
//
// Token (whitespace-insensitive) comparison is used because the Part 3
// insertion points sit mid-expression, so one line of the Storage fence is
// re-flowed across two lines; the SQL token stream is unchanged.
//
// A later migration may add to one of these functions again, but only in its own
// marked blocks (0101, 0107 and 0109 do this for delete_my_learning_data). Those blocks
// are stripped from the live definition before comparison, so this proof still
// says exactly what it is for: after 0100, the function is the pre-0100 one plus
// the Part 3 additions and nothing else.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import pg from 'pg';

const MIGRATION = 'supabase-b1-b2/migrations/0100_speaking_part3_turns.sql';
const BEGIN = '-- >>> 0100 part3';
const END = '-- <<< 0100 part3';

// name -> [signature args as written in 0100, regprocedure cast for queries]
const FUNCTIONS = [
  ['guard_pending_data_deletion_storage', '', "public.guard_pending_data_deletion_storage()"],
  ['delete_my_learning_data', '', 'public.delete_my_learning_data()'],
  ['cleanup_expired_retention_data', '', 'public.cleanup_expired_retention_data()'],
  ['list_late_deletion_files', "p_after_bucket text default '', p_after_name text default '', p_limit integer default 100, p_user_id uuid default null", 'public.list_late_deletion_files(text,text,integer,uuid)'],
];

const rawUrl = process.env.TEST_DATABASE_URL;
if (!rawUrl) throw new Error('TEST_DATABASE_URL is required for the disposable local database.');
const parsed = new URL(rawUrl);
if (!['postgres:', 'postgresql:'].includes(parsed.protocol)
  || !['127.0.0.1', '[::1]'].includes(parsed.hostname)
  || !parsed.port || parsed.pathname !== '/postgres' || parsed.search || parsed.hash) {
  throw new Error('Refusing to test the Part 3 function delta against a non-local database.');
}

const mode = process.argv[2];
if (mode !== 'capture' && mode !== 'verify') throw new Error('usage: part3-function-delta.mjs capture|verify');

/** Extract the body (between "as $$" and the closing "$$;") of one function from the 0100 source. */
function writtenBody(source, name, args) {
  const header = `create or replace function public.${name}(${args}`;
  const i = source.indexOf(header);
  assert.notEqual(i, -1, `the migration does not define ${name}`);
  const j = source.indexOf(' as $$', i) + ' as $$'.length;
  const k = source.indexOf('$$;', j);
  assert.notEqual(k, -1, `function ${name} has no closing $$;`);
  return source.slice(j, k);
}

/**
 * Remove one migration's marked blocks (whole lines) from a function body.
 * `BEGIN`/`END` default to 0100's Part 3 markers; a later migration's own
 * additions are stripped by passing its markers.
 */
function stripMarked(body, begin = BEGIN, end = END) {
  const out = [];
  let skipping = false;
  for (const line of body.split('\n')) {
    if (line.trim() === begin) { skipping = true; continue; }
    if (line.trim() === end) { skipping = false; continue; }
    if (!skipping) out.push(line);
  }
  const stripped = out.join('\n');
  assert.ok(!stripped.includes(begin) && !stripped.includes(end), `unbalanced ${begin} markers`);
  return stripped;
}

/**
 * Later migrations that only append to a function 0100 rewrites, each in its own
 * marked block. 0101 is pinned by tests/unit/teacher-feedback-deletion-delta;
 * 0107's exact anchor and marked deletion block are pinned by
 * tests/unit/week-input-reflections-0107-compat.test.mjs and its SQL acceptance test.
 */
// The setting 0103 gives every public SECURITY DEFINER function (proconfig::text).
const PINNED_SEARCH_PATH = '{"search_path=pg_catalog, public, pg_temp"}';

const LATER_ADDITIONS = [
  { name: 'delete_my_learning_data', begin: '-- >>> 0101 teacher feedback', end: '-- <<< 0101 teacher feedback' },
  { name: 'delete_my_learning_data', begin: '-- >>> 0107 week input reflections', end: '-- <<< 0107 week input reflections' },
  { name: 'delete_my_learning_data', begin: '-- >>> 0109 extra words and practice', end: '-- <<< 0109 extra words and practice' },
];

// 0110 writes cleanup_expired_retention_data() out in full again: it keeps the
// Part 3 rows that 0100 deleted. Once it is applied, the live body must be
// 0110's, exactly. tests/unit/recording-retention-0110-compat.test.mjs proves
// that 0110 changes nothing in it outside its marked blocks.
const REWRITTEN_LATER = {
  cleanup_expired_retention_data: {
    marker: '-- >>> 0110 recording retention',
    migration: 'supabase-b1-b2/migrations/0110_recording_retention.sql',
  },
};

// 0100 deliberately drops the guarded `pilot_learners` delete that migration
// 0035's runtime patch had injected into delete_my_learning_data on a fresh
// replay (the live pre-0100 function never had it): pilot membership is an
// entitlement, not learning data, and verify_delete_my_learning_data_coverage
// excludes pilot_learners on purpose. The delta proof removes that one line
// from BOTH sides before comparing, so every other token must still match.
const PILOT_DELETE_LINE = /^[ \t]*if to_regclass\('public\.pilot_learners'\)[^\n]*\n/gm;
function withoutPilotMembershipDelete(body) {
  return body.replace(PILOT_DELETE_LINE, '');
}

const client = new pg.Client({ connectionString: rawUrl });
await client.connect();

async function liveState(cast) {
  const { rows } = await client.query(
    `select p.prosrc, p.prosecdef, p.proconfig::text as config,
            coalesce((select array_agg(privilege_type || ':' || grantee::regrole::text order by privilege_type, grantee::regrole::text)
                        from aclexplode(p.proacl)), '{}') as acl
       from pg_proc p where p.oid = $1::regprocedure`, [cast]);
  assert.equal(rows.length, 1, `function ${cast} not found`);
  return rows[0];
}

try {
  if (mode === 'capture') {
    const out = {};
    for (const [name, , cast] of FUNCTIONS) out[name] = await liveState(cast);
    const target = process.env.PART3_DELTA_OUT ?? '/tmp/part3-pre-defs.json';
    writeFileSync(target, JSON.stringify(out, null, 1));
    console.log(`captured pre-0100 definitions of ${FUNCTIONS.length} functions to ${target}`);
  } else {
    const target = process.env.PART3_DELTA_FILE ?? '/tmp/part3-pre-defs.json';
    const before = JSON.parse(readFileSync(target, 'utf8'));
    const source = readFileSync(MIGRATION, 'utf8');
    for (const [name, args, cast] of FUNCTIONS) {
      const written = writtenBody(source, name, args);
      const stripped = stripMarked(written);
      const pre = before[name];
      assert.ok(pre, `no captured pre-0100 state for ${name}`);
      if (name === 'delete_my_learning_data') {
        const codeOnly = stripped.replace(/--[^\n]*/g, '');
        assert.ok(!codeOnly.includes('pilot_learners'),
          'delete_my_learning_data must not clear pilot_learners: pilot membership is an entitlement, not learning data');
      }
      // The 0100 definition minus its marked Part 3 blocks must be the exact
      // pre-0100 behaviour: the same SQL token stream in the same order. (The
      // Storage fence insertion point sits mid-expression, so one `) then`
      // line is re-flowed across two lines — whitespace cannot change SQL
      // semantics, and the token comparison proves nothing else moved.)
      // Comments cannot change SQL semantics; compare code tokens only.
      const tokens = (text) => text.replace(/--[^\n]*/g, '').split(/\s+/).filter(Boolean);
      // The live definition may carry additions from later, reviewed migrations;
      // strip theirs so this compares 0100's work, not theirs.
      // This proof runs twice in CI: right after 0100 (no later blocks yet) and
      // again after every later migration. A later block is therefore optional
      // here — its own delta test is what enforces it — but when it is present it
      // must be balanced and is removed before comparing.
      let liveProsrc = pre.prosrc;
      for (const addition of LATER_ADDITIONS.filter((entry) => entry.name === name)) {
        if (!liveProsrc.includes(addition.begin)) continue;
        liveProsrc = stripMarked(liveProsrc, addition.begin, addition.end);
      }
      assert.deepEqual(tokens(withoutPilotMembershipDelete(stripped)), tokens(withoutPilotMembershipDelete(liveProsrc)),
        `${name}: 0100 without its Part 3 blocks differs from the pre-0100 definition. `
        + `A migration before 0100 changed this function: STOP, rebase 0100's full definition of ${name} `
        + `on it (tests/unit/part3-function-baseline.test.mjs pins the baseline), and only then re-run. `
        + `This failure is deliberate: it blocks 0100 from overwriting the newer definition.`);
      // And what 0100 wrote — plus any later, reviewed additions, which were
      // stripped above — is exactly what is now live.
      const now = await liveState(cast);
      let liveNow = now.prosrc;
      let laterStripped = false;
      for (const addition of LATER_ADDITIONS.filter((entry) => entry.name === name)) {
        if (!liveNow.includes(addition.begin)) continue;
        liveNow = stripMarked(liveNow, addition.begin, addition.end);
        laterStripped = true;
      }
      const rewrite = REWRITTEN_LATER[name];
      if (rewrite && now.prosrc.includes(rewrite.marker)) {
        assert.equal(now.prosrc, writtenBody(readFileSync(rewrite.migration, 'utf8'), name, args),
          `${name}: live body differs from the later migration's definition`);
      } else if (laterStripped) {
        // Removing whole lines leaves the blank lines around them behind, so the
        // byte comparison gives way to a token comparison here. Whitespace cannot
        // change SQL semantics, and the token stream is still required to be
        // identical; when no later block is present the exact-byte check stands.
        assert.deepEqual(tokens(liveNow), tokens(written), `${name}: live body differs from the 0100 definition`);
      } else {
        assert.equal(liveNow, written, `${name}: live body differs from the 0100 definition`);
      }
      assert.equal(now.prosecdef, pre.prosecdef, `${name}: security definer flag changed`);
      // 0103 pins the search_path of every public SECURITY DEFINER function by
      // ALTER FUNCTION (configuration only; the body is not touched). That is the
      // one settings change allowed after the pre-0100 capture, and it is asserted
      // as the exact pinned value, not waved through.
      assert.equal(now.config, PINNED_SEARCH_PATH, `${name}: search_path is not the value pinned by 0103`);
      assert.deepEqual(now.acl, pre.acl, `${name}: function privileges changed`);
      console.log(`${name}: pre-0100 + marked Part 3 blocks only; live matches the newest written definition`);
    }
  }
} finally {
  await client.end();
}
