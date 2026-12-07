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
  assert.notEqual(i, -1, `0100 does not define ${name}`);
  const j = source.indexOf(' as $$', i) + ' as $$'.length;
  const k = source.indexOf('$$;', j);
  assert.notEqual(k, -1, `0100 function ${name} has no closing $$;`);
  return source.slice(j, k);
}

/** Remove the marked Part 3 blocks (whole lines) from a function body. */
function stripMarked(body) {
  const out = [];
  let skipping = false;
  for (const line of body.split('\n')) {
    if (line.trim() === BEGIN) { skipping = true; continue; }
    if (line.trim() === END) { skipping = false; continue; }
    if (!skipping) out.push(line);
  }
  const stripped = out.join('\n');
  assert.ok(!stripped.includes(BEGIN) && !stripped.includes(END), 'unbalanced 0100 part3 markers');
  return stripped;
}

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
      assert.deepEqual(tokens(withoutPilotMembershipDelete(stripped)), tokens(withoutPilotMembershipDelete(pre.prosrc)),
        `${name}: 0100 without its Part 3 blocks differs from the pre-0100 definition. `
        + `A migration before 0100 changed this function: STOP, rebase 0100's full definition of ${name} `
        + `on it (tests/unit/part3-function-baseline.test.mjs pins the baseline), and only then re-run. `
        + `This failure is deliberate: it blocks 0100 from overwriting the newer definition.`);
      // And what 0100 wrote is exactly what is now live.
      const now = await liveState(cast);
      assert.equal(now.prosrc, written, `${name}: live body differs from the 0100 definition`);
      assert.equal(now.prosecdef, pre.prosecdef, `${name}: security definer flag changed`);
      assert.equal(now.config, pre.config, `${name}: search_path setting changed`);
      assert.deepEqual(now.acl, pre.acl, `${name}: function privileges changed`);
      console.log(`${name}: pre-0100 + marked Part 3 blocks only; live matches 0100 exactly`);
    }
  }
} finally {
  await client.end();
}
