// 0113 acceptance test and undo rehearsal, on the disposable local replay DB
// only. Every case runs in a transaction that rolls back.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import pg from 'pg';

const rawUrl = process.env.TEST_DATABASE_URL;
if (!rawUrl) throw new Error('TEST_DATABASE_URL is required for the disposable local database.');
const parsed = new URL(rawUrl);
if (!['postgres:', 'postgresql:'].includes(parsed.protocol)
  || !['127.0.0.1', '[::1]'].includes(parsed.hostname)
  || !parsed.port || parsed.pathname !== '/postgres' || parsed.search || parsed.hash) {
  throw new Error('Refusing to test 0113 against a non-local database.');
}

const read = (file) => readFileSync(file, 'utf8');
const migration = read('supabase-b1-b2/migrations/0113_week_5_audio_addresses.sql');
const undo = read('docs/rollouts/week-5-audio-addresses-0113-undo.sql');
const select = read('docs/rollouts/week-5-audio-addresses-0113.select.sql');
const ROW = { speaking: { shadowingChunks: [
  { chunk: "It can't be from a friend." },
  { chunk: 'My brother told me that it was probably a scam.' },
  { chunk: 'It turned out to be a very kind message.' },
] } };
const RELEASED = structuredClone(ROW);
RELEASED.speaking.audioUrl = 'https://example.test/model.mp3';
RELEASED.speaking.shadowingChunks.forEach((chunk, index) => { chunk.audioUrl = `https://example.test/${index}.mp3`; });

const client = new pg.Client({ connectionString: rawUrl });
await client.connect();
const all = async (sql, values) => (await client.query(sql, values)).rows;

const week5 = async (relation = 'syllabus_week_details') =>
  (await all(`select payload from public.${relation} where week_number = 5`))[0]?.payload;
const removeRow = () => client.query('delete from public.syllabus_week_details where week_number = 5');
const setRow = async (payload) => {
  await removeRow();
  await client.query('insert into public.syllabus_week_details (week_number, payload) values (5, $1)', [JSON.stringify(payload)]);
};
/** Every row of every public table, without the Week 5 row. */
async function everythingElse() {
  const out = {};
  for (const { name } of await all("select relname as name from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' order by 1")) {
    const where = name === 'syllabus_week_details' ? 'where week_number <> 5' : '';
    [out[name]] = await all(`select count(*)::int as n, md5(string_agg(t::text, '|' order by t::text)) as rows from public."${name}" t ${where}`);
  }
  return out;
}
/** Grants, row security, policies and functions of the public schema. */
const security = async () => [
  await all(`select c.relname, c.relacl::text, c.relrowsecurity, c.relforcerowsecurity from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v') order by 1`),
  await all("select * from pg_policies where schemaname in ('public', 'storage') order by schemaname, tablename, policyname"),
  await all("select oid::regprocedure::text as name, md5(prosrc) as body, proacl::text from pg_proc where pronamespace = 'public'::regnamespace order by 1"),
];
const results = async () => (await all(select)).map((row) => row.result);

async function rehearse(name, run) {
  await client.query('begin');
  try { await run(); } finally { await client.query('rollback'); }
  console.log(`ok - ${name}`);
}
async function refuses(sql, message) {
  const before = await week5();
  await client.query('savepoint attempt');
  await assert.rejects(client.query(sql), message);
  await client.query('rollback to savepoint attempt');
  assert.deepEqual(await week5(), before);
}

try {
  assert.deepEqual(await week5(), ROW, 'the replay ends with the exact row');

  await rehearse('it adds one row, twice is the same, nothing else changes, and the undo removes it', async () => {
    await removeRow();
    const before = await everythingElse();
    const rules = await security();
    assert.equal(before.syllabus_week_details.n, 4);
    assert.deepEqual(await results(), [...Array(4).fill('not touched by 0113'), 'no row: 0113 will add it']);
    for (const run of ['first', 'second']) {
      await client.query(migration);
      assert.deepEqual(await week5(), ROW, `${run} run`);
      assert.deepEqual(await everythingElse(), before, `${run} run`);
      assert.deepEqual(await security(), rules, `${run} run`);
    }
    assert.equal((await results())[4], 'already new');
    for (const run of ['first', 'second']) {
      await client.query(undo);
      assert.equal(await week5(), undefined, `${run} undo`);
      assert.deepEqual(await everythingElse(), before, `${run} undo`);
      assert.deepEqual(await security(), rules, `${run} undo`);
    }
  });

  await rehearse('released addresses stay when it runs again, and they stop the undo', async () => {
    await setRow(RELEASED);
    await client.query(migration);
    assert.deepEqual(await week5(), RELEASED);
    assert.equal((await results())[4], 'already new, with audio addresses');
    await refuses(undo, /Undo 0113 changed nothing: the Week 5 row has audio addresses or other content/);
  });

  await rehearse('any other Week 5 row stops the file and stays as it is', async () => {
    const extra = { ...structuredClone(ROW), title: 'Week 5' };
    const note = structuredClone(ROW);
    note.speaking.shadowingChunks[0].listenFor = 'x';
    const sentence = structuredClone(RELEASED);
    sentence.speaking.shadowingChunks[2].chunk = 'Another sentence.';
    for (const other of [{}, { speaking: {} }, extra, note, sentence]) {
      await setRow(other);
      await refuses(migration, /0113 changed nothing: syllabus_week_details already has another Week 5 row/);
      await refuses(undo, /Undo 0113 changed nothing/);
      assert.equal((await results())[4], 'ANOTHER ROW');
    }
  });

  await rehearse('everyone reads the three sentences only; nobody but the server role changes the row', async () => {
    for (const role of ['anon', 'authenticated']) {
      await client.query(`set local role ${role}`);
      assert.deepEqual(await week5('syllabus_week_details_safe'), ROW, role);
      for (const relation of ['syllabus_week_details', 'syllabus_week_details_safe']) {
        await client.query('savepoint attempt');
        const changed = await client.query(`update public.${relation} set payload = '{}' where week_number = 5`).then((done) => done.rowCount, () => 0);
        await client.query('rollback to savepoint attempt');
        assert.equal(changed, 0, `${role} ${relation}`);
      }
      await client.query('savepoint attempt');
      const direct = await week5().catch(() => undefined);
      await client.query('rollback to savepoint attempt');
      assert.equal(direct, undefined, `${role} reads the table`);
      await client.query('reset role');
    }
    await client.query('set local role service_role');
    const saved = await client.query('update public.syllabus_week_details set payload = $1 where week_number = 5', [JSON.stringify(RELEASED)]);
    assert.equal(saved.rowCount, 1);
    assert.deepEqual(await week5('syllabus_week_details_safe'), RELEASED, 'the app reads the released addresses');
    await client.query('reset role');
  });

  assert.deepEqual(await week5(), ROW, 'the rehearsals changed nothing');
} finally {
  await client.end();
}
