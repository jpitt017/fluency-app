// 0110 undo rehearsal, run against the disposable local replay DB only.
//
//   capture — before 0110 is applied: records both functions as they are.
//   verify  — after 0110: runs docs/rollouts/recording-retention-0110-undo.sql
//             in a transaction, checks that both functions are byte for byte
//             what they were (body, search_path pinned by 0103 and grants),
//             then rolls back, so the database keeps 0110.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import pg from 'pg';

const FUNCTIONS = [
  'public.reserve_speaking_part3_turn(uuid,smallint,uuid,text)',
  'public.cleanup_expired_retention_data()',
];
const LISTS = [
  'public.list_expired_practice_files(timestamptz,text,integer)',
  'public.list_expired_week_speaking_files(timestamptz,text,integer)',
];
const PINNED = '{"search_path=pg_catalog, public, pg_temp"}';

const rawUrl = process.env.TEST_DATABASE_URL;
if (!rawUrl) throw new Error('TEST_DATABASE_URL is required for the disposable local database.');
const parsed = new URL(rawUrl);
if (!['postgres:', 'postgresql:'].includes(parsed.protocol)
  || !['127.0.0.1', '[::1]'].includes(parsed.hostname)
  || !parsed.port || parsed.pathname !== '/postgres' || parsed.search || parsed.hash) {
  throw new Error('Refusing to rehearse the 0110 undo against a non-local database.');
}
const mode = process.argv[2];
if (mode !== 'capture' && mode !== 'verify') throw new Error('usage: recording-retention-0110-undo.mjs capture|verify');
const file = process.env.RETENTION_UNDO_FILE ?? '/tmp/recording-retention-before-0110.json';

const client = new pg.Client({ connectionString: rawUrl });
await client.connect();

async function state() {
  const out = {};
  for (const name of FUNCTIONS) {
    const { rows } = await client.query(
      `select pg_get_functiondef(p.oid) as definition, p.proconfig::text as config, p.prosecdef as definer,
              (select array_agg(g.grantee::regrole::text || ':' || g.privilege_type order by 1) from aclexplode(p.proacl) g)::text as grants
         from pg_proc p where p.oid = $1::regprocedure`, [name]);
    out[name] = rows[0];
  }
  return out;
}

try {
  if (mode === 'capture') {
    writeFileSync(file, JSON.stringify(await state(), null, 1));
    console.log(`captured ${FUNCTIONS.length} functions before 0110`);
  } else {
    const before = JSON.parse(readFileSync(file, 'utf8'));
    const undo = readFileSync('docs/rollouts/recording-retention-0110-undo.sql', 'utf8');
    const with0110 = await state();
    for (const name of FUNCTIONS) {
      assert.notEqual(with0110[name].definition, before[name].definition, `${name}: 0110 is not applied`);
      assert.equal(with0110[name].config, PINNED, `${name}: 0110 lost the search_path pinned by 0103`);
      assert.equal(with0110[name].grants, before[name].grants, `${name}: 0110 changed the grants`);
    }
    await client.query('begin');
    try {
      await client.query(undo);
      const after = await state();
      for (const name of FUNCTIONS) {
        assert.deepEqual(after[name], before[name], `${name}: the undo is not what was there before 0110`);
        assert.equal(after[name].config, PINNED, `${name}: the undo lost the search_path pinned by 0103`);
      }
      const { rows } = await client.query('select count(*)::int as n from unnest($1::text[]) x where to_regprocedure(x) is not null', [LISTS]);
      assert.equal(rows[0].n, 0, 'the undo left a list function behind');
    } finally {
      await client.query('rollback');
    }
    assert.deepEqual(await state(), with0110, 'the rehearsal changed the database');
    console.log('0110 undo: both functions are byte for byte what they were before 0110');
  }
} finally {
  await client.end();
}
