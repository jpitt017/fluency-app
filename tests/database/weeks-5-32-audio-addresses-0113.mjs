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
const migration = read('supabase-b1-b2/migrations/0113_weeks_5_32_audio_addresses.sql');
const undo = read('docs/rollouts/weeks-5-32-audio-addresses-0113-undo.sql');
const select = read('docs/rollouts/weeks-5-32-audio-addresses-0113.select.sql');
const WEEKS = Array.from({ length: 28 }, (_, index) => index + 5);
const EMPTY = { speaking: { shadowingChunks: [{}, {}, {}] } };
const RELEASED = { speaking: {
  audioUrl: 'https://example.test/model.mp3',
  shadowingChunks: [1, 2, 3].map((index) => ({ chunk: `Sentence ${index}`, audioUrl: `https://example.test/${index}.mp3` })),
} };
/** What speaking-revoke of the older audio tool leaves: the sentences without addresses. */
const SENTENCES = { speaking: { shadowingChunks: RELEASED.speaking.shadowingChunks.map(({ chunk }) => ({ chunk })) } };
/** Every later week empty, with other payloads for some weeks. */
const rows = (changed = {}) => WEEKS.map((week) => [week, changed[week] ?? EMPTY]);

const client = new pg.Client({ connectionString: rawUrl });
await client.connect();
const all = async (sql, values) => (await client.query(sql, values)).rows;

const later = async (relation = 'syllabus_week_details') =>
  (await all(`select week_number, payload from public.${relation} where week_number > 4 order by 1`)).map((row) => [row.week_number, row.payload]);
const removeRows = () => client.query('delete from public.syllabus_week_details where week_number > 4');
const setRow = (week, payload) => client.query(`insert into public.syllabus_week_details (week_number, payload) values ($1, $2)
  on conflict (week_number) do update set payload = excluded.payload`, [week, JSON.stringify(payload)]);
/** Every row of every public table, without the rows of Weeks 5-32. */
async function everythingElse() {
  const out = {};
  for (const { name } of await all("select relname as name from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' order by 1")) {
    const where = name === 'syllabus_week_details' ? 'where week_number not between 5 and 32' : '';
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

async function rehearse(name, run) {
  await client.query('begin');
  try { await run(); } finally { await client.query('rollback'); }
  console.log(`ok - ${name}`);
}
async function refuses(sql, message) {
  const before = await later();
  await client.query('savepoint attempt');
  await assert.rejects(client.query(sql), message);
  await client.query('rollback to savepoint attempt');
  assert.deepEqual(await later(), before);
}

try {
  assert.deepEqual(await later(), rows(), 'the replay ends with 28 empty rows');

  await rehearse('it adds 28 rows, twice is the same, nothing else changes, and the undo removes them', async () => {
    await removeRows();
    const before = await everythingElse();
    const rules = await security();
    assert.equal(before.syllabus_week_details.n, 4);
    const first = await all(select);
    assert.deepEqual(first.map((row) => [row.week_number, row.result]), WEEKS.map((week) => [week, 'no row: 0113 will add it']));
    for (const run of ['first', 'second']) {
      await client.query(migration);
      assert.deepEqual(await later(), rows(), `${run} run`);
      assert.deepEqual(await everythingElse(), before, `${run} run`);
      assert.deepEqual(await security(), rules, `${run} run`);
    }
    const second = await all(select);
    assert.deepEqual(second.map((row) => [row.week_number, row.result]), WEEKS.map((week) => [week, 'already new, empty']));
    assert.ok(first[0].weeks_1_to_4);
    assert.deepEqual([...new Set([...first, ...second].map((row) => row.weeks_1_to_4))], [first[0].weeks_1_to_4]);
    for (const run of ['first', 'second']) {
      await client.query(undo);
      assert.deepEqual(await later(), [], `${run} undo`);
      assert.deepEqual(await everythingElse(), before, `${run} undo`);
      assert.deepEqual(await security(), rules, `${run} undo`);
    }
  });

  await rehearse('it fills only the gaps: released weeks stay as they are, and they stop the undo', async () => {
    await removeRows();
    await setRow(5, RELEASED);
    await setRow(9, SENTENCES);
    await setRow(32, EMPTY);
    await client.query(migration);
    assert.deepEqual(await later(), rows({ 5: RELEASED, 9: SENTENCES }));
    const found = Object.fromEntries((await all(select)).map((row) => [row.week_number, row.result]));
    assert.deepEqual([found[5], found[9], found[32]], ['already new, with released content', 'already new, with released content', 'already new, empty']);
    await refuses(undo, /Undo 0113 changed nothing: released audio or other content is saved for week\(s\) 5, 9$/);
  });

  await rehearse('any other row stops the file, names the week, adds nothing and stays as it is', async () => {
    const extra = { ...EMPTY, title: 'Week 7' };
    const note = structuredClone(RELEASED);
    note.speaking.shadowingChunks[1].listenFor = 'x';
    const two = { speaking: { shadowingChunks: [{}, {}] } };
    const four = { speaking: { shadowingChunks: [{}, {}, {}, {}] } };
    for (const other of [{}, { speaking: {} }, { speaking: { shadowingChunks: [null, null, null] } }, extra, note, two, four]) {
      await removeRows();
      await setRow(7, other);
      await refuses(migration, /0113 changed nothing: syllabus_week_details already has another row for week\(s\) 7$/);
      await refuses(undo, /Undo 0113 changed nothing: .* week\(s\) 7$/);
      assert.equal((await all(select)).find((row) => row.week_number === 7).result, 'ANOTHER ROW');
    }
  });

  await rehearse('everyone reads only empty pieces; nobody but the server role changes a row', async () => {
    // The view gives null for an empty piece. The app is tested with both shapes.
    const seen = WEEKS.map((week) => [week, { speaking: { shadowingChunks: [null, null, null] } }]);
    for (const role of ['anon', 'authenticated']) {
      await client.query(`set local role ${role}`);
      assert.deepEqual(await later('syllabus_week_details_safe'), seen, role);
      for (const relation of ['syllabus_week_details', 'syllabus_week_details_safe']) {
        await client.query('savepoint attempt');
        const changed = await client.query(`update public.${relation} set payload = '{}' where week_number > 4`).then((done) => done.rowCount, () => 0);
        await client.query('rollback to savepoint attempt');
        assert.equal(changed, 0, `${role} ${relation}`);
      }
      await client.query('savepoint attempt');
      const direct = await later().catch(() => []);
      await client.query('rollback to savepoint attempt');
      assert.deepEqual(direct, [], `${role} reads the table`);
      await client.query('reset role');
    }
    await client.query('set local role service_role');
    const saved = await client.query('update public.syllabus_week_details set payload = $1 where week_number = 5', [JSON.stringify(RELEASED)]);
    assert.equal(saved.rowCount, 1);
    assert.deepEqual((await later('syllabus_week_details_safe'))[0], [5, RELEASED], 'the app reads the released content');
    await client.query('reset role');
  });

  assert.deepEqual(await later(), rows(), 'the rehearsals changed nothing');
} finally {
  await client.end();
}
