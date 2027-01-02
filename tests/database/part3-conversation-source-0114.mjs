// 0114 acceptance test and undo rehearsal, on the disposable local replay DB
// only, with fake learners. Every case runs in a transaction that rolls back.
//
//   capture — before 0114 is applied: records the table's rules and functions.
//   verify  — after 0114.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import pg from 'pg';

const rawUrl = process.env.TEST_DATABASE_URL;
if (!rawUrl) throw new Error('TEST_DATABASE_URL is required for the disposable local database.');
const parsed = new URL(rawUrl);
if (!['postgres:', 'postgresql:'].includes(parsed.protocol)
  || !['127.0.0.1', '[::1]'].includes(parsed.hostname)
  || !parsed.port || parsed.pathname !== '/postgres' || parsed.search || parsed.hash) {
  throw new Error('Refusing to test 0114 against a non-local database.');
}
const mode = process.argv[2];
if (mode !== 'capture' && mode !== 'verify') throw new Error('usage: part3-conversation-source-0114.mjs capture|verify');
const file = process.env.PART3_SOURCE_FILE ?? '/tmp/part3-before-0114.json';

const read = (path) => readFileSync(path, 'utf8');
const migration = read('supabase-b1-b2/migrations/0114_part3_conversation_source.sql');
const undo = read('docs/rollouts/part3-conversation-source-0114-undo.sql');
const select = read('docs/rollouts/part3-conversation-source-0114.select.sql');

const client = new pg.Client({ connectionString: rawUrl });
await client.connect();
const all = async (sql, values) => (await client.query(sql, values)).rows;
const one = async (sql, values) => Object.values((await all(sql, values))[0] ?? { none: undefined })[0];

/** The table's columns, rules and permissions, and every function and policy. */
const state = async () => JSON.parse(JSON.stringify([
  await all(`select attname, format_type(atttypid, atttypmod) as type, attnotnull, atthasdef, attacl::text from pg_attribute
    where attrelid = 'public.speaking_part3_turns'::regclass and attnum > 0 and not attisdropped order by attname`),
  await all("select conname, pg_get_constraintdef(oid) as rule from pg_constraint where conrelid = 'public.speaking_part3_turns'::regclass order by 1"),
  await all("select indexdef from pg_indexes where schemaname = 'public' and tablename = 'speaking_part3_turns' order by 1"),
  await all("select tgname, pg_get_triggerdef(oid) as rule from pg_trigger where tgrelid = 'public.speaking_part3_turns'::regclass and not tgisinternal order by 1"),
  await all("select relname, relacl::text, relrowsecurity from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'v') order by 1"),
  await all("select schemaname, tablename, policyname, roles::text, cmd, qual, with_check from pg_policies where schemaname in ('public', 'storage') order by 1, 2, 3"),
  await all("select oid::regprocedure::text as name, md5(prosrc) as body, proconfig::text, prosecdef, proacl::text from pg_proc where pronamespace = 'public'::regnamespace order by 1"),
]));
/** Every turn without its source, so it can be read before and after. */
const rows = () => all("select to_jsonb(t) - 'source' as turn from public.speaking_part3_turns t order by id");

async function learner(role = 'learner') {
  const id = randomUUID();
  await client.query(`insert into auth.users(id, email, raw_user_meta_data, raw_app_meta_data, aud, role)
    values ($1, $2, '{}', '{}', 'authenticated', 'authenticated')`, [id, `${id}@example.test`]);
  if (role !== 'learner') await client.query('update public.profiles set role = $2 where id = $1', [id, role]);
  return id;
}
async function reserve(user, week, source, id = randomUUID()) {
  const values = [user, week, id, 'webm', ...(source === undefined ? [] : [source])];
  return one(`select public.reserve_speaking_part3_turn($1::uuid, $2::smallint, $3::uuid, $4${source === undefined ? '' : ', $5'})`, values);
}
const finish = (user, turn) => client.query("select public.finish_speaking_part3_upload($1, $2, true, 'fake answer', 'fake reply')", [user, turn.turnId]);
const savedSource = (turn) => one("select to_jsonb(t) ->> 'source' from public.speaking_part3_turns t where id = $1", [turn.turnId]);
async function refuses(run, message) {
  await client.query('savepoint attempt');
  await assert.rejects(run(), message);
  await client.query('rollback to savepoint attempt');
}
async function rehearse(name, run) {
  await client.query('begin');
  try { await run(); } finally { await client.query('rollback'); }
  console.log(`ok - ${name}`);
}
const results = async () => (await all(select)).map((row) => row.result);

try {
  if (mode === 'capture') {
    writeFileSync(file, JSON.stringify(await state()));
    console.log('captured speaking_part3_turns before 0114');
  } else {
    const before = JSON.parse(read(file));
    const now = await state();

    await rehearse('the undo gives back exactly what was there, and 0114 changes no row', async () => {
      await client.query(undo);
      assert.deepEqual(await state(), before);
      const user = await learner();
      const shared = [];
      for (let index = 0; index < 3; index += 1) shared.push(await reserve(user, 2));
      await finish(user, shared[0]);
      await finish(user, await reserve(user, 5));
      const saved = await rows();
      const first = await all(select);
      assert.deepEqual(first.map((row) => row.result), [...Array(4).fill('old: 0114 will change it'), ...Array(3).fill('as expected'), '4 turns', '1 with no source']);
      for (const run of ['first', 'second']) {
        await client.query(migration);
        assert.deepEqual(await rows(), saved, `${run} run`);
        assert.deepEqual(await state(), now, `${run} run`);
        const second = await all(select);
        assert.deepEqual(second.map((row) => row.result), [...Array(4).fill('already new'), ...Array(3).fill('as expected'), '4 turns', '1 with no source'], `${run} run`);
        assert.equal(second[7].live_value, first[7].live_value, 'the same fingerprint');
        assert.doesNotMatch(JSON.stringify([first, second]), new RegExp(`fake|${user}|example`), 'no learner text or id');
      }
      assert.equal(await one('select count(*)::int from public.speaking_part3_turns where source is not null'), 0);
      // The turns saved before go on with the next number.
      assert.deepEqual([(await reserve(user, 2)).turnIndex, (await reserve(user, 5)).turnIndex], [4, 2]);
      for (const run of ['first', 'second']) {
        await client.query(undo);
        assert.deepEqual(await state(), before, `${run} undo`);
      }
    });

    await rehearse('the undo stops, and changes nothing, when a turn has a source', async () => {
      await reserve(await learner(), 5, 'labs');
      const saved = await rows();
      await refuses(() => client.query(undo), /Undo 0114 changed nothing: turns with a source are saved for week\(s\) 5$/);
      assert.deepEqual([await state(), await rows()], [now, saved]);
    });

    await rehearse('only the new function is new: no other function, policy or permission changes', async () => {
      const added = now[6].filter((fn) => !before[6].some((old) => old.name === fn.name));
      assert.deepEqual(added.map((fn) => fn.name), ['reserve_speaking_part3_turn(uuid,smallint,uuid,text,text)']);
      assert.deepEqual(now[6].filter((fn) => fn !== added[0]), before[6]);
      assert.deepEqual([now[3], now[4], now[5]], [before[3], before[4], before[5]]);
    });

    await rehearse('Weeks 1-4: one conversation, one limit of 12, as before', async () => {
      const user = await learner();
      for (const week of [1, 2, 3, 4]) {
        for (let index = 1; index <= 12; index += 1) {
          const turn = await reserve(user, week);
          assert.deepEqual([turn.turnIndex, turn.turnsUsed, await savedSource(turn)], [index, index, null]);
        }
        await refuses(() => reserve(user, week), /limit reached/);
        for (const source of ['week', 'labs']) await refuses(() => reserve(user, week, source), /Invalid Part 3 conversation/);
      }
      await refuses(() => client.query("update public.speaking_part3_turns set source = 'labs' where user_id = $1 and week_number = 4", [user]), /speaking_part3_turns_source_check/);
    });

    await rehearse('from Week 5: each source has its own numbers and its own limit of 12', async () => {
      const [user, other] = [await learner(), await learner()];
      for (const week of [5, 32]) {
        for (let index = 1; index <= 12; index += 1) {
          for (const source of ['labs', 'week']) {
            const turn = await reserve(user, week, source);
            assert.deepEqual([turn.turnIndex, turn.turnsUsed, turn.weekNumber, await savedSource(turn)], [index, index, week, source]);
            assert.equal(turn.path, `${user}/part3/${week}/${turn.turnId}.webm`);
            if (index === 12) await refuses(() => reserve(user, week, source), /limit reached/);
          }
        }
        // One full conversation does not fill the other, or another learner's.
        assert.equal((await reserve(other, week, 'week')).turnsUsed, 1);
      }
      for (const source of [null, '', 'Labs', 'lesson']) await refuses(() => reserve(user, 6, source), /Invalid Part 3 conversation/);
      for (const week of [0, 33]) await refuses(() => reserve(user, week, 'week'), /Invalid Part 3 recording request|smallint/);
    });

    await rehearse('one full conversation leaves the other one open', async () => {
      const user = await learner();
      for (let index = 1; index <= 12; index += 1) await reserve(user, 5, 'labs');
      await refuses(() => reserve(user, 5, 'labs'), /limit reached/);
      const turn = await reserve(user, 5, 'week');
      assert.deepEqual([turn.turnIndex, turn.turnsUsed], [1, 1]);
    });

    await rehearse('the 12-month rule, the 30-minute expiry and the deletion lock still hold', async () => {
      const user = await learner();
      const old = await reserve(user, 5, 'labs');
      for (let index = 2; index <= 12; index += 1) await reserve(user, 5, 'labs');
      await client.query("update public.speaking_part3_turns set created_at = now() - interval '13 months' where id = $1", [old.turnId]);
      const next = await reserve(user, 5, 'labs');
      assert.deepEqual([next.turnIndex, next.turnsUsed], [13, 12]);
      assert.equal(await one('select status from public.speaking_part3_turns where id = $1', [old.turnId]), 'failed', 'an old open turn is closed');

      const open = await reserve(user, 6, 'week');
      await client.query("update public.speaking_part3_turns set created_at = now() - interval '31 minutes' where id = $1", [open.turnId]);
      const after = await reserve(user, 6, 'labs');
      assert.deepEqual([after.turnIndex, await one('select status from public.speaking_part3_turns where id = $1', [open.turnId])], [1, 'failed']);
      assert.equal((await reserve(user, 6, 'week')).turnsUsed, 2, 'a failed turn uses a place in its own conversation');

      const lock = randomUUID();
      assert.equal(await one('select public.begin_week_speaking_deletion($1, $2)', [user, lock]), true);
      for (const source of ['week', 'labs']) await refuses(() => reserve(user, 7, source), /Data deletion is in progress/);
    });

    await rehearse('the old app can still call the old function in Week 5', async () => {
      const user = await learner();
      await reserve(user, 5, 'labs');
      await reserve(user, 5, 'week');
      const turn = await reserve(user, 5);
      assert.deepEqual([turn.turnIndex, turn.turnsUsed, await savedSource(turn)], [2, 3, null]);
      // And the new app is not held up by it.
      assert.equal((await reserve(user, 5, 'week')).turnIndex, 2);
    });

    await rehearse('a number is used once in each conversation', async () => {
      const user = await learner();
      const add = (week, index, source) => {
        const id = randomUUID();
        return client.query(`insert into public.speaking_part3_turns (id, user_id, week_number, turn_index, recording_path, extension, source)
          values ($1, $2, $3, $4, $5, 'webm', $6)`, [id, user, week, index, `${user}/part3/${week}/${id}.webm`, source]);
      };
      for (const source of ['week', 'labs', null]) {
        await add(5, 1, source);
        await refuses(() => add(5, 1, source), /speaking_part3_turns_conversation_turn_key/);
      }
      await add(1, 1, null);
      await refuses(() => add(1, 1, null), /speaking_part3_turns_conversation_turn_key/);
      await refuses(() => add(1, 2, 'week'), /speaking_part3_turns_source_check/);
      await refuses(() => add(5, 2, 'other'), /speaking_part3_turns_source_check/);
    });

    await rehearse('a learner reads only their own turns; staff read them; nobody writes or reserves', async () => {
      const [user, other, teacher] = [await learner(), await learner(), await learner('teacher')];
      const mine = [await reserve(user, 5, 'labs'), await reserve(user, 5, 'week')];
      await reserve(other, 5, 'labs');
      const as = async (role, id, run) => {
        await client.query("select set_config('request.jwt.claim.sub', $1, true)", [id]);
        await client.query(`set local role ${role}`);
        try { return await run(); } finally { await client.query('reset role'); }
      };
      const seen = () => all('select user_id, source from public.speaking_part3_turns where user_id = any($1) order by 1, 2', [[user, other]]);
      assert.deepEqual(await as('authenticated', user, seen), [{ user_id: user, source: 'labs' }, { user_id: user, source: 'week' }]);
      assert.equal((await as('authenticated', teacher, seen)).length, 3);
      for (const [role, id] of [['authenticated', user], ['anon', '']]) {
        for (const sql of [
          "update public.speaking_part3_turns set source = 'week'", 'delete from public.speaking_part3_turns',
          ...(role === 'anon' ? ['select source from public.speaking_part3_turns'] : []),
          `select public.reserve_speaking_part3_turn('${user}'::uuid, 5::smallint, '${randomUUID()}'::uuid, 'webm', 'week')`,
        ]) {
          await client.query('savepoint denied');
          await assert.rejects(as(role, id, () => client.query(sql)), (error) => ['42501', '25P02'].includes(error.code), `${role}: ${sql}`);
          await client.query('rollback to savepoint denied');
        }
      }
      assert.equal(await one('select count(*)::int from public.speaking_part3_turns where id = any($1)', [mine.map((turn) => turn.turnId)]), 2);
    });

    await rehearse('the 12-month clean-up lists the files of both sources, and keeps the rows', async () => {
      const user = await learner();
      const paths = [];
      for (const source of ['week', 'labs']) {
        const turn = await reserve(user, 5, source);
        await finish(user, turn);
        paths.push(turn.path);
        await client.query(`insert into storage.objects(bucket_id, name, created_at, updated_at)
          values ('speaking-recordings', $1, now() - interval '13 months', now() - interval '13 months')`, [turn.path]);
      }
      const expired = async () => (await one('select public.cleanup_expired_retention_data()')).expired_audio_paths.filter((path) => paths.includes(path)).sort();
      assert.deepEqual(await expired(), [], 'a new turn keeps its file');
      await client.query("update public.speaking_part3_turns set created_at = now() - interval '13 months' where user_id = $1", [user]);
      assert.deepEqual(await expired(), paths.sort());
      assert.equal(await one('select count(*)::int from public.speaking_part3_turns where user_id = $1', [user]), 2);
    });

    await rehearse('Storage and "Delete my data" work for both sources', async () => {
      const [user, other] = [await learner(), await learner()];
      const generation = randomUUID();
      await client.query('update public.profiles set data_deletion_generation = $2, data_deletion_completed_at = now() where id = $1', [user, generation]);
      await client.query("select set_config('request.headers', $1, true)", [JSON.stringify({ 'x-fluency-data-owner': user, 'x-fluency-data-generation': generation })]);
      const upload = (path) => client.query("insert into storage.objects(bucket_id, name, user_metadata) values ('speaking-recordings', $1, $2)",
        [path, JSON.stringify({ data_deletion_generation: generation, data_deletion_client: 'v1' })]);
      await refuses(() => upload(`${user}/part3/5/${randomUUID()}.webm`), /fresh recording key/);
      const turns = {};
      for (const source of ['week', 'labs']) {
        turns[source] = await reserve(user, 5, source);
        await upload(turns[source].path);
        await finish(user, turns[source]);
      }
      const paths = Object.values(turns).map((turn) => turn.path).sort();
      const late = async () => (await all("select object_name from public.list_late_deletion_files('', '', 100, $1)", [user])).map((row) => row.object_name);
      assert.deepEqual(await late(), [], 'a fresh recording is kept');

      await client.query("select set_config('request.headers', '', true)");
      for (const source of ['week', 'labs']) await reserve(other, 5, source);
      await client.query("select set_config('request.headers', $1, true), set_config('request.jwt.claim.sub', $2, true)",
        [JSON.stringify({ 'x-fluency-data-owner': user, 'x-fluency-data-generation': generation }), user]);
      const deleted = await one('select public.delete_my_learning_data()');
      assert.deepEqual(deleted.audio_paths.filter((path) => path.includes('/part3/')).sort(), paths);
      assert.equal(await one('select count(*)::int from public.speaking_part3_turns where user_id = $1', [user]), 0);
      assert.equal(await one('select count(*)::int from public.speaking_part3_turns where user_id = $1', [other]), 2, 'another learner keeps both');
    });

    assert.deepEqual(await state(), now, 'the rehearsals changed the database');
    assert.equal((await results())[3], 'already new');
  }
} finally {
  await client.end();
}
